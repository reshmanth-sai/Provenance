import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma, type Session, type User } from "@provenance/db";
import { env } from "../env.js";
import type { JwtTokenPayload } from "../middleware/auth.js";

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export function refreshCookieOptions(maxAge?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production" || env.COOKIE_SAME_SITE === "none",
    sameSite: env.COOKIE_SAME_SITE,
    path: "/",
    ...(maxAge !== undefined && { maxAge }),
  };
}

/** Session id from the refresh cookie, or null if it is missing, forged or expired. */
export function readSessionId(req: Request): string | null {
  try {
    const { sid } = jwt.verify(req.cookies?.refreshToken ?? "", env.JWT_REFRESH_SECRET) as { sid?: unknown };
    return typeof sid === "string" ? sid : null;
  } catch {
    return null;
  }
}

/** What the browser gets after sign-in and on every refresh. */
export async function sessionResponse(session: Session, user: User) {
  const passkey = session.passkeyAt !== null;
  const payload: JwtTokenPayload = { userId: user.id, email: user.email, role: user.role, sid: session.id, passkey };
  // Staff and admins must finish with a passkey before any of their routes answer.
  const needsPasskey =
    user.role === "candidate" || passkey ? null : (await prisma.passkey.count({ where: { userId: user.id } })) ? "verify" : "setup";
  const hasKeys = user.role === "candidate" && (await prisma.apiKey.count({ where: { userId: user.id } })) > 0;
  return {
    accessToken: jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_ACCESS_EXPIRY as any }),
    user: { id: user.id, email: user.email, role: user.role, emailVerified: user.emailVerifiedAt !== null, needsPasskey, hasKeys },
  };
}

/** Signs a user in. After a passkey check this replaces the password-only session with a new one. */
export async function startSession(res: Response, user: User, passkeyFor?: { replaces: string }) {
  const [, session] = await prisma.$transaction([
    prisma.session.deleteMany({
      where: { userId: user.id, OR: [{ expiresAt: { lt: new Date() } }, ...(passkeyFor ? [{ id: passkeyFor.replaces }] : [])] },
    }),
    prisma.session.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() + SESSION_MS), passkeyAt: passkeyFor ? new Date() : null },
    }),
  ]);
  const refreshToken = jwt.sign({ sid: session.id }, env.JWT_REFRESH_SECRET, { expiresIn: SESSION_MS / 1000 });
  res.cookie("refreshToken", refreshToken, refreshCookieOptions(SESSION_MS));
  return sessionResponse(session, user);
}
