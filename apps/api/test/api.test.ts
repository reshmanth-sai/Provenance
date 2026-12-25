/**
 * End-to-end API tests against a real, disposable Postgres:
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/provenance_test npm run test:integration -w @provenance/api
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { generateVAPIDKeys } from "web-push";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to a disposable Postgres database");
if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Refusing to test against a non-local database");

const uploads = fs.mkdtempSync(path.join(os.tmpdir(), "provenance-test-"));
const vapid = generateVAPIDKeys();
Object.assign(process.env, {
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  NODE_ENV: "test",
  TZ: "America/Los_Angeles", // west of UTC, where a date read in local time falls on the day before
  DATABASE_URL: url,
  DATABASE_URL_UNPOOLED: url,
  JWT_SECRET: "a".repeat(40),
  JWT_REFRESH_SECRET: "b".repeat(40),
  CORS_ORIGIN: "http://web.test",
  FRONTEND_URL: "http://web.test",
  COOKIE_SAME_SITE: "lax",
  STORAGE_DIR: uploads,
  ISSUER_LOOKUP_ENABLED: "false",
  SMTP_URL: "console",
  WEB_SERVER_KEY: "w".repeat(40),
  SIGNING_KEY: "s".repeat(40),
  SECURITY_ALERT_WEBHOOK_URL: "",
});

const PASSWORD = "Correct-Horse-1";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const run = crypto.randomBytes(4).toString("hex"); // unique data per run, so the database can be reused
const mail = (name: string) => `${name}-${run}@example.com`;

/** A tiny DNS server for TXT lookups, so the real resolver code runs without touching the internet. */
const txt = new Map<string, string>();
const dns = dgram.createSocket("udp4");
dns.on("message", (query, from) => {
  const labels: string[] = [];
  let at = 12;
  while (query[at]) {
    labels.push(query.toString("latin1", at + 1, at + 1 + query[at]));
    at += query[at] + 1;
  }
  const value = txt.get(labels.join(".").toLowerCase());
  const code = value === undefined ? 3 : value === "SERVFAIL" ? 2 : 0;
  const parts = [Buffer.from([query[0], query[1], 0x81, 0x80 | code, 0, 1, 0, code ? 0 : 1, 0, 0, 0, 0]), query.subarray(12, at + 5)];
  if (value && !code) {
    // Split in two chunks, as long records are.
    const data = Buffer.concat([value.slice(0, 10), value.slice(10)].flatMap((c) => [Buffer.from([c.length]), Buffer.from(c)]));
    parts.push(Buffer.from([0xc0, 12, 0, 16, 0, 1, 0, 0, 0, 0, 0, data.length]), data);
  }
  dns.send(Buffer.concat(parts), from.port, from.address);
});

/** A stand-in timestamp service: it answers with the reply's outline, around the fingerprint and number it was asked about. */
let clock: "ok" | "down" = "ok";
const stamped: Buffer[] = [];
const tsa = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  if (clock === "down") return void res.writeHead(503).end();
  const query = Buffer.concat(chunks);
  stamped.push(query);
  const hash = query.subarray(query.indexOf(Buffer.from([0x04, 0x20])), query.indexOf(Buffer.from([0x04, 0x20])) + 34);
  const nonce = query.subarray(-13, -3); // before "include the certificate"
  const time = Buffer.concat([Buffer.from([0x18, 15]), Buffer.from("20270102030405Z")]);
  const body = Buffer.concat([Buffer.from("3003020100", "hex"), hash, Buffer.from([0x02, 1, 9]), time, nonce]);
  res.end(Buffer.concat([Buffer.from([0x30, body.length]), body]));
});

let base: string;
let close: () => Promise<void>;
let db: typeof import("@provenance/db");
let queue: typeof import("../src/services/analysis-queue.js");
let outbox: typeof import("../src/services/mailer.js").testOutbox;

before(async () => {
  await new Promise<void>((r) => dns.bind(0, "127.0.0.1", r));
  process.env.DNS_SERVER = `127.0.0.1:${dns.address().port}`;
  await new Promise<void>((r) => tsa.listen(0, r));
  process.env.TIMESTAMP_URL = `http://localhost:${(tsa.address() as AddressInfo).port}/`;
  db = await import("@provenance/db");
  outbox = (await import("../src/services/mailer.js")).testOutbox;
  queue = await import("../src/services/analysis-queue.js");
  const { default: app } = await import("../src/index.js");
  const server = (app as any).default ? (app as any).default.listen(0) : app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  close = async () => {
    await queue.stopAnalysisQueue();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    dns.close();
    tsa.close();
    await db.prisma.$disconnect();
    fs.rmSync(uploads, { recursive: true });
  };
});
after(() => close());

// Each test is a different visitor, so the real per-IP limits stay on without adding up across tests.
let ip = 0;
beforeEach(() => void ip++);

interface Opts { token?: string; cookie?: string; origin?: string; form?: FormData }

async function call(method: string, route: string, body?: unknown, { token, cookie, origin, form }: Opts = {}) {
  const res = await fetch(base + route, {
    method,
    headers: {
      "x-forwarded-for": `10.0.0.${ip}`,
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...(cookie && { cookie }),
      ...(origin && { origin }),
    },
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  return {
    status: res.status,
    json: res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : {},
    cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "",
  };
}

async function login(email: string, password = PASSWORD) {
  const r = await call("POST", "/auth/login", { email, password });
  return { ...r, token: r.json.accessToken as string };
}

/** The token in the newest email to an address. Some mail is sent after the response, so wait briefly. */
async function linkToken(to: string): Promise<string> {
  for (let i = 0; i < 500; i++) {
    const found = outbox.findLast((m) => m.to === to);
    if (found) {
      outbox.splice(outbox.indexOf(found), 1);
      return found.text.match(/#token=([\w-]+)/)![1];
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`no email to ${to}`);
}

async function candidate(name: string, { verified = true } = {}) {
  const email = mail(name);
  assert.equal((await call("POST", "/auth/register", { email, password: PASSWORD })).status, 201);
  const verifyToken = await linkToken(email);
  if (verified) assert.equal((await call("POST", "/auth/verify-email", { token: verifyToken })).status, 200);
  const { token, cookie } = await login(email);
  const username = `${name}-${run}`;
  assert.equal((await call("PUT", "/candidate/profile", { name, publicUsername: username }, { token })).status, 200);
  return { email, token, cookie, username, verifyToken };
}

/** A software passkey, so the real WebAuthn checks run. */
const passkeys = new Map<string, { id: Buffer; key: crypto.KeyObject; counter: number }>();
const sha256 = (data: crypto.BinaryLike) => crypto.createHash("sha256").update(data).digest();

async function register(email: string, token: string, { origin = "http://web.test", flags = 0x45 } = {}) {
  const options = await call("POST", "/auth/passkeys/register/options", undefined, { token });
  if (options.status !== 200) return options;
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = crypto.randomBytes(16);
  const cose = Buffer.concat([
    Buffer.from("a5010203262001215820", "hex"), Buffer.from(jwk.x!, "base64url"),
    Buffer.from("225820", "hex"), Buffer.from(jwk.y!, "base64url"),
  ]);
  const authData = Buffer.concat([sha256("web.test"), Buffer.from([flags, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([0, 16]), id, cose]);
  const attestationObject = Buffer.concat([
    Buffer.from("a363666d74646e6f6e656761747453746d74a0686175746844617461", "hex"), Buffer.from([0x58, authData.length]), authData,
  ]);
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: options.json.challenge, origin }));
  const response = {
    id: id.toString("base64url"), rawId: id.toString("base64url"), type: "public-key", clientExtensionResults: {},
    response: { clientDataJSON: clientDataJSON.toString("base64url"), attestationObject: attestationObject.toString("base64url"), transports: ["internal"] },
  };
  const result = await call("POST", "/auth/passkeys/register", { response, name: "Test key" }, { token });
  if (result.status === 201) passkeys.set(email, { id, key: privateKey, counter: 0 });
  return result;
}

async function assertion(email: string, token: string, { origin = "http://web.test" } = {}) {
  const passkey = passkeys.get(email)!;
  const { challenge } = (await call("POST", "/auth/passkeys/authenticate/options", undefined, { token })).json;
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin }));
  const authenticatorData = Buffer.concat([sha256("web.test"), Buffer.from([0x05, 0, 0, 0, ++passkey.counter])]);
  const signature = crypto.sign("sha256", Buffer.concat([authenticatorData, sha256(clientDataJSON)]), passkey.key);
  const id = passkey.id.toString("base64url");
  return {
    response: {
      id, rawId: id, type: "public-key", clientExtensionResults: {},
      response: { clientDataJSON: clientDataJSON.toString("base64url"), authenticatorData: authenticatorData.toString("base64url"), signature: signature.toString("base64url") },
    },
  };
}

/** Password, then passkey (created on first use), as staff and admins sign in. */
async function staffLogin(email: string, password = PASSWORD): Promise<string> {
  const { token } = await login(email, password);
  const result = passkeys.has(email)
    ? await call("POST", "/auth/passkeys/authenticate", await assertion(email, token), { token })
    : await register(email, token);
  assert.ok(result.status < 300, `passkey step failed: ${JSON.stringify(result.json)}`);
  return result.json.accessToken;
}

async function admin() {
  const email = mail(`admin${crypto.randomBytes(3).toString("hex")}`);
  await db.prisma.user.create({
    data: { email, role: "platform_admin", passwordHash: await db.hashPassword(PASSWORD), emailVerifiedAt: new Date() },
  });
  return staffLogin(email);
}

/** Registers, confirms and approves an institution through the public API. */
async function institution(name: string) {
  const domain = `${name}-${run}.edu`;
  const email = `registrar@${domain}`;
  const reg = await call("POST", "/auth/register-institution", { institutionName: `${name} ${run}`, domain, email, password: PASSWORD });
  assert.equal(reg.status, 201);
  const id = reg.json.issuer.id as string;
  const adminToken = await admin();
  const early = await call("POST", `/admin/institutions/${id}/approve`, undefined, { token: adminToken });
  assert.equal(early.status, 409, "cannot be approved before the staff mailbox is confirmed");
  await call("POST", "/auth/verify-email", { token: await linkToken(email) });
  const token = await staffLogin(email);
  const { record } = (await call("GET", "/issuer/domain", undefined, { token })).json;
  txt.set(record.name, record.value);
  assert.equal((await call("POST", "/issuer/domain/verify", undefined, { token })).status, 200);
  assert.equal((await call("POST", `/admin/institutions/${id}/approve`, undefined, { token: adminToken })).status, 200);
  return { id, name: `${name} ${run}`, domain, email, token };
}

function upload(token: string, issuer: string, file = PNG, extra: Record<string, string> = {}) {
  const form = new FormData();
  const fields = { claimedIssuerName: issuer, credentialType: "Degree", credentialTitle: "BSc", issueDate: "2024-06-01", ...extra };
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  form.set("file", new Blob([new Uint8Array(file)]), "file.png");
  return call("POST", "/documents/self-upload", undefined, { token, form });
}

/** Uploads and waits for the background checks. */
async function uploadAndCheck(token: string, issuer: string, file = PNG) {
  const { status, json } = await upload(token, issuer, file);
  assert.equal(status, 201);
  return checked(token, json.document.id);
}

async function checked(token: string, id: string) {
  for (let i = 0; i < 200; i++) {
    const { json } = await call("GET", `/documents/${id}`, undefined, { token });
    if (["done", "failed"].includes(json.document.analysisStatus)) return json;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("analysis never finished");
}

const issue = (token: string, candidateEmail: string, title = "MSc", holderName = "Asha Rao") =>
  call("POST", "/issuer/credentials", { candidateEmail, holderName, credentialType: "Degree", credentialTitle: title }, { token });

const line = (candidateEmail: string, extra: Record<string, unknown> = {}) =>
  ({ candidateEmail, holderName: "Asha Rao", credentialType: "degree", credentialTitle: "BSc in Physics", issueDate: "2026-06-30", ...extra });

test("a file of degrees is recorded whole, and sending it again adds nothing", async () => {
  const uni = await institution("bulk");
  const send = (rows: unknown[], check = false) => call("POST", "/issuer/credentials/bulk", { rows, check }, { token: uni.token });
  const entries = () => db.prisma.credentialEvent.count({ where: { issuerId: uni.id } });
  const known = await candidate("bulkknown");
  const squatted = await candidate("bulksquat", { verified: false });
  const fresh = mail("bulknew");
  const rows = [line(known.email), line(squatted.email), line(fresh), line(fresh.toUpperCase(), { credentialTitle: "MSc in Physics", certificateNumber: "007" })];

  assert.deepEqual((await send(rows, true)).json, { ready: [0, 1, 2, 3], recorded: [], problems: [] });
  assert.equal(await entries(), 0, "a check records nothing");

  const [first, second] = await Promise.all([send(rows), send(rows)]);
  assert.deepEqual([first.status, second.status], [201, 201]);
  assert.equal(first.json.issued.length + second.json.issued.length, 4, "the same file sent twice at once is recorded once");
  assert.equal(await entries(), 4);
  assert.equal((await call("GET", "/issuer/chain/verify", undefined, { token: uni.token })).json.chainValid, true);
  const issued = [...first.json.issued, ...second.json.issued];
  const page = (await call("GET", `/verify/${issued[3].id}`)).json;
  assert.deepEqual([page.verification.status, page.credential.title, page.integrity.fingerprint], ["verified", "MSc in Physics", issued[3].contentHash]);

  // One email, whose link still works, for someone with two degrees.
  const token = await linkToken(fresh);
  assert.equal((await call("POST", "/auth/reset-password", { token, password: PASSWORD })).status, 200);
  assert.equal(outbox.filter((m) => m.to === fresh).length, 0);
  const mine = (await call("GET", "/candidate/credentials", undefined, { token: (await login(fresh)).token })).json.credentials;
  assert.equal(mine.length, 2);
  assert.equal((await login(squatted.email)).status, 401, "whoever registered the address first is locked out");
  assert.equal((await login(known.email)).status, 200);

  const later = await send([...rows, line(mail("bulklate"))]);
  assert.deepEqual([later.status, later.json.recorded, later.json.issued.length], [201, [0, 1, 2, 3], 1]);
});

test("one bad row in a file stops all of it", async () => {
  const uni = await institution("bulkbad");
  const send = (rows: unknown[], check = false) => call("POST", "/issuer/credentials/bulk", { rows, check }, { token: uni.token });
  const [recorded, withdrawn] = (await send([line(mail("bad1")), line(mail("bad2"))])).json.issued;
  assert.ok(recorded);
  await call("POST", `/issuer/credentials/${withdrawn.id}/revoke`, {}, { token: uni.token });
  const rows = [
    line(mail("bad3")), line("nobody"), line(mail("bad4"), { holderName: "Jos?" }), line(mail("bad5"), { issueDate: "2026-02-30" }),
    line(mail("bad6"), { credentialType: "medal" }), line(mail("bad7"), { certificateNumber: "1.23E+11" }), line(uni.email), line(mail("bad3")),
    line(mail("bad1"), { holderName: "Asha Rao Iyer" }), line(mail("bad2")), "text",
  ];
  const checked = await send(rows, true);
  assert.deepEqual([checked.json.ready, checked.json.recorded], [[0], []]);
  assert.deepEqual([...new Set(checked.json.problems.map((p: { row: number }) => p.row))], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal((await send(rows)).status, 409);
  assert.equal((await send([line(mail("bad3")), line(uni.email)])).status, 409);
  assert.equal(await db.prisma.credentialEvent.count({ where: { issuerId: uni.id } }), 3);
  assert.equal(await db.prisma.user.count({ where: { email: mail("bad3") } }), 0, "no account is left behind");
  assert.equal((await send([])).status, 400);
  assert.equal((await send(Array(501).fill(line(mail("bad3"))))).status, 400);
  assert.equal((await call("POST", "/issuer/credentials/bulk", { rows: [line(mail("bad3"))] }, { token: (await candidate("bulkcand")).token })).status, 403);
});

test("500 degrees go in at once", async () => {
  const uni = await institution("bulkfull");
  const rows = Array.from({ length: 500 }, (_, i) => line(mail(`full${i}`), { holderName: "Ñ".repeat(60), credentialTitle: `${"Physics ".repeat(12)}${i}` }));
  const started = Date.now();
  const { status, json } = await call("POST", "/issuer/credentials/bulk", { rows }, { token: uni.token });
  assert.deepEqual([status, json.issued?.length], [201, 500]);
  console.log(`500 degrees recorded in ${Date.now() - started} ms`);
  assert.equal((await call("GET", "/issuer/chain/verify", undefined, { token: uni.token })).json.chainValid, true);
  await linkToken(mail("full499")); // the last email goes out too
});

test("bad input is a 400, never a 500", async () => {
  for (const route of ["login", "register", "register-institution", "verify-email", "forgot-password", "reset-password"]) {
    assert.equal((await call("POST", `/auth/${route}`)).status, 400, route);
  }
  assert.equal((await call("POST", "/auth/login", { email: { a: 1 }, password: ["x"] })).status, 400);
  assert.equal((await call("POST", "/auth/register", { email: mail("x"), password: "short" })).status, 400);
  assert.equal((await call("POST", "/auth/register", { email: mail("x"), password: "é".repeat(40) })).status, 400, "over 72 bytes");
  const raw = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
  assert.equal(raw.status, 400);
});

test("a client cannot choose its own role", async () => {
  const r = await call("POST", "/auth/register", { email: mail("role"), password: PASSWORD, role: "platform_admin" });
  assert.equal(r.json.role, "candidate");
});

test("email links work once and only for their purpose", async () => {
  const c = await candidate("links", { verified: false });
  assert.equal((await call("GET", `/u/${c.username}`)).status, 404, "unconfirmed profile is not public");
  assert.equal((await call("POST", "/auth/reset-password", { token: c.verifyToken, password: PASSWORD })).status, 400);
  assert.equal((await call("POST", "/auth/verify-email", { token: c.verifyToken })).status, 200);
  assert.equal((await call("POST", "/auth/verify-email", { token: c.verifyToken })).status, 400);
  assert.equal((await call("GET", `/u/${c.username}`)).status, 200);
});

test("an expired link is refused", async () => {
  const c = await candidate("expired", { verified: false });
  await db.prisma.emailToken.updateMany({ where: { user: { email: c.email } }, data: { expiresAt: new Date(0) } });
  assert.equal((await call("POST", "/auth/verify-email", { token: c.verifyToken })).status, 400);
});

test("logout ends the session on the server, not just the cookie", async () => {
  const c = await candidate("logout");
  assert.equal((await call("POST", "/auth/refresh", undefined, { cookie: c.cookie })).status, 200);
  assert.equal((await call("POST", "/auth/logout", undefined, { cookie: c.cookie, origin: "http://evil.test" })).status, 403);
  await call("POST", "/auth/logout", undefined, { cookie: c.cookie });
  assert.equal((await call("POST", "/auth/refresh", undefined, { cookie: c.cookie })).status, 401);
});

test("password reset replaces the password, ends every session and hides unknown accounts", async () => {
  const c = await candidate("reset");
  const known = await call("POST", "/auth/forgot-password", { email: c.email });
  const unknown = await call("POST", "/auth/forgot-password", { email: mail("nobody") });
  assert.deepEqual([known.status, known.json], [unknown.status, unknown.json]);

  const token = await linkToken(c.email);
  assert.equal((await call("POST", "/auth/reset-password", { token, password: "Brand-New-Pass-2" })).status, 200);
  assert.equal((await call("POST", "/auth/refresh", undefined, { cookie: c.cookie })).status, 401);
  assert.equal((await login(c.email)).status, 401);
  assert.equal((await login(c.email, "Brand-New-Pass-2")).status, 200);
  assert.equal((await call("POST", "/auth/reset-password", { token, password: PASSWORD })).status, 400);
});

test("repeated wrong passwords are throttled per account", async () => {
  const c = await candidate("throttle");
  for (let i = 0; i < 10; i++) assert.equal((await login(c.email, "wrong-password")).status, 401);
  assert.equal((await login(c.email)).status, 429);
});

test("upload, review, verify and revoke, with a chain that stays valid", async () => {
  const uni = await institution("review");
  const c = await candidate("grad");

  assert.equal((await upload(c.token, uni.name, Buffer.from("<script>alert(1)</script>"))).status, 400);
  assert.equal((await upload(c.token, uni.name, Buffer.alloc(11 * 1024 * 1024))).status, 413);
  assert.equal((await upload(c.token, uni.name, PNG, { issueDate: "nope" })).status, 400);

  const doc = (await uploadAndCheck(c.token, uni.name)).document.id;
  assert.equal((await call("POST", `/documents/${doc}/request-verification`, undefined, { token: c.token })).status, 200);
  assert.equal((await call("POST", `/documents/${doc}/request-verification`, undefined, { token: c.token })).status, 409);

  const [request] = (await call("GET", "/issuer/verification-requests", undefined, { token: uni.token })).json.verificationRequests;
  const decide = (action: string, token = uni.token, body: object | undefined = action === "approve" ? { holderName: "Asha Rao" } : undefined) =>
    call("POST", `/issuer/verification-requests/${request.id}/${action}`, body, { token });
  assert.equal((await decide("reject")).status, 400, "a reason is required");
  assert.equal((await decide("approve", uni.token, { holderName: " " })).status, 400, "the name on the records is required");
  assert.equal((await decide("approve", (await institution("other")).token)).status, 409, "another institution cannot decide");
  assert.equal((await decide("approve", c.token)).status, 403);

  const results = await Promise.all(Array.from({ length: 6 }, () => decide("approve")));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409, 409, 409]);

  const id = request.credential.id;
  const confirmed = (await call("GET", `/verify/${id}`)).json;
  assert.equal(confirmed.verification.status, "verified");
  assert.match(confirmed.integrity.fingerprint, /^[0-9a-f]{64}$/);
  assert.equal((await call("POST", `/issuer/credentials/${id}/revoke`, undefined, { token: uni.token })).status, 200);
  assert.equal((await call("POST", `/issuer/credentials/${id}/revoke`, undefined, { token: uni.token })).status, 409);
  assert.equal((await call("GET", `/verify/${id}`)).json.verification.status, "revoked");

  const parallel = await Promise.all(Array.from({ length: 5 }, (_, i) => issue(uni.token, mail(`p${i}`))));
  assert.deepEqual(parallel.map((r) => r.status), Array(5).fill(201));
  const audit = async () => (await call("GET", "/issuer/chain-audit", undefined, { token: uni.token })).json;
  assert.deepEqual([(await audit()).chainValid, (await audit()).totalEvents], [true, 7]);

  await db.prisma.credentialEvent.updateMany({ where: { issuerId: uni.id, seq: 2 }, data: { eventType: "verified" } });
  assert.equal((await audit()).chainValid, false, "editing the database is detected");
});

test("an unconfirmed candidate cannot request verification", async () => {
  const uni = await institution("gate");
  const c = await candidate("gated", { verified: false });
  const doc = (await upload(c.token, uni.name)).json.document.id;
  assert.equal((await call("POST", `/documents/${doc}/request-verification`, undefined, { token: c.token })).status, 403);
});

test("the owner sees their uploads before confirming, and why one was rejected", async () => {
  const uni = await institution("owner");
  const c = await candidate("early", { verified: false });
  const mine = async () => (await call("GET", "/candidate/credentials", undefined, { token: c.token })).json.credentials;
  const { document } = await uploadAndCheck(c.token, uni.name);
  assert.deepEqual((await mine()).map((m: { fingerprint: string | null }) => m.fingerprint), [null], "no seal before an institution confirms it");

  await call("POST", "/auth/verify-email", { token: c.verifyToken });
  await call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token });
  const [request] = (await call("GET", "/issuer/verification-requests", undefined, { token: uni.token })).json.verificationRequests;
  await call("POST", `/issuer/verification-requests/${request.id}/reject`, { rejectionReason: "Not in our records" }, { token: uni.token });
  const [credential] = await mine();
  assert.deepEqual([credential.status, credential.rejectionReason], ["rejected", "Not in our records"]);

  await issue(uni.token, mail("early"), "BSc");
  const sealed = (await mine()).find((m: { status: string }) => m.status === "verified");
  const event = await db.prisma.credentialEvent.findFirstOrThrow({ where: { credentialId: sealed.id } });
  assert.equal(sealed.fingerprint, event.contentHash);
});

test("a degree awarded on 1 January keeps its year on the check page", async () => {
  const uni = await institution("newyear");
  const { json } = await call("POST", "/issuer/credentials", { candidateEmail: mail("newyear"), holderName: "Asha Rao", credentialType: "Degree", credentialTitle: "BSc", issueDate: "2024-01-01" }, { token: uni.token });
  assert.equal((await call("GET", `/verify/${json.credential.id}`)).json.credential.year, 2024);
});

test("a name is shown only if the institution recorded it, the graduate allows it and nothing was edited", async () => {
  const uni = await institution("named");
  const c = await candidate("named");
  const { json } = await issue(uni.token, c.email, "MSc", "Asha Devi Rao");
  const id = json.credential.id;
  const check = async () => (await call("GET", `/verify/${id}`)).json;
  const save = (name: string, showName?: boolean) => call("PUT", "/candidate/profile", { name, publicUsername: c.username, showName }, { token: c.token });
  const onPage = async () => (await call("GET", `/u/${c.username}`)).json.credentials.verified[0].nameMatches;
  const edit = (data: object) => db.prisma.credential.update({ where: { id }, data });

  assert.ok(!JSON.stringify(json.chainEvent).includes("Asha"), "the permanent record holds no name");
  assert.equal((await check()).credential.name, null, "private until the graduate says otherwise");
  await save("Asha Rao", true);
  assert.equal((await check()).credential.name, "Asha Devi Rao");
  assert.equal(await onPage(), true);

  await save("Someone Else");
  assert.equal((await check()).credential.name, "Asha Devi Rao", "renaming the profile changes nothing here");
  assert.equal(await onPage(), false);

  for (const [data, back] of [
    [{ holderName: "Someone Else" }, { holderName: "Asha Devi Rao" }],
    [{ credentialTitle: "PhD" }, { credentialTitle: "MSc" }],
    [{ status: "revoked" }, { status: "verified" }],
  ]) {
    await edit(data);
    const seen = await check();
    assert.deepEqual([seen.integrity.chainValid, seen.credential.name], [false, null], JSON.stringify(data));
    await edit(back);
  }

  await edit({ holderName: null, holderSalt: null });
  const erased = await check();
  assert.deepEqual([erased.integrity.chainValid, erased.credential.name], [true, null], "a name can be erased without breaking the record");
  assert.equal(await onPage(), null);
});

/** Checks a file, and whether it was withdrawn, with the Digital Credentials Consortium's tools and saved public files. Any other address fails. */
async function checkCopy(copy: any, didDocument: any, list: any) {
  // @ts-expect-error these packages ship no types
  const [vc, { DataIntegrityProof }, { cryptosuite }, v2, ob] = await Promise.all([import("@digitalcredentials/vc"), import("@digitalcredentials/data-integrity"), import("@digitalcredentials/eddsa-rdfc-2022-cryptosuite"), import("@digitalcredentials/credentials-v2-context"), import("@digitalcredentials/open-badges-context")]);
  // @ts-expect-error nor does this one
  const { checkStatus } = await import("@digitalcredentials/vc-bitstring-status-list");
  const known = new Map<string, unknown>([
    ...v2.contexts, ...(ob.default ?? ob).contexts,
    [didDocument.id, didDocument],
    [list.id, list],
    ...didDocument.verificationMethod.map((m: any) => [m.id, { "@context": "https://w3id.org/security/multikey/v1", ...m }]),
  ]);
  const documentLoader = async (url: string) => {
    if (!known.has(url)) throw new Error(`Tried to load ${url}`);
    return { contextUrl: null, documentUrl: url, document: known.get(url) };
  };
  return vc.verifyCredential({ credential: copy, suite: new DataIntegrityProof({ cryptosuite }), documentLoader, checkStatus });
}

test("a signed copy checks out in an independent tool without this server, and only if nothing was edited", async () => {
  const uni = await institution("signer");
  const c = await candidate("signed");
  const { json } = await issue(uni.token, c.email, "MSc “Physics” é", "Asha Devi Rao");
  const id = json.credential.id;
  const fetchCopy = (token = c.token) => call("GET", `/candidate/credentials/${id}/signed`, undefined, { token });
  const keyFile = () => call("GET", `/institutions/${uni.id}/did.json`);
  const withdrawn = () => call("GET", `/institutions/${uni.id}/withdrawn.json`);
  const offered = async () => (await call("GET", "/candidate/credentials", undefined, { token: c.token })).json.credentials[0].canSign;

  const { status, json: copy } = await fetchCopy();
  const did = (await keyFile()).json;
  const list = (await withdrawn()).json;
  assert.equal(status, 200);
  assert.equal(copy.credentialStatus.statusListCredential, `http://web.test/institutions/${uni.id}/withdrawn.json`);
  assert.equal((await fetchCopy()).json.credentialStatus.statusListIndex, copy.credentialStatus.statusListIndex, "a second copy keeps its place");
  assert.equal(await offered(), true);
  assert.equal(did.id, `did:web:web.test:institutions:${uni.id}`);
  assert.equal(copy.issuer.id, did.id);
  assert.equal(copy.credentialSubject.identifier[0].identityHash, "Asha Devi Rao");
  assert.ok(copy.description.includes(`http://web.test/verify/${id}`), "the file says where to see today's answer");

  const good = await checkCopy(copy, did, list);
  assert.equal(good.verified, true, JSON.stringify(good.error?.errors?.map(String) ?? good.error));
  const edits: Array<(x: any) => void> = [
    (x) => (x.name = "PhD"),
    (x) => (x.credentialSubject.achievement.name = "PhD"),
    (x) => (x.credentialSubject.identifier[0].identityHash = "Someone Else"),
    (x) => (x.issuer.name = "Another University"),
    (x) => (x.awardedDate = "1999-01-01T00:00:00Z"),
    (x) => (x.credentialStatus.statusListIndex = "1"),
    (x) => (x.proof.created = "2020-01-01T00:00:00Z"),
  ];
  for (const edit of edits) {
    const changed = structuredClone(copy);
    edit(changed);
    assert.equal((await checkCopy(changed, did, list)).verified, false, String(edit));
  }
  const other = await institution("othersigner");
  const otherKey = (await call("GET", `/institutions/${other.id}/did.json`)).json;
  assert.notEqual(otherKey.verificationMethod[0].publicKeyMultibase, did.verificationMethod[0].publicKeyMultibase);

  assert.equal((await fetchCopy((await candidate("stranger")).token)).status, 404, "only the owner, because it carries their name");
  assert.equal((await call("GET", `/candidate/credentials/${id}/signed`)).status, 401);

  const edit = (data: object) => db.prisma.credential.update({ where: { id }, data });
  await edit({ credentialTitle: "PhD" });
  assert.equal((await fetchCopy()).status, 409, "a row edited behind the record's back is never signed");
  await edit({ credentialTitle: "MSc “Physics” é", holderName: null, holderSalt: null });
  assert.deepEqual([(await fetchCopy()).status, await offered()], [409, false], "nor is one that names nobody");
  await edit({ holderName: json.credential.holderName, holderSalt: json.credential.holderSalt });
  assert.equal((await fetchCopy()).status, 200);

  const friend = await candidate("neighbour");
  const second = (await issue(uni.token, friend.email)).json.credential.id;
  const neighbour = (await call("GET", `/candidate/credentials/${second}/signed`, undefined, { token: friend.token })).json;
  assert.equal((await call("POST", `/issuer/credentials/${id}/revoke`, {}, { token: uni.token })).status, 200);
  assert.deepEqual([(await fetchCopy()).status, await offered()], [409, false], "nor a withdrawn one");
  const late = (await withdrawn()).json;
  assert.equal((await checkCopy(copy, did, late)).verified, false, "a copy downloaded earlier now shows as withdrawn");
  assert.equal((await checkCopy(neighbour, did, late)).verified, true, "and nobody else's does");
  await edit({ status: "verified" });
  assert.equal((await checkCopy(copy, did, (await withdrawn()).json)).verified, false, "editing the row cannot undo a withdrawal");
  const forged = structuredClone(late);
  forged.credentialSubject.encodedList = list.credentialSubject.encodedList;
  assert.equal((await checkCopy(copy, did, forged)).verified, false, "nor can editing the list");
  await db.prisma.issuer.update({ where: { id: uni.id }, data: { status: "rejected" } });
  assert.deepEqual([(await keyFile()).status, (await withdrawn()).status], [404, 404]);
  assert.equal((await call("GET", "/institutions/nothing/did.json")).status, 404);
});

test("a graduate can leave facts out, and what is left still checks out here and in an independent tool", async () => {
  const { SdJwtVcInstance } = await import("@sd-jwt/sd-jwt-vc");
  const { checkFacts, factsIn, keepOnly } = await import("../../web/lib/facts.js");
  const uni = await institution("facts");
  const grad = await candidate("facts");
  const id = (await issue(uni.token, grad.email, "MSc “Physics” é", "आशा Rao")).json.credential.id;
  const { issueDate } = await db.prisma.credential.update({ where: { id }, data: { statusIndex: 1_048_570 } }); // not on a byte's edge, so the order of the bits matters
  const get = async (token?: string) => call("GET", `/candidate/credentials/${id}/facts`, undefined, { token });
  const text = async (file: string) => (await fetch(`${base}/institutions/${uni.id}/${file}`)).text();
  const home = `http://web.test/institutions/${uni.id}`;

  assert.deepEqual([(await get()).status, (await get((await candidate("factsother")).token)).status], [401, 404], "only the owner, because it carries their name");
  const full = (await get(grad.token)).json.copy as string;
  assert.deepEqual([...factsIn(full).keys()], ["name", "title", "kind", "year", "date"]);
  const link = keepOnly(full, new Set(["title"]));
  const readable = link.split(/[.~]/).map((part) => Buffer.from(part, "base64url").toString()).join();
  assert.ok(!readable.includes("Rao") && !readable.includes(id) && readable.includes("Physics"), "nothing in the link gives away what was left out");

  // An independent library, with nothing but the public files.
  const { issuer, jwks } = JSON.parse(await text("issuer.json"));
  assert.equal(issuer, home);
  const verifier = (data: string, signature: string) =>
    crypto.verify(null, Buffer.from(data), crypto.createPublicKey({ key: jwks.keys[0], format: "jwk" }), Buffer.from(signature, "base64url"));
  const tool = new SdJwtVcInstance({
    hasher: (data) => new Uint8Array(sha256(typeof data === "string" ? data : Buffer.from(data))), verifier, statusVerifier: verifier,
    statusListFetcher: async (uri: string) => { assert.equal(uri, `${home}/withdrawn.jwt`); return text("withdrawn.jwt"); },
  });
  const { payload, header } = await tool.verify(link);
  assert.deepEqual([payload.iss, payload.title, payload.name, header!.kid], [home, "MSc “Physics” é", undefined, jwks.keys[0].kid]);

  /** What the checking page does. */
  const check = async (copy: string, { site = "http://web.test", now, down = false }: { site?: string; now?: number; down?: boolean } = {}) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      assert.ok([`/institutions/${uni.id}/did.json`, `/institutions/${uni.id}/withdrawn.jwt`].includes(url), "a check never says which degree it is about");
      return down && url.endsWith("jwt") ? new Response("", { status: 503 }) : realFetch(base + url);
    }) as typeof fetch;
    try {
      return await checkFacts(copy, site, now);
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  const good = await check(link);
  assert.deepEqual([good.outcome, good.facts, good.hidden, good.institution], ["ok", { title: "MSc “Physics” é" }, 4, `facts ${run}`]);
  assert.deepEqual((await check(full)).facts, { name: "आशा Rao", title: "MSc “Physics” é", kind: "degree", year: String(issueDate!.getUTCFullYear()), date: issueDate!.toISOString().slice(0, 10) });
  assert.equal((await check(link.slice(0, -1))).outcome, "ok", "an app that drops the last ~ breaks nothing");

  const outcome = async (copy: string, options = {}) => (await check(copy, options)).outcome;
  const [token, fact] = link.split("~");
  const [head, body, signature] = token.split(".");
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString());
  const swapped = JSON.parse(Buffer.from(fact, "base64url").toString());
  const forged = {
    "another title": `${token}~${encode([swapped[0], "title", "PhD"])}~`,
    "an extra fact": `${link}${encode(["c2FsdA", "name", "Someone Else"])}~`,
    "the same fact twice": `${link}${fact}~`,
    "another institution's name": `${[head, encode({ ...claims, institution: "Oxford" }), signature].join(".")}~${fact}~`,
    "a longer life": `${[head, encode({ ...claims, exp: claims.exp + 1 }), signature].join(".")}~${fact}~`,
    "cut short": link.slice(0, 400),
    "nothing": "",
  };
  for (const [what, copy] of Object.entries(forged)) assert.equal(await outcome(copy), "bad", what);
  assert.equal(await outcome(`${[encode({ alg: "none", typ: "dc+sd-jwt", kid: jwks.keys[0].kid }), body, ""].join(".")}~`), "foreign");
  assert.equal(await outcome(`${await text("withdrawn.jwt")}~`), "foreign", "the institution signs other things too, and they are not degrees");
  assert.equal(await outcome(link, { site: "http://another.test" }), "foreign");
  assert.equal(await outcome(link, { down: true }), "status");
  assert.equal(await outcome(link, { now: claims.exp + 1 }), "expired");
  assert.equal(await outcome(link, { now: Date.now() / 1000 + 2 * 24 * 60 * 60 }), "status", "yesterday's list is not today's answer");

  assert.equal((await call("POST", `/issuer/credentials/${id}/revoke`, {}, { token: uni.token })).status, 200);
  assert.equal(await outcome(link), "withdrawn");
  await assert.rejects(tool.verify(link), /status/i, "the independent tool sees the withdrawal too");
  assert.equal((await get(grad.token)).status, 409, "nor is a new one signed");
  await db.prisma.issuer.update({ where: { id: uni.id }, data: { status: "rejected" } });
  assert.equal(await outcome(link), "foreign");
});

test("a badge link is looked up at its own site, and one person's match is never reused for another", async () => {
  const { runIssuerLookup } = await import("../src/services/issuer-connectors/index.js");
  const badge = { state: "accepted", public: true, issued_to: "Asha Rao", issuer: { summary: "issued by Example Institute" }, badge_template: { name: "Cloud Basics" } };
  const grad = await candidate("badge");
  const owner = await db.prisma.user.findUniqueOrThrow({ where: { email: grad.email } });
  const { id: documentId } = await db.prisma.document.create({ data: { candidateId: owner.id, storageKey: `badge-${run}`, originalMimeType: "application/pdf", rawFileHash: "0" } });
  const asked: string[] = [];
  let answer = () => Response.json({ data: badge });
  const realFetch = globalThis.fetch;
  const look = async (candidateName: string, certificateNumber: string) => {
    globalThis.fetch = (async (url: string) => { asked.push(url); return answer(); }) as typeof fetch;
    process.env.ISSUER_LOOKUP_ENABLED = "true";
    try {
      return await runIssuerLookup({ claimedIssuerName: "Coursera", candidateName, certificateNumber, documentId });
    } finally {
      globalThis.fetch = realFetch;
      process.env.ISSUER_LOOKUP_ENABLED = "false";
    }
  };
  const link = `https://www.credly.com/badges/${crypto.randomUUID()}`;
  const match = await look("Asha Rao", link);
  assert.equal(match!.signalType, "badge_name_match");
  assert.match((match!.signalValue as { fact: string }).fact, /“Cloud Basics”, issued by Example Institute/);
  assert.equal((await look("Someone Else", link))!.signalType, "badge_name_mismatch");
  assert.deepEqual(asked, Array(2).fill(link.replace("/badges/", "/api/v1/public_badges/")));

  answer = () => new Response("<html>changed</html>");
  assert.equal((await look("Asha Rao", link))!.signalType, "issuer_lookup_unavailable", "a page we can't read counts against nobody");
  let sent = 0;
  answer = () => new Response(new ReadableStream({ pull(c) { sent += 65536; c.enqueue(new Uint8Array(65536)); } }));
  assert.equal((await look("Asha Rao", link))!.signalType, "issuer_lookup_unavailable");
  assert.ok(sent < 1_000_000, "an endless page is cut off");
  answer = () => Response.redirect("http://169.254.169.254/latest");
  assert.equal((await look("Asha Rao", link))!.signalType, "issuer_lookup_unavailable");
  assert.ok(asked.every((url) => url.startsWith("https://www.credly.com/")), "a redirect elsewhere is not followed");
  answer = () => new Response("", { status: 404 });
  assert.equal((await look("Asha Rao", link))!.signalType, "badge_not_found");
});

test("a document can be read to fill in the form, and a wrong answer only leaves a gap", async () => {
  const { env } = await import("../src/env.js");
  const grad = await candidate("reader");
  const realFetch = globalThis.fetch;
  const read = (body: Buffer = PNG, token: string | undefined = grad.token) => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(body)]), "degree.png");
    return realFetch(`${base}/documents/read`, { method: "POST", body: form, headers: { Authorization: `Bearer ${token}`, "x-forwarded-for": "10.9.9.9" } });
  };
  const offered = async () => (await call("GET", "/documents/read", undefined, { token: grad.token })).json.available;
  assert.deepEqual([await offered(), (await read()).status], [false, 503], "off without a key");

  env.GEMINI_API_KEY = "test-key";
  let sent: any;
  let says: unknown = { institution: " Acme University ", title: "BSc", kind: "medal", date: "June 2020", number: "x".repeat(500), verified: true };
  let status = 200;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (url.startsWith(base)) return realFetch(url, init);
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    sent = JSON.parse(init.body as string);
    return Response.json({ steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text: typeof says === "string" ? says : JSON.stringify(says) }] }] }, { status });
  }) as typeof fetch;
  try {
    assert.equal(await offered(), true);
    const res = await read();
    assert.deepEqual(await res.json(), { institution: "Acme University", title: "BSc", kind: null, date: null, number: null }, "only what fits the form comes back");
    assert.deepEqual([sent.store, sent.input[0].type, sent.input[0].mime_type], [false, "image", "image/png"]);
    sent = null;
    assert.equal((await read(Buffer.from("not a picture"))).status, 400);
    assert.equal(sent, null, "a file we don't take is never sent on");
    says = "I could not read it";
    assert.equal((await read()).status, 502);
    status = 429;
    assert.equal((await read()).status, 502);
    assert.equal((await db.prisma.document.count({ where: { candidate: { email: grad.email } } })), 0, "nothing is stored");
  } finally {
    globalThis.fetch = realFetch;
    env.GEMINI_API_KEY = undefined;
  }
});

test("a document fetched from DigiLocker carries proof of where it came from", async () => {
  const { env } = await import("../src/env.js");
  const [grad, other] = [await candidate("locker"), await candidate("lockerother")];
  await call("PUT", "/candidate/profile", { name: "Asha Rao", publicUsername: grad.username }, { token: grad.token });
  const post = (step: string, body: object = {}, who = grad) => call("POST", `/documents/digilocker/${step}`, body, { token: who.token });
  assert.equal((await post("start")).status, 503, "off without a partner account");

  Object.assign(env, { DIGILOCKER_CLIENT_ID: "client", DIGILOCKER_CLIENT_SECRET: "client-secret" });
  const realFetch = globalThis.fetch;
  const uri = "in.example-DGCER-1";
  let challenge = "", holder = "ASHA RAO", damaged = false, revoked = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (url.startsWith(base)) return realFetch(url, init);
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin, "https://api.digitallocker.gov.in");
    const step = pathname.replace("/public/oauth2/", "");
    if (step === "1/token") {
      const sent = init.body as URLSearchParams;
      assert.equal(crypto.createHash("sha256").update(sent.get("code_verifier")!).digest("base64url"), challenge);
      return Response.json({ access_token: "locker-token", expires_in: 3600, name: holder });
    }
    if (step === "1/revoke") return revoked++, new Response("");
    assert.equal((init.headers as any).Authorization, "Bearer locker-token");
    if (step === "2/files/issued") return Response.json({ items: [
      { name: "BSc Physics", type: "file", mime: ["application/xml", "application/pdf"], uri, doctype: "DGCER", issuer: "Acme University" },
      { name: "Aadhaar", type: "file", mime: "application/pdf", uri: "in.gov.uidai-ADHAR-1", doctype: "ADHAR", issuer: "UIDAI" },
      { name: "Only data", type: "file", mime: "application/xml", uri: "in.example-X-2", doctype: "DGCER", issuer: "Acme University" },
    ] });
    assert.deepEqual([step, searchParams.get("uri")], ["1/file/uri", uri]);
    return new Response(new Uint8Array(PNG), { headers: { hmac: crypto.createHmac("sha256", "client-secret").update(damaged ? "x" : PNG).digest("base64") } });
  }) as typeof fetch;
  const upload = async (receipt: string, file = PNG, who = grad) => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file)]), "degree.png");
    for (const [k, v] of Object.entries({ claimedIssuerName: "Acme University", credentialType: "degree", credentialTitle: "BSc Physics", digilockerReceipt: receipt })) form.append(k, v);
    const res = await realFetch(`${base}/documents/self-upload`, { method: "POST", body: form, headers: { Authorization: `Bearer ${who.token}`, "x-forwarded-for": "10.9.9.8" } });
    return { status: res.status, json: await res.json() };
  };
  const connect = async () => {
    const link = new URL((await post("start")).json.link);
    challenge = link.searchParams.get("code_challenge")!;
    return { code: "one-time", state: link.searchParams.get("state")! };
  };
  try {
    const back = await connect();
    assert.equal((await post("list", back, other)).status, 400, "someone else can't finish it");
    const { documents, ticket } = (await post("list", back)).json;
    assert.deepEqual(documents, [{ name: "BSc Physics", uri, issuer: "Acme University" }], "no identity papers, and only files we can take");
    assert.ok(!Buffer.from(ticket, "base64url").includes("locker-token"));
    assert.equal((await post("file", { ticket, uri: "in.gov.uidai-ADHAR-1" })).status, 404);
    assert.equal((await post("file", { ticket: back.state, uri })).status, 400, "one step's token doesn't open another");
    damaged = true;
    assert.equal((await post("file", { ticket, uri })).status, 502);
    damaged = false;
    const got = (await post("file", { ticket, uri })).json;
    assert.deepEqual([got.file, got.mime, got.title, got.issuer, revoked], [PNG.toString("base64"), "image/png", "BSc Physics", "Acme University", 1]);

    assert.equal((await upload(got.receipt, PNG, other)).status, 400);
    assert.equal((await upload(got.receipt, Buffer.concat([PNG, Buffer.from([0])]))).status, 400, "not for another file");
    const signalOf = async (saved: any) => (await db.prisma.documentAnalysis.findFirstOrThrow({ where: { documentId: saved.json.document.id, signalType: { startsWith: "digilocker" } } })).signalType;
    const saved = await upload(got.receipt);
    assert.deepEqual([saved.status, saved.json.credential.status, await signalOf(saved)], [201, "unverified", "digilocker_file"]);

    holder = "Someone Else";
    const again = (await post("list", await connect())).json;
    assert.equal(await signalOf(await upload((await post("file", { ticket: again.ticket, uri })).json.receipt)), "digilocker_name_mismatch");
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(env, { DIGILOCKER_CLIENT_ID: undefined, DIGILOCKER_CLIENT_SECRET: undefined });
  }
});

test("a confirmed degree makes a Google Wallet link, signed with the service account", async () => {
  const { env } = await import("../src/env.js");
  const { default: jwt } = await import("jsonwebtoken");
  const uni = await institution("wallet");
  const grad = await candidate("wallet");
  const id = (await issue(uni.token, grad.email, "भौतिकी में स्नातकोत्तर उपाधि (Master of Science in Physics)", "आशा देवी राव")).json.credential.id;
  const get = (token = grad.token) => call("GET", `/candidate/credentials/${id}/wallet`, undefined, { token });
  const offered = async () => (await call("GET", "/candidate/credentials", undefined, { token: grad.token })).json.credentials[0].canWallet;
  assert.deepEqual([await offered(), (await get()).status], [false, 503], "off without a key");
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  Object.assign(env, { GOOGLE_WALLET_ISSUER_ID: "3388000000012345678", GOOGLE_WALLET_KEY: { client_email: "wallet@test-project.iam.gserviceaccount.com", private_key: privateKey } });
  try {
    assert.equal(await offered(), true);
    const { link } = (await get()).json;
    const token = link.replace("https://pay.google.com/gp/v/save/", "");
    assert.ok(token.length < 1800, `${token.length} characters`);
    const claims = jwt.verify(token, publicKey, { algorithms: ["RS256"], audience: "google", issuer: "wallet@test-project.iam.gserviceaccount.com" }) as any;
    const [pass] = claims.payload.genericObjects;
    assert.deepEqual([claims.typ, pass.id, pass.barcode.value], ["savetowallet", `3388000000012345678.${id}`, `http://web.test/verify/${id}`]);
    assert.equal(pass.textModulesData[0].body, "आशा देवी राव");
    assert.equal((await get((await candidate("walletother")).token)).status, 404);
    assert.equal((await call("POST", `/issuer/credentials/${id}/revoke`, {}, { token: uni.token })).status, 200);
    assert.deepEqual([await offered(), (await get()).status], [false, 409], "not for a withdrawn one");
  } finally {
    Object.assign(env, { GOOGLE_WALLET_ISSUER_ID: undefined, GOOGLE_WALLET_KEY: undefined });
  }
});

test("a record is held to its public checkpoints, even if every hash is rebuilt", async () => {
  const { makeCheckpoints } = await import("../src/services/checkpoints.js");
  const { computeEntryHash } = await import("../src/services/hash-chain.js");
  const uni = await institution("checkpointed");
  const grad = await candidate("checkpointed");
  const first = (await issue(uni.token, grad.email, "MSc")).json.credential.id;
  const list = async () => (await call("GET", `/institutions/${uni.id}/checkpoints.json`)).json.checkpoints;
  const page = async () => (await call("GET", `/verify/${first}`)).json.integrity;
  assert.equal((await page()).proof.checkpoint, null);

  clock = "down";
  await makeCheckpoints();
  assert.deepEqual((await list()).map((c: any) => [c.entries, c.timestamp]), [[1, null]], "published even without a timestamp");
  clock = "ok";
  await makeCheckpoints();
  const [point] = await list();
  assert.deepEqual([point.timestamp.from, point.timestamp.at], ["localhost", "2027-01-02T03:04:05.000Z"]);
  assert.ok(stamped.some((q) => q.includes(sha256(point.statement))), "the service is sent the fingerprint of the published text");
  assert.ok(stamped.every((q) => q.length < 80), "and nothing else");
  assert.deepEqual([(await page()).proof.checkpoint.stampedBy, (await page()).chainValid], ["localhost", true]);

  // Anyone can check the signature with the institution's public key and nothing of ours.
  const { publicKeyMultibase } = (await call("GET", `/institutions/${uni.id}/did.json`)).json.verificationMethod[0];
  const base58 = (text: string) => {
    let n = 0n;
    for (const c of text.slice(1)) n = n * 58n + BigInt("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(c));
    const hex = n.toString(16);
    return Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex");
  };
  const publicKey = crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: base58(publicKeyMultibase).subarray(2).toString("base64url") }, format: "jwk" });
  assert.ok(crypto.verify(null, Buffer.from(point.statement), publicKey, Buffer.from(base58(point.signature).toString("hex").padStart(128, "0"), "hex")));
  assert.ok(point.statement.includes(point.fingerprint));

  const second = (await issue(uni.token, grad.email, "PhD")).json.credential.id;
  await makeCheckpoints();
  await makeCheckpoints();
  assert.deepEqual((await list()).map((c: any) => c.entries), [2, 1], "one per change, newest first");
  assert.deepEqual((await call("GET", `/institutions/${uni.id}/checkpoints.json?before=2`)).json.checkpoints.map((c: any) => c.entries), [1]);
  assert.equal((await call("GET", `/institutions/${uni.id}/checkpoints.json?before=x`)).status, 200);

  // Someone with the database replaces the second entry and recomputes its hash. The chain alone cannot tell.
  const event = await db.prisma.credentialEvent.findFirstOrThrow({ where: { credentialId: second } });
  const forged = { ...event, canonicalData: { ...(event.canonicalData as object), credentialTitle: "MD" } };
  const forge = (canonicalData: object, contentHash: string) => db.prisma.credentialEvent.update({ where: { id: event.id }, data: { canonicalData, contentHash } });
  await forge(forged.canonicalData, computeEntryHash(forged));
  await db.prisma.credential.update({ where: { id: second }, data: { credentialTitle: "MD" } });
  const seen = (await call("GET", `/verify/${second}`)).json.integrity;
  assert.deepEqual([seen.chainValid, seen.events[0].result, seen.proof], [false, "rewritten", null]);
  assert.equal((await call("GET", `/candidate/credentials/${second}/signed`, undefined, { token: grad.token })).status, 409, "nor is it signed");
  const audit = (await call("GET", "/issuer/chain-audit", undefined, { token: uni.token })).json;
  assert.deepEqual([audit.chainValid, audit.events.map((e: any) => e.result)], [false, ["valid", "rewritten"]]);

  // Editing the checkpoint to match does not help without the signing key.
  const row = await db.prisma.checkpoint.findFirstOrThrow({ where: { issuerId: uni.id, seq: 2 } });
  const at = { issuerId_seq_publicKey: { issuerId: uni.id, seq: 2, publicKey: row.publicKey } };
  const headHash = computeEntryHash(forged);
  await db.prisma.checkpoint.update({ where: at, data: { headHash, statement: row.statement.replace(row.headHash, headHash) } });
  assert.equal((await page()).chainValid, false);

  await makeCheckpoints();
  assert.equal((await list()).length, 2, "a rewritten record gets no new checkpoint");
  assert.ok(await db.prisma.auditLog.findFirst({ where: { targetId: uni.id, action: "record_does_not_match", severity: "security_alert" } }), "it raises an alert");

  await forge(event.canonicalData as object, event.contentHash);
  await db.prisma.checkpoint.update({ where: at, data: { headHash: row.headHash, statement: row.statement } });
  assert.equal((await page()).chainValid, true);
});

test("a visitor's browser can redo the checks, and sees any change", async () => {
  const { makeCheckpoints } = await import("../src/services/checkpoints.js");
  const { checkProof } = await import("../../web/lib/proof.js");
  const uni = await institution("redone");
  const grad = await candidate("redone");
  await call("PUT", "/candidate/profile", { name: "Asha Rao", publicUsername: grad.username, showName: true }, { token: grad.token });
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) ids.push((await issue(uni.token, grad.email, `Degree ${i}`, "Asha Devi Rao")).json.credential.id);
  const page = async (id: string) => (await call("GET", `/verify/${id}`)).json;
  const did = (await call("GET", `/institutions/${uni.id}/did.json`)).json;
  const realFetch = globalThis.fetch;
  /** What the browser does, with the web app's address for the key. */
  const redo = async (id: string, data: any, key: unknown = did) => {
    globalThis.fetch = (async (url: string) => {
      assert.equal(url, `/institutions/${uni.id}/did.json`);
      return key ? Response.json(key) : new Response("", { status: 503 });
    }) as typeof fetch;
    try {
      return Object.values(await checkProof(id, data)).join(" ");
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  assert.equal(await redo(ids[0], await page(ids[0])), "ok unknown unknown", "no checkpoint yet");
  await makeCheckpoints();
  assert.equal((await call("POST", `/issuer/credentials/${ids[1]}/revoke`, { reason: "Private note" }, { token: uni.token })).status, 200);
  await makeCheckpoints();
  for (const id of ids) assert.equal(await redo(id, await page(id)), "ok ok ok");
  const withdrawn = await page(ids[1]);
  assert.equal(withdrawn.integrity.proof.entries.length, 2);
  const sent = JSON.stringify(withdrawn);
  const { userId, user } = await db.prisma.issuerUser.findFirstOrThrow({ where: { issuerId: uni.id }, include: { user: true } });
  for (const secret of ["Private note", userId, user.email, grad.email]) assert.ok(!sent.includes(secret), "nothing private is published");

  const good = await page(ids[3]);
  assert.equal(await redo(ids[3], good, null), "ok ok unknown", "no key is not a mismatch");
  const changes: Array<[string, (d: any) => void]> = [
    ["bad ok ok", (d) => (d.credential.title = "PhD")],
    ["bad ok ok", (d) => (d.credential.year = 1999)],
    ["bad ok ok", (d) => (d.credential.name = "Someone Else")],
    ["bad ok ok", (d) => (d.verification.status = "revoked")],
    ["bad ok ok", (d) => (d.integrity.fingerprint = "0".repeat(64))],
    ["bad bad ok", (d) => (d.integrity.proof.entries[0].text = d.integrity.proof.entries[0].text.replace("Degree 3", "Degree 9"))],
    ["ok bad ok", (d) => d.integrity.proof.entries[0].path.reverse()],
    ["ok bad ok", (d) => d.integrity.proof.entries[0].path.pop()],
    ["ok bad bad", (d) => (d.integrity.proof.checkpoint.statement = d.integrity.proof.checkpoint.statement.replace(/root .*/, `root ${"0".repeat(64)}`))],
    ["ok ok bad", (d) => (d.integrity.proof.checkpoint.statement = d.integrity.proof.checkpoint.statement.replace("made 20", "made 19"))],
  ];
  for (const [expected, change] of changes) {
    const data = structuredClone(good);
    change(data);
    assert.equal(await redo(ids[3], data), expected, String(change));
  }
  assert.equal((await redo(ids[2], good)).split(" ")[0], "bad", "a proof for another degree");
  await call("PUT", "/candidate/profile", { name: "Asha Rao", publicUsername: grad.username, showName: false }, { token: grad.token });
  const hidden = await page(ids[3]);
  assert.deepEqual([hidden.credential.name, hidden.integrity.nameSalt, await redo(ids[3], hidden)], [null, null, "ok ok ok"]);
});

test("replacing the signing key keeps old copies good, and a leaked key can be dropped", async () => {
  const { makeCheckpoints } = await import("../src/services/checkpoints.js");
  const { checkProof } = await import("../../web/lib/proof.js");
  const { env } = await import("../src/env.js");
  const uni = await institution("rekeyed");
  const grad = await candidate("rekeyed");
  const id = (await issue(uni.token, grad.email)).json.credential.id;
  const file = async (name: string) => (await call("GET", `/institutions/${uni.id}/${name}.json`)).json;
  const download = async () => (await call("GET", `/candidate/credentials/${id}/signed`, undefined, { token: grad.token })).json;
  const good = async (copy: any) => (await checkCopy(copy, await file("did"), await file("withdrawn"))).verified;
  /** The check page in a browser that first gets `saved`, if given, from its cache. */
  const page = async (saved?: unknown) => {
    const { json } = await call("GET", `/verify/${id}`);
    const current = await file("did");
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: string, { cache }: RequestInit) => Response.json(cache === "reload" ? current : saved ?? current)) as typeof fetch;
    try {
      return [json.integrity.chainValid, ...(json.integrity.proof ? Object.values(await checkProof(id, json)) : [])].join(" ");
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  await makeCheckpoints();
  const before = await download();
  const oldDid = await file("did");
  const [first, second] = [env.SIGNING_KEY!, "n".repeat(40)];
  const replaced = new Date();
  try {
    env.SIGNING_KEY = second;
    assert.equal(await page(), "false", "forgetting the old key is noticed, not ignored");
    env.OLD_SIGNING_KEYS = [first];
    assert.equal(await page(), "true ok ok ok", "nothing changes for visitors, even before the next checkpoint");
    const after = await download();
    assert.notEqual(after.proof.verificationMethod, before.proof.verificationMethod);
    assert.deepEqual([await good(before), await good(after)], [true, true]);

    await makeCheckpoints();
    await makeCheckpoints();
    const list = (await file("checkpoints")).checkpoints;
    assert.deepEqual(list.map((c: any) => [c.entries, c.timestamp !== null]), [[1, true], [1, true]], "the unchanged record is signed again, once");
    assert.equal((await call("GET", `/institutions/${uni.id}`)).json.recordValid, true);

    // Two checkpoints of the same entries fall on the edge of a page, and neither is lost.
    const extra = Array.from({ length: 61 }, (_, i) => ({ issuerId: uni.id, seq: 1000 + Math.floor(i / 3) * 2 + Math.min(i % 3, 1), headHash: "x", statement: "x", signature: "x", publicKey: `test${i}` }));
    await db.prisma.checkpoint.createMany({ data: extra });
    const sizes: number[] = [];
    for (let at: string | null = `/institutions/${uni.id}/checkpoints.json`; at; ) {
      const { json } = await call("GET", at);
      sizes.push(json.checkpoints.length);
      at = json.older && json.older.replace("http://web.test", "");
    }
    assert.deepEqual(sizes, [49, 14]);
    await db.prisma.checkpoint.deleteMany({ where: { issuerId: uni.id, headHash: "x" } });

    // The old key leaked: it stops counting, and the record does not depend on it.
    env.OLD_SIGNING_KEYS = [];
    assert.deepEqual([await good(before), await good(after)], [false, true]);
    assert.equal(await page(), "true ok ok ok");
    assert.equal(await page(oldDid), "true ok ok ok", "a key file saved before the change is asked for again");
    await db.prisma.checkpoint.deleteMany({ where: { issuerId: uni.id, publicKey: after.proof.verificationMethod.split("#")[1] } });
    assert.equal(await page(), "false", "a checkpoint by the dropped key alone is not enough");
  } finally {
    Object.assign(env, { SIGNING_KEY: first, OLD_SIGNING_KEYS: [] });
    await db.prisma.checkpoint.deleteMany({ where: { createdAt: { gte: replaced } } }); // every institution was signed again
  }
});

test("the directory lists approved institutions only, and says when a record was changed", async () => {
  const { makeCheckpoints } = await import("../src/services/checkpoints.js");
  const uni = await institution("listed");
  const applied = `applied-${run}.edu`;
  const { json: applicant } = await call("POST", "/auth/register-institution", { institutionName: `Applied ${run}`, domain: applied, email: `registrar@${applied}`, password: PASSWORD });
  const search = async (q: string) => (await call("GET", `/institutions?q=${encodeURIComponent(q)}`)).json;

  assert.deepEqual((await search(`LISTED ${run}`)).institutions.map((i: any) => [i.id, i.domain]), [[uni.id, uni.domain]]);
  assert.equal((await search(uni.domain)).institutions.length, 1);
  assert.deepEqual(await search(`Applied ${run}`), { institutions: [], more: false });
  assert.equal((await call("GET", `/institutions/${applicant.issuer.id}`)).status, 404, "an application is not public");
  for (const page of ["-1", "abc", "1e99", "2.5"]) assert.equal((await call("GET", `/institutions?page=${page}&q=a&q=b`)).status, 200);

  const page = async () => (await call("GET", `/institutions/${uni.id}`)).json;
  const empty = await page();
  assert.deepEqual([empty.recordValid, empty.summary], [true, null]);
  assert.equal(empty.publicKey, (await call("GET", `/institutions/${uni.id}/did.json`)).json.verificationMethod[0].publicKeyMultibase);
  assert.deepEqual(Object.keys(empty).sort(), ["approvedAt", "domain", "domainVerifiedAt", "id", "name", "publicKey", "recordValid", "summary"], "nothing about staff or graduates");

  const id = (await issue(uni.token, (await candidate("listed")).email)).json.credential.id;
  assert.equal((await call("GET", `/verify/${id}`)).json.credential.institutionId, uni.id);
  await makeCheckpoints();
  assert.equal((await page()).summary.entries, 1);
  await db.prisma.credentialEvent.updateMany({ where: { credentialId: id }, data: { contentHash: "0".repeat(64) } });
  assert.equal((await page()).recordValid, false);

  // An unproved address is neither shown nor searchable.
  await db.prisma.issuer.update({ where: { id: uni.id }, data: { domainVerifiedAt: null } });
  assert.equal((await page()).domain, null);
  assert.equal((await search(uni.domain)).institutions.length, 0);
  await db.prisma.issuer.update({ where: { id: uni.id }, data: { status: "rejected", reservedDomain: null } });
  assert.equal((await call("GET", `/institutions/${uni.id}`)).status, 404);
  assert.equal((await call("GET", `/verify/${id}`)).json.credential.institutionId, null);
});

test("the web server's lookups count against each visitor, and nobody else can pick an address", async () => {
  const from = async (visitor: string, key: string) =>
    (await fetch(`${base}/verify/nothing`, { headers: { "x-forwarded-for": "10.9.9.9", "x-visitor-ip": visitor, "x-web-key": key } })).headers.get("ratelimit-remaining");
  const key = "w".repeat(40);
  assert.deepEqual([await from("10.9.0.1", key), await from("10.9.0.1", key), await from("10.9.0.2", key)], ["29", "28", "29"]);
  assert.deepEqual([await from("10.9.0.3", "wrong"), await from("10.9.0.4", "wrong"), await from("not-an-address", key)], ["29", "28", "27"]);
});

/** Opens an encrypted push message the way a browser does (RFC 8291), to prove a real one could. */
function openPush(body: Buffer, device: crypto.ECDH, auth: Buffer) {
  const hkdf = (key: Buffer, salt: Buffer, info: Buffer | string, size: number) => Buffer.from(crypto.hkdfSync("sha256", key, salt, info, size));
  const salt = body.subarray(0, 16);
  const sender = body.subarray(21, 21 + body[20]);
  const data = body.subarray(21 + body[20]);
  const secret = hkdf(device.computeSecret(sender), auth, Buffer.concat([Buffer.from("WebPush: info\0"), device.getPublicKey(), sender]), 32);
  const open = crypto.createDecipheriv("aes-128-gcm", hkdf(secret, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(secret, salt, "Content-Encoding: nonce\0", 12));
  open.setAuthTag(data.subarray(-16));
  const text = Buffer.concat([open.update(data.subarray(0, -16)), open.final()]);
  return JSON.parse(text.subarray(0, text.lastIndexOf(2)).toString());
}

test("a graduate hears about every decision by email and on their device", async () => {
  const uni = await institution("news");
  const c = await candidate("news");
  const save = (endpoint: string, token = c.token) => call("PUT", "/candidate/push", { endpoint, keys: { p256dh: device.getPublicKey("base64url"), auth: auth.toString("base64url") } }, { token });
  const until = async <T>(look: () => T | undefined | Promise<T | undefined>): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const found = await look();
      if (found) return found;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("nothing arrived");
  };
  const email = () => until(() => {
    const at = outbox.findIndex((m) => m.to === c.email);
    return at < 0 ? undefined : outbox.splice(at, 1)[0];
  });
  const device = crypto.createECDH("prime256v1");
  device.generateKeys();
  const auth = crypto.randomBytes(16);

  assert.equal((await call("GET", "/candidate/push", undefined, { token: c.token })).json.publicKey, vapid.publicKey);
  for (const bad of ["https://localhost/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8443/x", "https://169.254.169.254/x", "nope"]) {
    assert.equal((await save(bad)).status, 400, bad);
  }
  assert.equal((await save("https://fcm.googleapis.com/fcm/send/x", uni.token)).status, 403);

  // A push service of our own. The API refuses such an address, so it goes straight into the database.
  const at = (file: string) => path.join(uploads, file);
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-keyout", at("k.pem"), "-out", at("c.pem")], { stdio: "ignore" });
  const received: Buffer[] = [];
  let answer = 201;
  const service = https.createServer({ key: fs.readFileSync(at("k.pem")), cert: fs.readFileSync(at("c.pem")) }, async (req, res) => {
    received.push(Buffer.concat(await req.toArray()));
    res.writeHead(answer).end();
  }).listen(0);
  await new Promise((r) => service.once("listening", r));
  const endpoint = `https://localhost:${(service.address() as AddressInfo).port}/device`;
  const user = await db.prisma.user.findUniqueOrThrow({ where: { email: c.email } });
  await db.prisma.pushDevice.create({ data: { endpoint, userId: user.id, p256dh: device.getPublicKey("base64url"), auth: auth.toString("base64url") } });
  const pushed = async () => openPush(await until(() => received.shift()), device, auth);
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // our own certificate, only for this test

  try {
    const ask = async () => {
      const { document } = await uploadAndCheck(c.token, uni.name);
      await call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token });
      const { verificationRequests } = (await call("GET", "/issuer/verification-requests", undefined, { token: uni.token })).json;
      return verificationRequests.find((r: { status: string }) => r.status === "pending");
    };
    const first = await ask();
    await call("POST", `/issuer/verification-requests/${first.id}/reject`, { rejectionReason: "Not in our records" }, { token: uni.token });
    assert.match((await email()).text, /did not confirm "BSc"[^]*Not in our records[^]*web\.test\/dashboard/);
    const refused = await pushed();
    assert.equal(refused.url, "/dashboard");
    assert.doesNotMatch(JSON.stringify(refused), /BSc|not confirm|records/, "a lock screen does not announce a refusal");

    const second = await ask();
    await call("POST", `/issuer/verification-requests/${second.id}/approve`, { holderName: "Asha Rao" }, { token: uni.token });
    assert.match((await email()).subject, /confirmed your request/);
    assert.deepEqual(await pushed(), { title: `${uni.name} confirmed your request`, body: "BSc", url: `/verify/${second.credential.id}`, tag: second.credential.id });

    await call("POST", `/issuer/credentials/${second.credential.id}/revoke`, { reason: "private note" }, { token: uni.token });
    const withdrawn = await email();
    assert.match(withdrawn.text, /withdrew "BSc"/);
    assert.doesNotMatch(withdrawn.text, /private note/);
    await pushed();

    answer = 410; // the browser unsubscribed
    await issue(uni.token, c.email, "MSc");
    assert.match((await email()).subject, /issued you a credential/);
    await until(async () => (await db.prisma.pushDevice.count({ where: { userId: user.id } })) === 0 || undefined);
  } finally {
    delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    service.closeAllConnections();
    service.close();
  }

  for (let i = 0; i < 12; i++) assert.equal((await save(`https://fcm.googleapis.com/fcm/send/${run}-${i}`)).status, 200);
  assert.equal(await db.prisma.pushDevice.count({ where: { userId: user.id } }), 10, "only the newest ten are kept");
  await call("POST", "/auth/forgot-password", { email: c.email });
  await call("POST", "/auth/reset-password", { token: await linkToken(c.email), password: "Brand-New-Pass-2" });
  assert.equal(await db.prisma.pushDevice.count({ where: { userId: user.id } }), 0, "a password reset cuts off other devices");
});

test("staff are emailed about waiting requests, but at most once a day", async () => {
  const { remindStaff } = await import("../src/services/reminders.js");
  const uni = await institution("remind");
  const c = await candidate("remind");
  const ask = async () => {
    const { document } = await uploadAndCheck(c.token, uni.name);
    assert.equal((await call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token })).status, 200);
    await new Promise((r) => setTimeout(r, 100)); // the email follows the answer
  };
  const mails = () => {
    const mine = outbox.filter((m) => m.to === uni.email);
    for (const m of mine) outbox.splice(outbox.indexOf(m), 1);
    return mine;
  };
  const lastSent = (days: number) => db.prisma.issuer.update({ where: { id: uni.id }, data: { remindedAt: new Date(Date.now() - days * 24 * 60 * 60 * 1000) } });

  mails(); // from signing up
  await remindStaff(uni.id);
  assert.equal(mails().length, 0, "nothing is waiting");
  await ask();
  const [first, ...more] = mails();
  assert.equal(more.length, 0);
  assert.equal(first.subject, "A graduate is waiting for your answer");
  assert.doesNotMatch(first.text, /BSc/, "titles are the graduate's own words");
  await ask();
  await remindStaff(uni.id);
  assert.equal(mails().length, 0, "one a day");

  await lastSent(1.1);
  await Promise.all([remindStaff(uni.id), remindStaff(uni.id), remindStaff(uni.id)]);
  assert.deepEqual(mails().map((m) => m.subject), ["2 requests are waiting for your answer"]);

  const old = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
  await db.prisma.verificationRequest.updateMany({ where: { issuerId: uni.id }, data: { requestedAt: old } });
  await lastSent(2);
  await remindStaff(uni.id);
  assert.equal(mails().length, 0, "nothing new since the last email");
  await lastSent(7.1);
  await remindStaff(uni.id);
  assert.equal(mails().length, 1, "still waiting a week later");
});

test("a document is analysed once, and nobody can request review before that", async () => {
  const uni = await institution("queue");
  const c = await candidate("queued");
  const { document } = await uploadAndCheck(c.token, uni.name);
  const signals = () => db.prisma.documentAnalysis.count({ where: { documentId: document.id } });
  const before = await signals();
  assert.ok(before > 0);

  await db.prisma.document.update({ where: { id: document.id }, data: { analysisStatus: "processing", analysisStartedAt: new Date() } });
  assert.equal((await call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token })).status, 409);
  await queue.recoverAnalysisQueue(); // the lease is fresh, so another worker's job is left alone
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await db.prisma.document.findUniqueOrThrow({ where: { id: document.id } })).analysisStatus, "processing");

  // The worker died: its lease has run out, so the job is taken over.
  await db.prisma.documentAnalysis.deleteMany({ where: { documentId: document.id } });
  await db.prisma.document.update({ where: { id: document.id }, data: { analysisStartedAt: new Date(Date.now() - 10 * 60 * 1000) } });
  await queue.recoverAnalysisQueue();
  assert.equal((await checked(c.token, document.id)).document.analysisStatus, "done");
  assert.equal(await signals(), before);
});

test("a burst of uploads is analysed completely, each document once", async () => {
  const uni = await institution("burst");
  const c = await candidate("busy");
  const results = await Promise.all(Array.from({ length: 8 }, () => uploadAndCheck(c.token, uni.name)));
  for (const { document, analyses } of results) {
    assert.deepEqual([document.analysisStatus, document.analysisAttempts], ["done", 1]);
    assert.equal(new Set(analyses.map((a: any) => a.signalType)).size, analyses.length);
  }
});

test("an analysis that keeps failing stops after three tries and does not block review", async () => {
  const uni = await institution("fail");
  const c = await candidate("unlucky");
  const { document } = await uploadAndCheck(c.token, uni.name);
  await (await import("../src/services/file-storage.js")).deleteObject(document.storageKey);
  await db.prisma.document.update({ where: { id: document.id }, data: { analysisStatus: "queued", analysisAttempts: 0 } });
  queue.wakeAnalysisQueue();
  const result = (await checked(c.token, document.id)).document;
  assert.deepEqual([result.analysisStatus, result.analysisAttempts], ["failed", 3]);
  assert.equal((await call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token })).status, 200);
});

test("an institution cannot be approved until its domain is proved", async () => {
  const domain = `proof-${run}.edu`;
  const reg = await call("POST", "/auth/register-institution", { institutionName: "Proof", domain, email: `it@${domain}`, password: PASSWORD });
  await call("POST", "/auth/verify-email", { token: await linkToken(`it@${domain}`) });
  const token = await staffLogin(`it@${domain}`);
  const check = async () => (await call("POST", "/issuer/domain/verify", undefined, { token })).status;
  const approve = async () => call("POST", `/admin/institutions/${reg.json.issuer.id}/approve`, undefined, { token: await admin() });
  const { record } = (await call("GET", "/issuer/domain", undefined, { token })).json;
  assert.equal(record.name, `_provenance.${domain}`);

  assert.equal(await check(), 409, "no record");
  txt.set(record.name, "provenance-verify=someone-elses-token");
  assert.equal(await check(), 409, "wrong value");
  txt.set(record.name, "SERVFAIL");
  assert.equal(await check(), 503, "a DNS fault is not reported as a missing record");
  const refused = await approve();
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /proved control/);

  txt.set(record.name, record.value);
  assert.equal(await check(), 200);
  assert.equal(await check(), 200, "checking again is harmless");
  assert.equal(await db.prisma.auditLog.count({ where: { action: "verify_domain", targetId: reg.json.issuer.id } }), 1);
  assert.equal((await call("GET", "/issuer/credentials", undefined, { token })).status, 403, "the proof alone gives no access");
  assert.equal((await approve()).status, 200);

  const c = await candidate("nodomain");
  assert.equal((await call("GET", "/issuer/domain", undefined, { token: c.token })).status, 403);
});

test("staff and admins get nothing with only a password", async () => {
  const uni = await institution("mfa");
  const { token, json } = await login(uni.email);
  assert.equal(json.user.needsPasskey, "verify");
  const blocked = await call("GET", "/issuer/credentials", undefined, { token });
  assert.deepEqual([blocked.status, blocked.json.code], [403, "passkey_required"]);
  assert.equal((await call("GET", "/auth/passkeys", undefined, { token })).status, 403);
  assert.equal((await register(uni.email, token)).status, 403, "the password alone cannot add another passkey");

  const good = await assertion(uni.email, token);
  const used = await call("POST", "/auth/passkeys/authenticate", good, { token });
  assert.equal(used.status, 200);
  assert.equal(used.json.user.needsPasskey, null);
  assert.equal((await call("GET", "/issuer/credentials", undefined, { token: used.json.accessToken })).status, 200);
  // The cookie carries the finished sign-in, so a page reload keeps it.
  assert.equal((await call("POST", "/auth/refresh", undefined, { cookie: used.cookie, origin: "http://web.test" })).json.user.needsPasskey, null);

  const second = (await login(uni.email)).token;
  assert.equal((await call("POST", "/auth/passkeys/authenticate", good, { token: second })).status, 400, "an old answer cannot be replayed");
  const phished = await assertion(uni.email, second, { origin: "http://web.test.evil.example" });
  assert.equal((await call("POST", "/auth/passkeys/authenticate", phished, { token: second })).status, 401, "another site's answer is refused");
  const other = await institution("mfa2");
  const theirs = (await login(other.email)).token;
  passkeys.set("swap", passkeys.get(uni.email)!);
  assert.equal((await call("POST", "/auth/passkeys/authenticate", await assertion("swap", theirs), { token: theirs })).status, 401, "someone else's passkey is refused");
});

test("a passkey needs a confirmed email and a real user check", async () => {
  const email = `it@unconfirmed-${run}.edu`;
  await call("POST", "/auth/register-institution", { institutionName: "U", domain: `unconfirmed-${run}.edu`, email, password: PASSWORD });
  const { token } = await login(email);
  assert.equal((await register(email, token)).status, 403);
  await call("POST", "/auth/verify-email", { token: await linkToken(email) });
  assert.equal((await register(email, token, { flags: 0x41 })).status, 400, "a touch without PIN or biometrics is not enough");
  assert.equal((await register(email, token, { origin: "http://evil.example" })).status, 400);
  assert.equal((await register(email, token)).status, 201);

  const c = await candidate("nopasskey");
  assert.equal((await register(c.email, c.token)).status, 403);
});

test("recovery codes work once, and the last passkey cannot be removed", async () => {
  const email = mail("recover");
  await db.prisma.user.create({ data: { email, role: "platform_admin", passwordHash: await db.hashPassword(PASSWORD), emailVerifiedAt: new Date() } });
  const first = await register(email, (await login(email)).token);
  const [code] = first.json.recoveryCodes;
  assert.equal(first.json.recoveryCodes.length, 8);

  const recover = async (value: string) => call("POST", "/auth/passkeys/recover", { code: value }, { token: (await login(email)).token });
  assert.equal((await recover("00000-00000-00000-00000")).status, 401);
  const ok = await recover(code);
  assert.equal(ok.status, 200);
  assert.equal((await recover(code)).status, 401);

  const token = ok.json.accessToken;
  const list = (await call("GET", "/auth/passkeys", undefined, { token })).json;
  assert.equal(list.recoveryCodesLeft, 7);
  assert.equal((await call("DELETE", `/auth/passkeys/${list.passkeys[0].id}`, undefined, { token })).status, 409);
  const added = await register(email, token);
  assert.equal(added.json.recoveryCodes, undefined, "adding a second passkey keeps the codes");
  assert.equal((await call("DELETE", `/auth/passkeys/${list.passkeys[0].id}`, undefined, { token: added.json.accessToken })).status, 200);
});

test("owners invite and remove colleagues, staff cannot", async () => {
  const uni = await institution("team");
  const email = `clerk@dept.${uni.domain}`;
  const invite = (to: string, token = uni.token, role = "staff") => call("POST", "/issuer/team/invites", { email: to, role }, { token });
  assert.equal((await invite("clerk@elsewhere.example")).status, 400);
  assert.equal((await invite(`clerk@not${uni.domain}`)).status, 400);
  assert.equal((await invite(uni.email)).status, 409);
  assert.equal((await invite(email)).status, 201);
  const oldLink = await linkToken(email);
  assert.equal((await invite(email)).status, 201);
  const link = await linkToken(email);
  const accept = (token: string) => call("POST", "/auth/accept-invite", { token, password: PASSWORD });
  assert.equal((await accept(oldLink)).status, 400, "a new invitation replaces the old one");
  assert.equal((await accept(link)).status, 200);
  assert.equal((await accept(link)).status, 400);

  const clerk = await staffLogin(email);
  assert.equal((await call("GET", "/issuer/credentials", undefined, { token: clerk })).status, 200);
  assert.equal((await invite(`x@${uni.domain}`, clerk)).status, 403);
  const { members } = (await call("GET", "/issuer/team", undefined, { token: clerk })).json;
  const owner = members.find((m: any) => m.role === "owner");
  const clerkRow = members.find((m: any) => m.email === email);
  assert.equal((await call("DELETE", `/issuer/team/members/${owner.id}`, undefined, { token: clerk })).status, 403);
  assert.equal((await call("DELETE", `/issuer/team/members/${owner.id}`, undefined, { token: uni.token })).status, 409, "an owner always remains");
  const rival = await institution("rival");
  assert.equal((await call("DELETE", `/issuer/team/members/${clerkRow.id}`, undefined, { token: rival.token })).status, 404);

  assert.equal((await call("DELETE", `/issuer/team/members/${clerkRow.id}`, undefined, { token: uni.token })).status, 200);
  assert.equal((await call("GET", "/issuer/credentials", undefined, { token: clerk })).status, 403, "access ends at once");

  // Inviting them back is the way out when someone loses every passkey.
  assert.equal((await invite(email)).status, 201);
  assert.equal((await accept(await linkToken(email))).status, 200);
  assert.equal((await login(email)).json.user.needsPasskey, "setup");
});

test("an unproved application does not block the real institution", async () => {
  const domain = `wanted-${run}.edu`;
  const apply = async (who: string) => {
    const email = `${who}@${domain}`;
    const reg = await call("POST", "/auth/register-institution", { institutionName: who, domain, email, password: PASSWORD });
    if (reg.status !== 201) return { status: reg.status, token: "" };
    await call("POST", "/auth/verify-email", { token: await linkToken(email) });
    return { status: 201, token: await staffLogin(email), id: reg.json.issuer.id };
  };
  const squatter = await apply("student");
  const real = await apply("registrar");
  assert.equal(real.status, 201);
  const prove = async (token: string) => {
    const { record } = (await call("GET", "/issuer/domain", undefined, { token })).json;
    txt.set(record.name, record.value);
    return (await call("POST", "/issuer/domain/verify", undefined, { token })).status;
  };
  assert.equal(await prove(real.token), 200);
  assert.equal(await prove(squatter.token), 409, "one proved institution per domain");
  assert.equal((await apply("late")).status, 409);

  await call("POST", `/admin/institutions/${real.id}/reject`, undefined, { token: await admin() });
  assert.equal(await prove(real.token), 409, "a rejected application cannot take the domain back");
  assert.equal((await apply("again")).status, 201, "rejecting frees the domain");
});

test("a PDF is shown as page images, only to its institution", async () => {
  const uni = await institution("pages");
  const c = await candidate("pdf");
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 12; i++) pdf.addPage([300, 400]).drawText(`Page ${i + 1}`);
  const { document } = await uploadAndCheck(c.token, uni.name, Buffer.from(await pdf.save()));
  assert.deepEqual([document.analysisStatus, document.pageCount, document.previewKeys.length], ["done", 12, 10]);

  await call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token });
  const [request] = (await call("GET", "/issuer/verification-requests", undefined, { token: uni.token })).json.verificationRequests;
  const page = (n: number | string, token = uni.token) =>
    fetch(`${base}/issuer/verification-requests/${request.id}/pages/${n}`, { headers: { authorization: `Bearer ${token}` } });
  const first = await page(1);
  assert.deepEqual([first.status, first.headers.get("content-type")], [200, "image/jpeg"]);
  assert.equal(Buffer.from(await first.arrayBuffer()).subarray(0, 2).toString("hex"), "ffd8");
  for (const n of [0, 11, "x"]) assert.equal((await page(n)).status, 404);
  assert.equal((await page(1, (await institution("pages2")).token)).status, 404);
});

test("files are deleted a set time after the decision, and the rest stays", async () => {
  const { deleteOldFiles } = await import("../src/services/retention.js");
  const { getObject } = await import("../src/services/file-storage.js");
  const uni = await institution("retain");
  const c = await candidate("retained");
  const { document } = await uploadAndCheck(c.token, uni.name);
  const ask = () => call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token });
  const kept = async () => (await getObject(document.storageKey)) !== null;
  await ask();
  await deleteOldFiles(0);
  assert.ok(await kept(), "a file waiting for a decision is never deleted");

  const [request] = (await call("GET", "/issuer/verification-requests", undefined, { token: uni.token })).json.verificationRequests;
  await call("POST", `/issuer/verification-requests/${request.id}/reject`, { rejectionReason: "No" }, { token: uni.token });
  await deleteOldFiles(1);
  assert.ok(await kept(), "too early");
  await db.prisma.verificationRequest.update({ where: { id: request.id }, data: { resolvedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) } });
  assert.ok((await deleteOldFiles(1)) >= 1);
  assert.equal(await kept(), false);
  assert.equal((await call("GET", `/issuer/verification-requests/${request.id}/document`, undefined, { token: uni.token })).status, 410);
  assert.equal((await ask()).status, 409, "there is nothing left to review");
  assert.equal((await call("GET", "/candidate/credentials", undefined, { token: c.token })).json.credentials.length, 1);
});

test("the database protects the hash chain and refuses unknown values", async () => {
  const uni = await institution("strict");
  await call("POST", "/issuer/credentials", { candidateEmail: mail("chained"), holderName: "Asha Rao", credentialType: "Degree", credentialTitle: "BSc" }, { token: uni.token });
  const event = await db.prisma.credentialEvent.findFirstOrThrow({ where: { issuerId: uni.id } });
  await assert.rejects(db.prisma.credential.delete({ where: { id: event.credentialId } }));
  await assert.rejects(db.prisma.user.delete({ where: { id: event.createdBy } }));
  await assert.rejects(db.prisma.issuer.delete({ where: { id: uni.id } }));
  await assert.rejects(db.prisma.$executeRaw`UPDATE "Issuer" SET "status" = 'aproved' WHERE "id" = ${uni.id}`);
  assert.equal((await call("GET", "/admin/institutions?status=aproved", undefined, { token: await admin() })).status, 400);
});

test("a key checks degrees and nothing else, until it is removed", async () => {
  const uni = await institution("keys");
  const other = await institution("keysother");
  const boss = await candidate("boss");
  const grad = await candidate("keygrad");
  const good = (await issue(uni.token, grad.email, "BSc in Physics")).json.credential.id;
  const gone = (await issue(uni.token, grad.email, "BSc in Chemistry")).json.credential.id;
  const changed = (await issue(other.token, grad.email, "BSc in History")).json.credential.id;
  const lapsed = (await issue(uni.token, grad.email, "BSc in Law")).json.credential.id;
  await call("POST", `/issuer/credentials/${gone}/revoke`, { reason: "private note" }, { token: uni.token });
  await db.prisma.credential.update({ where: { id: changed }, data: { credentialTitle: "PhD in History" } });
  const uploaded = (await upload(grad.token, uni.name)).json.credential.id;

  const unproved = await candidate("bossnew", { verified: false });
  assert.equal((await call("POST", "/keys", { name: "x" }, { token: unproved.token })).status, 403);
  assert.equal((await call("POST", "/keys", { name: "x" }, { token: uni.token })).status, 403);
  const made = await call("POST", "/keys", { name: "Hiring system" }, { token: boss.token });
  assert.equal(made.status, 201);
  const { secret, key } = made.json;
  assert.match(secret, /^prov_[\w-]{43}$/);
  assert.equal(JSON.stringify(await db.prisma.apiKey.findUnique({ where: { id: key.id } })).includes(secret), false, "the key is not stored");
  assert.equal(JSON.stringify((await call("GET", "/keys", undefined, { token: boss.token })).json).includes(secret), false);

  const check = (degrees: unknown, token = secret) => call("POST", "/v1/checks", { degrees }, { token });
  const link = `https://anywhere.test/verify/${good}?from=mail`;
  const { status, json } = await check([link, gone, changed, uploaded, crypto.randomUUID(), "hello"]);
  assert.equal(status, 200);
  assert.deepEqual(json.results.map((r: any) => [r.answer, r.confirmed]), [
    ["confirmed", true], ["withdrawn", false], ["record_altered", false], ["unconfirmed", false], ["not_found", false], ["not_found", false],
  ]);
  assert.deepEqual(json.results[0], {
    asked: link, confirmed: true, answer: "confirmed", title: "BSc in Physics", kind: "Degree", year: new Date().getUTCFullYear(), name: null,
    institution: { name: uni.name, domain: uni.domain }, checkPage: `http://web.test/verify/${good}`,
  });
  assert.equal(JSON.stringify(json).includes("private note"), false);

  await call("PUT", "/candidate/profile", { name: "keygrad", publicUsername: grad.username, showName: true }, { token: grad.token });
  assert.equal((await check([good])).json.results[0].name, "Asha Rao", "only once the graduate shows it");
  await db.prisma.issuer.update({ where: { id: uni.id }, data: { status: "rejected" } });
  assert.equal((await check([lapsed])).json.results[0].answer, "not_vouched_for");
  await db.prisma.issuer.update({ where: { id: uni.id }, data: { status: "approved" } });

  for (const bad of [[], Array(26).fill(good), [5], good]) assert.equal((await check(bad)).status, 400);
  assert.equal((await call("GET", "/candidate/credentials", undefined, { token: secret })).status, 401, "a key is not a sign-in");
  assert.equal((await check([good], boss.token)).status, 401, "a sign-in is not a key");
  assert.equal((await call("POST", "/auth/refresh", undefined, { cookie: boss.cookie })).json.user.hasKeys, true);

  assert.equal((await call("DELETE", `/keys/${key.id}`, undefined, { token: grad.token })).status, 404, "nobody else can remove it");
  assert.equal((await check([good])).status, 200);
  assert.equal((await call("DELETE", `/keys/${key.id}`, undefined, { token: boss.token })).status, 200);
  assert.equal((await check([good])).status, 401);

  const made12 = await Promise.all(Array.from({ length: 12 }, () => call("POST", "/keys", { name: "many" }, { token: boss.token })));
  assert.equal(made12.filter((r) => r.status === 201).length, 10);
});

test("an account can send 60 key requests a minute, whichever key it uses", async () => {
  const boss = await candidate("keybusy");
  const keys = await Promise.all([1, 2].map(async () => (await call("POST", "/keys", { name: "k" }, { token: boss.token })).json.secret));
  const statuses = [];
  for (let i = 0; i < 61; i++) statuses.push((await call("POST", "/v1/checks", { degrees: ["x"] }, { token: keys[i % 2] })).status);
  assert.deepEqual([statuses.filter((s) => s === 200).length, statuses[60]], [60, 429]);
});

test("a company's software hears about a withdrawal, signed, and again if it was down", async () => {
  const got: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];
  let answer = 200;
  const theirs = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    got.push({ headers: req.headers, body });
    res.writeHead(answer, { location: "http://localhost:1/" }).end();
  });
  await new Promise<void>((r) => theirs.listen(0, r));
  const address = `http://localhost:${(theirs.address() as AddressInfo).port}/hook`;
  const { sendAlerts } = await import("../src/services/alerts.js");
  try {
    const uni = await institution("alerts");
    const grad = await candidate("alertgrad");
    const boss = await candidate("alertboss");
    const quiet = await candidate("alertquiet"); // checks the same degrees, wants no alerts
    const degree = async (title: string) => (await issue(uni.token, grad.email, title)).json.credential.id as string;
    const [before1, first, second, unchecked] = [await degree("BSc A"), await degree("BSc B"), await degree("BSc C"), await degree("BSc D")];
    const keyOf = async (who: { token: string }) => (await call("POST", "/keys", { name: "k" }, { token: who.token })).json.secret;
    const [key, quietKey] = [await keyOf(boss), await keyOf(quiet)];
    const check = (k: string, ...degrees: string[]) => call("POST", "/v1/checks", { degrees }, { token: k });
    const withdraw = async (id: string) => assert.equal((await call("POST", `/issuer/credentials/${id}/revoke`, { reason: "private note" }, { token: uni.token })).status, 200);
    const mine = async () => (await call("GET", "/alerts", undefined, { token: boss.token })).json;

    assert.equal((await call("PUT", "/alerts", { url: address }, { token: (await candidate("alertnew", { verified: false })).token })).status, 403);
    await check(key, before1); // before alerts were on, so nothing is kept
    const { secret } = (await call("PUT", "/alerts", { url: address }, { token: boss.token })).json;
    await check(key, first, `https://x.test/verify/${second}`, "nonsense");
    await check(key, first);
    await check(quietKey, first);
    assert.equal(await db.prisma.watch.count({ where: { credentialId: { in: [before1, first, second, unchecked] } } }), 2);
    assert.equal((await mine()).watching, 2);
    assert.equal(JSON.stringify(await mine()).includes(secret), false, "the secret is shown once");

    for (const id of [before1, unchecked, first]) await withdraw(id);
    await sendAlerts();
    assert.equal(got.length, 1);
    const { headers, body } = got[0];
    assert.deepEqual(JSON.parse(body).data, { answer: "withdrawn", checkPage: `http://web.test/verify/${first}` });
    const signature = crypto.createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`).digest("base64");
    assert.equal(headers["webhook-signature"], `v1,${signature}`);

    answer = 302; // a redirect is a failure, never followed
    await withdraw(second);
    await sendAlerts();
    assert.equal(got.length, 2);
    let [alert] = (await mine()).recent;
    assert.deepEqual([alert.deliveredAt, alert.problem, alert.title], [null, "Your server answered 302", "BSc C"]);
    await sendAlerts();
    assert.equal(got.length, 2, "it waits before trying again");
    const soon = () => db.prisma.alert.updateMany({ where: { id: alert.id, nextTryAt: { not: null } }, data: { nextTryAt: new Date() } });
    for (let i = 0; i < 6; i++) { await soon(); await sendAlerts(); }
    assert.equal(got.length, 8);
    assert.equal(new Set(got.slice(1).map((g) => g.headers["webhook-id"])).size, 1, "every try has the same id");
    [alert] = (await mine()).recent;
    assert.deepEqual([alert.deliveredAt, alert.nextTryAt], [null, null]);
    assert.equal(outbox.filter((m) => m.to === boss.email && /missed a withdrawal/.test(m.subject)).length, 1);

    answer = 204;
    assert.deepEqual((await call("POST", "/alerts/test", undefined, { token: boss.token })).json, { problem: null });
    const changed = (await call("PUT", "/alerts", { url: address }, { token: boss.token })).json.secret;
    assert.notEqual(changed, secret);
    assert.equal((await call("DELETE", "/alerts", undefined, { token: boss.token })).status, 200);
    assert.deepEqual(await mine(), { url: null, watching: 0, recent: [] });
    assert.equal((await call("POST", "/alerts/test", undefined, { token: boss.token })).status, 404);
  } finally {
    theirs.close();
  }
});

test("a withdrawal during a check is either in the answer or in an alert", async () => {
  const { watch, queueAlerts } = await import("../src/services/alerts.js");
  const uni = await institution("alertrace");
  const grad = await candidate("racegrad");
  const { id: userId } = await db.prisma.user.findUniqueOrThrow({ where: { email: (await candidate("raceboss")).email } });
  await db.prisma.alertAddress.create({ data: { userId, url: "http://localhost:1/", secret: "whsec_AAAA" } });
  const id = (await issue(uni.token, grad.email, "BSc Race")).json.credential.id;
  let watched: Promise<void>;
  await db.prisma.$transaction(async (tx) => {
    await tx.credential.update({ where: { id }, data: { status: "revoked" } });
    watched = watch(userId, [id]); // starts now, must wait for this withdrawal
    await new Promise((r) => setTimeout(r, 300));
    await queueAlerts(tx, id);
  });
  await watched!;
  assert.equal(await db.prisma.watch.count({ where: { credentialId: id } }), 0, "it waited, so the answer that follows says withdrawn");
});

test("alerts can't be pointed at a private network", async () => {
  const { addressProblem, isPublic, post } = await import("../src/lib/outside.js");
  for (const url of [
    "http://example.com/", "ftp://example.com/", "nonsense", "https://user:pw@example.com/", "https://example.com:8443/", "https://localhost/", "https://127.0.0.1/", "https://2130706433/",
    "https://0x7f.1/", "https://10.1.2.3/", "https://169.254.169.254/latest", "https://[::1]/", "https://[::ffff:10.0.0.1]/", "https://[fd00::1]/", "https://[2002:7f00:1::]/", "https://db.internal/", "https://intranet/", "http://localhost.example.com/",
  ]) assert.notEqual(addressProblem(url), null, url);
  for (const url of ["https://example.com/hook?a=1", "https://8.8.8.8/", "https://[2606:4700::1111]/"]) assert.equal(addressProblem(url), null, url);
  for (const ip of ["100.64.0.1", "172.31.255.255", "192.168.1.1", "0.0.0.0", "224.0.0.1", "::", "fe80::1", "64:ff9b::a00:1", "2001:db8::1"]) assert.equal(isPublic(ip), false, ip);

  // A public-looking name that leads inside is caught while connecting.
  const dnsModule = await import("node:dns");
  const real = dnsModule.default.lookup;
  (dnsModule.default as any).lookup = (_h: string, _o: unknown, done: Function) => done(null, [{ address: "93.184.215.14", family: 4 }, { address: "127.0.0.1", family: 4 }]);
  try {
    assert.equal(await post("https://rebind.example.com/", "{}", {}), "The address leads to a private network");
  } finally {
    dnsModule.default.lookup = real;
  }
});

test("a graduate can take their data, erase their name and leave, and the record still holds", async () => {
  const uni = await institution("privacy");
  const c = await candidate("leaver");
  const other = await candidate("stayer");
  const kept = (await issue(uni.token, c.email, "BSc Kept")).json.credential.id;
  await issue(uni.token, other.email, "BSc Other");
  const { document } = await uploadAndCheck(c.token, uni.name);
  const boss = await db.prisma.user.findUniqueOrThrow({ where: { email: (await candidate("privacyboss")).email } });
  await db.prisma.alertAddress.create({ data: { userId: boss.id, url: "https://secret-employer.example/", secret: "whsec_AAAA" } });
  await db.prisma.watch.create({ data: { userId: boss.id, credentialId: kept, checkedAt: new Date() } });
  const ask = (method: string, path: string, body?: unknown, token = c.token) => call(method, `/candidate/privacy${path}`, body, { token });

  const settings = (await ask("GET", "")).json;
  assert.deepEqual([settings.decisionEmails, settings.names, settings.recorded, settings.companies, settings.files.length], [true, 1, 1, 1, 1]);
  const data = JSON.stringify((await ask("GET", "/data")).json);
  for (const mine of [c.email, "BSc Kept", "Asha Rao", document.id]) assert.ok(data.includes(mine), mine);
  for (const secret of ["passwordHash", "secret-employer", other.email, "holderSalt", boss.id]) assert.equal(data.includes(secret), false, secret);
  assert.equal((await ask("GET", `/files/${document.id}`)).status, 200);
  assert.equal((await ask("GET", `/files/${document.id}`, undefined, other.token)).status, 404);

  await ask("PUT", "", { decisionEmails: false });
  const before = outbox.length;
  await call("POST", `/issuer/credentials/${(await issue(uni.token, c.email, "BSc Quiet")).json.credential.id}/revoke`, {}, { token: uni.token });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(outbox.slice(before).filter((m) => m.to === c.email && /changed one/.test(m.subject)).length, 0);

  assert.equal((await ask("POST", "/erase-names")).json.erased, 2);
  const row = await db.prisma.credential.findUniqueOrThrow({ where: { id: kept } });
  assert.deepEqual([row.holderName, row.holderSalt], [null, null]);
  assert.equal((await call("GET", `/verify/${kept}`)).json.integrity.chainValid, true);

  const { storageKey } = await db.prisma.document.findUniqueOrThrow({ where: { id: document.id } });
  assert.equal(fs.existsSync(path.join(uploads, storageKey)), true);
  assert.equal((await ask("POST", "/delete-account", { password: "wrong" })).status, 403);
  assert.equal((await ask("POST", "/delete-account", { password: PASSWORD })).status, 200);
  assert.equal(fs.existsSync(path.join(uploads, storageKey)), false);
  assert.equal(await db.prisma.user.count({ where: { email: c.email } }), 0);
  assert.equal((await login(c.email)).status, 401);
  assert.equal((await call("POST", "/auth/refresh", undefined, { cookie: c.cookie })).status, 401);
  assert.equal((await call("GET", `/u/${c.username}`)).status, 404);
  assert.notEqual((await call("PUT", "/candidate/profile", { name: "x", publicUsername: `ghost-${run}` }, { token: c.token })).status, 200, "the old access token can't bring anything back");
  const page = (await call("GET", `/verify/${kept}`)).json;
  assert.deepEqual([page.verification.status, page.integrity.chainValid, page.credential.name], ["verified", true, null]);
  assert.equal((await call("GET", "/issuer/chain/verify", undefined, { token: uni.token })).json.chainValid, true);
  assert.equal((await call("POST", "/auth/register", { email: "(deleted account)", password: PASSWORD })).status, 400);
  assert.equal((await call("POST", "/auth/register", { email: c.email, password: PASSWORD })).status, 201, "they can come back as someone new");
  assert.equal((await login(other.email)).status, 200);
});

test("the overview counts only the caller's own institution, and finds the typical wait", async () => {
  const uni = await institution("overview");
  const other = await institution("overviewother");
  const c = await candidate("overviewed");
  const see = async (token: string) => (await call("GET", "/issuer/overview", undefined, { token })).json;
  const empty = await see(uni.token);
  assert.deepEqual([empty.waiting, empty.answers, empty.months.length], [{ count: 0, oldest: null }, { count: 0, medianSeconds: null }, 12]);

  const id = (await issue(uni.token, c.email, "BSc One")).json.credential.id;
  const old = (await issue(uni.token, c.email, "BSc Old")).json.credential.id;
  await issue(other.token, c.email, "BSc Elsewhere");
  await call("POST", `/issuer/credentials/${id}/revoke`, {}, { token: uni.token });
  const issuerId = (await db.prisma.credential.findUniqueOrThrow({ where: { id } })).issuerId!;
  const now = new Date();
  await db.prisma.credentialEvent.updateMany({ where: { credentialId: old }, data: { createdAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 28)) } });
  const candidateId = (await db.prisma.user.findUniqueOrThrow({ where: { email: c.email } })).id;
  const hour = 3600_000;
  const asked = new Date(now.getTime() - 100 * hour);
  const row = { credentialId: id, candidateId, issuerId, requestedAt: asked };
  await db.prisma.verificationRequest.createMany({ data: [
    ...[1, 5, 90].map((h) => ({ ...row, status: h === 5 ? "rejected" as const : "approved" as const, resolvedAt: new Date(asked.getTime() + h * hour) })),
    { ...row, status: "pending" as const },
  ] });

  const seen = await see(uni.token);
  assert.deepEqual(seen.waiting, { count: 1, oldest: asked.toISOString() });
  assert.deepEqual(seen.answers, { count: 3, medianSeconds: 5 * 3600 });
  assert.deepEqual(seen.totals, { confirmed: 0, issued: 2, withdrawn: 1, turnedDown: 1 });
  assert.deepEqual([seen.months[11], seen.months.reduce((n: number, m: { added: number }) => n + m.added, 0)], [{ month: now.toISOString().slice(0, 7), added: 1 }, 1], "last year's degree is only in the total");
  assert.equal((await call("GET", "/issuer/overview", undefined, { token: c.token })).status, 403);
});

test("the API description covers every route and its guards", async () => {
  const { listOperations, summaryFor } = await import("../src/openapi.js");
  const operations = listOperations();
  assert.deepEqual(operations.filter((o) => !summaryFor(o)).map((o) => `${o.method} ${o.path}`), []);
  // Reached with no token: everything the document marks as protected must refuse, and nothing else may.
  for (const op of operations) {
    const { status } = await call(op.method, op.path.replace(/\{\w+\}/g, "x"), op.method === "GET" || op.method === "DELETE" ? undefined : {});
    if (op.path === "/auth/refresh") continue; // needs the cookie instead
    assert.equal(status === 401, op.signedIn, `${op.method} ${op.path} answered ${status}`);
  }
  const { json } = await call("GET", "/openapi.json");
  assert.equal(json.paths["/issuer/credentials"].post.requestBody.content["application/json"].schema.required.includes("candidateEmail"), true);
  assert.match(json.paths["/admin/users"].get.description, /platform_admin/);
});

test("registering someone else's address does not capture their credentials", async () => {
  const uni = await institution("squat");
  const squatter = await candidate("victim", { verified: false });
  await call("PUT", "/candidate/profile", { name: "Squatter", publicUsername: squatter.username, showName: true }, { token: squatter.token });
  assert.equal((await issue(uni.token, squatter.email)).status, 201);

  const { showName } = await db.prisma.candidateProfile.findFirstOrThrow({ where: { user: { email: squatter.email } } });
  assert.equal(showName, false, "the squatter cannot decide to show the owner's name");
  assert.equal((await login(squatter.email)).status, 401, "the squatter's password stops working");
  assert.equal((await call("POST", "/auth/refresh", undefined, { cookie: squatter.cookie })).status, 401);
  assert.equal((await call("GET", `/u/${squatter.username}`)).status, 404);

  const token = await linkToken(squatter.email); // only the real owner reads this mailbox
  assert.equal((await call("POST", "/auth/reset-password", { token, password: "Rightful-Owner-3" })).status, 200);
  assert.equal((await login(squatter.email, "Rightful-Owner-3")).json.user.emailVerified, true);
});

test("issuing to a confirmed candidate leaves their password alone", async () => {
  const uni = await institution("normal");
  const c = await candidate("holder");
  assert.equal((await issue(uni.token, c.email)).status, 201);
  assert.equal((await login(c.email)).status, 200);
});

test("candidates and staff cannot reach admin routes", async () => {
  const c = await candidate("nosy");
  assert.equal((await call("GET", "/admin/stats", undefined, { token: c.token })).status, 403);
  assert.equal((await call("GET", "/admin/stats")).status, 401);
});
