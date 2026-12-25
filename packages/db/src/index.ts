import { PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export const prisma = global.__prisma || new PrismaClient({
  // The long format quotes query values, which would put personal data in logs and error reports.
  errorFormat: process.env.NODE_ENV === "production" ? "minimal" : "colorless",
});

if (process.env.NODE_ENV !== "production") {
  global.__prisma = prisma;
}

const BCRYPT_SALT_ROUNDS = 10;

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, BCRYPT_SALT_ROUNDS);
}

export async function comparePassword(plainPassword: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

/** Signs a user out everywhere and forgets their passkeys, so the next sign-in sets up a new one. */
export async function clearSecondStep(userId: string): Promise<void> {
  const where = { userId };
  await prisma.$transaction([
    prisma.session.deleteMany({ where }),
    prisma.passkey.deleteMany({ where }),
    prisma.recoveryCode.deleteMany({ where }),
  ]);
}

export * from "@prisma/client";
