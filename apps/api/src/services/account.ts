import crypto from "crypto";
import { prisma } from "@provenance/db";
import { env } from "../env.js";
import { sendMail } from "./mailer.js";
import type { TxClient } from "./hash-chain.js";

type Purpose = "verify_email" | "reset_password";

const HOUR = 60 * 60 * 1000;
const LIFETIME: Record<Purpose, number> = { verify_email: 48 * HOUR, reset_password: 1 * HOUR };

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/** Creates a single-use link and invalidates earlier ones. Only the token's hash is stored. */
async function createLink(userId: string, purpose: Purpose, page: string, lifetime = LIFETIME[purpose]): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  await prisma.$transaction([
    prisma.emailToken.deleteMany({ where: { userId, purpose } }),
    prisma.emailToken.create({ data: { tokenHash: hashToken(token), userId, purpose, expiresAt: new Date(Date.now() + lifetime) } }),
  ]);
  // In the fragment, so the token never reaches server logs or Referer headers.
  return `${env.FRONTEND_URL.replace(/\/+$/, "")}${page}#token=${token}`;
}

/** Uses up a token. Returns its user id, or null if it is unknown, expired or already used. */
export async function consumeToken(tx: TxClient, token: string, purpose: Purpose): Promise<string | null> {
  const tokenHash = hashToken(token);
  const row = await tx.emailToken.findUnique({ where: { tokenHash } });
  if (!row || row.purpose !== purpose || row.expiresAt < new Date()) return null;
  const { count } = await tx.emailToken.deleteMany({ where: { tokenHash } });
  return count === 1 ? row.userId : null;
}

export async function sendVerificationEmail(user: { id: string; email: string }): Promise<void> {
  const link = await createLink(user.id, "verify_email", "/verify-email");
  sendMail({
    to: user.email,
    subject: "Confirm your email for Provenance",
    text: `Confirm this address to finish setting up your Provenance account:\n\n${link}\n\nThe link works once and expires in 48 hours. If you did not sign up, ignore this email.`,
  });
}

export async function sendPasswordResetEmail(user: { id: string; email: string }): Promise<void> {
  const link = await createLink(user.id, "reset_password", "/reset-password");
  sendMail({
    to: user.email,
    subject: "Reset your Provenance password",
    text: `Choose a new password here:\n\n${link}\n\nThe link works once and expires in 1 hour. If you did not ask for this, ignore this email; your password has not changed.`,
  });
}

/** Tells someone an institution issued them a credential and lets them claim the account by setting a password. */
export async function sendClaimEmail(user: { id: string; email: string }, institution: string, title: string): Promise<void> {
  const link = await createLink(user.id, "reset_password", "/reset-password", 7 * 24 * HOUR);
  sendMail({
    to: user.email,
    subject: `${institution} issued you a credential`,
    text: `${institution} issued you "${title}" on Provenance.\n\nSet a password to claim your account:\n\n${link}\n\nThe link works once and expires in 7 days. After that, use "Forgot password" with this email address.`,
  });
}
