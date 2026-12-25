-- Fail fast instead of queueing behind live traffic while taking table locks.
SET lock_timeout = '5s';

-- Per-issuer sequence number for the hash chain, backfilled in the same order the
-- verifier has always used (createdAt, id). Existing rows keep hashVersion 1.
ALTER TABLE "CredentialEvent" ADD COLUMN "seq" INTEGER;
ALTER TABLE "CredentialEvent" ADD COLUMN "hashVersion" INTEGER NOT NULL DEFAULT 1;

UPDATE "CredentialEvent" ce
SET "seq" = ordered.rn
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "issuerId" ORDER BY "createdAt" ASC, "id" ASC) AS rn
  FROM "CredentialEvent"
) ordered
WHERE ce."id" = ordered."id";

ALTER TABLE "CredentialEvent" ALTER COLUMN "seq" SET NOT NULL;
CREATE UNIQUE INDEX "CredentialEvent_issuerId_seq_key" ON "CredentialEvent"("issuerId", "seq");
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_seq_positive" CHECK ("seq" >= 1);
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_hashVersion_known" CHECK ("hashVersion" IN (1, 2));

-- Reviewers' rejection reasons were sent by the UI but never stored.
ALTER TABLE "VerificationRequest" ADD COLUMN "rejectionReason" TEXT;
