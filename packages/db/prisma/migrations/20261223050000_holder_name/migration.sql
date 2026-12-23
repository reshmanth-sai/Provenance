-- The graduate's name as the institution recorded it. The chain keeps only a salted hash of it,
-- so the name can still be erased. It is shown publicly only if the graduate turns that on.
ALTER TABLE "Credential" ADD COLUMN "holderName" TEXT, ADD COLUMN "holderSalt" TEXT;
ALTER TABLE "CandidateProfile" ADD COLUMN "showName" BOOLEAN NOT NULL DEFAULT false;
