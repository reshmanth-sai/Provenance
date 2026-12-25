import fs from "fs";
import os from "os";
import path from "path";
import { prisma } from "@provenance/db";
import { runDocumentAnalysisPipeline } from "./analysis-pipeline.js";
import { getObject, putObject } from "./file-storage.js";
import { renderPages } from "./previews.js";
import { log } from "../lib/log.js";

/**
 * Background document analysis. The queue is the Document table itself, so queued work survives
 * a restart and several API instances can share it. It never polls: an upload, a retry or a
 * restart wakes it, which lets a serverless database go to sleep when nobody is uploading.
 */
const CONCURRENCY = 2; // each job can run pdftoppm and tesseract; two fit a small container
const MAX_ATTEMPTS = 3;
const LEASE_MS = 5 * 60 * 1000; // longer than every timeout in the pipeline added up
const RETRY_MS = process.env.NODE_ENV === "test" ? 50 : 10_000;

let running = 0;
let stopped = false;
let wakeAgain = false; // work arrived while every worker was busy, perhaps just after its last look at the queue
const idleWaiters: Array<() => void> = [];

/** Takes the oldest queued document, or one whose worker died. SKIP LOCKED stops two workers taking the same one. */
async function claimNext(): Promise<{ id: string; attempt: number } | undefined> {
  const [job] = await prisma.$queryRaw<Array<{ id: string; attempt: number }>>`
    UPDATE "Document"
    SET "analysisStatus" = 'processing',
        "analysisAttempts" = "analysisAttempts" + 1,
        "analysisStartedAt" = now() AT TIME ZONE 'utc'
    WHERE "id" = (
      SELECT "id" FROM "Document"
      WHERE "analysisAttempts" < ${MAX_ATTEMPTS}
        AND ("analysisStatus" = 'queued'
          OR ("analysisStatus" = 'processing'
            AND "analysisStartedAt" < (now() AT TIME ZONE 'utc') - ${LEASE_MS} * interval '1 millisecond'))
      ORDER BY "uploadedAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING "id", "analysisAttempts" AS "attempt"`;
  return job;
}

async function analyse(id: string, attempt: number): Promise<void> {
  const document = await prisma.document.findUniqueOrThrow({
    where: { id },
    include: { credentials: true, candidate: { include: { profile: true } } },
  });
  const [credential] = document.credentials;
  const fileBuffer = await getObject(document.storageKey);
  if (!credential || !fileBuffer) throw new Error(credential ? "stored file is missing" : "document has no credential");

  // pdftoppm and tesseract read from disk, wherever the original is stored.
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "provenance-"));
  try {
    const filePath = path.join(dir, path.basename(document.storageKey));
    await fs.promises.writeFile(filePath, fileBuffer);

    const result = await runDocumentAnalysisPipeline({
      file: { filePath, mimeType: document.originalMimeType, rawFileHash: document.rawFileHash },
      fileBuffer,
      candidateName: document.candidate.profile?.name ?? "",
      candidateId: document.candidateId,
      documentId: id,
      claimedIssuerName: credential.claimedIssuerName ?? "",
      credentialType: credential.credentialType,
      credentialTitle: credential.credentialTitle,
      issueDate: credential.issueDate,
      certificateNumber: credential.certificateNumber,
      issuerId: credential.issuerId,
    });

    const rendered = document.originalMimeType === "application/pdf" ? await renderPages(filePath, dir) : null;
    // Same names on every attempt, so a retry overwrites instead of leaving files behind.
    const previewKeys = (rendered?.pages ?? []).map((_, i) => `${path.parse(document.storageKey).name}-page-${i + 1}.jpg`);
    for (const [i, page] of (rendered?.pages ?? []).entries()) await putObject(previewKeys[i], page, "image/jpeg");

    await prisma.$transaction(async (tx) => {
      // Only the current attempt may write: a worker that lost its lease must not add a second set of results.
      const { count } = await tx.document.updateMany({
        where: { id, analysisStatus: "processing", analysisAttempts: attempt },
        data: {
          analysisStatus: "done",
          metadata: result.metadata,
          canonicalContentHash: result.canonicalContentHash,
          phash: result.phash,
          previewKeys,
          pageCount: rendered?.pageCount,
          ocrConfidence: result.ocrConfidence,
        },
      });
      if (count === 0) return;
      await tx.documentAnalysis.createMany({
        data: result.analyses.map(({ signalType, signalValue, severity }) => ({ documentId: id, signalType, signalValue, severity })),
      });
    });
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

async function worker(): Promise<void> {
  for (let job; !stopped && (job = await claimNext()); ) {
    const { id, attempt } = job;
    try {
      await analyse(id, attempt);
    } catch (error) {
      const failed = attempt >= MAX_ATTEMPTS;
      log.error(`[ANALYSIS] ${id} attempt ${attempt}/${MAX_ATTEMPTS} failed:`, error);
      await prisma.document.updateMany({
        where: { id, analysisStatus: "processing", analysisAttempts: attempt },
        data: { analysisStatus: failed ? "failed" : "queued" },
      });
      // Come back later instead of burning every attempt during a short storage or database outage.
      if (!failed) {
        setTimeout(wakeAnalysisQueue, RETRY_MS * attempt).unref();
        return;
      }
    }
  }
}

/** Starts workers if there is room. Safe to call at any time. */
export function wakeAnalysisQueue(): void {
  if (running >= CONCURRENCY) wakeAgain = true;
  while (!stopped && running < CONCURRENCY) {
    running++;
    worker()
      .catch((error) => {
        log.error("[ANALYSIS] queue error:", error);
        recoverLater(); // the database was unreachable, so a job may be stuck until its lease runs out
      })
      .finally(() => {
        running--;
        if (wakeAgain) {
          wakeAgain = false;
          wakeAnalysisQueue();
        }
        if (running === 0) idleWaiters.splice(0).forEach((resolve) => resolve());
      });
  }
}

/** On boot: pick up work left behind by a crash, now and again once its lease has run out. */
export async function recoverAnalysisQueue(): Promise<void> {
  // A file that takes the process down every time must not be retried forever.
  await prisma.document.updateMany({
    where: {
      analysisStatus: "processing",
      analysisAttempts: { gte: MAX_ATTEMPTS },
      analysisStartedAt: { lt: new Date(Date.now() - LEASE_MS) },
    },
    data: { analysisStatus: "failed" },
  });
  wakeAnalysisQueue();
}

function recover(): void {
  recoverAnalysisQueue().catch((error) => {
    log.error("[ANALYSIS] recovery failed:", error);
    recoverLater();
  });
}

function recoverLater(): void {
  setTimeout(recover, LEASE_MS + 10_000).unref();
}

export function startAnalysisQueue(): void {
  recover();
  recoverLater();
}

/** Takes no new work and resolves when the current jobs are finished. */
export function stopAnalysisQueue(): Promise<void> {
  stopped = true;
  return running === 0 ? Promise.resolve() : new Promise((resolve) => idleWaiters.push(resolve));
}
