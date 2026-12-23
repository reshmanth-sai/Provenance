import { Router, Request, Response } from "express";
import { prisma } from "@provenance/db";
import { HttpError, sendError, validateBody } from "../lib/http.js";
import { inviteBody } from "../lib/schemas.js";
import { assertInvitable, sendInviteEmail } from "../services/account.js";

/** Mounted under /issuer after its guards: approved institutions only. Everyone sees the team, owners change it. */
const router = Router();

const requireOwner = (req: Request) => {
  if (req.issuerRole !== "owner") throw new HttpError(403, "Only an owner can change the team");
};

const audit = (req: Request, action: string, metadata: object) => ({
  data: { actorId: req.user!.id, action, targetType: "Issuer", targetId: req.issuer!.id, metadata: metadata as any },
});

router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const issuerId = req.issuer!.id;
    const [members, invites] = await Promise.all([
      prisma.issuerUser.findMany({
        where: { issuerId },
        include: { user: { select: { id: true, email: true, _count: { select: { passkeys: true } } } } },
        orderBy: { user: { createdAt: "asc" } },
      }),
      prisma.staffInvite.findMany({
        where: { issuerId },
        select: { id: true, email: true, role: true, expiresAt: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    res.status(200).json({
      domain: req.issuer!.domain,
      canManage: req.issuerRole === "owner",
      members: members.map((m) => ({
        id: m.id,
        email: m.user.email,
        role: m.role,
        isYou: m.user.id === req.user!.id,
        hasPasskey: m.user._count.passkeys > 0,
      })),
      invites,
    });
  } catch (error) {
    sendError(res, error, "Failed to load the team");
  }
});

router.post("/invites", validateBody(inviteBody), async (req: Request, res: Response): Promise<void> => {
  try {
    requireOwner(req);
    const { email, role } = req.body;
    const domain = email.split("@")[1];
    if (domain !== req.issuer!.domain && !domain.endsWith(`.${req.issuer!.domain}`)) {
      throw new HttpError(400, `Invite people by their ${req.issuer!.domain} address`);
    }
    await assertInvitable(prisma, email);
    await sendInviteEmail(req.issuer!, email, role);
    await prisma.auditLog.create(audit(req, "invite_staff", { email, role }));
    res.status(201).json({ message: `Invitation sent to ${email}` });
  } catch (error) {
    sendError(res, error, "Failed to send the invitation");
  }
});

router.delete("/invites/:id", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    requireOwner(req);
    const { count } = await prisma.staffInvite.deleteMany({ where: { id: req.params.id, issuerId: req.issuer!.id } });
    if (count === 0) throw new HttpError(404, "Invitation not found");
    res.status(200).json({ message: "Invitation cancelled" });
  } catch (error) {
    sendError(res, error, "Failed to cancel the invitation");
  }
});

router.delete("/members/:id", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    requireOwner(req);
    await prisma.$transaction(async (tx) => {
      const member = await tx.issuerUser.findFirst({
        where: { id: req.params.id, issuerId: req.issuer!.id },
        include: { user: true },
      });
      if (!member) throw new HttpError(404, "Team member not found");
      // Nobody can remove themselves, so an owner always remains. The lock and re-check stop two owners removing each other at once.
      if (member.userId === req.user!.id) throw new HttpError(409, "You cannot remove yourself. Ask another owner.");
      await tx.$queryRaw`SELECT 1 FROM "Issuer" WHERE "id" = ${req.issuer!.id} FOR UPDATE`;
      if (!(await tx.issuerUser.findFirst({ where: { issuerId: req.issuer!.id, userId: req.user!.id, role: "owner" } }))) {
        throw new HttpError(403, "Only an owner can change the team");
      }
      // The account stays, because the hash chain and audit log name it, but it can no longer reach the institution.
      await tx.issuerUser.deleteMany({ where: { id: member.id } });
      await tx.session.deleteMany({ where: { userId: member.userId } });
      await tx.auditLog.create(audit(req, "remove_staff", { email: member.user.email }));
    });
    res.status(200).json({ message: "Team member removed" });
  } catch (error) {
    sendError(res, error, "Failed to remove the team member");
  }
});

export default router;
