import { Router, Request, Response } from "express";
import { prisma, type Credential, type Issuer } from "@provenance/db";
import { sendError, validateBody } from "../lib/http.js";
import { env } from "../env.js";
import { profileBody, pushBody } from "../lib/schemas.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { log } from "../lib/log.js";
import { hideableCopy } from "../services/facts.js";
import { canSign, signedCopy } from "../services/signing.js";
import { canWallet, walletLink } from "../services/wallet.js";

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
        issuer: { select: { id: true, name: true, status: true } },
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
        fingerprint: c.credentialEvents[0]?.hashVersion > 1 ? c.credentialEvents[0].contentHash : null,
        canSign: canSign(c),
        canWallet: canWallet(c),
        rejectionReason: c.status === "rejected" ? (c.verificationRequests[0]?.rejectionReason ?? null) : null,
      })),
    });
  } catch (error) {
    sendError(res, error, "Failed to fetch your credentials");
  }
});

type Owned = Credential & { issuer: Issuer | null };
/** Something made from one of the person's own degrees. Only for the owner, because each one carries their name. */
const fromOwn = (make: (credential: Owned) => Promise<object>, failure: string) => async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    const credential = await prisma.credential.findFirst({ where: { id: req.params.id, candidateId: req.user!.id }, include: { issuer: true } });
    if (!credential) {
      res.status(404).json({ error: "Credential not found" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(await make(credential));
  } catch (error) {
    sendError(res, error, failure);
  }
};
// A copy other tools can check
router.get("/credentials/:id/signed", fromOwn(signedCopy, "Failed to sign this copy"));
// The same, in a form the owner's browser can take facts out of before sharing
router.get("/credentials/:id/facts", fromOwn(async (c) => ({ copy: await hideableCopy(c) }), "Failed to prepare this degree for sharing"));
// A link that saves a pass to Google Wallet
router.get("/credentials/:id/wallet", fromOwn(async (c) => ({ link: await walletLink(c) }), "Failed to make the pass"));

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

const MAX_DEVICES = 10;

// GET /candidate/push: the key a browser needs to subscribe, or null if this server sends no notifications
router.get("/push", (_req: Request, res: Response) => {
  res.status(200).json({ publicKey: env.VAPID_PUBLIC_KEY ?? null });
});

// PUT /candidate/push: notify this browser. To stop, the browser unsubscribes and the next send clears it out here.
router.put("/push", validateBody(pushBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { endpoint, keys } = req.body;
    const data = { userId, p256dh: keys.p256dh, auth: keys.auth };
    // A browser has one address, so if someone else signs in here it moves to them.
    await prisma.pushDevice.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });
    const old = await prisma.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { endpoint: true } });
    if (old.length) await prisma.pushDevice.deleteMany({ where: { endpoint: { in: old.map((d) => d.endpoint) } } });
    res.status(200).json({ message: "This device will be notified" });
  } catch (error) {
    sendError(res, error, "Failed to turn on notifications");
  }
});

export default router;
