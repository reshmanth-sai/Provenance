import example from "../app/verify/[id]/example.json";
import { base58, checkProof, climb, line, utf8, type Checkable, type Outcomes } from "./proof";
import { sha256 } from "./seal";

/** Each step also does everything before it, as someone covering their tracks would. */
export const STEPS = ["nothing", "page", "entry", "summary", "signature"] as const;
export type Step = (typeof STEPS)[number];

const { key, ...REAL } = example as unknown as Checkable & { key: string };
const YEAR = 2023;

/**
 * Tampers with the example degree the way whoever runs the database could, then runs the check page's own checks on it.
 * `saved` compares the summary with the one that was published.
 */
export async function cheat(step: Step): Promise<Outcomes & { saved: "ok" | "bad" }> {
  const did = (s: Step) => STEPS.indexOf(step) >= STEPS.indexOf(s);
  const data = structuredClone(REAL);
  const integrity = data.integrity!;
  const [entry] = integrity.proof!.entries;
  const checkpoint = integrity.proof!.checkpoint!;
  let publicKey = key;

  if (did("page")) data.credential.year = YEAR;
  if (did("entry")) {
    entry.text = entry.text!.replace(`"year":${REAL.credential.year}`, `"year":${YEAR}`);
    integrity.fingerprint = await sha256(entry.text);
  }
  if (did("summary")) {
    const root = await climb(integrity.fingerprint!, integrity.events[0].position - 1, checkpoint.entries, entry.path!);
    checkpoint.statement = checkpoint.statement.replace(line(checkpoint.statement, "root"), root!);
  }
  if (did("signature")) {
    // The example's private key was thrown away, so a new pair stands in for the one Provenance would hold.
    const pair = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    publicKey = base58(new Uint8Array([0xed, 0x01, ...raw]));
    checkpoint.signature = base58(new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, utf8(checkpoint.statement))));
  }
  const saved = REAL.integrity!.proof!.checkpoint!.statement === checkpoint.statement ? "ok" : "bad";
  return { ...(await checkProof("example", data, publicKey)), saved };
}
