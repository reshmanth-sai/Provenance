/** Links that show only some facts of a degree (SD-JWT VC). Facts are taken out, and links are checked, in the browser. */
import { publicKeyOf, sha256, utf8, verifySignature, type Bytes } from "./proof";

export const FACTS = ["name", "title", "kind", "year", "date"] as const;
export type Fact = (typeof FACTS)[number];
export type Facts = Partial<Record<Fact, string>>;
export interface FactsAnswer {
  /** "foreign": no institution approved here signed it. "status": signed, but today's list couldn't be read. */
  outcome: "ok" | "withdrawn" | "expired" | "bad" | "foreign" | "status" | "unknown";
  facts?: Facts;
  hidden?: number;
  institution?: string;
  institutionId?: string;
  expires?: string;
}

const VCT = "urn:provenance:confirmed-credential:1";
const LARGEST = 20_000;

function unbase64url(text: string): Bytes {
  if (!/^[\w-]+$/.test(text)) throw new Error("Not base64url");
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) as Bytes;
}
const base64url = (bytes: Bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const json = (text: string) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(unbase64url(text)));

/** The facts a copy still carries, by name. */
export const factsIn = (copy: string): Map<string, { value: unknown; part: string }> =>
  new Map(copy.split("~").slice(1, -1).map((part) => {
    const [, name, value] = json(part);
    return [name, { value, part }];
  }));

/** The same copy with only these facts. The others stay behind as hashes that can't be read. */
export function keepOnly(copy: string, keep: ReadonlySet<string>): string {
  const parts = [...factsIn(copy)].filter(([name]) => keep.has(name)).map(([, { part }]) => part);
  return [copy.split("~")[0], ...parts, ""].join("~");
}

interface Token { claims: Record<string, any>; signature: "ok" | "bad" | "foreign" | "unknown"; issuerId: string | null }

async function openToken(token: string, typ: string, keyOf: typeof publicKeyOf): Promise<Token> {
  const [head, body, signature, ...more] = token.split(".");
  const header = json(head), claims = json(body);
  const issuerId = /:institutions:([^:#]+)#/.exec(String(header.kid))?.[1] ?? null;
  if (more.length) throw new Error("Not one signed text");
  if (header.typ !== typ || header.alg !== "EdDSA" || header.crit !== undefined || !issuerId) return { claims, issuerId, signature: "foreign" };
  const key = await keyOf(decodeURIComponent(issuerId), header.kid);
  if (!key) return { claims, issuerId, signature: "unknown" };
  if (key === "none" || key === "closed") return { claims, issuerId, signature: "foreign" };
  return { claims, issuerId, signature: await verifySignature(utf8(`${head}.${body}`), unbase64url(signature), key) };
}

/** Reads the whole signed list, so nobody learns which degree this is about. Null if there is no list to trust right now. */
async function isWithdrawn(uri: string, place: number, issuerId: string, now: number, keyOf: typeof publicKeyOf): Promise<boolean | null> {
  try {
    const res = await fetch(new URL(uri).pathname);
    if (!res.ok) return null;
    const list = await openToken(await res.text(), "statuslist+jwt", keyOf);
    const { sub, exp, status_list: { bits, lst } } = list.claims as any;
    if (list.signature !== "ok" || list.issuerId !== issuerId || sub !== uri || !(exp > now) || bits !== 1) return null;
    const unpacked = new Blob([unbase64url(lst)]).stream().pipeThrough(new DecompressionStream("deflate"));
    const bytes = new Uint8Array(await new Response(unpacked).arrayBuffer());
    const byte = bytes[place >> 3];
    return byte === undefined ? null : Boolean((byte >> (place & 7)) & 1);
  } catch {
    return null;
  }
}

/** The copy inside a link. Some apps write "~" as "%7E", and a sentence's full stop can stick to the end. */
export const copyIn = (text: string) => /#([\w.~-]+)/.exec(text.replace(/%7E/gi, "~"))?.[1].replace(/\.+$/, "") ?? "";

/** `site` is this website's own address: a link signed for another one is not ours to vouch for. */
export async function checkFacts(copy: string, site: string, now = Date.now() / 1000, keyOf = publicKeyOf): Promise<FactsAnswer> {
  if (!globalThis.crypto?.subtle) return { outcome: "unknown" }; // browsers offer this only on https pages
  try {
    const parts = copy.split("~");
    if (parts.at(-1) === "") parts.pop(); // some apps drop a final "~" when they turn text into a link
    if (copy.length > LARGEST) return { outcome: "bad" };
    const [token, ...shown] = parts;
    const { claims, signature, issuerId } = await openToken(token, "dc+sd-jwt", keyOf);
    if (signature !== "ok") return { outcome: signature };
    const home = `${site}/institutions/${issuerId}`;
    if (claims.iss !== home || claims.vct !== VCT || claims._sd_alg !== "sha-256") return { outcome: "foreign" };

    // Every fact must be one the institution's signature covers, and be there once.
    const facts: Facts = {};
    const hashes = new Set<string>(claims._sd);
    for (const part of shown) {
      const fact = json(part);
      const [, name, value] = fact;
      if (fact.length !== 3 || !FACTS.includes(name) || name in facts || !["string", "number"].includes(typeof value)) return { outcome: "bad" };
      if (!hashes.delete(base64url(await sha256(utf8(part))))) return { outcome: "bad" };
      facts[name as Fact] = String(value);
    }
    const known = { facts, hidden: hashes.size, institution: String(claims.institution), institutionId: issuerId!, expires: new Date(claims.exp * 1000).toISOString() };
    if (!(claims.exp > now)) return { ...known, outcome: "expired" };
    const { idx, uri } = claims.status.status_list;
    if (uri !== `${home}/withdrawn.jwt`) return { outcome: "foreign" };
    const withdrawn = await isWithdrawn(uri, idx, issuerId!, now, keyOf);
    return { ...known, outcome: withdrawn === null ? "status" : withdrawn ? "withdrawn" : "ok" };
  } catch {
    return { outcome: "bad" }; // cut short, or never one of ours
  }
}
