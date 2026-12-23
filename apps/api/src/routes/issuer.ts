import fs from "fs";
import crypto from "crypto";
import { Router, Request, Response } from "express";
import { prisma, hashPassword } from "@provenance/db";
import { authenticateToken, requireRole, requireApprovedIssuer } from "../middleware/auth.js";
import { appendChainEvent, verifyChain, verifyEvents } from "../services/hash-chain.js";
import { getDocumentFilePath } from "../services/file-storage.js";

const router = Router();

/**
 * GET /issuer/verification-requests/:id/document
 * Streams the candidate's uploaded file with the correct Content-Type for inline browser rendering.
 * Requires the Bearer header like every other endpoint; the web app fetches it into a blob URL.
 * Strictly gated: the verification request must belong to the caller's own issuer.
 */
router.get(
  "/verification-requests/:id/document",
  authenticateToken,
  requireRole("issuer_staff"),
  requireApprovedIssuer,
  async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const issuerId = req.issuer!.id;
    const { id } = req.params;

    try {
      const request = await prisma.verificationRequest.findFirst({
        where: { id, issuerId },
        include: {
          credential: {
            include: {
              document: true,
            },
          },
        },
      });

      if (!request || request.issuerId !== issuerId) {
        res.status(404).json({ error: "Verification request not found for this institution" });
        return;
      }

      const doc = request.credential?.document;
      if (!doc) {
        res.status(404).json({ error: "No document attached to this verification request" });
        return;
      }

      const filePath = getDocumentFilePath(doc.storageKey);

      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: "Document file not found on storage disk" });
        return;
      }

      // Fetched with a Bearer header and shown from a blob: URL, so no token ever goes in a URL.
      res.setHeader("Content-Type", doc.originalMimeType || "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${doc.storageKey}"`);
      res.setHeader("Cache-Control", "private, no-store");

      const fileStream = fs.createReadStream(filePath);
      fileStream.pipe(res);
    } catch (error) {
      console.error("Error streaming verification request document:", error);
      res.status(500).json({ error: "Failed to stream document" });
    }
  }
);

// All following routes strictly require standard Authorization: Bearer <token> header
router.use(authenticateToken, requireRole("issuer_staff"), requireApprovedIssuer);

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
    console.error("Error fetching verification requests:", error);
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
    console.error("Error fetching verification request detail:", error);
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
    console.error("Error fetching issuer credentials roster:", error);
    res.status(500).json({ error: "Failed to fetch credentials roster" });
  }
});

/** Thrown inside a transaction to roll it back and answer with an HTTP error. */
class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function sendError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

/**
 * POST /issuer/verification-requests/:id/approve
 * In one transaction: claim the pending request, mark the credential verified, append the chain event.
 * A double click or two reviewers at once can only ever approve once.
 */
router.post("/verification-requests/:id/approve", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  const { id } = req.params;
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;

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
        data: { status: "verified" },
      });
      if (moved.count === 0) {
        throw new HttpError(409, "The credential is no longer awaiting review");
      }
      const credential = await tx.credential.findUniqueOrThrow({ where: { id: verificationRequest.credentialId } });

      const chainEvent = await appendChainEvent(tx, issuerId, credential.id, "verified", {
        credentialId: credential.id,
        issuerId,
        candidateId: credential.candidateId,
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
router.post("/verification-requests/:id/reject", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  const { id } = req.params;
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;
  const rawReason = req.body?.rejectionReason;
  const rejectionReason = typeof rawReason === "string" ? rawReason.trim().slice(0, 1000) : "";

  if (!rejectionReason) {
    res.status(400).json({ error: "A rejection reason is required" });
    return;
  }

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

    res.status(200).json({ message: "Verification request rejected", ...result });
  } catch (error) {
    sendError(res, error, "Failed to reject verification request");
  }
});

/**
 * POST /issuer/credentials (Direct Issuance)
 * Issues a new credential directly from the institution, appending an 'issued' chain event.
 */
router.post("/credentials", async (req: Request, res: Response): Promise<void> => {
  const { candidateEmail, credentialType, credentialTitle, issueDate, certificateNumber } = req.body;
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;

  if (!candidateEmail || !credentialType || !credentialTitle) {
    res.status(400).json({ error: "Missing required fields: candidateEmail, credentialType, credentialTitle" });
    return;
  }

  const cleanEmail = String(candidateEmail).toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    res.status(400).json({ error: "candidateEmail is not a valid email address" });
    return;
  }
  const parsedIssueDate = issueDate ? new Date(issueDate) : new Date();
  if (Number.isNaN(parsedIssueDate.getTime())) {
    res.status(400).json({ error: "issueDate is not a valid date" });
    return;
  }

  try {
    const placeholderHash = await hashPassword(crypto.randomUUID());

    const { credential, chainEvent } = await prisma.$transaction(async (tx) => {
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
            name: cleanEmail.split("@")[0],
          },
        });
      }

      const credential = await tx.credential.create({
        data: {
          candidateId: candidate!.id,
          issuerId,
          source: "issuer_issued",
          status: "verified",
          credentialType: credentialType.trim(),
          credentialTitle: credentialTitle.trim(),
          issueDate: parsedIssueDate,
          certificateNumber: certificateNumber ? certificateNumber.trim() : null,
        },
      });
      const chainEvent = await appendChainEvent(tx, issuerId, credential.id, "issued", {
        credentialId: credential.id,
        issuerId,
        candidateId: candidate!.id,
        credentialType: credential.credentialType,
        credentialTitle: credential.credentialTitle,
        issueDate: parsedIssueDate.toISOString(),
        certificateNumber: credential.certificateNumber,
        source: "issuer_issued",
        issuedAt: new Date().toISOString(),
        issuedBy: actorUserId,
      }, actorUserId);
      return { credential, chainEvent };
    });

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
router.post("/credentials/:id/revoke", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  const { id } = req.params;
  const issuerId = req.issuer!.id;
  const actorUserId = req.user!.id;
  const rawReason = req.body?.reason;
  const reason = (typeof rawReason === "string" && rawReason.trim().slice(0, 1000)) || "Revoked by issuing authority";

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
    console.error("Error auditing hash chain:", error);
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
    console.error("Error verifying hash chain:", error);
    res.status(500).json({ error: "Failed to verify hash chain" });
  }
});

export default router;
