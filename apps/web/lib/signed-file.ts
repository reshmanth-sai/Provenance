/** Reads the signed copy out of a file from Provenance and checks its signature, all in the visitor's browser. */
import jsonld from "jsonld";
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import type { SignedCopy } from "./certificate";
import credentialsContext from "./contexts/credentials-v2.json";
import openBadgesContext from "./contexts/open-badges-3.0.3.json";
import { publicKeyOf, sha256, utf8, verifySignature } from "./proof";

const CONTEXTS: Record<string, object> = {
  "https://www.w3.org/ns/credentials/v2": credentialsContext,
  "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json": openBadgesContext,
};

export type FileCopy = SignedCopy & { "@context": string[]; proof: Record<string, string> & { created: string } };

/** The signed copy as the file has it, not checked yet. Null if there is none, or it isn't laid out like one of ours. */
export async function readCopy(bytes: Uint8Array): Promise<FileCopy | null> {
  let texts: Uint8Array[] = [bytes]; // the signed copy on its own
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")) {
    try {
      const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
      texts = pdf.context.enumerateIndirectObjects()
        .map(([, object]) => object)
        .filter((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.get(PDFName.of("Type")) === PDFName.of("EmbeddedFile"))
        .map((o) => decodePDFRawStream(o).decode());
    } catch {
      return null; // damaged, or locked with a password
    }
  }
  for (const text of texts) {
    try {
      const copy = JSON.parse(new TextDecoder().decode(text));
      if (ours(copy)) return copy;
    } catch {
      // some other attachment
    }
  }
  return null;
}

/**
 * The signature covers what the words mean under these exact definitions, not the words themselves. So a file that brings
 * its own definitions could read one way here and another way to the signature. Only our own layout is accepted.
 */
function ours(copy: FileCopy): boolean {
  const { "@context": contexts, ...rest } = copy;
  const texts = [copy.id, copy.name, copy.issuer.name, copy.credentialSubject.identifier[0].identityHash, copy.proof.created, copy.proof.verificationMethod, copy.proof.proofValue, copy.awardedDate ?? ""];
  return JSON.stringify(contexts) === JSON.stringify(Object.keys(CONTEXTS)) && !/"@[^"]*":/.test(JSON.stringify(rest).replace(/\\./g, "")) &&
    copy.credentialSubject.identifier.length === 1 && texts.every((t) => typeof t === "string");
}

async function digest(document: object) {
  // `safe` refuses a field the definitions don't know, which would otherwise be shown without being signed.
  const canonical = await jsonld.canonize(document as jsonld.JsonLdDocument, {
    algorithm: "RDFC-1.0",
    format: "application/n-quads",
    safe: true,
    documentLoader: async (url: string) => {
      if (!CONTEXTS[url]) throw new Error(`Unknown context ${url}`);
      return { documentUrl: url, document: CONTEXTS[url] };
    },
  } as unknown as jsonld.Options.Normalize);
  return sha256(utf8(canonical as unknown as string));
}

/** "foreign": not signed with the key of an institution approved here. "unknown": this browser could not do the check. */
export async function checkCopy(copy: FileCopy, keyOf = publicKeyOf): Promise<"ok" | "bad" | "foreign" | "unknown"> {
  if (!globalThis.crypto?.subtle) return "unknown";
  const { proof, ...document } = copy;
  const { proofValue, ...options } = proof;
  const issuerId = /:institutions:([^:#]+)#/.exec(proof.verificationMethod)?.[1];
  if (!issuerId || proof.cryptosuite !== "eddsa-rdfc-2022" || proof.proofPurpose !== "assertionMethod") return "foreign";
  const key = await keyOf(decodeURIComponent(issuerId), proof.verificationMethod);
  if (!key) return "unknown";
  if (key === "none" || key === "closed") return "foreign";
  let signed;
  try {
    signed = new Uint8Array([...(await digest({ "@context": copy["@context"], ...options })), ...(await digest(document))]);
  } catch {
    return "bad"; // a field we would never have signed
  }
  return verifySignature(signed, proofValue, key);
}
