import crypto from "crypto";
import { promisify } from "util";
import { deflate } from "zlib";
import type { Issuer } from "@provenance/db";
import { keyFor, keysFor, publicFile } from "./issuer-keys.js";
import { readyToSign, statusIndexOf, withdrawnBits, type WithIssuer } from "./signing.js";

/** What kind of credential this is, for software that reads several. Never change it: links people already shared carry it. */
export const VCT = "urn:provenance:confirmed-credential:1";
const DAY = 24 * 60 * 60;

const base64url = (data: crypto.BinaryLike) => Buffer.from(data as string).toString("base64url");
const issuerAddress = (issuerId: string) => publicFile(issuerId, "").slice(0, -1);
const listAddress = (issuerId: string) => publicFile(issuerId, "withdrawn.jwt");

function jwt(typ: string, issuerId: string, claims: object): string {
  const { keyId, privateKey } = keyFor(issuerId);
  const signed = `${base64url(JSON.stringify({ alg: "EdDSA", typ, kid: keyId }))}.${base64url(JSON.stringify(claims))}`;
  return `${signed}.${crypto.sign(null, Buffer.from(signed), privateKey).toString("base64url")}`;
}

/**
 * The degree as an SD-JWT VC (RFC 9901). The signature covers only a salted hash of each fact, so the graduate's browser can
 * take facts out before sharing and the rest still checks out. We never learn which ones they showed.
 * It isn't tied to a device: whoever has the link can show it, which is why it runs out.
 */
export async function hideableCopy(credential: WithIssuer & { issuer: Issuer | null }): Promise<string> {
  const { issuer } = await readyToSign(credential);
  const now = Math.floor(Date.now() / 1000);
  const facts = Object.entries({
    name: credential.holderName,
    title: credential.credentialTitle,
    kind: credential.credentialType.toLowerCase(),
    year: credential.issueDate?.getUTCFullYear(),
    date: credential.issueDate?.toISOString().slice(0, 10),
  }).filter(([, value]) => value !== undefined)
    .map((fact) => base64url(JSON.stringify([crypto.randomBytes(16).toString("base64url"), ...fact])));

  const signed = jwt("dc+sd-jwt", issuer.id, {
    iss: issuerAddress(issuer.id),
    vct: VCT,
    iat: now,
    exp: now + 30 * DAY,
    institution: issuer.name,
    status: { status_list: { idx: await statusIndexOf(credential), uri: listAddress(issuer.id) } },
    // Sorted, so their order doesn't say which hidden fact is which.
    _sd: facts.map((fact) => crypto.createHash("sha256").update(fact).digest("base64url")).sort(),
    _sd_alg: "sha-256",
  });
  return [signed, ...facts, ""].join("~");
}

/** The withdrawal list again, in the form SD-JWT checkers read (Token Status List). */
export async function withdrawnToken(issuerId: string): Promise<string> {
  const bits = await withdrawnBits(issuerId, (place) => 1 << place); // place 0 is the rightmost bit
  const now = Math.floor(Date.now() / 1000);
  return jwt("statuslist+jwt", issuerId, {
    sub: listAddress(issuerId),
    iat: now,
    exp: now + DAY, // an old saved list must not pass for today's
    ttl: 300,
    status_list: { bits: 1, lst: (await promisify(deflate)(bits)).toString("base64url") },
  });
}

const publicJwk = (key: crypto.KeyObject) => crypto.createPublicKey(key).export({ format: "jwk" });
/** Where SD-JWT checkers look for an institution's keys. */
export const issuerMetadata = (issuerId: string) => ({
  issuer: issuerAddress(issuerId),
  jwks: { keys: keysFor(issuerId).map(({ keyId, privateKey }) => ({ ...publicJwk(privateKey), kid: keyId, alg: "EdDSA", use: "sig" })) },
});
