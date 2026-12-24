import { Router, Request, Response, NextFunction } from "express";
import { rateLimit } from "express-rate-limit";
import { prisma } from "@provenance/db";
import { env } from "../env.js";
import { sendError, validateBody } from "../lib/http.js";
import { checksBody } from "../lib/schemas.js";
import { hashToken } from "../services/account.js";
import { watch } from "../services/alerts.js";
import { checkCredential } from "../services/check.js";
import { verifyChain } from "../services/checkpoints.js";
import { getVerifyUrl } from "../services/qr-generator.js";

/** What companies' own software calls. Others depend on these names, so a change that breaks them needs /v2. */
const router = Router();
const MINUTE = 60 * 1000;

// Nobody can guess a key; this only keeps wrong ones from costing a database lookup each, without end.
const wrongKeyLimiter = rateLimit({
  windowMs: 15 * MINUTE,
  max: 50,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 401,
  message: { error: "Too many requests with a wrong key. Try again in 15 minutes" },
  standardHeaders: true,
  legacyHeaders: false,
});

/** Authorization: Bearer prov_... */
export async function requireKey(req: Request, res: Response, next: NextFunction): Promise<void> {
  const secret = /^Bearer (prov_[\w-]{43})$/i.exec(req.get("authorization") ?? "")?.[1];
  try {
    const key = secret && (await prisma.apiKey.findUnique({ where: { keyHash: hashToken(secret) } }));
    if (!key) {
      res.status(401).json({ error: "This key is missing, wrong or removed. Send it as: Authorization: Bearer prov_..." });
      return;
    }
    const minuteAgo = new Date(Date.now() - MINUTE);
    if (!key.lastUsedAt || key.lastUsedAt < minuteAgo) await prisma.apiKey.updateMany({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
    res.locals.account = key.userId;
    next();
  } catch (error) {
    sendError(res, error, "The key could not be checked. Try again");
  }
}

// Per account, so more keys don't mean more requests.
const accountLimiter = rateLimit({
  windowMs: MINUTE,
  max: 60,
  keyGenerator: (_req, res) => res.locals.account,
  message: { error: "Too many requests. You can send 60 a minute, with up to 25 degrees in each" },
  standardHeaders: true,
  legacyHeaders: false,
});

const findId = (text: string) =>
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(text)?.[0].toLowerCase() ?? /\/verify\/([\w-]+)/.exec(text)?.[1];

/** The same reading of the record as `verdict` on the check page. */
function answerFor({ verification: { status }, integrity }: NonNullable<Awaited<ReturnType<typeof checkCredential>>>) {
  if (integrity && !integrity.chainValid) return "record_altered";
  if (status === "verified") return integrity ? "confirmed" : "not_vouched_for";
  return { revoked: "withdrawn", pending: "waiting", rejected: "turned_down", unverified: "unconfirmed" }[status];
}

router.post("/checks", wrongKeyLimiter, requireKey, accountLimiter, validateBody(checksBody), async (req: Request, res: Response): Promise<void> => {
  // Degrees from one institution share one check of its record.
  const chains = new Map<string, ReturnType<typeof verifyChain>>();
  const chainOf = (issuerId: string) => {
    if (!chains.has(issuerId)) chains.set(issuerId, verifyChain(issuerId));
    return chains.get(issuerId)!;
  };
  try {
    await watch(res.locals.account, (req.body.degrees as string[]).map(findId).filter((id) => id !== undefined));
    const results = [];
    for (const asked of req.body.degrees as string[]) {
      const id = findId(asked);
      const found = id ? await checkCredential(id, chainOf) : null;
      const answer = found ? answerFor(found) : "not_found";
      results.push({
        asked,
        confirmed: answer === "confirmed",
        answer,
        title: found?.credential.title ?? null,
        kind: found?.credential.type ?? null,
        year: found?.credential.year ?? null,
        name: found?.credential.name ?? null,
        institution: found?.credential.institution ? { name: found.credential.institution, domain: found.credential.domain } : null,
        checkPage: found ? getVerifyUrl(id!, env.FRONTEND_URL) : null,
      });
    }
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ checkedAt: new Date().toISOString(), results });
  } catch (error) {
    sendError(res, error, "The degrees could not be checked. This says nothing about them. Try again");
  }
});

export default router;
