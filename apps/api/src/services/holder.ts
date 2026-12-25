import crypto from "crypto";
import type { Credential } from "@provenance/db";
import { sha256 } from "./hash-chain.js";

/** A name as plain lowercase words, without Latin accents. Letters of every script count. */
const nameTokens = (name: string): string[] =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

/** True if the names are the same, or one contains every word of the other (ignoring initials). */
export function compareNames(parsedName: string, candidateName: string): boolean {
  const [parsed, candidate] = [nameTokens(parsedName), nameTokens(candidateName)];
  if (parsed.length === 0 || candidate.length === 0) return false;
  if (parsed.join(" ") === candidate.join(" ")) return true;

  const [a, b] = [parsed, candidate].map((words) => words.filter((w) => w.length >= 2));
  if (a.length === 0 || b.length === 0) return false;
  return a.every((w) => candidate.includes(w)) || b.every((w) => parsed.includes(w));
}

const hashName = (name: string, salt: string) => sha256(`${salt}\n${name}`);

/** The name goes in the credential row, and only its salted hash in the permanent chain, so it can still be erased. */
export function recordName(holderName: string) {
  const holderSalt = crypto.randomBytes(16).toString("hex");
  return { row: { holderName, holderSalt }, holderHash: hashName(holderName, holderSalt) };
}

/**
 * True if the row still says what the institution wrote in the chain. The chain protects its own
 * entries; this protects what we show next to them. `events` are the credential's own, in order.
 */
export function matchesRecord(c: Credential, events: Array<{ eventType: string; canonicalData: unknown }>): boolean {
  if (events.length === 0) return false;
  const written = events[0].canonicalData as Record<string, unknown>;
  return (
    written.credentialTitle === c.credentialTitle &&
    written.credentialType === c.credentialType &&
    (written.issueDate === undefined || written.issueDate === (c.issueDate?.toISOString() ?? null)) &&
    (events[events.length - 1].eventType === "revoked") === (c.status === "revoked") &&
    (c.holderName === null || written.holderHash === hashName(c.holderName, c.holderSalt ?? ""))
  );
}

/** Leaving out a middle name is fine. Adding a word is not, or a page could carry two people's names. */
export function isShortFormOf(shown: string, recorded: string): boolean {
  const [a, b] = [nameTokens(shown), nameTokens(recorded)];
  if (a.join(" ") === b.join(" ")) return a.length > 0;
  const words = a.filter((t) => t.length >= 2);
  return words.length > 0 && words.every((t) => b.includes(t));
}
