import crypto from "crypto";
import { Router, Request, Response } from "express";
import { prisma } from "@provenance/db";
import { HttpError, sendError, validateBody } from "../lib/http.js";
import { keyBody } from "../lib/schemas.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { hashToken } from "../services/account.js";

/** Keys for checking degrees from other software. Any ordinary account can have them; they only read what a check page shows. */
const router = Router();
const MOST = 10;
const SHOWN = { id: true, name: true, ending: true, createdAt: true, lastUsedAt: true } as const;

router.use(authenticateToken, requireRole("candidate"));

const audit = (req: Request, action: string, targetId: string, name: string) =>
  ({ data: { actorId: req.user!.id, action, targetType: "ApiKey", targetId, metadata: { name } } });

router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    res.status(200).json({ keys: await prisma.apiKey.findMany({ where: { userId: req.user!.id }, select: SHOWN, orderBy: { createdAt: "desc" } }) });
  } catch (error) {
    sendError(res, error, "Failed to load your keys");
  }
});

router.post("/", validateBody(keyBody), async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const secret = `prov_${crypto.randomBytes(32).toString("base64url")}`;
  try {
    const key = await prisma.$transaction(async (tx) => {
      // Locks the account's row, so two clicks at once can't pass the limit together.
      const [user] = await tx.$queryRaw<Array<{ emailVerifiedAt: Date | null }>>`SELECT "emailVerifiedAt" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      if (!user?.emailVerifiedAt) throw new HttpError(403, "Confirm your email address first");
      if ((await tx.apiKey.count({ where: { userId } })) >= MOST) throw new HttpError(409, `You can have ${MOST} keys. Remove one you no longer use`);
      const created = await tx.apiKey.create({ data: { userId, name: req.body.name, keyHash: hashToken(secret), ending: secret.slice(-4) }, select: SHOWN });
      await tx.auditLog.create(audit(req, "create_api_key", created.id, created.name));
      return created;
    });
    res.setHeader("Cache-Control", "no-store");
    res.status(201).json({ key, secret }); // the only time the key itself is shown
  } catch (error) {
    sendError(res, error, "Failed to create the key");
  }
});

router.delete("/:id", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    await prisma.$transaction(async (tx) => {
      const key = await tx.apiKey.findFirst({ where: { id: req.params.id, userId: req.user!.id }, select: { name: true } });
      const { count } = await tx.apiKey.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
      if (!key || count === 0) throw new HttpError(404, "Key not found");
      await tx.auditLog.create(audit(req, "remove_api_key", req.params.id, key.name));
    });
    res.status(200).json({ message: "Key removed" });
  } catch (error) {
    sendError(res, error, "Failed to remove the key");
  }
});

export default router;
