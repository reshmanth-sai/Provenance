SET lock_timeout = '5s';

-- Where an account's software hears that a degree it checked was withdrawn.
CREATE TABLE "AlertAddress" (
    "userId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "warnedAt" TIMESTAMP(3),
    CONSTRAINT "AlertAddress_pkey" PRIMARY KEY ("userId")
);
CREATE TABLE "Watch" (
    "userId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Watch_pkey" PRIMARY KEY ("userId", "credentialId")
);
CREATE TABLE "Alert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "problem" TEXT,
    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Watch_credentialId_idx" ON "Watch"("credentialId");
CREATE INDEX "Alert_nextTryAt_idx" ON "Alert"("nextTryAt");
CREATE INDEX "Alert_userId_createdAt_idx" ON "Alert"("userId", "createdAt");
CREATE INDEX "Alert_credentialId_idx" ON "Alert"("credentialId");
ALTER TABLE "AlertAddress" ADD CONSTRAINT "AlertAddress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Watch" ADD CONSTRAINT "Watch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AlertAddress"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Watch" ADD CONSTRAINT "Watch_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "Credential"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AlertAddress"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "Credential"("id") ON DELETE CASCADE ON UPDATE CASCADE;
