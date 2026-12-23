import { prisma } from "@provenance/db";
import { env } from "../env.js";
import { log } from "../lib/log.js";
import { sendMail } from "./mailer.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * Emails an institution's staff that requests are waiting: at most once a day, and only for something new
 * or once a week for the same ones. Degree titles are left out: anyone can upload one, so they could carry
 * a message of their own into an email that staff trust.
 */
export async function remindStaff(issuerId?: string): Promise<void> {
  const now = Date.now();
  const waiting = await prisma.issuer.findMany({
    where: {
      id: issuerId,
      status: "approved",
      requests: { some: { status: "pending" } },
      OR: [{ remindedAt: null }, { remindedAt: { lt: new Date(now - DAY) } }],
    },
    select: {
      id: true, name: true, remindedAt: true,
      requests: { where: { status: "pending" }, orderBy: { requestedAt: "asc" }, select: { requestedAt: true } },
      members: { where: { user: { emailVerifiedAt: { not: null } } }, select: { user: { select: { email: true } } } },
    },
  });
  for (const { id, name, remindedAt, requests, members } of waiting) {
    const isNew = !remindedAt || requests[requests.length - 1].requestedAt > remindedAt;
    if (!isNew && remindedAt.getTime() > now - 7 * DAY) continue;
    // Only one of two simultaneous runs finds the old value, so only one sends.
    const { count } = await prisma.issuer.updateMany({ where: { id, remindedAt }, data: { remindedAt: new Date(now) } });
    if (count === 0) continue;

    const one = requests.length === 1;
    const since = requests[0].requestedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    for (const { user } of members) {
      sendMail({
        to: user.email,
        subject: one ? "A graduate is waiting for your answer" : `${requests.length} requests are waiting for your answer`,
        text: `${one ? "1 request is" : `${requests.length} requests are`} waiting for ${name} to confirm or turn down. ${one ? "It was" : "The oldest was"} sent on ${since}.\n\n${env.FRONTEND_URL.replace(/\/+$/, "")}/issuer/queue\n\nWe send this at most once a day, and only while something is waiting.`,
      });
    }
  }
}

const failed = (error: unknown) => log.error("Could not remind staff:", error);

/** A new request is announced at once if the day's email is still unused. Nobody waits for it. */
export const announceRequest = (issuerId: string): void => void remindStaff(issuerId).catch(failed);

/** Picks up what arrived after the day's email. Rare enough to let a serverless database sleep. */
export function startReminders(): void {
  const run = () => void remindStaff().catch(failed);
  run();
  setInterval(run, 6 * HOUR).unref();
}
