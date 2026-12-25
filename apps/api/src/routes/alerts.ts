import crypto from "crypto";
import { Router, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { prisma } from "@provenance/db";
import { env } from "../env.js";
import { HttpError, sendError, validateBody } from "../lib/http.js";
import { alertBody } from "../lib/schemas.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { newSecret, send } from "../services/alerts.js";
import { getVerifyUrl } from "../services/qr-generator.js";

/** One address per account that hears when a degree it checked with a key is withdrawn. */
const router = Router();
router.use(authenticateToken, requireRole("candidate"));

const audit = (req: Request, action: string, metadata: { host: string }) =>
  prisma.auditLog.create({ data: { actorId: req.user!.id, action, targetType: "AlertAddress", targetId: req.user!.id, metadata } });

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  try {
    const [address, watching, recent] = await Promise.all([
      prisma.alertAddress.findUnique({ where: { userId }, select: { url: true } }),
      prisma.watch.count({ where: { userId } }),
      prisma.alert.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 20, include: { credential: { select: { credentialTitle: true } } } }),
    ]);
    res.status(200).json({
      url: address?.url ?? null,
      watching,
      recent: recent.map((a) => ({
        id: a.id, title: a.credential.credentialTitle, checkPage: getVerifyUrl(a.credentialId, env.FRONTEND_URL),
        withdrawnAt: a.createdAt, deliveredAt: a.deliveredAt, nextTryAt: a.nextTryAt, problem: a.problem,
      })),
    });
  } catch (error) {
    sendError(res, error, "Failed to load your alerts");
  }
});

router.put("/", validateBody(alertBody), async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { url } = req.body;
  try {
    const { emailVerifiedAt } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerifiedAt: true } });
    if (!emailVerifiedAt) throw new HttpError(403, "Confirm your email address first");
    const secret = newSecret(); // also on a change: whoever ran the old address knows the old one
    await prisma.alertAddress.upsert({ where: { userId }, create: { userId, url, secret }, update: { url, secret, warnedAt: null } });
    await audit(req, "set_alert_address", { host: new URL(url).hostname });
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ url, secret }); // the only time the secret is shown
  } catch (error) {
    sendError(res, error, "Failed to save the address");
  }
});

router.delete("/", async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  try {
    const address = await prisma.alertAddress.findUnique({ where: { userId } });
    const { count } = await prisma.alertAddress.deleteMany({ where: { userId } }); // takes the list of checked degrees with it
    if (!address || count === 0) throw new HttpError(404, "You have no alert address");
    await audit(req, "remove_alert_address", { host: new URL(address.url).hostname });
    res.status(200).json({ message: "Alerts are off" });
  } catch (error) {
    sendError(res, error, "Failed to turn alerts off");
  }
});

// Each one makes our server call an address of the user's choice.
const testLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => req.user!.id,
  message: { error: "Too many tests. Try again in 15 minutes" },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/test", testLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const address = await prisma.alertAddress.findUnique({ where: { userId: req.user!.id } });
    if (!address) throw new HttpError(404, "You have no alert address");
    res.status(200).json({ problem: await send(address, crypto.randomUUID(), { type: "test", timestamp: new Date().toISOString(), data: {} }) });
  } catch (error) {
    sendError(res, error, "Failed to send the test");
  }
});

export default router;
