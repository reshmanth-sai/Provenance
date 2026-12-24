import { Router, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { prisma } from "@provenance/db";
import { proofFor, listCheckpoints, verifyChain } from "../services/checkpoints.js";
import { isShortFormOf, matchesRecord } from "../services/holder.js";
import { generateQrPng, generateQrSvg } from "../services/qr-generator.js";

import { recordSecurityEvent } from "../services/security-logger.js";
import { sendError } from "../lib/http.js";
import { log } from "../lib/log.js";
import { keyFor } from "../services/issuer-keys.js";
import { env } from "../env.js";
import { didDocument, withdrawnList } from "../services/signing.js";

const router = Router();

// Public credential data must not end up in search indexes.
router.use(["/u", "/verify"], (_req, res, next) => {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  next();
});

// Rate limiter for verification endpoints (30 requests per minute per IP)
const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: "Too many verification requests from this IP, please try again after a minute." },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    recordSecurityEvent({
      req,
      action: "verify_rate_limit_exceeded",
      severity: "warning",
      targetType: "public_verify",
      metadata: { limit: options.max, windowMs: options.windowMs },
    });
    res.status(options.statusCode).json(options.message);
  },
});

// Rate limiter for public profile endpoints (60 requests per minute per IP)
const profileLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { error: "Too many profile requests from this IP, please try again after a minute." },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    recordSecurityEvent({
      req,
      action: "profile_rate_limit_exceeded",
      severity: "warning",
      targetType: "public_profile",
      metadata: { limit: options.max, windowMs: options.windowMs },
    });
    res.status(options.statusCode).json(options.message);
  },
});

// Rate limiter for CPU-intensive QR code generation (60 requests per 15 minutes per IP)
const qrLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: { error: "Too many QR code requests from this IP, please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    recordSecurityEvent({
      req,
      action: "qr_rate_limit_exceeded",
      severity: "warning",
      targetType: "qr_generation",
      metadata: { limit: options.max, windowMs: options.windowMs },
    });
    res.status(options.statusCode).json(options.message);
  },
});

/**
 * GET /u/:username
 * Public candidate profile showing verified, revoked, and unconfirmed credentials.
 * Excludes rejected credentials and leaks zero internal IDs or emails.
 */
router.get("/u/:username", profileLimiter, async (req: Request<{ username: string }>, res: Response): Promise<void> => {
  const { username } = req.params;

  try {
    const profile = await prisma.candidateProfile.findUnique({
      where: { publicUsername: username },
      include: { user: { select: { emailVerifiedAt: true } } },
    });

    // An unconfirmed address may belong to someone else, so nothing is published under it.
    if (!profile || !profile.user.emailVerifiedAt) {
      res.status(404).json({ error: "Candidate profile not found" });
      return;
    }

    const credentials = await prisma.credential.findMany({
      where: { candidateId: profile.userId },
      include: { issuer: true, credentialEvents: { orderBy: { seq: "asc" }, select: { eventType: true, canonicalData: true } } },
      orderBy: { createdAt: "desc" },
    });

    const verifiedList = [];
    const revokedList = [];
    const unconfirmedList = [];

    // The graduate writes the name at the top of this page, so say when an institution recorded another one.
    // Only the answer is published, never the recorded name: it may be a former name.
    const nameMatches = (cred: (typeof credentials)[number]) =>
      cred.holderName && matchesRecord(cred, cred.credentialEvents) ? isShortFormOf(profile.name, cred.holderName) : null;

    for (const cred of credentials) {
      if (cred.status === "verified") {
        verifiedList.push({
          id: cred.id,
          type: cred.credentialType,
          title: cred.credentialTitle,
          institution: cred.issuer ? cred.issuer.name : (cred.claimedIssuerName || null),
          issueDate: cred.issueDate ? cred.issueDate.toISOString() : null,
          certificateNumber: cred.certificateNumber,
          status: "verified",
          nameMatches: nameMatches(cred),
        });
      } else if (cred.status === "revoked") {
        revokedList.push({
          id: cred.id,
          type: cred.credentialType,
          title: cred.credentialTitle,
          institution: cred.issuer ? cred.issuer.name : (cred.claimedIssuerName || null),
          issueDate: cred.issueDate ? cred.issueDate.toISOString() : null,
          certificateNumber: cred.certificateNumber,
          status: "revoked",
          nameMatches: nameMatches(cred),
        });
      } else if (cred.status === "unverified" || cred.status === "pending") {
        unconfirmedList.push({
          id: cred.id,
          type: cred.credentialType,
          title: cred.credentialTitle,
          claimedInstitution: cred.issuer ? cred.issuer.name : (cred.claimedIssuerName || null),
          issueDate: cred.issueDate ? cred.issueDate.toISOString() : null,
          status: cred.status === "pending" ? "verification_requested" : "unverified",
        });
      }
      // status: 'rejected' is explicitly excluded
    }

    res.status(200).json({
      candidate: {
        publicUsername: profile.publicUsername,
        name: profile.name,
        headline: profile.headline,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
      },
      credentials: {
        verified: verifiedList,
        revoked: revokedList,
        unconfirmed: unconfirmedList,
      },
    });
  } catch (error) {
    log.error("Error fetching public profile:", error);
    res.status(500).json({ error: "Failed to retrieve public profile" });
  }
});

const DIRECTORY_PAGE = 50;
/** An institution proves its web address before approval, but older rows may not have, so an unproved one is never shown. */
const listed = { id: true, name: true, domain: true, domainVerifiedAt: true, approvedAt: true } as const;
const publicInstitution = (i: { id: string; name: string; domain: string; domainVerifiedAt: Date | null; approvedAt: Date | null }) => ({
  ...i, domain: i.domainVerifiedAt ? i.domain : null,
});

/** Approved institutions only. Applications are not public, so nobody can borrow trust by applying. */
router.get("/institutions", profileLimiter, async (req: Request, res: Response): Promise<void> => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const page = Math.min(Math.max(Math.trunc(Number(req.query.page)) || 1, 1), 1000);
  const like = { contains: q, mode: "insensitive" as const };
  try {
    const rows = await prisma.issuer.findMany({
      where: { status: "approved", ...(q && { OR: [{ name: like }, { domain: like, domainVerifiedAt: { not: null } }] }) },
      select: listed,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * DIRECTORY_PAGE,
      take: DIRECTORY_PAGE + 1,
    });
    res.status(200).json({ institutions: rows.slice(0, DIRECTORY_PAGE).map(publicInstitution), more: rows.length > DIRECTORY_PAGE });
  } catch (error) {
    sendError(res, error, "Failed to load the institutions");
  }
});

// Checks the whole record, like a check page, so it has the same limit.
router.get("/institutions/:issuerId", verifyLimiter, async (req: Request<{ issuerId: string }>, res: Response): Promise<void> => {
  try {
    const issuer = await prisma.issuer.findFirst({ where: { id: req.params.issuerId, status: "approved" }, select: listed });
    if (!issuer) {
      res.status(404).json({ error: "Institution not found" });
      return;
    }
    const { chainValid } = await verifyChain(issuer.id);
    const latest = await prisma.checkpoint.findFirst({
      where: { issuerId: issuer.id }, orderBy: [{ seq: "desc" }, { createdAt: "desc" }], select: { seq: true, headHash: true, createdAt: true, stampedBy: true },
    });
    res.status(200).json({
      ...publicInstitution(issuer),
      recordValid: chainValid,
      publicKey: env.SIGNING_KEY ? keyFor(issuer.id).publicKeyMultibase : null,
      summary: latest && { entries: latest.seq, fingerprint: latest.headHash, madeAt: latest.createdAt, stampedBy: latest.stampedBy },
    });
  } catch (error) {
    sendError(res, error, "Failed to load the institution");
  }
});

/** What checkers of signed copies read. The web app serves both at the addresses inside every copy. */
const forCheckers = (file: (issuerId: string, query: Request["query"]) => object | Promise<object>) => async (req: Request<{ issuerId: string }>, res: Response): Promise<void> => {
  try {
    const issuer = await prisma.issuer.findUnique({ where: { id: req.params.issuerId }, select: { id: true, status: true } });
    // An institution that is no longer approved vouches for nothing, so its signatures stop checking out too.
    if (issuer?.status !== "approved") {
      res.status(404).json({ error: "Institution not found" });
      return;
    }
    const document = await file(issuer.id, req.query);
    res.setHeader("Access-Control-Allow-Origin", "*"); // checkers run on other websites
    res.setHeader("Cache-Control", "public, max-age=300");
    res.status(200).json(document);
  } catch (error) {
    sendError(res, error, "Failed to load the institution's public file");
  }
};
router.get("/institutions/:issuerId/did.json", forCheckers(didDocument));
router.get("/institutions/:issuerId/checkpoints.json", forCheckers(listCheckpoints));
router.get("/institutions/:issuerId/withdrawn.json", forCheckers(withdrawnList));

/**
 * GET /verify/:credentialId
 * Public verification endpoint with honest cryptographic hash-chain breakdown.
 * Rate-limited to 30 req/min/IP.
 */
router.get("/verify/:credentialId", verifyLimiter, async (req: Request<{ credentialId: string }>, res: Response): Promise<void> => {
  const { credentialId } = req.params;

  try {
    const credential = await prisma.credential.findUnique({
      where: { id: credentialId },
      include: { issuer: true, candidate: { select: { profile: { select: { showName: true } } } } },
    });

    if (!credential) {
      res.status(404).json({ error: "Credential not found" });
      return;
    }

    const baseResponse = {
      credential: {
        type: credential.credentialType,
        title: credential.credentialTitle,
        institution: credential.issuer ? credential.issuer.name : null,
        institutionId: credential.issuer?.status === "approved" ? credential.issuer.id : null, // its page in the directory
        domain: credential.issuer?.domainVerifiedAt ? credential.issuer.domain : null,
        year: credential.issueDate ? credential.issueDate.getUTCFullYear() : null,
        // Filled in below, only for a name an institution recorded and the graduate chose to show.
        name: null as string | null,
      },
    };

    // Non-chain states (unverified, pending, rejected)
    if (credential.status === "unverified" || credential.status === "pending" || credential.status === "rejected") {
      res.status(200).json({
        ...baseResponse,
        verification: {
          status: credential.status,
          issuerVerified: false,
        },
        integrity: null,
      });
      return;
    }

    // Verified or Revoked states (have chain entries); an issuer that is not approved vouches for nothing
    if (!credential.issuerId || credential.issuer?.status !== "approved") {
      res.status(200).json({
        ...baseResponse,
        verification: {
          status: credential.status,
          issuerVerified: false,
        },
        integrity: null,
      });
      return;
    }

    // 1. Audit the full issuer chain
    const auditResult = await verifyChain(credential.issuerId);

    // 2. This credential's own events; seq is its position in the issuer's chain
    const ownEvents = await prisma.credentialEvent.findMany({
      where: { issuerId: credential.issuerId, credentialId: credential.id },
      orderBy: { seq: "asc" },
      select: { id: true, eventType: true, seq: true, contentHash: true, hashVersion: true, canonicalData: true },
    });
    const auditById = new Map(auditResult.events.map((e) => [e.id, e.result]));
    const credentialEvents = ownEvents.map((evt) => ({
      eventType: evt.eventType,
      position: evt.seq,
      result: auditById.get(evt.id) ?? "modified",
    }));

    const thisCredentialChainValid =
      auditResult.chainValid &&
      credentialEvents.every((e) => e.result === "valid") &&
      matchesRecord(credential, ownEvents);
    if (thisCredentialChainValid && credential.candidate.profile?.showName) baseResponse.credential.name = credential.holderName;

    res.status(200).json({
      ...baseResponse,
      verification: {
        status: credential.status,
        issuerVerified: credential.status === "verified",
        revoked: credential.status === "revoked",
      },
      integrity: {
        algorithm: "SHA-256",
        chainValid: thisCredentialChainValid,
        // Version 1 hashes cover only the credential's own data, so publishing one would let people test guesses.
        fingerprint: ownEvents[0]?.hashVersion > 1 ? ownEvents[0].contentHash : null,
        events: credentialEvents,
        entriesInRecord: auditResult.entries.length,
        // For the visitor's browser, which redoes these checks. The salt goes only with a name that is shown.
        proof: thisCredentialChainValid ? await proofFor(credential.issuerId, ownEvents.map((e) => e.seq), auditResult.entries) : null,
        nameSalt: baseResponse.credential.name ? credential.holderSalt : null,
      },
    });
  } catch (error) {
    log.error("Error verifying credential:", error);
    res.status(500).json({ error: "Failed to verify credential" });
  }
});

/**
 * GET /verify/:credentialId/qr
 * Returns a QR code (PNG or SVG) encoding the public verification URL.
 */
router.get("/verify/:credentialId/qr", qrLimiter, async (req: Request<{ credentialId: string }>, res: Response): Promise<void> => {
  const { credentialId } = req.params;
  const { format } = req.query;

  try {
    const credential = await prisma.credential.findUnique({
      where: { id: credentialId },
    });

    if (!credential) {
      res.status(404).json({ error: "Credential not found" });
      return;
    }

    const frontendHost =
      process.env.FRONTEND_URL ||
      process.env.PUBLIC_BASE_URL ||
      process.env.CORS_ORIGIN ||
      "http://localhost:3000";

    if (format === "svg") {
      const svg = await generateQrSvg(credentialId, frontendHost);
      res.setHeader("Content-Type", "image/svg+xml");
      res.status(200).send(svg);
    } else {
      const pngBuffer = await generateQrPng(credentialId, frontendHost);
      res.setHeader("Content-Type", "image/png");
      res.status(200).send(pngBuffer);
    }
  } catch (error) {
    log.error("Error generating QR code:", error);
    res.status(500).json({ error: "Failed to generate QR code" });
  }
});

export default router;
