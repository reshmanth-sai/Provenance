import crypto from "crypto";
import type { prisma } from "@provenance/db";

/**
 * Deterministically serializes any JavaScript object or primitive into a stable JSON string.
 * Recursively sorts all object keys to ensure identical hash output regardless of key order.
 */
export function deterministicSerialize(obj: any): string {
  if (obj === null || typeof obj !== "object") {
    return JSON.stringify(obj);
  }

  if (Array.isArray(obj)) {
    return "[" + obj.map((item) => deterministicSerialize(item)).join(",") + "]";
  }

  const sortedKeys = Object.keys(obj).sort();
  const keyValPairs = sortedKeys.map((key) => {
    return JSON.stringify(key) + ":" + deterministicSerialize(obj[key]);
  });

  return "{" + keyValPairs.join(",") + "}";
}

/**
 * Computes SHA-256 hexadecimal hash over a string.
 */
export function sha256(data: string): string {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

export type ChainEventType = "issued" | "verified" | "rejected" | "revoked";

/** The client passed to an interactive prisma.$transaction callback. */
export type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export const CURRENT_HASH_VERSION = 2;
const KNOWN_HASH_VERSIONS = new Set([1, 2]);

export interface HashableEntry {
  hashVersion: number;
  seq: number;
  prevHash: string | null;
  issuerId: string;
  credentialId: string;
  eventType: string;
  createdBy: string;
  canonicalData: unknown;
}

/**
 * Hash of one chain entry.
 * v1 (legacy rows): SHA-256 of the canonical data only, so it did not commit to its position.
 * v2: covers every column a verifier relies on (position, previous hash, issuer, credential,
 *     event type, author) plus the canonical data, so editing any of them, or any earlier
 *     entry, breaks the chain.
 */
export function computeEntryHash(entry: HashableEntry): string {
  const data = deterministicSerialize(entry.canonicalData);
  if (entry.hashVersion === 1) return sha256(data);
  if (entry.hashVersion !== 2) throw new Error(`Unknown hashVersion ${entry.hashVersion}`);
  const header = deterministicSerialize({
    v: 2,
    seq: entry.seq,
    prevHash: entry.prevHash,
    issuerId: entry.issuerId,
    credentialId: entry.credentialId,
    eventType: entry.eventType,
    createdBy: entry.createdBy,
  });
  return sha256(`provenance-chain\n${header}\n${data}`);
}

/**
 * Appends an event to an issuer's chain. Must run inside the caller's transaction so the
 * event and the status change it records commit together or not at all.
 */
export async function appendChainEvent(
  tx: TxClient,
  issuerId: string,
  credentialId: string,
  eventType: ChainEventType,
  canonicalData: object,
  actorUserId: string
) {
  // Serialize writers per issuer so two appends can never read the same tip (64-bit lock key).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${issuerId}, 0))`;

  const tip = await tx.credentialEvent.findFirst({
    where: { issuerId },
    orderBy: { seq: "desc" },
    select: { seq: true, contentHash: true },
  });

  const seq = (tip?.seq ?? 0) + 1;
  const prevHash = tip?.contentHash ?? null;
  const contentHash = computeEntryHash({
    hashVersion: CURRENT_HASH_VERSION,
    seq,
    prevHash,
    issuerId,
    credentialId,
    eventType,
    createdBy: actorUserId,
    canonicalData,
  });

  return tx.credentialEvent.create({
    data: {
      credentialId,
      issuerId,
      eventType,
      canonicalData: canonicalData as any,
      contentHash,
      prevHash,
      seq,
      hashVersion: CURRENT_HASH_VERSION,
      createdBy: actorUserId,
    },
  });
}

export type ChainCheck = "valid" | "modified" | "depends_on_invalid" | "rewritten";

export interface VerifyChainResult {
  events: Array<{ id: string; eventType: string; result: ChainCheck }>;
  chainValid: boolean;
  firstBreak: string | null;
}

/**
 * Checks a chain given its events in seq order. Pure, so it can be tested without a database.
 * An entry is "modified" if its hash does not recompute, its prevHash does not point at the
 * previous entry, or its seq is out of order; everything after the first break is suspect.
 */
export function verifyEvents(
  events: Array<HashableEntry & { id: string; contentHash: string }>
): VerifyChainResult {
  const results: VerifyChainResult["events"] = [];
  let firstBreak: string | null = null;
  let expectedPrevHash: string | null = null;
  let seenV2 = false;

  events.forEach((event, index) => {
    if (firstBreak) {
      results.push({ id: event.id, eventType: event.eventType, result: "depends_on_invalid" });
      return;
    }
    // Legacy v1 entries may only appear before the first v2 entry: relabelling later
    // entries as v1 (a "downgrade") would strip their position binding.
    const versionOk = KNOWN_HASH_VERSIONS.has(event.hashVersion) && !(seenV2 && event.hashVersion === 1);
    if (event.hashVersion === 2) seenV2 = true;
    const ok =
      versionOk &&
      event.seq === index + 1 &&
      event.prevHash === expectedPrevHash &&
      computeEntryHash(event) === event.contentHash;

    if (ok) {
      expectedPrevHash = event.contentHash;
      results.push({ id: event.id, eventType: event.eventType, result: "valid" });
    } else {
      firstBreak = event.id;
      results.push({ id: event.id, eventType: event.eventType, result: "modified" });
    }
  });

  return { events: results, chainValid: firstBreak === null, firstBreak };
}

/**
 * Compares a chain that is valid by itself with its checkpoints, oldest first. Someone who controls the database can
 * rebuild every hash, or drop the newest entries, and the chain alone still looks right. The checkpoints do not.
 */
export function againstCheckpoints(
  result: VerifyChainResult,
  events: Array<{ contentHash: string }>,
  checkpoints: Array<{ seq: number; headHash: string }>,
  newestIsSigned: boolean
): VerifyChainResult {
  const broken = checkpoints.findIndex((c, i) =>
    events[c.seq - 1]?.contentHash !== c.headHash || (i === checkpoints.length - 1 && !newestIsSigned));
  if (!result.chainValid || broken === -1) return result;
  const trusted = checkpoints[broken - 1]?.seq ?? 0; // up to here the record still matches what was published
  return {
    chainValid: false,
    firstBreak: result.events[trusted]?.id ?? null, // null: the entries are gone
    events: result.events.map((e, i) => (i < trusted ? e : { ...e, result: "rewritten" })),
  };
}
