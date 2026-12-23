import { Router, Request, Response } from "express";
import { prisma } from "@provenance/db";
import { sendError, validateBody } from "../lib/http.js";
import { profileBody } from "../lib/schemas.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { log } from "../lib/log.js";

const router = Router();

// Protect all candidate routes
router.use(authenticateToken, requireRole("candidate"));

// GET /candidate/profile
router.get("/profile", async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId },
    });

    if (!profile) {
      res.status(404).json({ error: "Candidate profile not found. Please create your profile." });
      return;
    }

    res.status(200).json({ profile });
  } catch (error) {
    log.error("Fetch profile error:", error);
    res.status(500).json({ error: "Failed to fetch candidate profile" });
  }
});

// GET /candidate/credentials: everything the owner has, including what the public profile hides
router.get("/credentials", async (req: Request, res: Response): Promise<void> => {
  try {
    const rows = await prisma.credential.findMany({
      where: { candidateId: req.user!.id },
      orderBy: { createdAt: "desc" },
      include: {
        issuer: { select: { name: true } },
        document: { select: { analysisStatus: true } },
        verificationRequests: { orderBy: { requestedAt: "desc" }, take: 1, select: { rejectionReason: true } },
        credentialEvents: { orderBy: { seq: "asc" }, take: 1, select: { contentHash: true, hashVersion: true } },
      },
    });
    res.status(200).json({
      credentials: rows.map((c) => ({
        id: c.id,
        status: c.status,
        type: c.credentialType,
        title: c.credentialTitle,
        institution: c.issuer?.name ?? c.claimedIssuerName,
        issueDate: c.issueDate,
        documentId: c.documentId,
        analysisStatus: c.document?.analysisStatus ?? null,
        fingerprint: c.credentialEvents[0]?.hashVersion === 2 ? c.credentialEvents[0].contentHash : null,
        rejectionReason: c.status === "rejected" ? (c.verificationRequests[0]?.rejectionReason ?? null) : null,
      })),
    });
  } catch (error) {
    sendError(res, error, "Failed to fetch your credentials");
  }
});

// PUT /candidate/profile (upsert)
router.put("/profile", validateBody(profileBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { publicUsername, name, headline, bio, avatarUrl, showName } = req.body;

    // Check if publicUsername is taken by another candidate
    const existing = await prisma.candidateProfile.findUnique({
      where: { publicUsername },
    });

    if (existing && existing.userId !== userId) {
      res.status(409).json({ error: "This public username is already taken" });
      return;
    }

    const profile = await prisma.candidateProfile.upsert({
      where: { userId },
      update: {
        publicUsername,
        name,
        headline,
        bio,
        avatarUrl,
        showName,
      },
      create: {
        userId,
        publicUsername,
        name,
        headline,
        bio,
        avatarUrl,
        showName,
      },
    });

    res.status(200).json({ profile });
  } catch (error) {
    sendError(res, error, "Failed to save candidate profile");
  }
});

export default router;
