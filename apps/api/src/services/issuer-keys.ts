import crypto from "crypto";
import { env } from "../env.js";
import { HttpError } from "../lib/http.js";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** "z" marks base58 (multibase), the form the standards use for keys and signatures. */
export function multibase(bytes: Buffer): string {
  let text = "";
  for (let n = BigInt(`0x${bytes.toString("hex")}`); n > 0n; n /= 58n) text = BASE58[Number(n % 58n)] + text;
  return "z" + "1".repeat(bytes.findIndex((b) => b !== 0)) + text;
}

/**
 * Each institution's Ed25519 key, derived from SIGNING_KEY so there is nothing secret in the database.
 * shortcut: SIGNING_KEY is replaced for every institution at once, move to a key vault when one institution needs its own.
 */
export function keyFor(issuerId: string, secret = env.SIGNING_KEY) {
  if (!secret) throw new HttpError(503, "Signed copies are not turned on here");
  const seed = Buffer.from(crypto.hkdfSync("sha256", secret, "", `provenance institution key\n${issuerId}`, 32));
  // The fixed header of a PKCS#8 Ed25519 private key, then the key itself.
  const privateKey = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
  const raw = Buffer.from(crypto.createPublicKey(privateKey).export({ format: "jwk" }).x!, "base64url");
  const publicKeyMultibase = multibase(Buffer.concat([Buffer.from([0xed, 0x01]), raw]));
  // did:web is an address: a checker turns it into https://<our site>/institutions/<id>/did.json
  const did = `did:web:${encodeURIComponent(new URL(env.FRONTEND_URL).host)}:institutions:${issuerId}`;
  return { did, keyId: `${did}#${publicKeyMultibase}`, publicKeyMultibase, privateKey };
}

/** Every key that counts, the current one first. They come from settings, so writing to the database cannot add one. */
export const keysFor = (issuerId: string) => [env.SIGNING_KEY, ...env.OLD_SIGNING_KEYS].map((secret) => keyFor(issuerId, secret));

/** The web app serves these at fixed addresses, because signed files point to them. */
export const publicFile = (issuerId: string, name: string) => `${new URL(env.FRONTEND_URL).origin}/institutions/${issuerId}/${name}`;
