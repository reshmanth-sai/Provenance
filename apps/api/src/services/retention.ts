import { prisma, type Prisma } from "@provenance/db";
import { env } from "../env.js";
import { log } from "../lib/log.js";
import { deleteObject } from "./file-storage.js";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Deletes uploaded files a set time after the institution decided. The credential, its check results and
 * the hash chain stay. Files that nobody has decided on are kept.
 */
export async function deleteOldFiles(days: number): Promise<number> {
  const cutoff = new Date(Date.now() - days * DAY);
  const due: Prisma.DocumentWhereInput = {
    filesDeletedAt: null,
    credentials: {
      some: { verificationRequests: { some: {} } },
      // An open request has no resolvedAt, so it never matches.
      every: { status: { not: "pending" }, verificationRequests: { every: { resolvedAt: { lt: cutoff } } } },
    },
  };
  let deleted = 0;
  for (const { id, storageKey, previewKeys } of await prisma.document.findMany({ where: due })) {
    // Marked first and on the same condition, so a request made this second cannot lose its file.
    const { count } = await prisma.document.updateMany({ where: { AND: [{ id }, due] }, data: { filesDeletedAt: new Date() } });
    if (count === 0) continue;
    try {
      for (const key of [storageKey, ...previewKeys]) await deleteObject(key);
      deleted++;
    } catch (error) {
      log.error(`[RETENTION] could not delete the files of ${id}, will try again:`, error);
      await prisma.document.update({ where: { id }, data: { filesDeletedAt: null } });
    }
  }
  return deleted;
}

async function cleanUp(): Promise<void> {
  const expired = { where: { expiresAt: { lt: new Date() } } };
  await prisma.session.deleteMany(expired);
  await prisma.emailToken.deleteMany(expired);
  await prisma.watch.deleteMany({ where: { checkedAt: { lt: new Date(Date.now() - 365 * DAY) } } });
  await prisma.alert.deleteMany({ where: { nextTryAt: null, createdAt: { lt: new Date(Date.now() - 90 * DAY) } } });
  if (env.DOCUMENT_RETENTION_DAYS) {
    const count = await deleteOldFiles(env.DOCUMENT_RETENTION_DAYS);
    if (count) log.info(`[RETENTION] deleted the files of ${count} documents`);
  }
}

/** On boot and once a day: rare enough to let a serverless database sleep. */
export function startCleanUp(): void {
  const run = () => cleanUp().catch((error) => log.error("[RETENTION] clean-up failed:", error));
  run();
  setInterval(run, DAY).unref();
}
