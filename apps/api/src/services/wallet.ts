import jwt from "jsonwebtoken";
import type { Issuer } from "@provenance/db";
import { env } from "../env.js";
import { HttpError } from "../lib/http.js";
import { getVerifyUrl } from "./qr-generator.js";
import { canSign, readyToSign, type WithIssuer } from "./signing.js";

/** Google's limit for a link it promises to open. */
const LONGEST = 1800;
const words = (value: string) => ({ defaultValue: { language: "en", value } });

export const canWallet = (c: WithIssuer) => Boolean(env.GOOGLE_WALLET_KEY && canSign(c));

/**
 * A link that saves a pass for this degree to Google Wallet. Google learns what is on it only when the graduate opens the link.
 * shortcut: a saved pass stays as it is, so its code leads to today's answer. Update passes through Google's API when a
 * withdrawal has to show on the pass itself.
 */
export async function walletLink(credential: WithIssuer & { issuer: Issuer | null }): Promise<string> {
  const { GOOGLE_WALLET_KEY: key, GOOGLE_WALLET_ISSUER_ID: account } = env;
  if (!key || !account) throw new HttpError(503, "Google Wallet passes are not turned on here");
  const { issuer } = await readyToSign(credential);
  const page = getVerifyUrl(credential.id, env.FRONTEND_URL);
  const classId = `${account}.provenance_degree`;
  const pass = {
    id: `${account}.${credential.id}`,
    classId,
    hexBackgroundColor: "#0f4350",
    cardTitle: words("Provenance"),
    subheader: words(issuer.name),
    header: words(credential.credentialTitle),
    textModulesData: [
      { id: "name", header: "Name", body: credential.holderName },
      ...(credential.issueDate ? [{ id: "date", header: "Awarded", body: credential.issueDate.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) }] : []),
    ],
    barcode: { type: "QR_CODE", value: page, alternateText: "Scan for today’s answer" },
  };
  const token = jwt.sign(
    { aud: "google", typ: "savetowallet", origins: [new URL(env.FRONTEND_URL).origin], payload: { genericClasses: [{ id: classId }], genericObjects: [pass] } },
    key.private_key,
    { algorithm: "RS256", issuer: key.client_email },
  );
  if (token.length > LONGEST) throw new HttpError(422, "This degree’s title or name is too long for a Google Wallet link");
  return `https://pay.google.com/gp/v/save/${token}`;
}
