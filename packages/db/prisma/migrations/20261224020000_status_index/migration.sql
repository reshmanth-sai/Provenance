SET lock_timeout = '5s';

-- A credential's place in its institution's public withdrawal list, given out with its first signed copy.
ALTER TABLE "Credential" ADD COLUMN "statusIndex" INTEGER;
CREATE UNIQUE INDEX "Credential_issuerId_statusIndex_key" ON "Credential"("issuerId", "statusIndex");
