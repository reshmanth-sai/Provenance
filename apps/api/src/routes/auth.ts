import { Router, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { prisma, hashPassword, comparePassword } from "@provenance/db";
import { HttpError, sendError, validateBody } from "../lib/http.js";
import {
  forgotPasswordBody,
  loginBody,
  registerBody,
  registerInstitutionBody,
  resetPasswordBody,
  acceptInviteBody,
  verifyEmailBody,
} from "../lib/schemas.js";
import { authenticateToken } from "../middleware/auth.js";
import { assertInvitable, consumeToken, hashToken, sendPasswordResetEmail, sendVerificationEmail } from "../services/account.js";
import { recordSecurityEvent } from "../services/security-logger.js";
import { readSessionId, refreshCookieOptions, sessionResponse, startSession } from "../services/session.js";
import passkeyRoutes from "./passkeys.js";
import { log } from "../lib/log.js";

// Only an early, clear message: the DNS proof is what really stops these.
const FREEMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com",
  "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com", "gmx.com", "mail.com",
  "zoho.com", "yandex.com", "rediffmail.com",
]);

const router = Router();

router.use("/passkeys", passkeyRoutes);

// shortcut: counters live in this process; move to a shared store before running more than one API instance.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${req.body.email}`,
  message: { error: "Too many failed sign-ins for this account. Try again in 15 minutes or reset your password." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Per address, so nobody can use us to flood someone's inbox.
const mailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => req.user?.email ?? req.body.email,
  message: { error: "Too many emails requested for this address. Try again in an hour." },
  standardHeaders: true,
  legacyHeaders: false,
});

// POST /auth/register
router.post("/register", validateBody(registerBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    if (await prisma.user.findUnique({ where: { email } })) {
      throw new HttpError(409, "An account with this email already exists");
    }

    // The role is fixed here; validateBody drops any role the client sends.
    const user = await prisma.user.create({
      data: { email, passwordHash: await hashPassword(password), role: "candidate" },
    });
    await sendVerificationEmail(user);

    res.status(201).json({ id: user.id, email: user.email, role: user.role, emailVerified: false, createdAt: user.createdAt });
  } catch (error) {
    sendError(res, error, "Internal server error during registration");
  }
});

// POST /auth/register-institution
router.post("/register-institution", validateBody(registerInstitutionBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const { institutionName, domain: cleanDomain, email: cleanEmail, password } = req.body;

    if (FREEMAIL_DOMAINS.has(cleanDomain)) {
      res.status(400).json({ error: "Use your institution's own domain, not a public email provider" });
      return;
    }
    // The staff email must be on exactly the institution's own domain. An admin cannot approve
    // the institution until this mailbox is confirmed.
    const emailDomain = cleanEmail.split("@")[1];
    if (emailDomain !== cleanDomain) {
      res.status(400).json({
        error: `Staff email domain (${emailDomain}) must match the institution domain (${cleanDomain})`,
      });
      return;
    }

    // Unproved applications do not count, so nobody can block an institution by applying first.
    const existingDomain = await prisma.issuer.findUnique({
      where: { reservedDomain: cleanDomain },
    });
    if (existingDomain) {
      res.status(409).json({ error: "An institution with this domain is already registered" });
      return;
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });
    if (existingUser) {
      res.status(409).json({ error: "An account with this staff email already exists. If it is yours, use \"Forgot password\" on the sign-in page." });
      return;
    }

    const passwordHash = await hashPassword(password);

    // Create Issuer in pending status and Staff user
    const [issuer, user] = await prisma.$transaction(async (tx) => {
      const newIssuer = await tx.issuer.create({
        data: {
          name: institutionName,
          domain: cleanDomain,
          status: "pending",
        },
      });

      const newUser = await tx.user.create({
        data: {
          email: cleanEmail,
          passwordHash,
          role: "issuer_staff",
        },
      });

      await tx.issuerUser.create({
        data: {
          issuerId: newIssuer.id,
          userId: newUser.id,
          role: "owner",
        },
      });

      return [newIssuer, newUser];
    });
    await sendVerificationEmail(user);

    res.status(201).json({
      message: "Application submitted. Confirm your email so an administrator can review it.",
      issuer: {
        id: issuer.id,
        name: issuer.name,
        domain: issuer.domain,
        status: issuer.status,
      },
      staffUser: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    sendError(res, error, "Internal server error during institution registration");
  }
});

// Compared against when the account does not exist, so both cases take the same time.
const DUMMY_HASH = hashPassword("no such account");

// POST /auth/login
router.post("/login", validateBody(loginBody), loginLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    const isMatch = await comparePassword(password, user?.passwordHash ?? (await DUMMY_HASH));

    if (!user || !isMatch) {
      recordSecurityEvent({
        req,
        action: user ? "login_failed_bad_password" : "login_failed_user_not_found",
        severity: "warning",
        targetType: "auth",
        actorId: user?.id,
        metadata: { email },
      });
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    res.status(200).json(await startSession(res, user));
  } catch (error) {
    sendError(res, error, "Internal server error during login");
  }
});

// POST /auth/refresh
router.post("/refresh", async (req: Request, res: Response): Promise<void> => {
  try {
    const sid = readSessionId(req);
    const session = sid && (await prisma.session.findUnique({ where: { id: sid }, include: { user: true } }));
    if (!session || session.expiresAt < new Date()) {
      res.status(401).json({ error: "Your session has ended. Please sign in again." });
      return;
    }
    res.status(200).json(await sessionResponse(session, session.user));
  } catch (error) {
    sendError(res, error, "Internal server error during token refresh");
  }
});

// POST /auth/logout
router.post("/logout", async (req: Request, res: Response): Promise<void> => {
  try {
    const sid = readSessionId(req);
    if (sid) await prisma.session.deleteMany({ where: { id: sid } });
    res.clearCookie("refreshToken", refreshCookieOptions());
    res.status(200).json({ message: "Logged out successfully" });
  } catch (error) {
    sendError(res, error, "Internal server error during logout");
  }
});

// POST /auth/verify-email
router.post("/verify-email", validateBody(verifyEmailBody), async (req: Request, res: Response): Promise<void> => {
  try {
    await prisma.$transaction(async (tx) => {
      const userId = await consumeToken(tx, req.body.token, "verify_email");
      if (!userId) throw new HttpError(400, "This link has expired or was already used. Sign in to request a new one.");
      await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
    });
    res.status(200).json({ message: "Email confirmed" });
  } catch (error) {
    sendError(res, error, "Failed to confirm email");
  }
});

// POST /auth/resend-verification
router.post("/resend-verification", authenticateToken, mailLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (user && !user.emailVerifiedAt) await sendVerificationEmail(user);
    res.status(200).json({ message: "Confirmation email sent" });
  } catch (error) {
    sendError(res, error, "Failed to send confirmation email");
  }
});

// POST /auth/forgot-password: the answer is the same whether or not the account exists.
router.post("/forgot-password", validateBody(forgotPasswordBody), mailLimiter, (req: Request, res: Response): void => {
  res.status(200).json({ message: "If that address has an account, a reset link is on its way." });
  prisma.user
    .findUnique({ where: { email: req.body.email } })
    .then((user) => user && sendPasswordResetEmail(user))
    .catch((error) => log.error("Password reset email error:", error));
});

// POST /auth/reset-password: also proves the mailbox, and signs out every session.
router.post("/reset-password", validateBody(resetPasswordBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const passwordHash = await hashPassword(req.body.password);
    const user = await prisma.$transaction(async (tx) => {
      const userId = await consumeToken(tx, req.body.token, "reset_password");
      if (!userId) throw new HttpError(400, "This link has expired or was already used. Request a new one.");
      await tx.session.deleteMany({ where: { userId } });
      await tx.pushDevice.deleteMany({ where: { userId } });
      const { emailVerifiedAt } = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      return tx.user.update({ where: { id: userId }, data: { passwordHash, emailVerifiedAt: emailVerifiedAt ?? new Date() } });
    });
    recordSecurityEvent({ req, action: "password_reset", severity: "info", targetType: "auth", actorId: user.id });
    res.status(200).json({ message: "Password updated. You can sign in now." });
  } catch (error) {
    sendError(res, error, "Failed to reset password");
  }
});

// POST /auth/accept-invite: the emailed link proves the mailbox.
router.post("/accept-invite", validateBody(acceptInviteBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const passwordHash = await hashPassword(req.body.password);
    const tokenHash = hashToken(req.body.token);
    const { user, invite } = await prisma.$transaction(async (tx) => {
      const invite = await tx.staffInvite.findUnique({ where: { tokenHash }, include: { issuer: true } });
      const { count } = await tx.staffInvite.deleteMany({ where: { tokenHash, expiresAt: { gt: new Date() } } });
      if (!invite || count === 0) throw new HttpError(400, "This invitation has expired or was already used. Ask for a new one.");
      const former = await assertInvitable(tx, invite.email);
      if (former) {
        // Returning staff start clean. This is also how an owner helps someone who lost every passkey.
        const where = { userId: former.id };
        await tx.session.deleteMany({ where });
        await tx.passkey.deleteMany({ where });
        await tx.recoveryCode.deleteMany({ where });
        await tx.emailToken.deleteMany({ where });
      }
      const user = await tx.user.upsert({
        where: { email: invite.email },
        update: { passwordHash, emailVerifiedAt: new Date() },
        create: { email: invite.email, passwordHash, role: "issuer_staff", emailVerifiedAt: new Date() },
      });
      await tx.issuerUser.create({ data: { issuerId: invite.issuerId, userId: user.id, role: invite.role } });
      return { user, invite };
    });
    recordSecurityEvent({ req, action: "staff_invite_accepted", severity: "info", targetType: "auth", actorId: user.id, metadata: { issuerId: invite.issuerId, role: invite.role } });
    res.status(200).json({ message: `You have joined ${invite.issuer.name}. Sign in to set up your passkey.` });
  } catch (error) {
    sendError(res, error, "Failed to accept the invitation");
  }
});

// GET /auth/me
router.get("/me", authenticateToken, (req: Request, res: Response): void => {
  res.status(200).json({
    id: req.user?.id,
    email: req.user?.email,
    role: req.user?.role,
  });
});

export default router;
