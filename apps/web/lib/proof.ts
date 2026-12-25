/** Redoes the checks behind a check page in the visitor's own browser, from what the page was sent. */

export interface Proof {
  checkpoint: { madeAt: string; entries: number; stampedBy: string | null; statement: string; signature: string; address: string | null } | null;
  entries: Array<{ text: string | null; path: string[] | null }>;
}
export interface Checkable {
  credential: { type: string; title: string; year: number | null; name: string | null };
  verification: { status: string };
  integrity: { fingerprint: string | null; events: Array<{ eventType: string; position: number }>; proof: Proof | null; nameSalt: string | null } | null;
}
/** "unknown" means this browser could not do the check, which says nothing about the degree. */
export type Outcome = "ok" | "bad" | "unknown";
export interface Outcomes { details: Outcome; included: Outcome; signed: Outcome }

export type Bytes = Uint8Array<ArrayBuffer>;
export const utf8 = (text: string): Bytes => new TextEncoder().encode(text) as Bytes;
const hex = (bytes: Bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (text: string): Bytes => Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16));
export const sha256 = async (...parts: Bytes[]): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest("SHA-256", await new Blob(parts).arrayBuffer()));

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** The form keys and signatures are published in: base58 after a "z". */
export function base58(bytes: Bytes): string {
  let text = "";
  for (let n = BigInt(`0x${hex(bytes)}`); n > 0n; n /= 58n) text = BASE58[Number(n % 58n)] + text;
  return "z" + "1".repeat(bytes.findIndex((b) => b !== 0)) + text;
}
/** Keys and signatures are written in base58 after a "z". Both have a known length. */
function unbase58(text: string, length: number): Bytes {
  let n = 0n;
  for (const c of text.slice(1)) n = n * 58n + BigInt(BASE58.indexOf(c));
  return unhex(n.toString(16).padStart(length * 2, "0"));
}

/** Follows a path up the tree (RFC 9162, 2.1.3.2) to the root it leads to. Null if it has the wrong length for its place. */
export async function climb(fingerprint: string, index: number, size: number, path: string[]): Promise<string | null> {
  const [LEAF, PAIR] = [Uint8Array.of(0), Uint8Array.of(1)];
  let at = index, last = size - 1;
  let hash = await sha256(LEAF, unhex(fingerprint));
  if (index < 0 || index >= size) return null;
  for (const next of path.map(unhex)) {
    if (last === 0) return null;
    if (at % 2 === 1 || at === last) {
      hash = await sha256(PAIR, next, hash);
      while (at % 2 === 0 && at !== 0) [at, last] = [at >> 1, last >> 1];
    } else hash = await sha256(PAIR, hash, next);
    [at, last] = [at >> 1, last >> 1];
  }
  return last === 0 ? hex(hash) : null;
}

export const line = (statement: string, name: string) => statement.split("\n").find((l) => l.startsWith(`${name} `))?.slice(name.length + 1) ?? "";

export async function verifySignature(signed: Bytes, signature: string | Bytes, publicKey: string): Promise<Outcome> {
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("raw", unbase58(publicKey, 34).slice(2), "Ed25519", false, ["verify"]);
  } catch {
    return "unknown"; // an older browser without this kind of signature
  }
  return (await crypto.subtle.verify("Ed25519", key, typeof signature === "string" ? unbase58(signature, 64) : signature, signed)) ? "ok" : "bad";
}

/** An institution's public key, from its key file. "none" if it has no such key, "closed" if the institution isn’t approved now, null if the file could not be read. */
export async function publicKeyOf(issuerId: string, keyId: string): Promise<string | null> {
  try {
    // A saved copy may be from before the key was replaced, so ask again before calling it a mismatch.
    for (const cache of ["default", "reload"] as const) {
      const res = await fetch(`/institutions/${encodeURIComponent(issuerId)}/did.json`, { cache });
      if (res.status === 404) return "closed";
      if (!res.ok) return null;
      const key = (await res.json()).verificationMethod.find((m: { id: string }) => m.id === keyId)?.publicKeyMultibase;
      if (key) return key;
    }
    return "none";
  } catch {
    return null;
  }
}

/** `id` is the credential in the page's address. `exampleKey` is only for the made-up example, which has no public key file. */
export async function checkProof(id: string, { credential, verification, integrity }: Checkable, exampleKey?: string): Promise<Outcomes> {
  const outcomes: Outcomes = { details: "unknown", included: "unknown", signed: "unknown" };
  const proof = integrity?.proof;
  if (!proof?.entries.length || !globalThis.crypto?.subtle) return outcomes; // browsers offer this only on https pages
  const texts = proof.entries.map((e) => e.text);
  if (!texts.every((t) => t !== null)) return outcomes; // an entry from before this kind of proof

  const fingerprints = await Promise.all(texts.map(async (t) => hex(await sha256(utf8(t)))));
  const entries = texts.map((t) => JSON.parse(t.split("\n")[1]));
  const [first] = entries;
  const same = (a: string | null, b: string | null) => (a ?? "") === (b ?? "");
  const matches =
    fingerprints[0] === integrity!.fingerprint &&
    first.title === credential.title && same(first.type, credential.type) && first.year === credential.year &&
    entries.length === integrity!.events.length &&
    entries.every((e, i) => e.credentialId === id && e.issuerId === first.issuerId && e.seq === integrity!.events[i].position && e.eventType === integrity!.events[i].eventType) &&
    (entries[entries.length - 1].eventType === "revoked") === (verification.status === "revoked") &&
    (credential.name === null || first.holderHash === hex(await sha256(utf8(`${integrity!.nameSalt}\n${credential.name}`))));
  outcomes.details = matches ? "ok" : "bad";

  if (!proof.checkpoint) return outcomes;
  const { statement, signature } = proof.checkpoint;
  const root = line(statement, "root"), size = Number(line(statement, "entries"));
  const included = await Promise.all(proof.entries.map(async (e, i) => root !== "" && root === (await climb(fingerprints[i], entries[i].seq - 1, size, e.path ?? []))));
  outcomes.included = included.every(Boolean) ? "ok" : "bad";

  const keyId = line(statement, "key");
  if (!keyId.split("#")[0].endsWith(`:institutions:${first.issuerId}`)) return { ...outcomes, signed: "bad" };
  const publicKey = exampleKey ?? (await publicKeyOf(first.issuerId, keyId));
  if (!publicKey || publicKey === "closed") return outcomes;
  outcomes.signed = publicKey === "none" ? "bad" : await verifySignature(utf8(statement), signature, publicKey);
  return outcomes;
}
