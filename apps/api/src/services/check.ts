import { prisma } from "@provenance/db";
import { proofFor, verifyChain } from "./checkpoints.js";
import { matchesRecord } from "./holder.js";

/** Everything a check page may show about a credential, or null if there is none with this id. */
export async function checkCredential(id: string, chainOf: typeof verifyChain = verifyChain) {
  const credential = await prisma.credential.findUnique({
    where: { id },
    include: { issuer: true, candidate: { select: { profile: { select: { showName: true } } } } },
  });

  if (!credential) return null;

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
    return {
      ...baseResponse,
      verification: {
        status: credential.status,
        issuerVerified: false,
      },
      integrity: null,
    };
  }

  // Verified or Revoked states (have chain entries); an issuer that is not approved vouches for nothing
  if (!credential.issuerId || credential.issuer?.status !== "approved") {
    return {
      ...baseResponse,
      verification: {
        status: credential.status,
        issuerVerified: false,
      },
      integrity: null,
    };
  }

  // 1. Audit the full issuer chain
  const auditResult = await chainOf(credential.issuerId);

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

  return {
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
  };
}
