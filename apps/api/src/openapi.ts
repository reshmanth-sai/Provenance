import type { Router } from "express";
import { z } from "zod";
import { authenticateToken } from "./middleware/auth.js";
import adminRoutes from "./routes/admin.js";
import alertRoutes from "./routes/alerts.js";
import authRoutes from "./routes/auth.js";
import candidateRoutes from "./routes/candidate.js";
import documentRoutes from "./routes/documents.js";
import issuerRoutes from "./routes/issuer.js";
import keyRoutes from "./routes/keys.js";
import passkeyRoutes from "./routes/passkeys.js";
import privacyRoutes from "./routes/privacy.js";
import publicRoutes from "./routes/public.js";
import teamRoutes from "./routes/team.js";
import v1Routes, { requireKey } from "./routes/v1.js";

/** Where each router is mounted. index.ts mounts from this list too, so the docs cannot disagree with it. */
export const MOUNTS: Array<[string, Router]> = [
  ["/auth", authRoutes],
  ["/candidate/privacy", privacyRoutes],
  ["/candidate", candidateRoutes],
  ["/documents", documentRoutes],
  ["/admin", adminRoutes],
  ["/issuer", issuerRoutes],
  ["/keys", keyRoutes],
  ["/alerts", alertRoutes],
  ["/v1", v1Routes],
  ["/", publicRoutes],
];
const NESTED = new Map<unknown, string>([[passkeyRoutes, "/passkeys"], [teamRoutes, "/team"]]);

/** The only hand-written part. A test fails if a route is missing here. */
const SUMMARIES: Record<string, string> = {
  "GET /auth/passkeys": "List your passkeys and count unused recovery codes",
  "POST /auth/passkeys/register/options": "Start creating a passkey",
  "POST /auth/passkeys/register": "Finish creating a passkey. The first one returns recovery codes",
  "POST /auth/passkeys/authenticate/options": "Start the passkey step of signing in",
  "POST /auth/passkeys/authenticate": "Finish the passkey step of signing in",
  "POST /auth/passkeys/recover": "Use a recovery code instead of a passkey",
  "POST /auth/passkeys/recovery-codes": "Replace your recovery codes",
  "DELETE /auth/passkeys/{id}": "Remove a passkey",
  "POST /auth/register": "Create a candidate account",
  "POST /auth/register-institution": "Apply to register an institution",
  "POST /auth/login": "Sign in with email and password. Staff and admins then need a passkey",
  "POST /auth/refresh": "Get a new access token using the refresh cookie",
  "POST /auth/logout": "End this session",
  "POST /auth/verify-email": "Confirm an email address with an emailed token",
  "POST /auth/resend-verification": "Send the confirmation email again",
  "POST /auth/forgot-password": "Email a password reset link",
  "POST /auth/reset-password": "Set a new password with an emailed token",
  "POST /auth/accept-invite": "Join an institution with an emailed token",
  "GET /auth/me": "Who is signed in",
  "GET /candidate/profile": "Your profile",
  "PUT /candidate/profile": "Create or update your profile",
  "GET /candidate/credentials": "Your credentials, including rejected ones",
  "GET /candidate/credentials/{id}/signed": "Your confirmed credential as a signed Open Badges 3.0 file",
  "GET /candidate/credentials/{id}/facts": "Your confirmed credential as an SD-JWT, so you can leave facts out before you share it",
  "GET /candidate/privacy": "Your privacy settings, uploaded files, and how many companies keep a note that they checked your degrees",
  "PUT /candidate/privacy": "Turn emails about institutions' answers on or off",
  "GET /candidate/privacy/data": "Everything held about you, as JSON",
  "GET /candidate/privacy/files/{id}": "A file you uploaded",
  "POST /candidate/privacy/erase-names": "Erase the names institutions recorded for you. This can't be undone",
  "POST /candidate/privacy/delete-account": "Delete your account and files. Recorded degrees stay in institutions' records, without a name",
  "GET /candidate/push": "The key a browser needs to receive notifications, or null when they are off",
  "PUT /candidate/push": "Notify this browser when an institution decides",
  "GET /documents/read": "Whether this server can read a document to fill in the upload form",
  "POST /documents/read": "What a document says, read by Google's Gemini, to fill in the upload form. Nothing is stored, and it is not a check",
  "GET /documents/digilocker": "Whether this server can fetch documents from DigiLocker",
  "POST /documents/digilocker/start": "The DigiLocker address where you choose what to share",
  "POST /documents/digilocker/list": "Documents that institutions put in your DigiLocker account. Nothing is stored",
  "POST /documents/digilocker/file": "One of those documents, with a receipt to send along when you upload it",
  "POST /documents/self-upload": "Upload a document as a credential. Checks run in the background",
  "GET /documents": "Your documents",
  "GET /documents/{id}": "One document and its check results",
  "POST /documents/{id}/request-verification": "Ask the named institution to confirm a document",
  "GET /admin/institutions": "List institutions",
  "GET /admin/institutions/pending": "List institutions waiting for approval",
  "POST /admin/institutions/{id}/approve": "Approve an institution whose domain is proved",
  "POST /admin/institutions/{id}/reject": "Reject an institution",
  "GET /admin/users": "List users",
  "GET /admin/audit-log": "Audit log, newest first",
  "GET /admin/stats": "Platform totals",
  "GET /issuer/domain": "The DNS record that proves your domain, and its state",
  "POST /issuer/domain/verify": "Look up the DNS record now",
  "GET /issuer/team": "Members and open invitations",
  "POST /issuer/team/invites": "Invite a colleague (owners)",
  "DELETE /issuer/team/invites/{id}": "Cancel an invitation (owners)",
  "DELETE /issuer/team/members/{id}": "Remove a colleague (owners)",
  "GET /issuer/overview": "How long requests wait, and what you added to your record in the past 12 months",
  "GET /issuer/verification-requests": "Your institution's review queue",
  "GET /issuer/verification-requests/{id}": "One request with its document's check results",
  "GET /issuer/verification-requests/{id}/document": "The original file",
  "GET /issuer/verification-requests/{id}/pages/{page}": "One page of a PDF as a JPEG image",
  "POST /issuer/verification-requests/{id}/approve": "Confirm the credential and record it on the hash chain",
  "POST /issuer/verification-requests/{id}/reject": "Refuse the request with a reason",
  "GET /issuer/credentials": "Credentials linked to your institution",
  "POST /issuer/credentials": "Issue a credential to an email address",
  "POST /issuer/credentials/bulk": "Issue up to 500 credentials, or none if any row has a problem. With check, only report",
  "POST /issuer/credentials/{id}/revoke": "Revoke a credential",
  "GET /issuer/chain-audit": "Your hash chain, entry by entry",
  "GET /issuer/chain/verify": "Check that your hash chain is intact",
  "GET /keys": "Your keys for checking degrees from other software",
  "POST /keys": "Create a key. The answer is the only time it is shown",
  "DELETE /keys/{id}": "Remove a key. It stops working at once",
  "GET /alerts": "Your alert address, how many degrees it covers, and the latest alerts",
  "PUT /alerts": "Set the address that hears when a degree you checked is withdrawn. The answer is the only time the signing secret is shown",
  "DELETE /alerts": "Turn alerts off and forget which degrees you checked",
  "POST /alerts/test": "Send a test message to your alert address and report what happened",
  "POST /v1/checks": "Check up to 25 degrees by check page link or ID, with a key instead of signing in",
  "GET /u/{username}": "A candidate's public profile",
  "GET /institutions": "Approved institutions by name, 50 at a time. `q` searches names and proved web addresses, `page` starts at 1",
  "GET /institutions/{issuerId}": "One approved institution: its proved web address, public key, latest summary, and whether its record is intact",
  "GET /institutions/{issuerId}/did.json": "The public key that checks an institution's signed credentials",
  "GET /institutions/{issuerId}/checkpoints.json": "Signed, timestamped summaries of an institution's record, newest first. For older ones, follow the address in `older`",
  "GET /institutions/{issuerId}/withdrawn.json": "Signed list of an institution's withdrawn credentials (Bitstring Status List)",
  "GET /candidate/credentials/{id}/wallet": "A link that saves your confirmed credential to Google Wallet",
  "GET /institutions/{issuerId}/withdrawn.jwt": "The same list for SD-JWT checkers (Token Status List)",
  "GET /institutions/{issuerId}/issuer.json": "The institution's public keys for SD-JWT checkers (JWT VC Issuer Metadata)",
  "GET /verify/{credentialId}": "Check a credential",
  "GET /verify/{credentialId}/qr": "QR code for a credential's verify page",
};

interface Operation { method: string; path: string; roles: string[] | null; signedIn: boolean; withKey?: boolean; body?: z.ZodType }

/** Reads the routes, their role guards and their body schemas from the routers themselves. */
export function listOperations(): Operation[] {
  const found: Operation[] = [];
  const walk = (router: Router, prefix: string, inherited: { roles: string[] | null; signedIn: boolean }) => {
    let guard = inherited; // router.use() guards apply to what is declared after them
    for (const layer of (router as any).stack) {
      if (NESTED.has(layer.handle)) {
        walk(layer.handle, prefix + NESTED.get(layer.handle), guard);
        continue;
      }
      const handlers: any[] = layer.route ? layer.route.stack.map((l: any) => l.handle) : [layer.handle];
      const own = {
        signedIn: guard.signedIn || handlers.includes(authenticateToken),
        roles: handlers.find((h) => h.roles)?.roles ?? guard.roles,
      };
      if (!layer.route) {
        guard = own;
        continue;
      }
      const path = (prefix + layer.route.path).replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1").replace(/:(\w+)/g, "{$1}");
      const body = handlers.find((h) => h.bodySchema)?.bodySchema;
      for (const method of Object.keys(layer.route.methods)) found.push({ method: method.toUpperCase(), path, ...own, body, ...(handlers.includes(requireKey) && { signedIn: true, withKey: true }) });
    }
  };
  for (const [path, router] of MOUNTS) walk(router, path === "/" ? "" : path, { roles: null, signedIn: false });
  return found;
}

export const summaryFor = (op: Operation): string | undefined => SUMMARIES[`${op.method} ${op.path}`];

export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of listOperations()) {
    let content: Record<string, unknown> | undefined;
    if (op.body) {
      const { $schema: _dialect, ...schema } = z.toJSONSchema(op.body, { io: "input", unrepresentable: "any" }) as any;
      if (op.path === "/documents/self-upload") {
        schema.properties.file = { type: "string", format: "binary", description: "PDF, JPEG, PNG or WebP, up to 10 MB" };
        schema.required = [...(schema.required ?? []), "file"];
        content = { "multipart/form-data": { schema } };
      } else content = { "application/json": { schema } };
    }
    (paths[op.path] ??= {})[op.method.toLowerCase()] = {
      summary: summaryFor(op),
      tags: [op.path.split("/")[1]],
      ...(op.roles && { description: `Only for: ${op.roles.join(", ")}.` }),
      ...(op.signedIn && { security: [op.withKey ? { key: [] } : { accessToken: [] }] }),
      parameters: [...op.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: "path", required: true, schema: { type: "string" } })),
      ...(content && { requestBody: { required: true, content } }),
      responses: {
        "2XX": { description: "Success" },
        default: { description: "Refused or failed", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Provenance API", version: "0.1.0", description: "Request bodies are exact. Response bodies are not described yet." },
    paths,
    components: {
      securitySchemes: { accessToken: { type: "http", scheme: "bearer", bearerFormat: "JWT" }, key: { type: "http", scheme: "bearer", description: "A key that starts with prov_" } },
      schemas: { Error: { type: "object", required: ["error"], properties: { error: { type: "string" }, code: { type: "string" } } } },
    },
  };
}
