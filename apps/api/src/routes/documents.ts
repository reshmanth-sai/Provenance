import { Router, Request, Response } from "express";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { prisma } from "@provenance/db";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { validateAndStoreFile } from "../services/file-storage.js";
import { runDocumentAnalysisPipeline } from "../services/analysis-pipeline.js";
import { recordSecurityEvent } from "../services/security-logger.js";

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
        issueDate,
        certificateNumber,
      } = req.body;

      if (!claimedIssuerName || !credentialType || !credentialTitle) {
        res.status(400).json({
          error: "claimedIssuerName, credentialType, and credentialTitle are required fields",
        });
        return;
      }

      const parsedIssueDate = issueDate ? new Date(issueDate) : null;
      if (parsedIssueDate && Number.isNaN(parsedIssueDate.getTime())) {
        res.status(400).json({ error: "issueDate is not a valid date" });
        return;
      }

      // Stage 1: File Validation (magic bytes check)
      // IF THIS CHECK FAILS, REJECT WITH 400 AND CREATE ZERO DATABASE ROWS.
      let validatedFile;
      try {
        validatedFile = await validateAndStoreFile(req.file.buffer, req.file.originalname);
      } catch (validationErr: any) {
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
        res.status(400).json({ error: validationErr.message || "Invalid file content" });
        return;
      }

      // Stage 2 & 3: Match claimed issuer against approved issuers
      const matchedIssuer = await prisma.issuer.findFirst({
        where: {
          OR: [
            { name: { equals: claimedIssuerName.trim(), mode: "insensitive" } },
            { domain: { equals: claimedIssuerName.trim(), mode: "insensitive" } },
          ],
          status: "approved",
        },
      });

      const issuerId = matchedIssuer ? matchedIssuer.id : null;
      // Create Document and Credential rows in database
      const document = await prisma.document.create({
        data: {
          candidateId,
          storageKey: validatedFile.storageKey,
          originalMimeType: validatedFile.mimeType,
          rawFileHash: validatedFile.rawFileHash,
        },
      });

      const credential = await prisma.credential.create({
        data: {
          candidateId,
          issuerId,
          documentId: document.id,
          source: "self_submitted",
          status: "unverified",
          credentialType: credentialType.trim(),
          credentialTitle: credentialTitle.trim(),
          claimedIssuerName: claimedIssuerName.trim(),
          issueDate: parsedIssueDate,
          certificateNumber: certificateNumber ? certificateNumber.trim() : null,
        },
      });

      // Run 7-stage deterministic analysis pipeline
      const pipelineResult = await runDocumentAnalysisPipeline({
        file: validatedFile,
        fileBuffer: req.file.buffer,
        candidateName: profile.name,
        candidateId,
        documentId: document.id,
        claimedIssuerName: claimedIssuerName.trim(),
        credentialType: credentialType.trim(),
        credentialTitle: credentialTitle.trim(),
        issueDate: parsedIssueDate,
        certificateNumber: certificateNumber ? certificateNumber.trim() : null,
        issuerId,
      });

      // Update Document with pipeline analysis outputs
      const updatedDocument = await prisma.document.update({
        where: { id: document.id },
        data: {
          metadata: pipelineResult.metadata,
          canonicalContentHash: pipelineResult.canonicalContentHash,
          phash: pipelineResult.phash,
          ocrText: pipelineResult.ocrText,
          ocrConfidence: pipelineResult.ocrConfidence,
        },
      });

      // Persist DocumentAnalysis rows (one per flag raised)
      if (pipelineResult.analyses.length > 0) {
        await prisma.documentAnalysis.createMany({
          data: pipelineResult.analyses.map((sig) => ({
            documentId: document.id,
            signalType: sig.signalType,
            signalValue: sig.signalValue,
            severity: sig.severity,
          })),
        });
      }

      const createdAnalyses = await prisma.documentAnalysis.findMany({
        where: { documentId: document.id },
      });

      res.status(201).json({
        document: updatedDocument,
        credential,
        analyses: createdAnalyses,
        overallSeverity: pipelineResult.overallSeverity,
      });
    } catch (error) {
      console.error("Self-upload pipeline error:", error);
      res.status(500).json({ error: "Failed to process and analyze document" });
    }
  }
);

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
    console.error("Get documents error:", error);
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
    console.error("Get document error:", error);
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
    });

    if (!document) {
      res.status(404).json({ error: "Document not found or access denied" });
      return;
    }

    const credential = await prisma.credential.findFirst({
      where: { documentId: id },
    });

    if (!credential) {
      res.status(404).json({ error: "Associated credential not found" });
      return;
    }

    // Only unverified or previously rejected credentials can be (re)submitted. A revoked
    // credential must never be pushed back into the queue.
    const REQUESTABLE = ["unverified", "rejected"];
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
            where: { id: credential.id, candidateId, status: { in: REQUESTABLE } },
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
    console.error("Request verification error:", error);
    res.status(500).json({ error: "Failed to request verification" });
  }
});

export default router;
