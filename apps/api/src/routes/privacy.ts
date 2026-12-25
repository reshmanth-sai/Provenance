import { Router, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { comparePassword, prisma } from "@provenance/db";
import { HttpError, sendError, validateBody } from "../lib/http.js";
import { deleteAccountBody, privacyBody } from "../lib/schemas.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { getObject } from "../services/file-storage.js";
import { sendMail } from "../services/mailer.js";
import { deleteAccount, everythingAbout } from "../services/privacy.js";
import { refreshCookieOptions } from "../services/session.js";

/** What a graduate can see, take away, turn off and delete. */
const router = Router();
router.use(authenticateToken, requireRole("candidate"));

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const candidateId = req.user!.id;
  try {
    const [user, names, recorded, watchers, files] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: candidateId }, select: { decisionEmails: true } }),
      prisma.credential.count({ where: { candidateId, holderName: { not: null } } }),
      prisma.credential.count({ where: { candidateId, credentialEvents: { some: {} } } }),
      prisma.watch.findMany({ where: { credential: { candidateId } }, distinct: ["userId"], select: { userId: true } }),
      prisma.document.findMany({
        where: { candidateId, filesDeletedAt: null }, orderBy: { uploadedAt: "desc" },
        select: { id: true, uploadedAt: true, credentials: { take: 1, select: { credentialTitle: true } } },
      }),
    ]);
    res.status(200).json({
      decisionEmails: user.decisionEmails, names, recorded, companies: watchers.length,
      files: files.map((f) => ({ id: f.id, uploadedAt: f.uploadedAt, title: f.credentials[0]?.credentialTitle ?? "Uploaded file" })),
    });
  } catch (error) {
    sendError(res, error, "Failed to load your privacy settings");
  }
});

router.put("/", validateBody(privacyBody), async (req: Request, res: Response): Promise<void> => {
  try {
    await prisma.user.update({ where: { id: req.user!.id }, data: { decisionEmails: req.body.decisionEmails } });
    res.status(200).json({ message: "Saved" });
  } catch (error) {
    sendError(res, error, "Failed to save");
  }
});

router.get("/data", async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await everythingAbout(req.user!.id);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(data);
  } catch (error) {
    sendError(res, error, "Failed to collect your data");
  }
});

router.get("/files/:id", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    const document = await prisma.document.findFirst({ where: { id: req.params.id, candidateId: req.user!.id, filesDeletedAt: null } });
    const file = document && (await getObject(document.storageKey));
    if (!file) throw new HttpError(404, "File not found");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", "attachment");
    res.type(document.originalMimeType).send(file);
  } catch (error) {
    sendError(res, error, "Failed to load the file");
  }
});

router.post("/erase-names", async (req: Request, res: Response): Promise<void> => {
  try {
    // The permanent record holds only a hash made with this salt, so without it nobody can test a guess.
    const { count } = await prisma.credential.updateMany({ where: { candidateId: req.user!.id, holderName: { not: null } }, data: { holderName: null, holderSalt: null } });
    res.status(200).json({ erased: count });
  } catch (error) {
    sendError(res, error, "Failed to erase your name");
  }
});

// Someone at an unlocked computer must not be able to try passwords here.
const deleteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => req.user!.id,
  message: { error: "Too many tries. Wait 15 minutes" },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/delete-account", deleteLimiter, validateBody(deleteAccountBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new HttpError(404, "This account is already deleted");
    if (!(await comparePassword(req.body.password, user.passwordHash))) throw new HttpError(403, "That password isn’t right");
    await deleteAccount(user.id);
    sendMail({
      to: user.email,
      subject: "Your Provenance account is deleted",
      text: "Your account, your public page and the files you uploaded are gone. Degrees that institutions recorded stay in their records, without your name.\n\nThis can't be undone. If it wasn't you, someone knew your password: change it anywhere else you use it.",
    });
    res.clearCookie("refreshToken", refreshCookieOptions());
    res.status(200).json({ message: "Your account is deleted" });
  } catch (error) {
    sendError(res, error, "Your account could not be deleted. Try again");
  }
});

export default router;
