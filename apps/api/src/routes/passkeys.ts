import crypto from "crypto";
import { Router, Request, Response } from "express";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { prisma } from "@provenance/db";
import { env } from "../env.js";
import { HttpError, sendError, validateBody } from "../lib/http.js";
import { passkeyAuthBody, passkeyRegisterBody, recoveryBody } from "../lib/schemas.js";
import { authenticateToken } from "../middleware/auth.js";
import { hashToken } from "../services/account.js";
import type { TxClient } from "../services/hash-chain.js";
import { sendMail } from "../services/mailer.js";
import { recordSecurityEvent } from "../services/security-logger.js";
import { startSession } from "../services/session.js";
import { log } from "../lib/log.js";

/** Passkeys are the second step of signing in for institution staff and platform admins. */
const router = Router();

const origin = new URL(env.FRONTEND_URL).origin;
const rpID = new URL(env.FRONTEND_URL).hostname;
const CHALLENGE_MS = 5 * 60 * 1000;

router.use(authenticateToken, (req, res, next) => {
  if (req.user!.role === "candidate") {
    res.status(403).json({ error: "Passkeys are for institution staff and administrators" });
    return;
  }
  next();
});

const requirePasskey = (req: Request) => {
  if (!req.user!.passkey) throw new HttpError(403, "Use your passkey first");
};

async function saveChallenge(req: Request, challenge: string): Promise<void> {
  const { count } = await prisma.session.updateMany({
    where: { id: req.user!.sid },
    data: { challenge, challengeAt: new Date() },
  });
  if (count === 0) throw new HttpError(401, "Your session has ended. Please sign in again.");
}

/** Each challenge works once, for five minutes, in the session that asked for it. */
async function takeChallenge(req: Request): Promise<string> {
  const session = await prisma.session.findUnique({ where: { id: req.user!.sid } });
  const challenge = session?.challenge;
  if (challenge && session.challengeAt!.getTime() > Date.now() - CHALLENGE_MS) {
    const { count } = await prisma.session.updateMany({ where: { id: session.id, challenge }, data: { challenge: null } });
    if (count === 1) return challenge;
  }
  throw new HttpError(400, "That took too long. Please try again.");
}

async function newRecoveryCodes(tx: TxClient, userId: string): Promise<string[]> {
  const codes = Array.from({ length: 8 }, () => crypto.randomBytes(10).toString("hex").match(/.{5}/g)!.join("-"));
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({ data: codes.map((code) => ({ userId, codeHash: hashToken(code) })) });
  return codes;
}

const notify = (email: string, what: string) =>
  sendMail({
    to: email,
    subject: "Security change on your Provenance account",
    text: `${what}\n\nIf this was not you, reset your password now and tell your institution's owner or the platform administrator.`,
  });

// GET /auth/passkeys
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    requirePasskey(req);
    const userId = req.user!.id;
    const [passkeys, recoveryCodesLeft] = await Promise.all([
      prisma.passkey.findMany({
        where: { userId },
        select: { id: true, name: true, createdAt: true, lastUsedAt: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.recoveryCode.count({ where: { userId } }),
    ]);
    res.status(200).json({ passkeys, recoveryCodesLeft });
  } catch (error) {
    sendError(res, error, "Failed to load passkeys");
  }
});

/** The first passkey needs only the password. Every later one needs an existing passkey or a recovery code. */
async function assertMayRegister(tx: TxClient, req: Request) {
  const user = await tx.user.findUniqueOrThrow({ where: { id: req.user!.id }, include: { passkeys: true } });
  // Otherwise someone could sign up with another person's address and lock them out with a passkey.
  if (!user.emailVerifiedAt) throw new HttpError(403, "Confirm your email address first");
  if (user.passkeys.length > 0) requirePasskey(req);
  return user;
}

// POST /auth/passkeys/register/options
router.post("/register/options", async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await assertMayRegister(prisma, req);
    const options = await generateRegistrationOptions({
      rpName: "Provenance",
      rpID,
      userName: user.email,
      userID: new TextEncoder().encode(user.id),
      excludeCredentials: user.passkeys.map(({ id, transports }) => ({ id, transports })),
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    });
    await saveChallenge(req, options.challenge);
    res.status(200).json(options);
  } catch (error) {
    sendError(res, error, "Failed to start creating a passkey");
  }
});

// POST /auth/passkeys/register
router.post("/register", validateBody(passkeyRegisterBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const expectedChallenge = await takeChallenge(req);
    const result = await verifyRegistrationResponse({
      response: req.body.response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    }).catch((error) => {
      log.warn("[PASSKEY] registration refused:", error);
      return null;
    });
    if (!result?.verified) throw new HttpError(400, "The passkey could not be created. Please try again.");

    const { id, publicKey, counter, transports = [] } = result.registrationInfo.credential;
    const { user, recoveryCodes } = await prisma.$transaction(async (tx) => {
      // Two first passkeys at once must not both get in on the password alone.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${req.user!.id} FOR UPDATE`;
      const user = await assertMayRegister(tx, req);
      await tx.passkey.create({
        data: { id, userId: user.id, publicKey: Buffer.from(publicKey), counter, transports, name: req.body.name },
      });
      return { user, recoveryCodes: user.passkeys.length === 0 ? await newRecoveryCodes(tx, user.id) : undefined };
    });
    recordSecurityEvent({ req, action: "passkey_added", severity: "info", targetType: "auth", actorId: user.id });
    notify(user.email, `A passkey named "${req.body.name}" was added to your account.`);
    res.status(201).json({ ...(await startSession(res, user, { replaces: req.user!.sid })), recoveryCodes });
  } catch (error) {
    sendError(res, error, "Failed to create the passkey");
  }
});

// POST /auth/passkeys/authenticate/options
router.post("/authenticate/options", async (req: Request, res: Response): Promise<void> => {
  try {
    const passkeys = await prisma.passkey.findMany({ where: { userId: req.user!.id } });
    if (passkeys.length === 0) throw new HttpError(409, "This account has no passkey yet");
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: passkeys.map(({ id, transports }) => ({ id, transports })),
      userVerification: "required",
    });
    await saveChallenge(req, options.challenge);
    res.status(200).json(options);
  } catch (error) {
    sendError(res, error, "Failed to start the passkey check");
  }
});

// POST /auth/passkeys/authenticate
router.post("/authenticate", validateBody(passkeyAuthBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const expectedChallenge = await takeChallenge(req);
    const passkey = await prisma.passkey.findFirst({
      where: { id: req.body.response.id, userId: req.user!.id },
      include: { user: true },
    });
    const result =
      passkey &&
      (await verifyAuthenticationResponse({
        response: req.body.response,
        expectedChallenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: { id: passkey.id, publicKey: new Uint8Array(passkey.publicKey), counter: Number(passkey.counter) },
        requireUserVerification: true,
      }).catch((error) => {
        log.warn("[PASSKEY] check refused:", error);
        return null;
      }));
    if (!passkey || !result?.verified) {
      recordSecurityEvent({ req, action: "passkey_check_failed", severity: "warning", targetType: "auth", actorId: req.user!.id });
      throw new HttpError(401, "That passkey was not accepted. Please try again.");
    }
    await prisma.passkey.update({
      where: { id: passkey.id },
      data: { counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() },
    });
    res.status(200).json(await startSession(res, passkey.user, { replaces: req.user!.sid }));
  } catch (error) {
    sendError(res, error, "Failed to check the passkey");
  }
});

// POST /auth/passkeys/recover: a recovery code stands in for the passkey, once.
router.post("/recover", validateBody(recoveryBody), async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const { count } = await prisma.recoveryCode.deleteMany({ where: { userId: user.id, codeHash: hashToken(req.body.code) } });
    if (count === 0) {
      recordSecurityEvent({ req, action: "recovery_code_failed", severity: "warning", targetType: "auth", actorId: user.id });
      throw new HttpError(401, "That code is not valid or was already used");
    }
    recordSecurityEvent({ req, action: "recovery_code_used", severity: "warning", targetType: "auth", actorId: user.id });
    notify(user.email, "A recovery code was used to sign in to your account.");
    res.status(200).json(await startSession(res, user, { replaces: req.user!.sid }));
  } catch (error) {
    sendError(res, error, "Failed to check the recovery code");
  }
});

// POST /auth/passkeys/recovery-codes: replaces all earlier codes.
router.post("/recovery-codes", async (req: Request, res: Response): Promise<void> => {
  try {
    requirePasskey(req);
    const recoveryCodes = await prisma.$transaction((tx) => newRecoveryCodes(tx, req.user!.id));
    notify(req.user!.email, "New recovery codes were created for your account. The old ones no longer work.");
    res.status(201).json({ recoveryCodes });
  } catch (error) {
    sendError(res, error, "Failed to create recovery codes");
  }
});

// DELETE /auth/passkeys/:id
router.delete("/:id", async (req: Request<{ id: string }>, res: Response): Promise<void> => {
  try {
    requirePasskey(req);
    const userId = req.user!.id;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const passkey = await tx.passkey.findFirst({ where: { id: req.params.id, userId } });
      if (!passkey) throw new HttpError(404, "Passkey not found");
      // With none left, the password alone would be enough to add a new one.
      if ((await tx.passkey.count({ where: { userId } })) === 1) throw new HttpError(409, "Add another passkey before removing your last one");
      await tx.passkey.delete({ where: { id: passkey.id } });
    });
    recordSecurityEvent({ req, action: "passkey_removed", severity: "info", targetType: "auth", actorId: userId });
    notify(req.user!.email, "A passkey was removed from your account.");
    res.status(200).json({ message: "Passkey removed" });
  } catch (error) {
    sendError(res, error, "Failed to remove the passkey");
  }
});

export default router;
