import crypto from "crypto";
import { prisma } from "@provenance/db";
import { env } from "../env.js";
import { log } from "../lib/log.js";
import { againstCheckpoints, entryText, verifyEvents, type HashableEntry } from "./hash-chain.js";
import { treePath, treeRoot } from "./merkle.js";
import { keyFor, multibase, publicFile } from "./issuer-keys.js";
import { recordSecurityEvent } from "./security-logger.js";
import { readReply, timestampQuery } from "./timestamp.js";

const HOUR = 60 * 60 * 1000;
const PAGE = 50;

/** Plain text, so anyone can check the signature and the timestamp with ordinary tools. */
const summary = (seq: number, headHash: string) => `entries ${seq}\nfingerprint ${headHash}\n`;

/** Loads an institution's record, checks it, and compares it with every checkpoint. */
export async function verifyChain(issuerId: string) {
  // Checkpoints first: one made while the entries load would cover entries not loaded yet.
  const checkpoints = await prisma.checkpoint.findMany({
    where: { issuerId }, orderBy: { seq: "asc" }, select: { seq: true, headHash: true, statement: true, signature: true },
  });
  const entries = await prisma.credentialEvent.findMany({ where: { issuerId }, orderBy: { seq: "asc" } });

  // The newest one vouches for everything before it, so its signature is the one that matters.
  const newest = checkpoints[checkpoints.length - 1];
  let signed = true;
  if (newest && env.SIGNING_KEY) {
    const { privateKey } = keyFor(issuerId);
    // Ed25519 always gives the same signature for the same text and key.
    signed = newest.statement.includes(`\n${summary(newest.seq, newest.headHash)}`) &&
      newest.signature === multibase(crypto.sign(null, Buffer.from(newest.statement), privateKey));
  }
  return { ...againstCheckpoints(verifyEvents(entries), entries, checkpoints, signed), entries };
}

/** Asks the outside service to sign the statement's fingerprint with the time. */
async function stamp(issuerId: string, seq: number, statement: string): Promise<void> {
  const hash = crypto.createHash("sha256").update(statement).digest();
  const { query, nonce } = timestampQuery(hash);
  const res = await fetch(env.TIMESTAMP_URL!, {
    method: "POST",
    headers: { "Content-Type": "application/timestamp-query" },
    body: new Uint8Array(query),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`The timestamp service answered ${res.status}`);
  const reply = Buffer.from(await res.arrayBuffer());
  await prisma.checkpoint.update({
    where: { issuerId_seq: { issuerId, seq } },
    data: { stamp: reply, stampedAt: readReply(reply, hash, nonce), stampedBy: new URL(env.TIMESTAMP_URL!).hostname },
  });
}

async function checkpoint(issuerId: string): Promise<void> {
  const { entries, chainValid, firstBreak } = await verifyChain(issuerId);
  if (!chainValid) {
    // Signing now would vouch for the changed record.
    await recordSecurityEvent({ action: "record_does_not_match", severity: "security_alert", targetType: "Issuer", targetId: issuerId, metadata: { firstBreak } });
    return;
  }
  const last = entries[entries.length - 1];
  // Version 1 hashes cover only the credential's own data, so a proof next to one would let people test guesses. They only come first.
  if (!last || entries[0].hashVersion === 1) return;

  const { seq, contentHash: headHash } = last;
  const where = { issuerId_seq: { issuerId, seq } };
  let row = await prisma.checkpoint.findUnique({ where });
  if (!row) {
    const { keyId, privateKey } = keyFor(issuerId);
    const createdAt = new Date();
    const statement = `provenance checkpoint v1\nkey ${keyId}\nmade ${createdAt.toISOString()}\n${summary(seq, headHash)}root ${treeRoot(entries.map((e) => e.contentHash))}\n`;
    const signature = multibase(crypto.sign(null, Buffer.from(statement), privateKey));
    // Another copy of this server may have made it a moment ago; then that one stands.
    await prisma.checkpoint.createMany({ data: [{ issuerId, seq, headHash, statement, signature, createdAt }], skipDuplicates: true });
    row = await prisma.checkpoint.findUniqueOrThrow({ where });
  }
  // A failed timestamp is asked for again next time.
  if (env.TIMESTAMP_URL && !row.stamp) await stamp(issuerId, seq, row.statement);
}

/** One checkpoint for every record that changed. Unchanged records are still checked, so a rewrite raises an alert within the hour. */
export async function makeCheckpoints(): Promise<void> {
  const issuers = await prisma.issuer.findMany({ where: { status: "approved", credentialEvents: { some: {} } }, select: { id: true } });
  for (const { id } of issuers) await checkpoint(id).catch((error) => log.error(`[CHECKPOINT] ${id} failed:`, error));
}

export function startCheckpoints(): void {
  if (!env.SIGNING_KEY) return;
  const run = () => void makeCheckpoints().catch((error) => log.error("[CHECKPOINT] run failed:", error));
  run();
  setInterval(run, HOUR).unref();
}

/**
 * What a browser needs to redo the checks for some entries: the text behind each hash, and the way from each hash to the
 * first signed checkpoint that covers them all. `entries` is the institution's whole record, already checked.
 */
export async function proofFor(issuerId: string, own: number[], entries: Array<HashableEntry & { contentHash: string }>) {
  const found = await prisma.checkpoint.findFirst({ where: { issuerId, seq: { gte: Math.max(...own) } }, orderBy: { seq: "asc" } });
  const covered = found && entries.slice(0, found.seq).map((e) => e.contentHash);
  return {
    checkpoint: found && {
      madeAt: found.createdAt,
      entries: found.seq,
      stampedBy: found.stampedBy,
      statement: found.statement,
      signature: found.signature,
      address: `${publicFile(issuerId, "checkpoints.json")}?before=${found.seq + 1}`,
    },
    entries: own.map((seq) => ({
      text: entries[seq - 1].hashVersion === 3 ? entryText(entries[seq - 1]) : null,
      path: covered && treePath(covered, seq - 1),
    })),
  };
}

/** Public, newest first. Anyone who keeps a copy can hold the institution, and us, to it. */
export async function listCheckpoints(issuerId: string, { before }: { before?: unknown }) {
  const limit = Number(before);
  const rows = await prisma.checkpoint.findMany({
    where: { issuerId, ...(Number.isInteger(limit) && limit > 0 && limit < 2 ** 31 && { seq: { lt: limit } }) },
    orderBy: { seq: "desc" },
    take: PAGE,
  });
  return {
    key: publicFile(issuerId, "did.json"),
    checkpoints: rows.map((c) => ({
      entries: c.seq,
      fingerprint: c.headHash,
      statement: c.statement,
      signature: c.signature,
      timestamp: c.stamp && { from: c.stampedBy, at: c.stampedAt, reply: Buffer.from(c.stamp).toString("base64") },
    })),
    older: rows.length === PAGE ? `${publicFile(issuerId, "checkpoints.json")}?before=${rows[PAGE - 1].seq}` : null,
  };
}
