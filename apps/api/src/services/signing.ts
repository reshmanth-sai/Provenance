import crypto from "crypto";
import { promisify } from "util";
import { gzip } from "zlib";
import jsonld from "jsonld";
import { prisma, type Credential, type Issuer } from "@provenance/db";
import { env } from "../env.js";
import { HttpError } from "../lib/http.js";
import credentialsContext from "../contexts/credentials-v2.json";
import openBadgesContext from "../contexts/open-badges-3.0.3.json";
import { verifyChain } from "./checkpoints.js";
import { matchesRecord } from "./holder.js";
import { keyFor, keysFor, multibase, publicFile } from "./issuer-keys.js";
import { getVerifyUrl } from "./qr-generator.js";

// Exact copies of the published files, so signing never waits on, or trusts, another website.
const CONTEXTS: Record<string, object> = {
  "https://www.w3.org/ns/credentials/v2": credentialsContext,
  "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json": openBadgesContext,
};
const KINDS: Record<string, string> = { degree: "Degree", certificate: "Certificate", license: "License" };

/** The institution's public keys, in the form checkers look for. Replaced ones stay, so older copies still check out. */
export function didDocument(issuerId: string) {
  const keys = keysFor(issuerId);
  const [{ did }] = keys;
  return {
    "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
    id: did,
    verificationMethod: keys.map(({ keyId, publicKeyMultibase }) => ({ id: keyId, type: "Multikey", controller: did, publicKeyMultibase })),
    assertionMethod: keys.map(({ keyId }) => keyId),
  };
}

const listAddress = (issuerId: string) => publicFile(issuerId, "withdrawn.json");
const seconds = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;

/** `safe` refuses any field the contexts do not define. Without it such a field would be left out of the signature. */
async function digest(document: object): Promise<Buffer> {
  const canonical = await jsonld.canonize(document as jsonld.JsonLdDocument, {
    algorithm: "RDFC-1.0",
    format: "application/n-quads",
    safe: true,
    documentLoader: async (url: string) => {
      if (!CONTEXTS[url]) throw new Error(`Unknown context ${url}`);
      return { documentUrl: url, document: CONTEXTS[url] };
    },
  } as unknown as jsonld.Options.Normalize);
  return crypto.createHash("sha256").update(canonical as unknown as string).digest();
}

/** Adds the institution's signature (eddsa-rdfc-2022). */
async function sign<T extends { "@context": string[] }>(document: T, { keyId, privateKey }: ReturnType<typeof keyFor>, now: Date) {
  const proof = {
    type: "DataIntegrityProof",
    cryptosuite: "eddsa-rdfc-2022",
    created: seconds(now),
    verificationMethod: keyId,
    proofPurpose: "assertionMethod",
  };
  const signed = Buffer.concat([await digest({ "@context": document["@context"], ...proof }), await digest(document)]);
  return { ...document, proof: { ...proof, proofValue: multibase(crypto.sign(null, signed, privateKey)) } };
}

// shortcut: one list of 1,048,576 places per institution, start a second list before one is half full.
const PLACES = 2 ** 20;

/** Places are random, so a file's number does not say how many came before it. */
export async function statusIndexOf(credential: Credential): Promise<number> {
  if (credential.statusIndex !== null) return credential.statusIndex;
  for (let tries = 0; tries < 10; tries++) {
    try {
      // Two downloads at once: the first to write wins, and both read the same answer.
      await prisma.credential.updateMany({ where: { id: credential.id, statusIndex: null }, data: { statusIndex: crypto.randomInt(PLACES) } });
      return (await prisma.credential.findUniqueOrThrow({ where: { id: credential.id } })).statusIndex!;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error; // the place was taken, draw again
    }
  }
  throw new Error("No free place in the withdrawal list");
}

/** One bit for every place, set by `mark` where the degree was withdrawn. The two standards count bits from opposite ends. */
export async function withdrawnBits(issuerId: string, mark: (place: number) => number) {
  // The permanent record decides too, so editing the row alone cannot undo a withdrawal.
  const withdrawn = await prisma.credential.findMany({
    where: { issuerId, statusIndex: { not: null }, OR: [{ status: "revoked" }, { credentialEvents: { some: { eventType: "revoked" } } }] },
    select: { statusIndex: true },
  });
  const bits = Buffer.alloc(PLACES / 8);
  for (const { statusIndex } of withdrawn) bits[statusIndex! >> 3] |= mark(statusIndex! & 7);
  return bits;
}

/** Every place in one signed file, so nobody learns which degree a checker is asking about (Bitstring Status List 1.0). */
export async function withdrawnList(issuerId: string) {
  const key = keyFor(issuerId);
  const bits = await withdrawnBits(issuerId, (place) => 0x80 >> place); // place 0 is the leftmost bit
  const id = listAddress(issuerId);
  const now = new Date();
  return sign({
    "@context": ["https://www.w3.org/ns/credentials/v2"],
    id,
    type: ["VerifiableCredential", "BitstringStatusListCredential"],
    issuer: key.did,
    validFrom: seconds(now),
    validUntil: seconds(new Date(now.getTime() + 24 * 60 * 60 * 1000)), // an old saved list must not pass for today's
    credentialSubject: {
      id: `${id}#list`,
      type: "BitstringStatusList",
      statusPurpose: "revocation",
      encodedList: `u${(await promisify(gzip)(bits)).toString("base64url")}`,
    },
  }, key, now);
}

export type WithIssuer = Credential & { issuer: Pick<Issuer, "id" | "name" | "status"> | null };

/** Whether to offer a signed copy. One without a name would say nothing about whose degree it is. */
export const canSign = (c: WithIssuer) =>
  Boolean(env.SIGNING_KEY && c.status === "verified" && c.holderName && c.issuer?.status === "approved");

/** The institution and the record entries behind a degree, or a refusal if anything about it doesn't hold. */
export async function readyToSign(credential: WithIssuer & { issuer: Issuer | null }) {
  const { issuer } = credential;
  if (!issuer || !canSign(credential)) throw new HttpError(409, "Only a confirmed degree with a recorded name can be signed");

  const events = await prisma.credentialEvent.findMany({ where: { credentialId: credential.id, issuerId: issuer.id }, orderBy: { seq: "asc" } });
  if (!matchesRecord(credential, events) || !(await verifyChain(issuer.id)).chainValid) {
    throw new HttpError(409, "This no longer matches the institution's record, so it can't be signed. Contact them directly.");
  }
  return { issuer, events };
}

/** The degree as an Open Badges 3.0 / Verifiable Credentials 2.0 file, signed with eddsa-rdfc-2022. */
export async function signedCopy(credential: WithIssuer & { issuer: Issuer | null }) {
  const { issuer, events } = await readyToSign(credential);
  const key = keyFor(issuer.id);
  const statusIndex = String(await statusIndexOf(credential));
  const page = getVerifyUrl(credential.id, env.FRONTEND_URL);
  const now = new Date();
  const written = events[0].canonicalData as Record<string, unknown>; // covered by the chain, unlike createdAt
  const day = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const achievementType = KINDS[credential.credentialType.toLowerCase()];

  return sign({
    "@context": Object.keys(CONTEXTS),
    id: page,
    type: ["VerifiableCredential", "OpenBadgeCredential"],
    name: credential.credentialTitle,
    description: `${issuer.name} confirmed this. Provenance signed this copy for them on ${day}. If they withdraw it later, this text won't change, but a checker that reads their withdrawal list will say so. See today's answer at ${page}`,
    issuer: { id: key.did, type: ["Profile"], name: issuer.name, url: `https://${issuer.domain}` },
    validFrom: seconds(new Date((written.issuedAt ?? written.verifiedAt) as string)),
    ...(credential.issueDate && { awardedDate: seconds(credential.issueDate) }),
    credentialStatus: {
      id: `${listAddress(issuer.id)}#${statusIndex}`,
      type: "BitstringStatusListEntry",
      statusPurpose: "revocation",
      statusListIndex: statusIndex,
      statusListCredential: listAddress(issuer.id),
    },
    credentialSubject: {
      type: ["AchievementSubject"],
      identifier: [{ type: "IdentityObject", hashed: false, identityHash: credential.holderName, identityType: "name" }],
      achievement: {
        id: `${page}#achievement`,
        type: ["Achievement"],
        ...(achievementType && { achievementType }),
        name: credential.credentialTitle,
        description: `${credential.credentialTitle}, ${issuer.name}`,
        criteria: { narrative: `Set by ${issuer.name}.` },
      },
    },
  }, key, now);
}
