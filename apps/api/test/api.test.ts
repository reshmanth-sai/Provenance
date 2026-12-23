/**
 * End-to-end API tests against a real, disposable Postgres:
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/provenance_test npm run test:integration -w @provenance/api
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to a disposable Postgres database");
if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Refusing to test against a non-local database");

const uploads = fs.mkdtempSync(path.join(os.tmpdir(), "provenance-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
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
  SECURITY_ALERT_WEBHOOK_URL: "",
});

const PASSWORD = "Correct-Horse-1";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const run = crypto.randomBytes(4).toString("hex"); // unique data per run, so the database can be reused
const mail = (name: string) => `${name}-${run}@example.com`;

let base: string;
let close: () => Promise<void>;
let db: typeof import("@provenance/db");
let queue: typeof import("../src/services/analysis-queue.js");
let outbox: typeof import("../src/services/mailer.js").testOutbox;

before(async () => {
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
  for (let i = 0; i < 50; i++) {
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

async function admin() {
  const email = mail(`admin${crypto.randomBytes(3).toString("hex")}`);
  await db.prisma.user.create({
    data: { email, role: "platform_admin", passwordHash: await db.hashPassword(PASSWORD), emailVerifiedAt: new Date() },
  });
  return (await login(email)).token;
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
  assert.equal((await call("POST", `/admin/institutions/${id}/approve`, undefined, { token: adminToken })).status, 200);
  return { id, name: `${name} ${run}`, token: (await login(email)).token };
}

function upload(token: string, issuer: string, file = PNG, extra: Record<string, string> = {}) {
  const form = new FormData();
  const fields = { claimedIssuerName: issuer, credentialType: "Degree", credentialTitle: "BSc", issueDate: "2024-06-01", ...extra };
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  form.set("file", new Blob([new Uint8Array(file)]), "file.png");
  return call("POST", "/documents/self-upload", undefined, { token, form });
}

/** Uploads and waits for the background checks. */
async function uploadAndCheck(token: string, issuer: string) {
  const { status, json } = await upload(token, issuer);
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

const issue = (token: string, candidateEmail: string, title = "MSc") =>
  call("POST", "/issuer/credentials", { candidateEmail, credentialType: "Degree", credentialTitle: title }, { token });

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
  const decide = (action: string, token = uni.token) => call("POST", `/issuer/verification-requests/${request.id}/${action}`, undefined, { token });
  assert.equal((await decide("reject")).status, 400, "a reason is required");
  assert.equal((await decide("approve", (await institution("other")).token)).status, 409, "another institution cannot decide");
  assert.equal((await decide("approve", c.token)).status, 403);

  const results = await Promise.all(Array.from({ length: 6 }, () => decide("approve")));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409, 409, 409]);

  const id = request.credential.id;
  assert.equal((await call("GET", `/verify/${id}`)).json.verification.status, "verified");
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
  assert.equal((await mine()).length, 1);

  await call("POST", "/auth/verify-email", { token: c.verifyToken });
  await call("POST", `/documents/${document.id}/request-verification`, undefined, { token: c.token });
  const [request] = (await call("GET", "/issuer/verification-requests", undefined, { token: uni.token })).json.verificationRequests;
  await call("POST", `/issuer/verification-requests/${request.id}/reject`, { rejectionReason: "Not in our records" }, { token: uni.token });
  const [credential] = await mine();
  assert.deepEqual([credential.status, credential.rejectionReason], ["rejected", "Not in our records"]);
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

test("registering someone else's address does not capture their credentials", async () => {
  const uni = await institution("squat");
  const squatter = await candidate("victim", { verified: false });
  assert.equal((await issue(uni.token, squatter.email)).status, 201);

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
