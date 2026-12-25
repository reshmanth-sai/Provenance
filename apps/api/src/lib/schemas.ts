import { z } from "zod";
import { addressProblem } from "./outside.js";

const text = (label: string, max: number) =>
  z.string(`${label} is required`).trim().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`);

const optionalText = (label: string, max: number) =>
  z.string(`${label} must be text`).trim().max(max, `${label} must be at most ${max} characters`).nullish().transform((v) => v || null);

const email = z
  .string("A valid email address is required")
  .trim()
  .toLowerCase()
  .max(254, "A valid email address is required")
  .pipe(z.email("A valid email address is required"));

const newPassword = z
  .string("Password is required")
  .min(10, "Password must be at least 10 characters")
  // bcrypt silently ignores everything after 72 bytes.
  .refine((p) => Buffer.byteLength(p) <= 72, "Password must be at most 72 bytes");

const optionalDate = z
  .string("issueDate is not a valid date")
  .nullish()
  .transform((v) => (v ? new Date(v) : null))
  .refine((d) => !d || !Number.isNaN(d.getTime()), "issueDate is not a valid date");

const credentialFields = {
  credentialType: text("credentialType", 100),
  credentialTitle: text("credentialTitle", 300),
  issueDate: optionalDate,
  certificateNumber: optionalText("certificateNumber", 200),
};

const token = z.string("This link is not valid").regex(/^[\w-]{43}$/, "This link is not valid");

export const registerBody = z.object({ email, password: newPassword });

export const registerInstitutionBody = z.object({
  institutionName: text("Institution name", 200),
  domain: z
    .string("Institutional domain is required")
    .trim()
    .toLowerCase()
    .transform((d) => d.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""))
    .refine((d) => d.length <= 253 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d), "Enter the institution's domain, for example northbridge.edu"),
  email,
  password: newPassword,
});

export const loginBody = z.object({
  email: z.string("Email and password are required").trim().toLowerCase().min(1, "Email and password are required").max(254),
  password: z.string("Email and password are required").min(1, "Email and password are required").max(1000),
});

export const verifyEmailBody = z.object({ token });
export const forgotPasswordBody = z.object({ email });
export const resetPasswordBody = z.object({ token, password: newPassword });
export const acceptInviteBody = resetPasswordBody;

const credentialResponse = z.looseObject({ id: z.string().max(1400), response: z.looseObject({}) }, "The passkey response is not valid");
export const passkeyRegisterBody = z.object({ response: credentialResponse, name: text("A name for the passkey", 60) });
export const passkeyAuthBody = z.object({ response: credentialResponse });
export const recoveryBody = z.object({
  code: z.string("Enter a recovery code").trim().toLowerCase().regex(/^[0-9a-f]{5}(-[0-9a-f]{5}){3}$/, "A recovery code looks like 1a2b3-4c5d6-7e8f9-0a1b2"),
});
export const inviteBody = z.object({ email, role: z.enum(["owner", "staff"], "Choose owner or staff") });

export const profileBody = z.object({
  name: text("Name", 120),
  publicUsername: z
    .string("Public username is required")
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{3,30}$/, "Public username must be 3-30 characters long and contain only letters, numbers, underscores, or hyphens"),
  headline: optionalText("Headline", 200),
  bio: optionalText("Bio", 2000),
  avatarUrl: optionalText("Avatar URL", 2000).refine(
    (v) => !v || (URL.canParse(v) && /^https?:$/.test(new URL(v).protocol)),
    "Avatar URL must be a valid http or https address"
  ),
  showName: z.boolean("showName must be true or false").optional(),
});

// The server posts to this address, so only the browser makers' own push services are allowed.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)+push\.apple\.com|([\w-]+\.)+push\.services\.mozilla\.com|([\w-]+\.)+notify\.windows\.com)$/;
export const pushBody = z.object({
  endpoint: z.string("The device address is not valid").max(1000).refine((v) => {
    const url = URL.canParse(v) ? new URL(v) : null;
    return url?.protocol === "https:" && !url.port && !url.username && PUSH_HOSTS.test(url.hostname);
  }, "This browser's push service is not supported"),
  keys: z.object({
    p256dh: z.string().regex(/^[\w-]{87}=?$/, "The device key is not valid"),
    auth: z.string().regex(/^[\w-]{22}(==)?$/, "The device key is not valid"),
  }, "The device key is not valid"),
});

export const selfUploadBody = z.object({
  claimedIssuerName: text("claimedIssuerName", 200),
  ...credentialFields,
  digilockerReceipt: z.string().max(4000, "is not a receipt").optional().describe("From POST /documents/digilocker/file, if this is that file"),
});
export const digilockerListBody = z.object({ code: text("The code", 2000), state: text("The state", 2000) });
export const digilockerFileBody = z.object({ ticket: text("The ticket", 8000), uri: text("The document", 300) });
const holderName = text("The graduate's name", 200);
export const issueCredentialBody = z.object({ candidateEmail: email, holderName, ...credentialFields });

export const privacyBody = z.object({ decisionEmails: z.boolean("Say true or false") });
export const deleteAccountBody = z.object({ password: z.string("Enter your password").min(1, "Enter your password").max(1000) });
export const keyBody = z.object({ name: text("A name for the key", 60) });
export const alertBody = z.object({
  url: text("The address", 500).superRefine((url, ctx) => {
    const problem = addressProblem(url);
    if (problem) ctx.addIssue(problem);
  }),
});
export const checksBody = z.object({
  degrees: z.array(z.string("Each degree must be a check page link or its ID").max(500, "Each degree must be a check page link or its ID"), "Send degrees as a list of links or IDs")
    .min(1, "Send at least one degree").max(25, "Send at most 25 degrees at a time"),
});

export const MAX_ROWS = 500;
export const issueManyBody = z.object({
  rows: z.array(z.unknown(), "The file has no rows").min(1, "The file has no rows").max(MAX_ROWS, `A file can have at most ${MAX_ROWS} rows. Split it into smaller files`),
  check: z.boolean("check must be true or false").default(false),
});
/** Stricter than the single form: nobody reads every row, spreadsheets damage values, and entries can't be edited. */
export const issueManyRow = z.object({
  candidateEmail: email,
  holderName: text("The name", 200).refine((v) => !/[?\uFFFD]/.test(v), "The name has a “?” in it, which usually means its letters were lost. Save the file as CSV UTF-8"),
  credentialType: z.enum(["degree", "certificate", "transcript", "license"], "The kind must be degree, certificate, transcript or licence"),
  credentialTitle: text("The title", 300).refine((v) => !v.includes("\uFFFD"), "Some letters in the title were lost. Save the file as CSV UTF-8"),
  issueDate: z.iso.date("The date must be a real date, like 2026-06-30").refine((v) => v >= "1900", "The date is before 1900").transform((v) => new Date(v)),
  certificateNumber: optionalText("The certificate number", 200).refine((v) => !v || !/^\d(\.\d+)?E\+\d+$/i.test(v), "The spreadsheet shortened this certificate number. Format that column as text"),
});
export const approveBody = z.object({ holderName });
export const rejectBody = z.object({ rejectionReason: text("A rejection reason", 1000) });
export const revokeBody = z.object({ reason: optionalText("Reason", 1000) });
