import { Router, Request, Response } from "express";
import { prisma } from "@provenance/db";
import { sendError, validateBody } from "../lib/http.js";
import { profileBody } from "../lib/schemas.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";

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
    console.error("Fetch profile error:", error);
    res.status(500).json({ error: "Failed to fetch candidate profile" });
  }
});

// PUT /candidate/profile (upsert)
router.put("/profile", validateBody(profileBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { publicUsername, name, headline, bio, avatarUrl } = req.body;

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
      },
      create: {
        userId,
        publicUsername,
        name,
        headline,
        bio,
        avatarUrl,
      },
    });

    res.status(200).json({ profile });
  } catch (error) {
    sendError(res, error, "Failed to save candidate profile");
  }
});

export default router;
