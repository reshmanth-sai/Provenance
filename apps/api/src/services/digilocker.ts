import crypto from "crypto";
import { z } from "zod";
import { env } from "../env.js";
import { HttpError } from "../lib/http.js";
import { log } from "../lib/log.js";
import type { SignalItem } from "./analysis-pipeline.js";
import { checkFile, InvalidFileError } from "./file-storage.js";
import { compareNames } from "./holder.js";

// Requester API 1.12. The host is fixed, so nothing a person sends can point these requests elsewhere.
const API = "https://api.digitallocker.gov.in/public/oauth2";
const RETURN_TO = `${env.FRONTEND_URL.replace(/\/+$/, "")}/dashboard/upload`;
const LARGEST = 10 * 1024 * 1024;
/** Aadhaar, PAN, driving licence and vehicle papers. They are not degrees, and we don't want them. */
const NOT_OURS = new Set(["ADHAR", "PANCR", "DRVLC", "RVCER"]);

export const digilockerOn = () => Boolean(env.DIGILOCKER_CLIENT_ID && env.DIGILOCKER_CLIENT_SECRET);
const settings = () => {
  if (!digilockerOn()) throw new HttpError(503, "DigiLocker is not turned on here");
  return { id: env.DIGILOCKER_CLIENT_ID!, secret: env.DIGILOCKER_CLIENT_SECRET! };
};

/**
 * Nothing about DigiLocker is stored here. What has to survive between two requests is locked and handed to the browser,
 * which can't read or change it. It only opens for the same person, the same step, and until it runs out.
 */
const keyFor = (step: string) => Buffer.from(crypto.hkdfSync("sha256", env.JWT_SECRET, "", `digilocker ${step}`, 32));
function lock(step: string, userId: string, minutes: number, data: object): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor(step), iv).setAAD(Buffer.from(userId));
  const text = Buffer.concat([cipher.update(JSON.stringify({ ...data, until: Date.now() + minutes * 60_000 })), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64url");
}
function unlock<S extends z.ZodRawShape>(step: string, userId: string, locked: string, shape: S) {
  try {
    const all = Buffer.from(locked, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(step), all.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(userId)).setAuthTag(all.subarray(12, 28));
    const data = JSON.parse(Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString());
    if (data.until > Date.now()) return z.object(shape).parse(data);
  } catch { /* changed, or someone else's */ }
  throw new HttpError(400, "That took too long, or was started from another account. Get the document from DigiLocker again.");
}

async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  const fail = (why: string) => {
    log.warn(`[DIGILOCKER] ${path.split("?")[0]}: ${why}`); // answers can hold personal details, so they are never logged
    return new HttpError(502, "DigiLocker didn’t answer as expected. Try again, or upload the file yourself.");
  };
  const res = await fetch(`${API}${path}`, { redirect: "error", signal: AbortSignal.timeout(20_000), ...init }).catch((e: Error) => { throw fail(e.name); });
  if (!res.ok) throw fail(String(res.status));
  return res;
}
const parse = async <T>(res: Response, schema: z.ZodType<T>): Promise<T> => {
  const read = schema.safeParse(await res.json().catch(() => null));
  if (read.success) return read.data;
  log.warn("[DIGILOCKER] An answer was not in the documented form");
  throw new HttpError(502, "DigiLocker didn’t answer as expected. Try again, or upload the file yourself.");
};
const form = (fields: Record<string, string>) => ({ method: "POST", body: new URLSearchParams(fields) });

/** Where to send the graduate, so they can choose what to share with us. */
export function digilockerLink(userId: string): string {
  const { id } = settings();
  const verifier = crypto.randomBytes(32).toString("base64url");
  return `${API}/1/authorize?${new URLSearchParams({
    response_type: "code",
    client_id: id,
    redirect_uri: RETURN_TO,
    state: lock("state", userId, 15, { verifier }),
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    purpose: "educational",
  })}`;
}

const item = z.object({
  name: z.string().trim().min(1).max(300),
  uri: z.string().trim().min(1).max(300),
  issuer: z.string().trim().min(1).max(200),
  doctype: z.string().default(""),
  mime: z.unknown(), // text, or a list in more than one form
});
/** Documents institutions put in the account. Files people uploaded themselves are on another list, which we never use. */
async function issued(token: string) {
  const { items } = await parse(await ask("/2/files/issued", { headers: { Authorization: `Bearer ${token}` } }), z.object({ items: z.array(z.unknown()) }));
  return items.map((i) => item.safeParse(i)).filter((i) => i.success).map((i) => i.data)
    .filter((i) => !NOT_OURS.has(i.doctype.toUpperCase()) && (JSON.stringify(i.mime) ?? "").toLowerCase().includes("application/pdf"));
}

export async function listDocuments(userId: string, code: string, state: string) {
  const { id, secret } = settings();
  const { verifier } = unlock("state", userId, state, { verifier: z.string() });
  const login = await parse(
    await ask("/1/token", form({ grant_type: "authorization_code", code, client_id: id, client_secret: secret, redirect_uri: RETURN_TO, code_verifier: verifier })),
    z.object({ access_token: z.string().min(1), name: z.string().default("") }),
  );
  const documents = (await issued(login.access_token)).map(({ name, uri, issuer }) => ({ name, uri, issuer }));
  return { documents, ticket: lock("ticket", userId, 30, { token: login.access_token, name: login.name }) };
}

async function readAll(res: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > LARGEST) throw new HttpError(422, "That file is larger than 10 MB");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** One document for the upload form, with a receipt that proves where it came from. Then we sign out of DigiLocker. */
export async function fetchDocument(userId: string, ticket: string, uri: string) {
  const { id, secret } = settings();
  const { token, name } = unlock("ticket", userId, ticket, { token: z.string(), name: z.string() });
  // The same address also serves files people uploaded themselves, so ask again what was issued.
  const document = (await issued(token)).find((d) => d.uri === uri);
  if (!document) throw new HttpError(404, "That document is no longer in your DigiLocker account");
  const res = await ask(`/1/file/uri?${new URLSearchParams({ uri })}`, { headers: { Authorization: `Bearer ${token}` } });
  const file = await readAll(res);
  const [sent, right] = [Buffer.from(res.headers.get("hmac") ?? "", "base64"), crypto.createHmac("sha256", secret).update(file).digest()];
  if (sent.length !== right.length || !crypto.timingSafeEqual(sent, right)) throw new HttpError(502, "The file was damaged on the way from DigiLocker. Try again.");
  const { mime } = await checkFile(file).catch((e) => { throw e instanceof InvalidFileError ? new HttpError(422, e.message) : e; });

  // It runs out by itself, so failing here only means it lasts a little longer.
  await ask("/1/revoke", { ...form({ token, token_type_hint: "access_token" }), headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` } }).catch(() => {});
  const { name: title, issuer } = document;
  const hash = crypto.createHash("sha256").update(file).digest("hex");
  return { file: file.toString("base64"), mime, title, issuer, receipt: lock("receipt", userId, 60, { hash, title, issuer, name }) };
}

/** What a reviewer is told about a file that came with a receipt. Throws if the receipt is not for this person and this file. */
export function receiptSignal(userId: string, receipt: string, rawFileHash: string, profileName: string): SignalItem {
  const { hash, title, issuer, name } = unlock("receipt", userId, receipt, { hash: z.string(), title: z.string(), issuer: z.string(), name: z.string() });
  if (hash !== rawFileHash) throw new HttpError(400, "This isn’t the file DigiLocker sent. Choose it again.");
  const same = compareNames(name, profileName);
  return {
    signalType: same ? "digilocker_file" : "digilocker_name_mismatch",
    signalValue: {
      fact: `We got this exact file from DigiLocker, where it is listed as “${title}”, issued by ${issuer}. The DigiLocker account carries ${same ? "the same name as this person’s profile" : "a different name from this person’s profile"}.`,
      disclaimer: same ? "This says where the file came from. It doesn’t confirm the degree: only the institution can." : "Name changes, spelling in another alphabet and a different name order can cause this in genuine cases.",
    },
    severity: same ? "low_concern" : "review_recommended",
  };
}
