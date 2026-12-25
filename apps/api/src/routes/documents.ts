import crypto from "crypto";
import { Router, Request, Response } from "express";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { prisma, type CredentialStatus } from "@provenance/db";
import { sendError, validateBody } from "../lib/http.js";
import { digilockerFileBody, digilockerListBody, selfUploadBody } from "../lib/schemas.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { checkFile, deleteObject, InvalidFileError, validateAndStoreFile } from "../services/file-storage.js";
import { digilockerLink, digilockerOn, fetchDocument, listDocuments, receiptSignal } from "../services/digilocker.js";
import { readDocument } from "../services/read-document.js";
import { wakeAnalysisQueue } from "../services/analysis-queue.js";
import { announceRequest } from "../services/reminders.js";
import { recordSecurityEvent } from "../services/security-logger.js";
import { log } from "../lib/log.js";
import { env } from "../env.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
});

// Dedicated rate limiter for expensive document analysis (20 uploads per 15 min per IP) with security event logging
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: "Too many document uploads from this IP, please try again after 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    recordSecurityEvent({
      req,
      action: "upload_rate_limit_exceeded",
      severity: "warning",
      targetType: "upload_endpoint",
      metadata: { limit: options.max, windowMs: options.windowMs },
    });
    res.status(options.statusCode).json(options.message);
  },
});

// Protect all document routes
router.use(authenticateToken, requireRole("candidate"));

// POST /documents/self-upload
router.post(
  "/self-upload",
  uploadLimiter,
  upload.single("file"),
  validateBody(selfUploadBody),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const candidateId = req.user!.id;

      // Ensure candidate has a profile
      const profile = await prisma.candidateProfile.findUnique({
        where: { userId: candidateId },
      });

      if (!profile) {
        res.status(400).json({
          error: "Candidate profile required before uploading credentials. Please create a profile first.",
        });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: "A document file is required" });
        return;
      }

      const {
        claimedIssuerName,
        credentialType,
        credentialTitle,
        issueDate: parsedIssueDate,
        certificateNumber,
        digilockerReceipt,
      } = req.body;
      // Checked before anything is stored.
      const origin = digilockerReceipt && receiptSignal(candidateId, digilockerReceipt, crypto.createHash("sha256").update(req.file.buffer).digest("hex"), profile.name);

      // Stage 1: File Validation (magic bytes check)
      // IF THIS CHECK FAILS, REJECT WITH 400 AND CREATE ZERO DATABASE ROWS.
      let validatedFile;
      try {
        validatedFile = await validateAndStoreFile(req.file.buffer, req.file.originalname);
      } catch (validationErr) {
        if (!(validationErr instanceof InvalidFileError)) throw validationErr;
        recordSecurityEvent({
          req,
          action: "malicious_upload_rejected",
          severity: "security_alert",
          actorId: candidateId,
          targetType: "document_upload",
          metadata: {
            filename: req.file.originalname,
            size: req.file.size,
            claimedIssuerName,
            reason: validationErr.message,
          },
        });
        res.status(400).json({ error: validationErr.message });
        return;
      }

      // Stage 2 & 3: Match claimed issuer against approved issuers
      const matchedIssuer = await prisma.issuer.findFirst({
        where: {
          OR: [
            { name: { equals: claimedIssuerName, mode: "insensitive" } },
            { domain: { equals: claimedIssuerName, mode: "insensitive" } },
          ],
          status: "approved",
        },
      });

      const issuerId = matchedIssuer ? matchedIssuer.id : null;
      const { document, credential } = await prisma
        .$transaction(async (tx) => {
          const document = await tx.document.create({
            data: {
              candidateId,
              storageKey: validatedFile.storageKey,
              originalMimeType: validatedFile.mimeType,
              rawFileHash: validatedFile.rawFileHash,
              ...(origin && { analyses: { create: origin } }),
            },
          });
          const credential = await tx.credential.create({
            data: {
              candidateId,
              issuerId,
              documentId: document.id,
              source: "self_submitted",
              status: "unverified",
              credentialType,
              credentialTitle,
              claimedIssuerName,
              issueDate: parsedIssueDate,
              certificateNumber,
            },
          });
          return { document, credential };
        })
        .catch(async (error) => {
          await deleteObject(validatedFile.storageKey).catch(() => {});
          throw error;
        });

      // The checks run in the background; the client polls GET /documents/:id for the result.
      wakeAnalysisQueue();
      res.status(201).json({ document, credential, analyses: [] });
    } catch (error) {
      sendError(res, error, "Failed to store the document. Please try again.");
    }
  }
);

// Each one costs money, so the limit is per account.
const readLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.user!.id,
  message: { error: "That’s a lot of documents for one hour. Fill in the form yourself, or try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});

// GET /documents/read: whether this server can read a document to fill in the form
router.get("/read", (_req: Request, res: Response) => {
  res.status(200).json({ available: Boolean(env.GEMINI_API_KEY) });
});

// POST /documents/read: what the document says, for the person to check. Nothing is stored.
router.post("/read", readLimiter, upload.single("file"), async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "Choose a file first" });
      return;
    }
    const { mime } = await checkFile(req.file.buffer);
    res.status(200).json(await readDocument(req.file.buffer, mime));
  } catch (error) {
    if (error instanceof InvalidFileError) res.status(400).json({ error: error.message });
    else sendError(res, error, "The document couldn’t be read just now. Fill in the form yourself, or try again.");
  }
});

// DigiLocker: open its page, list what institutions issued, then fetch one for the upload form.
const digilockerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 40,
  keyGenerator: (req) => req.user!.id,
  message: { error: "That’s a lot of DigiLocker requests for one hour. Upload the file yourself, or try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});
const digilocker = (step: (req: Request) => object | Promise<object>) => async (req: Request, res: Response): Promise<void> => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(await step(req));
  } catch (error) {
    sendError(res, error, "DigiLocker couldn’t be reached. Try again, or upload the file yourself.");
  }
};
router.get("/digilocker", digilocker(() => ({ available: digilockerOn() })));
router.post("/digilocker/start", digilockerLimiter, digilocker((req) => ({ link: digilockerLink(req.user!.id) })));
router.post("/digilocker/list", digilockerLimiter, validateBody(digilockerListBody), digilocker((req) => listDocuments(req.user!.id, req.body.code, req.body.state)));
router.post("/digilocker/file", digilockerLimiter, validateBody(digilockerFileBody), digilocker((req) => fetchDocument(req.user!.id, req.body.ticket, req.body.uri)));

// GET /documents
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const candidateId = req.user!.id;
    const documents = await prisma.document.findMany({
      where: { candidateId },
      orderBy: { uploadedAt: "desc" },
    });

    const docIds = documents.map((d) => d.id);
    const credentials = await prisma.credential.findMany({
      where: { documentId: { in: docIds } },
    });
    const analyses = await prisma.documentAnalysis.findMany({
      where: { documentId: { in: docIds } },
    });

    const result = documents.map((doc) => ({
      ...doc,
      credential: credentials.find((c) => c.documentId === doc.id) || null,
      analyses: analyses.filter((a) => a.documentId === doc.id),
    }));

    res.status(200).json({ documents: result });
  } catch (error) {
    log.error("Get documents error:", error);
    res.status(500).json({ error: "Failed to fetch documents" });
  }
});

// GET /documents/:id (strictly scoped to owning candidate)
router.get("/:id", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    const candidateId = req.user!.id;
    const { id } = req.params;

    const document = await prisma.document.findFirst({
      where: { id, candidateId },
    });

    if (!document) {
      res.status(404).json({ error: "Document not found" });
      return;
    }

    const credential = await prisma.credential.findFirst({
      where: { documentId: id },
    });

    const analyses = await prisma.documentAnalysis.findMany({
      where: { documentId: id },
    });

    res.status(200).json({
      document,
      credential,
      analyses,
    });
  } catch (error) {
    log.error("Get document error:", error);
    res.status(500).json({ error: "Failed to fetch document" });
  }
});

// POST /documents/:id/request-verification
router.post("/:id/request-verification", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    const candidateId = req.user!.id;
    const { id } = req.params;

    const document = await prisma.document.findFirst({
      where: { id, candidateId },
      include: { candidate: { select: { emailVerifiedAt: true } } },
    });

    if (!document) {
      res.status(404).json({ error: "Document not found or access denied" });
      return;
    }

    // The reviewer sees this address as the candidate's identity, so it must be theirs.
    if (!document.candidate.emailVerifiedAt) {
      res.status(403).json({ error: "Confirm your email address before requesting verification" });
      return;
    }

    const credential = await prisma.credential.findFirst({
      where: { documentId: id },
    });

    if (!credential) {
      res.status(404).json({ error: "Associated credential not found" });
      return;
    }

    // Otherwise the reviewer would see no warnings and take that for a clean result.
    if (document.analysisStatus === "queued" || document.analysisStatus === "processing") {
      res.status(409).json({ error: "This document is still being checked. Try again in a moment." });
      return;
    }

    if (document.filesDeletedAt) {
      res.status(409).json({ error: "This file was deleted after its retention period. Upload it again to request verification." });
      return;
    }

    // Only unverified or previously rejected credentials can be (re)submitted. A revoked
    // credential must never be pushed back into the queue.
    const REQUESTABLE: CredentialStatus[] = ["unverified", "rejected"];
    if (!REQUESTABLE.includes(credential.status)) {
      res.status(409).json({
        error: `A credential with status '${credential.status}' cannot be submitted for verification.`,
      });
      return;
    }

    // Case 1: Issuer is registered and approved
    if (credential.issuerId) {
      const issuer = await prisma.issuer.findUnique({
        where: { id: credential.issuerId },
      });

      if (issuer && issuer.status === "approved") {
        const issuerId = credential.issuerId;
        // Conditional update inside the transaction: two concurrent clicks create one request.
        const result = await prisma.$transaction(async (tx) => {
          const claimed = await tx.credential.updateMany({
            where: { id: credential.id, candidateId, status: { in: REQUESTABLE }, document: { filesDeletedAt: null } },
            data: { status: "pending" },
          });
          if (claimed.count === 0) return null;
          const verificationRequest = await tx.verificationRequest.create({
            data: { credentialId: credential.id, candidateId, issuerId, status: "pending" },
          });
          const updatedCredential = await tx.credential.findUniqueOrThrow({ where: { id: credential.id } });
          return { verificationRequest, credential: updatedCredential };
        });

        if (!result) {
          res.status(409).json({ error: "A verification request for this credential is already in progress." });
          return;
        }
        announceRequest(issuerId);

        res.status(200).json({ message: "Verification request submitted to issuer", ...result });
        return;
      }
    }

    // Case 2: Issuer is NOT registered on platform
    // Create an InstitutionInvite and CRITICALLY LEAVE Credential.status as 'unverified'
    const institutionName = credential.claimedIssuerName?.trim();

    if (!institutionName) {
      res.status(400).json({
        error: "Cannot request verification: no claimed institution name recorded on this credential",
      });
      return;
    }

    // Repeated clicks reuse the open invite instead of piling up duplicates.
    const invite =
      (await prisma.institutionInvite.findFirst({
        where: { invitedBy: candidateId, status: "sent", institutionName: { equals: institutionName, mode: "insensitive" } },
      })) ??
      (await prisma.institutionInvite.create({
        data: {
          invitedBy: candidateId,
          institutionName,
          status: "sent",
        },
      }));

    // Ensure status is explicitly preserved as 'unverified'
    const currentCredential = await prisma.credential.findUnique({
      where: { id: credential.id },
    });

    res.status(200).json({
      message:
        "The claimed issuer is not currently registered on Provenance. An institution invite has been created.",
      institutionInvite: invite,
      credential: currentCredential,
    });
  } catch (error) {
    log.error("Request verification error:", error);
    res.status(500).json({ error: "Failed to request verification" });
  }
});

export default router;
