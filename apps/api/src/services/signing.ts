import crypto from "crypto";
import jsonld from "jsonld";
import { prisma, type Credential, type Issuer } from "@provenance/db";
import { env } from "../env.js";
import { HttpError } from "../lib/http.js";
import credentialsContext from "../contexts/credentials-v2.json";
import openBadgesContext from "../contexts/open-badges-3.0.3.json";
import { verifyChain } from "./hash-chain.js";
import { matchesRecord } from "./holder.js";
import { getVerifyUrl } from "./qr-generator.js";

// Exact copies of the published files, so signing never waits on, or trusts, another website.
const CONTEXTS: Record<string, object> = {
  "https://www.w3.org/ns/credentials/v2": credentialsContext,
  "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json": openBadgesContext,
};
const KINDS: Record<string, string> = { degree: "Degree", certificate: "Certificate", license: "License" };

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** "z" marks base58 (multibase), the form the standards use for keys and signatures. */
function multibase(bytes: Buffer): string {
  let text = "";
  for (let n = BigInt(`0x${bytes.toString("hex")}`); n > 0n; n /= 58n) text = BASE58[Number(n % 58n)] + text;
  return "z" + "1".repeat(bytes.findIndex((b) => b !== 0)) + text;
}

/**
 * Each institution's Ed25519 key, derived from SIGNING_KEY so there is nothing secret in the database.
 * shortcut: keys cannot be replaced one at a time, move them to a key vault with a table of public keys before that is needed.
 */
function keyFor(issuerId: string) {
  if (!env.SIGNING_KEY) throw new HttpError(503, "Signed copies are not turned on here");
  const seed = Buffer.from(crypto.hkdfSync("sha256", env.SIGNING_KEY, "", `provenance institution key\n${issuerId}`, 32));
  // The fixed header of a PKCS#8 Ed25519 private key, then the key itself.
  const privateKey = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
  const raw = Buffer.from(crypto.createPublicKey(privateKey).export({ format: "jwk" }).x!, "base64url");
  const publicKeyMultibase = multibase(Buffer.concat([Buffer.from([0xed, 0x01]), raw]));
  // did:web is an address: a checker turns it into https://<our site>/institutions/<id>/did.json
  const did = `did:web:${encodeURIComponent(new URL(env.FRONTEND_URL).host)}:institutions:${issuerId}`;
  return { did, keyId: `${did}#${publicKeyMultibase}`, publicKeyMultibase, privateKey };
}

/** The institution's public key, in the form checkers look for. */
export function didDocument(issuerId: string) {
  const { did, keyId, publicKeyMultibase } = keyFor(issuerId);
  return {
    "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
    id: did,
    verificationMethod: [{ id: keyId, type: "Multikey", controller: did, publicKeyMultibase }],
    assertionMethod: [keyId],
  };
}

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

type WithIssuer = Credential & { issuer: Pick<Issuer, "id" | "name" | "status"> | null };

/** Whether to offer a signed copy. One without a name would say nothing about whose degree it is. */
export const canSign = (c: WithIssuer) =>
  Boolean(env.SIGNING_KEY && c.status === "verified" && c.holderName && c.issuer?.status === "approved");

/** The degree as an Open Badges 3.0 / Verifiable Credentials 2.0 file, signed with eddsa-rdfc-2022. */
export async function signedCopy(credential: WithIssuer & { issuer: Issuer | null }) {
  const { issuer } = credential;
  if (!issuer || !canSign(credential)) throw new HttpError(409, "Only a confirmed degree with a recorded name has a signed copy");

  const events = await prisma.credentialEvent.findMany({ where: { credentialId: credential.id, issuerId: issuer.id }, orderBy: { seq: "asc" } });
  if (!matchesRecord(credential, events) || !(await verifyChain(issuer.id)).chainValid) {
    throw new HttpError(409, "This no longer matches the institution's record, so it can't be signed. Contact them directly.");
  }

  const { did, keyId, privateKey } = keyFor(issuer.id);
  const page = getVerifyUrl(credential.id, env.FRONTEND_URL);
  const now = new Date();
  const written = events[0].canonicalData as Record<string, unknown>; // covered by the chain, unlike createdAt
  const seconds = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;
  const day = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const achievementType = KINDS[credential.credentialType.toLowerCase()];

  const document = {
    "@context": Object.keys(CONTEXTS),
    id: page,
    type: ["VerifiableCredential", "OpenBadgeCredential"],
    name: credential.credentialTitle,
    description: `${issuer.name} confirmed this. Provenance signed this copy for them on ${day}. If they withdrew it after that, this copy can't show it. See today's answer at ${page}`,
    issuer: { id: did, type: ["Profile"], name: issuer.name, url: `https://${issuer.domain}` },
    validFrom: seconds(new Date((written.issuedAt ?? written.verifiedAt) as string)),
    ...(credential.issueDate && { awardedDate: seconds(credential.issueDate) }),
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
  };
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
