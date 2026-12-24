import webpush = require("web-push");
import { prisma } from "@provenance/db";
import { env } from "../env.js";
import { log } from "../lib/log.js";
import { sendMail } from "./mailer.js";

const DAY = 24 * 60 * 60;
const site = env.FRONTEND_URL.replace(/\/+$/, "");

const vapidDetails = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
  ? {
      // Push services want a way to reach whoever runs this. They refuse a plain http address.
      subject: site.startsWith("https:") ? site : "mailto:nobody@localhost",
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
    }
  : null;

interface News { subject: string; text: string; path: string; short: string }

/** Encrypted for the device, so the push service in between cannot read it. */
async function push(userId: string, { subject, short, path }: News, tag: string): Promise<void> {
  if (!vapidDetails) return;
  const devices = await prisma.pushDevice.findMany({ where: { userId } });
  const payload = JSON.stringify({ title: subject, body: short, url: path, tag });
  await Promise.all(devices.map(async ({ endpoint, p256dh, auth }) => {
    try {
      await webpush.sendNotification({ endpoint, keys: { p256dh, auth } }, payload, { vapidDetails, TTL: 3 * DAY, timeout: 10_000 });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // The browser said stop, or no longer exists.
      if (status === 404 || status === 410) await prisma.pushDevice.deleteMany({ where: { endpoint } });
      else log.warn(`[PUSH] not delivered (${status ?? (error as Error).message})`);
    }
  }));
}

/**
 * Tells a graduate about a decision that is already recorded, so it never throws and no request waits for it.
 * A phone shows these on its lock screen, so a refusal only says that there is an answer.
 */
export function tellGraduate(userId: string, what: "confirmed" | "issued" | "refused" | "withdrawn", institution: string, credential: { id: string; credentialTitle: string }, reason?: string): Promise<void> {
  const title = credential.credentialTitle;
  const check = `/verify/${credential.id}`;
  const news: News = {
    confirmed: { subject: `${institution} confirmed your request`, short: title, path: check, text: `${institution} checked its records and confirmed "${title}". Anyone you send this link to can check it:` },
    issued: { subject: `${institution} issued you a credential`, short: title, path: check, text: `${institution} added "${title}" to your account. Anyone you send this link to can check it:` },
    refused: { subject: `${institution} answered your request`, short: "Open Provenance to see what they said.", path: "/dashboard", text: `${institution} did not confirm "${title}". Their reason:\n\n${reason}\n\nIf you think this is a mistake, contact them. You can ask again here:` },
    withdrawn: { subject: `${institution} changed one of your credentials`, short: "Open Provenance to see what changed.", path: "/dashboard", text: `${institution} withdrew "${title}". Anyone who checks it will now see that. Contact them if you did not expect this. Your credentials:` },
  }[what];

  return (async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerifiedAt: true, decisionEmails: true } });
    if (!user.emailVerifiedAt) return; // may be someone else's address
    if (user.decisionEmails) sendMail({ to: user.email, subject: news.subject, text: `${news.text}\n\n${site}${news.path}\n\nTurn these emails off at ${site}/dashboard/privacy` });
    await push(userId, news, credential.id);
  })().catch((error) => log.error("Could not notify a graduate:", error));
}
