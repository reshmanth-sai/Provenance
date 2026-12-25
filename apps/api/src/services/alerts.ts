import crypto from "crypto";
import { prisma, type Prisma } from "@provenance/db";
import { env } from "../env.js";
import { log } from "../lib/log.js";
import { post } from "../lib/outside.js";
import { sendMail } from "./mailer.js";
import { getVerifyUrl } from "./qr-generator.js";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** How long to wait after each failed try. After the last one we give up, a bit over two days in. */
const WAITS = [1, 10, 60, 6 * 60, 24 * 60, 24 * 60].map((m) => m * MINUTE);

export const newSecret = () => `whsec_${crypto.randomBytes(32).toString("base64")}`;

/** Signed the way standardwebhooks.com describes, so ready-made libraries can check it. */
export function send(to: { url: string; secret: string }, id: string, message: object): Promise<string | null> {
  const body = JSON.stringify(message);
  const seconds = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac("sha256", Buffer.from(to.secret.slice("whsec_".length), "base64")).update(`${id}.${seconds}.${body}`).digest("base64");
  return post(to.url, body, { "webhook-id": id, "webhook-timestamp": seconds, "webhook-signature": `v1,${signature}` });
}

/**
 * Remembers which confirmed degrees an account asked about, if it has an alert address. Call it before looking a degree up:
 * the lock makes a withdrawal at the same moment either wait and see this, or finish first and show up in the answer.
 */
export async function watch(userId: string, credentialIds: string[]): Promise<void> {
  if (!credentialIds.length) return;
  await prisma.$executeRaw`
    INSERT INTO "Watch" ("userId", "credentialId", "checkedAt")
    SELECT a."userId", c."id", now() AT TIME ZONE 'utc'
    FROM "Credential" c JOIN "AlertAddress" a ON a."userId" = ${userId}
    WHERE c."id" = ANY(${credentialIds}) AND c."status" = 'verified'
    ORDER BY c."id" FOR SHARE OF c
    ON CONFLICT ("userId", "credentialId") DO UPDATE SET "checkedAt" = EXCLUDED."checkedAt"`;
}

/** Part of the withdrawal itself, so a withdrawal is never recorded without its alerts. */
export async function queueAlerts(tx: Prisma.TransactionClient, credentialId: string): Promise<void> {
  const watching = await tx.watch.findMany({ where: { credentialId }, select: { userId: true, credentialId: true } });
  if (!watching.length) return;
  await tx.alert.createMany({ data: watching });
  await tx.watch.deleteMany({ where: { credentialId } });
}

const due = () => prisma.alert.findMany({
  where: { nextTryAt: { lte: new Date() } }, orderBy: { nextTryAt: "asc" }, take: 20, include: { address: { include: { user: { select: { email: true } } } } },
});

async function tryOnce(alert: Awaited<ReturnType<typeof due>>[number]): Promise<void> {
  const { id, address, credentialId, createdAt, nextTryAt } = alert;
  const tries = alert.tries + 1;
  // Books the next try first. Two processes can't both take it, and a crash while sending means another try, not a lost alert.
  const { count } = await prisma.alert.updateMany({ where: { id, nextTryAt }, data: { tries, nextTryAt: new Date(Date.now() + (WAITS[tries - 1] ?? DAY)) } });
  if (count === 0) return;
  const problem = await send(address, id, {
    type: "degree.withdrawn",
    timestamp: createdAt.toISOString(),
    data: { answer: "withdrawn", checkPage: getVerifyUrl(credentialId, env.FRONTEND_URL) },
  });
  const over = !problem || tries > WAITS.length;
  // updateMany: the address, and this with it, may have been removed while we were sending.
  await prisma.alert.updateMany({ where: { id }, data: { problem, ...(!problem && { deliveredAt: new Date() }), ...(over && { nextTryAt: null }) } });
  if (!problem || !over) return;
  const { count: first } = await prisma.alertAddress.updateMany({
    where: { userId: address.userId, OR: [{ warnedAt: null }, { warnedAt: { lt: new Date(Date.now() - DAY) } }] }, data: { warnedAt: new Date() },
  });
  if (first) {
    sendMail({
      to: address.user.email,
      subject: "Your software missed a withdrawal",
      text: `A degree you checked has been withdrawn, but we couldn't tell your software. We tried ${tries} times over about two days. The last problem: ${problem}.\n\nSee which degrees at ${env.FRONTEND_URL.replace(/\/+$/, "")}/keys\n\nWe send this at most once a day.`,
    });
  }
}

let running: Promise<void> | null = null;
let again = false;
let timer: NodeJS.Timeout | undefined;

/** Sends everything that is due. One run at a time; a call during a run makes it look once more. */
export function sendAlerts(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      // shortcut: 20 at a time, so many slow addresses delay the others; give each account its own turn when that shows.
      for (let batch = await due(); batch.length; batch = await due()) await Promise.all(batch.map(tryOnce));
    } while (again);
  })().catch((error) => log.error("[ALERTS] run failed:", error)).finally(() => { running = null; });
  return running;
}

/** On boot, then when the next try is due. With nothing waiting it looks once an hour, so a serverless database can sleep. */
export function startAlerts(): void {
  const run = async () => {
    await sendAlerts();
    const next = await prisma.alert.findFirst({ where: { nextTryAt: { not: null } }, orderBy: { nextTryAt: "asc" }, select: { nextTryAt: true } }).catch(() => null);
    const wait = next ? next.nextTryAt!.getTime() - Date.now() : Infinity;
    clearTimeout(timer);
    timer = setTimeout(run, Math.min(60 * MINUTE, Math.max(1000, wait)));
    timer.unref();
  };
  wake = () => void run();
  wake();
}

/** After a withdrawal. Nobody waits for it. */
export let wake: () => void = () => void sendAlerts();
