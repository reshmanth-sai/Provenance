import nodemailer from "nodemailer";
import { env } from "../env.js";
import { log } from "../lib/log.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Mail "sent" while NODE_ENV=test, so tests can follow the links. */
export const testOutbox: Mail[] = [];

const transport = env.SMTP_URL === "console" ? null : nodemailer.createTransport({ url: env.SMTP_URL, pool: true }); // a file of degrees sends hundreds, over a few shared connections

/**
 * Sends in the background: a slow or broken mail server must not fail or slow the request,
 * and response time must not reveal whether an address has an account.
 * shortcut: retries live in memory, so a restart mid-retry loses the mail and the user must ask again.
 */
export function sendMail(mail: Mail): void {
  if (env.NODE_ENV === "test") {
    testOutbox.push(mail);
    return;
  }
  if (!transport) {
    // Plain text, not a JSON line, so the link can be copied from the terminal.
    console.log(`[MAIL] To: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`);
    return;
  }
  void deliver(mail);
}

async function deliver(mail: Mail, attempt = 1): Promise<void> {
  try {
    await transport!.sendMail({ from: env.MAIL_FROM, ...mail });
  } catch (err) {
    log.error(`[MAIL] Attempt ${attempt}/3 failed: ${mail.subject}:`, err);
    if (attempt < 3) setTimeout(() => void deliver(mail, attempt + 1), attempt * 30_000).unref();
  }
}
