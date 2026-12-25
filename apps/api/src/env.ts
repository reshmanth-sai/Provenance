import "dotenv/config";
import { createPrivateKey } from "node:crypto";
import { z } from "zod";

const secret = z.string("is not set").min(32, "must be at least 32 characters (openssl rand -base64 48)");
const isProd = process.env.NODE_ENV === "production";

const schema = z
  .object({
    NODE_ENV: z.string().default("development"),
    PORT: z.coerce.number().int().min(0).max(65535).default(4000),
    DATABASE_URL: z.string("is not set"),
    JWT_SECRET: secret,
    JWT_REFRESH_SECRET: secret,
    JWT_ACCESS_EXPIRY: z.string().default("15m"),
    CORS_ORIGIN: z.string().default("http://localhost:3000"),
    FRONTEND_URL: z.url().default("http://localhost:3000"),
    COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default(isProd ? "none" : "lax"),
    // "console" prints emails, including sign-in links, to the log. Fine locally; production must choose explicitly.
    SMTP_URL: isProd ? z.string('is not set (use "console" to print emails to the log)') : z.string().default("console"),
    MAIL_FROM: z.string().default("Provenance <no-reply@localhost>"),
    // Shared with the web app, so its lookups count against each visitor. Unset, they all share one limit.
    WEB_SERVER_KEY: secret.optional(),
    // Signs downloadable copies of degrees, and checkpoints of each record. Unset turns both off.
    // To replace it, move the old value to OLD_SIGNING_KEYS. Steps in docs/REPLACE-SIGNING-KEY.md.
    SIGNING_KEY: secret.regex(/^[^,\s]+$/, "must not contain commas or spaces").optional(),
    // Replaced keys that still count, separated by commas.
    OLD_SIGNING_KEYS: z.string().default("").transform((v) => v.split(",").map((k) => k.trim()).filter(Boolean)).pipe(z.array(secret)),
    // An RFC 3161 service that signs each checkpoint with the time. It receives a fingerprint and nothing else.
    TIMESTAMP_URL: z.url().regex(/^https:|^http:\/\/localhost[:/]/, "must start with https://").optional(),
    // Notifications on graduates' devices. Unset turns them off; emails still go out. Make a pair with: npx web-push generate-vapid-keys
    VAPID_PUBLIC_KEY: z.string().regex(/^[\w-]{87}$/, "is not a VAPID public key").optional(),
    VAPID_PRIVATE_KEY: z.string().regex(/^[\w-]{43}$/, "is not a VAPID private key").optional(),
    // Offers to fill in the upload form by sending the document to Google's Gemini. Unset turns it off.
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().default("gemini-helium"),
    // Lets graduates fetch a document from DigiLocker (India). Needs a partner account; unset turns it off.
    DIGILOCKER_CLIENT_ID: z.string().optional(),
    DIGILOCKER_CLIENT_SECRET: z.string().optional(),
    // "Add to Google Wallet" on confirmed degrees: the issuer ID, and everything inside the service account's JSON key file.
    GOOGLE_WALLET_ISSUER_ID: z.string().regex(/^\d+$/, "must be the number shown in the Google Wallet console").optional(),
    GOOGLE_WALLET_KEY: z.string().transform((text, ctx) => {
      try {
        const { client_email, private_key } = JSON.parse(text);
        createPrivateKey(private_key);
        return z.object({ client_email: z.email(), private_key: z.string() }).parse({ client_email, private_key });
      } catch {
        ctx.addIssue("must be the whole content of the service account's JSON key file, on one line"); // never quote it: it is a secret
        return z.NEVER;
      }
    }).optional(),
    // Only for the domain-proof lookup. Unset uses the system resolver.
    DNS_SERVER: z.string().optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).optional(),
    SENTRY_DSN: z.url().optional(),
    // Delete uploaded files this many days after the institution's decision. Unset keeps them.
    DOCUMENT_RETENTION_DAYS: z.coerce.number().int().min(1).optional(),
    STORAGE_DIR: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default("auto"),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
  })
  .refine((e) => !e.S3_BUCKET || (e.S3_ENDPOINT && e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY), {
    path: ["S3_BUCKET"],
    message: "also needs S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY",
  })
  .refine((e) => !e.OLD_SIGNING_KEYS.length || (e.SIGNING_KEY && !e.OLD_SIGNING_KEYS.includes(e.SIGNING_KEY)), {
    path: ["OLD_SIGNING_KEYS"],
    message: "needs a SIGNING_KEY that is not in the list",
  })
  .refine((e) => !e.VAPID_PUBLIC_KEY === !e.VAPID_PRIVATE_KEY, {
    path: ["VAPID_PUBLIC_KEY"],
    message: "and VAPID_PRIVATE_KEY must be set together",
  })
  .refine((e) => !e.DIGILOCKER_CLIENT_ID === !e.DIGILOCKER_CLIENT_SECRET, {
    path: ["DIGILOCKER_CLIENT_ID"],
    message: "and DIGILOCKER_CLIENT_SECRET must be set together",
  })
  .refine((e) => !e.GOOGLE_WALLET_KEY === !e.GOOGLE_WALLET_ISSUER_ID, {
    path: ["GOOGLE_WALLET_KEY"],
    message: "and GOOGLE_WALLET_ISSUER_ID must be set together",
  })
  .refine((e) => !isProd || e.S3_BUCKET || e.STORAGE_DIR, {
    path: ["S3_BUCKET"],
    message: "is not set. Without it, set STORAGE_DIR to a persistent volume, or uploads are lost on every deploy",
  })
  .refine((e) => e.JWT_SECRET !== e.JWT_REFRESH_SECRET, {
    path: ["JWT_REFRESH_SECRET"],
    message: "must differ from JWT_SECRET",
  });

// `KEY=""` in an env file means "not set".
const parsed = schema.safeParse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== "")));
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
  throw new Error(`Fatal: invalid environment. See .env.example.\n${lines.join("\n")}`);
}

export const env = parsed.data;
