import crypto from "crypto";
import { prisma, hashPassword, type Issuer } from "@provenance/db";
import { HttpError } from "../lib/http.js";
import { log } from "../lib/log.js";
import { sendClaimEmail } from "./account.js";
import { appendChainEvents, lockChain, type TxClient } from "./hash-chain.js";
import { recordName } from "./holder.js";
import { tellGraduate } from "./notify.js";

export interface Degree {
  candidateEmail: string;
  holderName: string;
  credentialType: string;
  credentialTitle: string;
  issueDate: Date;
  certificateNumber: string | null;
}

/** What each row of a file would do. `row` counts from 0. */
export interface Report {
  ready: number[];
  recorded: number[]; // already on the record with the same details, so left out: sending a file twice is safe
  problems: Array<{ row: number; message: string }>;
}

const STAFF = "That email belongs to a staff or admin account, not a graduate";
const key = (d: { credentialTitle: string; issueDate: Date | null }, email: string, type: string) =>
  [email, type, d.credentialTitle, d.issueDate?.toISOString().slice(0, 10)].join("\n").toLowerCase();

export async function inspect(tx: TxClient, issuerId: string, rows: Array<{ row: number; degree: Degree }>): Promise<Report> {
  const emails = [...new Set(rows.map((r) => r.degree.candidateEmail))];
  const staff = await tx.user.findMany({ where: { email: { in: emails }, role: { not: "candidate" } }, select: { email: true } });
  const known = await tx.credential.findMany({
    where: { issuerId, status: { in: ["verified", "revoked"] }, candidate: { email: { in: emails } } },
    include: { candidate: { select: { email: true } } },
  });
  const notGraduates = new Set(staff.map((u) => u.email));
  const existing = Map.groupBy(known, (c) => key(c, c.candidate.email, c.credentialType));
  const seen = new Set<string>();

  const report: Report = { ready: [], recorded: [], problems: [] };
  for (const { row, degree } of rows) {
    const id = key(degree, degree.candidateEmail, degree.credentialType);
    const before = existing.get(id) ?? [];
    const problem = (message: string) => report.problems.push({ row, message });
    if (notGraduates.has(degree.candidateEmail)) problem(STAFF);
    else if (seen.has(id)) problem("The same degree for the same person is in this file twice");
    else if (before.some((c) => c.status === "verified" && c.holderName === degree.holderName && c.certificateNumber === degree.certificateNumber)) report.recorded.push(row);
    else if (before.some((c) => c.status === "verified")) problem("This degree is already on your record with another name or certificate number");
    else if (before.length > 0) problem("You withdrew this degree before. If that was a mistake, issue it again on its own");
    else report.ready.push(row);
    seen.add(id);
  }
  return report;
}

/** bcrypt is slow, so it runs before the transaction. Nobody knows the password behind it. */
const placeholderPassword = () => hashPassword(crypto.randomUUID());

/**
 * Records degrees and creates accounts for graduates who have none. Everything goes in with a fixed number of
 * queries, so a file of hundreds commits in one short transaction, or not at all.
 */
async function issueDegrees(tx: TxClient, issuerId: string, actorUserId: string, degrees: Degree[], placeholderHash: string) {
  await lockChain(tx, issuerId);
  const names = new Map(degrees.map((d) => [d.candidateEmail, d.holderName]));
  const emails = [...names.keys()];
  const found = await tx.user.findMany({ where: { email: { in: emails } }, select: { id: true, email: true, role: true, emailVerifiedAt: true } });
  if (found.some((u) => u.role !== "candidate")) throw new HttpError(409, STAFF);

  // Whoever registered an unconfirmed address never proved they own it. Lock them out, so only the
  // person who receives the claim email can open the account.
  const unproved = found.filter((u) => !u.emailVerifiedAt).map((u) => u.id);
  if (unproved.length > 0) {
    const theirs = { where: { userId: { in: unproved } } };
    await tx.user.updateMany({ where: { id: { in: unproved } }, data: { passwordHash: placeholderHash } });
    await tx.session.deleteMany(theirs);
    await tx.emailToken.deleteMany(theirs);
    await tx.pushDevice.deleteMany(theirs);
    // Showing the name is the owner's choice, not the choice of whoever registered first.
    await tx.candidateProfile.updateMany({ ...theirs, data: { showName: false } });
  }

  const people = new Map(found.map((u) => [u.email, { id: u.id, email: u.email, confirmed: u.emailVerifiedAt !== null }]));
  const added = emails.filter((email) => !people.has(email)).map((email) => ({ id: crypto.randomUUID() as string, email, confirmed: false }));
  await tx.user.createMany({ data: added.map(({ id, email }) => ({ id, email, passwordHash: placeholderHash, role: "candidate" as const })) });
  await tx.candidateProfile.createMany({
    data: added.map(({ id, email }) => ({ userId: id, publicUsername: `candidate_${id.substring(0, 8)}`, name: names.get(email)! })),
  });
  for (const person of added) people.set(person.email, person);

  const rows = degrees.map(({ candidateEmail, holderName, ...degree }) => {
    const candidate = people.get(candidateEmail)!;
    const holder = recordName(holderName);
    const credential = { id: crypto.randomUUID() as string, candidateId: candidate.id, issuerId, source: "issuer_issued" as const, status: "verified" as const, ...degree, ...holder.row };
    return { candidate, credential, holderHash: holder.holderHash };
  });
  await tx.credential.createMany({ data: rows.map((r) => r.credential) });
  const events = await appendChainEvents(tx, issuerId, "issued", rows.map(({ candidate, credential, holderHash }) => ({
    credentialId: credential.id,
    canonicalData: {
      credentialId: credential.id,
      issuerId,
      candidateId: candidate.id,
      holderHash,
      credentialType: credential.credentialType,
      credentialTitle: credential.credentialTitle,
      issueDate: credential.issueDate.toISOString(),
      certificateNumber: credential.certificateNumber,
      source: "issuer_issued",
      issuedAt: new Date().toISOString(),
      issuedBy: actorUserId,
    },
  })), actorUserId);
  return rows.map(({ candidate, credential }, i) => ({ candidate, credential, chainEvent: events[i] }));
}

type Issued = Awaited<ReturnType<typeof issueDegrees>>;

/**
 * One claim email per new graduate, because each new link cancels the one before.
 * shortcut: the list lives in memory, so a restart partway leaves some untold. They can still use "Forgot password". Queue it if that happens.
 */
async function tellEveryone(issuer: Issuer, issued: Issued): Promise<void> {
  // One at a time: hundreds at once would take every database connection.
  for (const theirs of Map.groupBy(issued, (i) => i.candidate.id).values()) {
    const { candidate } = theirs[0];
    if (candidate.confirmed) for (const { credential } of theirs) await tellGraduate(candidate.id, "issued", issuer.name, credential);
    else await sendClaimEmail(candidate, issuer.name, theirs.map((i) => i.credential.credentialTitle)).catch((e) => log.error("Claim email error:", e));
  }
}

/** The degrees are already recorded, so nobody waits for this and a problem is only logged. */
const announce = (issuer: Issuer, issued: Issued) => void tellEveryone(issuer, issued).catch((e) => log.error("Could not tell every graduate:", e));

export async function issueOne(issuer: Issuer, actorUserId: string, degree: Degree) {
  const hash = await placeholderPassword();
  const issued = await prisma.$transaction((tx) => issueDegrees(tx, issuer.id, actorUserId, [degree], hash));
  announce(issuer, issued);
  return issued[0];
}

/** Records every ready row, or nothing if any row has a problem. */
export async function issueFile(issuer: Issuer, actorUserId: string, rows: Array<{ row: number; degree: Degree }>) {
  const hash = await placeholderPassword();
  const { report, issued } = await prisma.$transaction(async (tx) => {
    // Before looking, so the same file sent twice at once is recorded only once.
    await lockChain(tx, issuer.id);
    const report = await inspect(tx, issuer.id, rows);
    const ready = new Set(report.ready);
    const issued = report.problems.length ? [] : await issueDegrees(tx, issuer.id, actorUserId, rows.filter((r) => ready.has(r.row)).map((r) => r.degree), hash);
    return { report, issued };
  }, { timeout: 30_000 });
  announce(issuer, issued);
  return { report, issued };
}
