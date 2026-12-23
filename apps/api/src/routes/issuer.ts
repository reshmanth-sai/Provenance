import crypto from "crypto";
import { Router, Request, Response } from "express";
import { prisma, hashPassword, type Issuer } from "@provenance/db";
import { authenticateToken, requireRole, requireApprovedIssuer } from "../middleware/auth.js";
import { HttpError, sendError, validateBody } from "../lib/http.js";
import { approveBody, issueCredentialBody, rejectBody, revokeBody } from "../lib/schemas.js";
import { sendClaimEmail } from "../services/account.js";
import { tellGraduate } from "../services/notify.js";
import { appendChainEvent, verifyChain, verifyEvents } from "../services/hash-chain.js";
import { recordName } from "../services/holder.js";
import teamRoutes from "./team.js";
import { domainRecord, hasDomainRecord } from "../services/domain-proof.js";
import { getObject } from "../services/file-storage.js";
import { log } from "../lib/log.js";

const router = Router();

/** A document attached to one of the caller's own verification requests. */
async function requestDocument(req: Request) {
  const request = await prisma.verificationRequest.findFirst({
    where: { id: req.params.id as string, issuerId: req.issuer!.id },
    include: { credential: { include: { document: true } } },
  });
  const document = request?.credential.document;
  if (!document) throw new HttpError(404, "Document not found for this institution");
  if (document.filesDeletedAt) throw new HttpError(410, "This file was deleted because its retention period ended");
  return document;
}

/** Sent to a fetch with the Bearer header and shown from a blob: URL, so no token ever goes in a URL. */
async function sendFile(res: Response, key: string | undefined, type: string): Promise<void> {
  const file = key ? await getObject(key) : null;
  if (!file) throw new HttpError(404, "The document file is missing from storage");
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Disposition", `inline; filename="${key}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(file);
}

const domainProof = (issuer: Issuer) => ({
  institution: issuer.name,
  domain: issuer.domain,
  status: issuer.status,
  verifiedAt: issuer.domainVerifiedAt,
  record: domainRecord(issuer),
});

async function ownIssuer(userId: string): Promise<Issuer> {
  const link = await prisma.issuerUser.findFirst({ where: { userId }, include: { issuer: true } });
  if (!link) throw new HttpError(403, "No institution is linked to this account");
  return link.issuer;
}

/** The domain proof comes before approval, so these two routes also serve institutions still waiting for it. */
router.get("/domain", authenticateToken, requireRole("issuer_staff"), async (req: Request, res: Response): Promise<void> => {
  try {
    res.status(200).json(domainProof(await ownIssuer(req.user!.id)));
  } catch (error) {
    sendError(res, error, "Failed to load the domain proof");
  }
});

router.post("/domain/verify", authenticateToken, requireRole("issuer_staff"), async (req: Request, res: Response): Promise<void> => {
  try {
    const issuer = await ownIssuer(req.user!.id);
    if (issuer.status === "rejected") throw new HttpError(409, "This application was not approved. Apply again to restart.");
    if (!issuer.domainVerifiedAt) {
      const found = await hasDomainRecord(issuer).catch((error) => {
        log.warn(`[DOMAIN] lookup for ${issuer.domain} failed:`, error);
        throw new HttpError(503, "DNS did not answer properly. Please try again in a few minutes.");
      });
      if (!found) {
        throw new HttpError(409, "The record was not found, or its value is different. New records can take a few hours to appear.");
      }
      issuer.domainVerifiedAt = new Date();
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.issuer.updateMany({
          where: { id: issuer.id, domainVerifiedAt: null },
          data: { domainVerifiedAt: issuer.domainVerifiedAt, reservedDomain: issuer.domain },
        });
        if (count === 0) return;
        await tx.auditLog.create({
          data: { actorId: req.user!.id, action: "verify_domain", targetType: "Issuer", targetId: issuer.id, metadata: { domain: issuer.domain } },
        });
      });
    }
    res.status(200).json(domainProof(issuer));
  } catch (error) {
    const taken = (error as { code?: string }).code === "P2002";
    sendError(res, taken ? new HttpError(409, "Another application has already proved this domain. Ask a colleague to invite you.") : error, "Failed to check the domain");
  }
});

// All following routes strictly require standard Authorization: Bearer <token> header
router.use(authenticateToken, requireRole("issuer_staff"), requireApprovedIssuer);
router.use("/team", teamRoutes);

// GET /issuer/verification-requests/:id/document: the candidate's original file.
router.get("/verification-requests/:id/document", async (req: Request, res: Response): Promise<void> => {
  try {
    const document = await requestDocument(req);
    await sendFile(res, document.storageKey, document.originalMimeType);
  } catch (error) {
    sendError(res, error, "Failed to load the document");
  }
});

// GET /issuer/verification-requests/:id/pages/:page: one page of a PDF as an image, from 1.
router.get("/verification-requests/:id/pages/:page", async (req: Request, res: Response): Promise<void> => {
  try {
    const document = await requestDocument(req);
    await sendFile(res, document.previewKeys[Number(req.params.page) - 1], "image/jpeg");
  } catch (error) {
    sendError(res, error, "Failed to load the page");
  }
});

/**
 * GET /issuer/verification-requests
 * Returns all verification requests scoped strictly to caller's issuer
 */
router.get("/verification-requests", async (req: Request, res: Response): Promise<void> => {
  const issuerId = req.issuer!.id;

  try {
    const requests = await prisma.verificationRequest.findMany({
      where: { issuerId },
      include: {
        credential: {
          include: {
            document: {
              include: {
                analyses: true,
              },
            },
          },
        },
        candidate: {
          include: {
            profile: true,
          },
        },
      },
      orderBy: { requestedAt: "desc" },
    });

    res.status(200).json({ verificationRequests: requests });
  } catch (error) {
    log.error("Error fetching verification requests:", error);
    res.status(500).json({ error: "Failed to retrieve verification requests" });
  }
});

/**
 * GET /issuer/verification-requests/:id
 * Returns a single verification request with full candidate, credential, document, and analysis signals.
 * Strictly scoped to the caller's issuer.
 */
router.get("/verification-requests/:id", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  const issuerId = req.issuer!.id;
  const { id } = req.params;

  try {
    const request = await prisma.verificationRequest.findFirst({
      where: { id, issuerId },
      include: {
        credential: {
          include: {
            document: {
              include: {
                analyses: true,
              },
            },
          },
        },
        candidate: {
          include: {
            profile: true,
          },
        },
      },
    });

    if (!request) {
      res.status(404).json({ error: "Verification request not found for this institution" });
      return;
    }

    res.status(200).json({ verificationRequest: request });
  } catch (error) {
    log.error("Error fetching verification request detail:", error);
    res.status(500).json({ error: "Failed to retrieve verification request" });
  }
});

/**
 * GET /issuer/credentials
 * Returns all credentials issued or verified by the caller's institution.
 */
router.get("/credentials", async (req: Request, res: Response): Promise<void> => {
  const issuerId = req.issuer!.id;

  try {
    const credentials = await prisma.credential.findMany({
      where: { issuerId },
      include: {
        candidate: {
          select: {
            id: true,
            email: true,
            profile: {
              select: {
                name: true,
                publicUsername: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({ credentials });
  } catch (error) {
    log.error("Error fetching issuer credentials roster:", error);
    res.status(500).json({ error: "Failed to fetch credentials roster" });
  }
});

/**
 * POST /issuer/verification-requests/:id/approve
 * The reviewer supplies the name on their own records: a graduate can edit their profile name.
 * In one transaction: claim the pending request, mark the credential verified, append the chain event.
 * A double click or two reviewers at once can only ever approve once.
 */
router.post("/verification-requests/:id/approve", validateBody(approveBody), async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  const { id } = req.params;
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;
  const holder = recordName(req.body.holderName);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.verificationRequest.updateMany({
        where: { id, issuerId, status: "pending" },
        data: { status: "approved", resolvedAt: new Date(), resolvedBy: actorUserId },
      });
      if (claimed.count === 0) {
        throw new HttpError(409, "This request is not pending (already decided, or not found for your institution)");
      }

      const verificationRequest = await tx.verificationRequest.findUniqueOrThrow({ where: { id } });
      // Only a credential still awaiting review moves; a revoked one must never come back.
      const moved = await tx.credential.updateMany({
        where: { id: verificationRequest.credentialId, status: "pending" },
        data: { status: "verified", ...holder.row },
      });
      if (moved.count === 0) {
        throw new HttpError(409, "The credential is no longer awaiting review");
      }
      const credential = await tx.credential.findUniqueOrThrow({ where: { id: verificationRequest.credentialId } });

      const chainEvent = await appendChainEvent(tx, issuerId, credential.id, "verified", {
        credentialId: credential.id,
        issuerId,
        candidateId: credential.candidateId,
        holderHash: holder.holderHash,
        credentialType: credential.credentialType,
        credentialTitle: credential.credentialTitle,
        issueDate: credential.issueDate ? credential.issueDate.toISOString() : null,
        certificateNumber: credential.certificateNumber,
        source: credential.source,
        verifiedAt: new Date().toISOString(),
        verifiedBy: actorUserId,
      }, actorUserId);

      return { credential, verificationRequest, chainEvent };
    });

    tellGraduate(result.credential.candidateId, "confirmed", req.issuer!.name, result.credential);
    res.status(200).json({
      message: "Verification request approved and recorded to tamper-evident hash chain",
      ...result,
    });
  } catch (error) {
    sendError(res, error, "Failed to approve verification request");
  }
});

/**
 * POST /issuer/verification-requests/:id/reject
 * Rejects a pending request with a stored reason. No chain event is created.
 */
router.post("/verification-requests/:id/reject", validateBody(rejectBody), async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  const { id } = req.params;
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;
  const { rejectionReason } = req.body;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.verificationRequest.updateMany({
        where: { id, issuerId, status: "pending" },
        data: { status: "rejected", resolvedAt: new Date(), resolvedBy: actorUserId, rejectionReason },
      });
      if (claimed.count === 0) {
        throw new HttpError(409, "This request is not pending (already decided, or not found for your institution)");
      }
      const verificationRequest = await tx.verificationRequest.findUniqueOrThrow({ where: { id } });
      // Only a credential still awaiting review moves; a revoked one must never come back.
      const moved = await tx.credential.updateMany({
        where: { id: verificationRequest.credentialId, status: "pending" },
        data: { status: "rejected" },
      });
      if (moved.count === 0) {
        throw new HttpError(409, "The credential is no longer awaiting review");
      }
      const credential = await tx.credential.findUniqueOrThrow({ where: { id: verificationRequest.credentialId } });
      return { credential, verificationRequest };
    });

    tellGraduate(result.credential.candidateId, "refused", req.issuer!.name, result.credential, rejectionReason);
    res.status(200).json({ message: "Verification request rejected", ...result });
  } catch (error) {
    sendError(res, error, "Failed to reject verification request");
  }
});

/**
 * POST /issuer/credentials (Direct Issuance)
 * Issues a new credential directly from the institution, appending an 'issued' chain event.
 */
router.post("/credentials", validateBody(issueCredentialBody), async (req: Request, res: Response): Promise<void> => {
  const { candidateEmail: cleanEmail, credentialType, credentialTitle, certificateNumber, holderName } = req.body;
  const holder = recordName(holderName);
  const parsedIssueDate: Date = req.body.issueDate ?? new Date();
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;

  try {
    const placeholderHash = await hashPassword(crypto.randomUUID());

    const { candidate, credential, chainEvent } = await prisma.$transaction(async (tx) => {
      // Find the candidate, or provision one, inside the same transaction so a failure leaves no orphan account.
      let candidate = await tx.user.findUnique({ where: { email: cleanEmail } });
      if (candidate && candidate.role !== "candidate") {
        throw new HttpError(409, "That email belongs to a staff or admin account, not a candidate");
      }
      if (!candidate) {
        candidate = await tx.user.create({
          data: { email: cleanEmail, passwordHash: placeholderHash, role: "candidate" },
        });
        await tx.candidateProfile.create({
          data: {
            userId: candidate.id,
            publicUsername: `candidate_${candidate.id.substring(0, 8)}`,
            name: holderName,
          },
        });
      } else if (!candidate.emailVerifiedAt) {
        // Whoever registered this address never proved they own it. Lock them out, so only the
        // person who receives the claim email can open the account.
        await tx.user.update({ where: { id: candidate.id }, data: { passwordHash: placeholderHash } });
        await tx.session.deleteMany({ where: { userId: candidate.id } });
        await tx.emailToken.deleteMany({ where: { userId: candidate.id } });
        await tx.pushDevice.deleteMany({ where: { userId: candidate.id } });
        // Showing the name is the owner's choice, not the choice of whoever registered first.
        await tx.candidateProfile.updateMany({ where: { userId: candidate.id }, data: { showName: false } });
      }

      const credential = await tx.credential.create({
        data: {
          candidateId: candidate.id,
          issuerId,
          source: "issuer_issued",
          status: "verified",
          credentialType,
          credentialTitle,
          issueDate: parsedIssueDate,
          certificateNumber,
          ...holder.row,
        },
      });
      const chainEvent = await appendChainEvent(tx, issuerId, credential.id, "issued", {
        credentialId: credential.id,
        issuerId,
        candidateId: candidate.id,
        holderHash: holder.holderHash,
        credentialType: credential.credentialType,
        credentialTitle: credential.credentialTitle,
        issueDate: parsedIssueDate.toISOString(),
        certificateNumber: credential.certificateNumber,
        source: "issuer_issued",
        issuedAt: new Date().toISOString(),
        issuedBy: actorUserId,
      }, actorUserId);
      return { candidate, credential, chainEvent };
    });
    if (!candidate.emailVerifiedAt) {
      // The credential is already on the chain, so a mail problem must not report failure.
      await sendClaimEmail(candidate, req.issuer!.name, credentialTitle).catch((e) => log.error("Claim email error:", e));
    } else tellGraduate(candidate.id, "issued", req.issuer!.name, credential);

    res.status(201).json({
      message: "Credential directly issued and committed to hash chain",
      credential,
      chainEvent,
    });
  } catch (error) {
    sendError(res, error, "Failed to directly issue credential");
  }
});

/**
 * POST /issuer/credentials/:id/revoke
 * In one transaction: flip verified -> revoked (only once) and append the revoked chain event.
 */
router.post("/credentials/:id/revoke", validateBody(revokeBody), async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  const { id } = req.params;
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;
  const reason = req.body.reason ?? "Revoked by issuing authority";

  try {
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.credential.updateMany({
        where: { id, issuerId, status: "verified" },
        data: { status: "revoked" },
      });
      if (claimed.count === 0) {
        throw new HttpError(409, "Only a verified credential of your institution can be revoked");
      }
      const credential = await tx.credential.findUniqueOrThrow({ where: { id } });
      const chainEvent = await appendChainEvent(tx, issuerId, credential.id, "revoked", {
        credentialId: credential.id,
        issuerId,
        candidateId: credential.candidateId,
        revokedAt: new Date().toISOString(),
        revokedBy: actorUserId,
        reason,
      }, actorUserId);
      return { credential, chainEvent };
    });

    // The reason is the institution's own note, so the graduate is not sent it.
    tellGraduate(result.credential.candidateId, "withdrawn", req.issuer!.name, result.credential);
    res.status(200).json({ message: "Credential revoked and recorded to hash chain", ...result });
  } catch (error) {
    sendError(res, error, "Failed to revoke credential");
  }
});

/**
 * GET /issuer/chain-audit
 * Wraps verifyChain(issuerId) returning the full sequential event list with positions and results.
 * Scoped strictly to the caller's own approved institution.
 */
router.get("/chain-audit", async (req: Request, res: Response): Promise<void> => {
  const issuerId = req.issuer!.id;

  try {
    const rawEvents = await prisma.credentialEvent.findMany({
      where: { issuerId },
      orderBy: { seq: "asc" },
    });

    const auditResult = verifyEvents(rawEvents);

    // Map audit validation results back onto full event list
    const resultMap = new Map(auditResult.events.map((e) => [e.id, e.result]));

    const enrichedEvents = rawEvents.map((evt) => ({
      id: evt.id,
      position: evt.seq,
      hashVersion: evt.hashVersion,
      eventType: evt.eventType,
      credentialId: evt.credentialId,
      contentHash: evt.contentHash,
      prevHash: evt.prevHash,
      createdAt: evt.createdAt,
      createdBy: evt.createdBy,
      canonicalData: evt.canonicalData,
      result: resultMap.get(evt.id) || "valid",
    }));

    res.status(200).json({
      issuerId,
      institutionName: req.issuer!.name,
      algorithm: "SHA-256",
      legacyEvents: rawEvents.filter((e) => e.hashVersion === 1).length,
      chainValid: auditResult.chainValid,
      firstBreak: auditResult.firstBreak,
      totalEvents: enrichedEvents.length,
      events: enrichedEvents,
    });
  } catch (error) {
    log.error("Error auditing hash chain:", error);
    res.status(500).json({ error: "Failed to audit hash chain" });
  }
});

/**
 * GET /issuer/chain/verify
 * Cryptographically audits and verifies the issuer's complete hash chain
 */
router.get("/chain/verify", async (req: Request, res: Response): Promise<void> => {
  const issuerId = req.issuer!.id;

  try {
    const auditResult = await verifyChain(issuerId);
    res.status(200).json(auditResult);
  } catch (error) {
    log.error("Error verifying hash chain:", error);
    res.status(500).json({ error: "Failed to verify hash chain" });
  }
});

export default router;
