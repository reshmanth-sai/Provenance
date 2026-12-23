import nodemailer from "nodemailer";
import { env } from "../env.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Mail "sent" while NODE_ENV=test, so tests can follow the links. */
export const testOutbox: Mail[] = [];

const transport = env.SMTP_URL === "console" ? null : nodemailer.createTransport(env.SMTP_URL);

/**
 * Sends in the background: a slow or broken mail server must not fail or slow the request,
 * and response time must not reveal whether an address has an account.
 * shortcut: a failed send is only logged and the user must ask again; the Phase 1 job queue adds retries.
 */
export function sendMail(mail: Mail): void {
  if (env.NODE_ENV === "test") {
    testOutbox.push(mail);
    return;
  }
  if (!transport) {
    console.log(`[MAIL] To: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`);
    return;
  }
  transport.sendMail({ from: env.MAIL_FROM, ...mail }).catch((err) => console.error(`[MAIL] Failed: ${mail.subject}:`, err.message));
}
