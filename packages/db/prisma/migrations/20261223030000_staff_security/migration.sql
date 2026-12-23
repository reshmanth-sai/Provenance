SET lock_timeout = '5s';

-- An unproved application no longer blocks the domain for everyone else. Only a proved (or already approved) one does.
ALTER TABLE "Issuer" ADD COLUMN "reservedDomain" TEXT;
UPDATE "Issuer" SET "reservedDomain" = "domain"
  WHERE "status" = 'approved' OR ("status" = 'pending' AND "domainVerifiedAt" IS NOT NULL);
DROP INDEX "Issuer_domain_key";
CREATE UNIQUE INDEX "Issuer_reservedDomain_key" ON "Issuer"("reservedDomain");

-- Everyone so far registered their institution themselves.
UPDATE "IssuerUser" SET "role" = 'owner';

ALTER TABLE "Session" ADD COLUMN "passkeyAt" TIMESTAMP(3), ADD COLUMN "challenge" TEXT, ADD COLUMN "challengeAt" TIMESTAMP(3);

CREATE TABLE "Passkey" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL,
    "transports" TEXT[],
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    CONSTRAINT "Passkey_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Passkey_userId_idx" ON "Passkey"("userId");
ALTER TABLE "Passkey" ADD CONSTRAINT "Passkey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RecoveryCode" (
    "codeHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("codeHash")
);
CREATE INDEX "RecoveryCode_userId_idx" ON "RecoveryCode"("userId");
ALTER TABLE "RecoveryCode" ADD CONSTRAINT "RecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "StaffInvite" (
    "id" TEXT NOT NULL,
    "issuerId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffInvite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StaffInvite_tokenHash_key" ON "StaffInvite"("tokenHash");
CREATE UNIQUE INDEX "StaffInvite_issuerId_email_key" ON "StaffInvite"("issuerId", "email");
ALTER TABLE "StaffInvite" ADD CONSTRAINT "StaffInvite_issuerId_fkey" FOREIGN KEY ("issuerId") REFERENCES "Issuer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
