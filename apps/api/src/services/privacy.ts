import { prisma } from "@provenance/db";
import { HttpError } from "../lib/http.js";
import { deleteObject } from "./file-storage.js";

/** Holds recorded degrees whose graduate left. Shared, so nothing we show links one person's degrees. Not an email address, so nobody can register or sign in as it. */
const NOBODY = { email: "(deleted account)", passwordHash: "!", role: "candidate" } as const;

/** Everything we hold about one graduate, except secrets we only keep as hashes, and what would name someone else. */
export async function everythingAbout(userId: string) {
  const { profile, documents, credentials, sessions, apiKeys, alertAddress, _count, ...account } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true, email: true, emailVerifiedAt: true, createdAt: true, decisionEmails: true,
      profile: { select: { publicUsername: true, name: true, headline: true, bio: true, avatarUrl: true, showName: true } },
      documents: {
        orderBy: { uploadedAt: "asc" },
        select: {
          id: true, originalMimeType: true, rawFileHash: true, metadata: true, uploadedAt: true, pageCount: true, filesDeletedAt: true,
          analyses: { select: { signalType: true, signalValue: true, severity: true, createdAt: true } },
          issuerLookups: { select: { connectorId: true, code: true, outcome: true, checkedAt: true } },
        },
      },
      credentials: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true, credentialTitle: true, credentialType: true, status: true, source: true, claimedIssuerName: true, issueDate: true, certificateNumber: true, holderName: true, documentId: true, createdAt: true,
          issuer: { select: { name: true, domain: true } },
          verificationRequests: { select: { status: true, requestedAt: true, resolvedAt: true, rejectionReason: true } },
          credentialEvents: { orderBy: { seq: "asc" }, select: { eventType: true, seq: true, createdAt: true, contentHash: true } },
          watches: { select: { checkedAt: true } }, // when, not who
        },
      },
      sessions: { select: { createdAt: true, expiresAt: true } },
      apiKeys: { select: { name: true, ending: true, createdAt: true, lastUsedAt: true } },
      alertAddress: { select: { url: true, createdAt: true, watches: { select: { credentialId: true, checkedAt: true } } } },
      _count: { select: { pushDevices: true } },
    },
  });
  const securityLog = await prisma.auditLog.findMany({ where: { actorId: userId }, orderBy: { createdAt: "asc" }, select: { action: true, ipAddress: true, metadata: true, createdAt: true } });
  return {
    madeAt: new Date(), account, profile, documents,
    degrees: credentials.map(({ watches, ...c }) => ({ ...c, companyChecksKept: watches })),
    signIns: sessions, devicesWithNotifications: _count.pushDevices, keys: apiKeys, withdrawalAlerts: alertAddress, securityLog,
  };
}

/**
 * Deletes the account and its files. An entry in an institution's record can't be removed without breaking the record,
 * so those degrees stay, without a name or an owner.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const files = await prisma.document.findMany({ where: { candidateId: userId }, select: { storageKey: true, previewKeys: true, analysisStatus: true } });
  // The worker could still be writing page images, which nothing would point to afterwards.
  if (files.some((f) => f.analysisStatus === "processing")) throw new HttpError(409, "We’re still checking a file you uploaded. Try again in a minute");
  // Files first: if storage fails the account is still there, and trying again finishes the job.
  for (const { storageKey, previewKeys } of files) for (const key of [storageKey, ...previewKeys]) await deleteObject(key);

  await prisma.$transaction(async (tx) => {
    const recorded = { candidateId: userId, credentialEvents: { some: {} } };
    if (await tx.credential.count({ where: recorded })) {
      const nobody = await tx.user.upsert({ where: { email: NOBODY.email }, create: NOBODY, update: {} });
      await tx.credential.updateMany({ where: recorded, data: { candidateId: nobody.id, holderName: null, holderSalt: null, certificateNumber: null, documentId: null } });
    }
    // Takes the rest with it: profile, uploads, requests, sessions, keys, alerts and devices. If an institution answers
    // a request at this moment, the database refuses and nothing changes.
    await tx.user.delete({ where: { id: userId } });
  });
}
