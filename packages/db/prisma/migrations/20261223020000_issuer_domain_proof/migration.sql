SET lock_timeout = '5s';

ALTER TABLE "Issuer" ADD COLUMN "domainToken" TEXT, ADD COLUMN "domainVerifiedAt" TIMESTAMP(3);
UPDATE "Issuer" SET "domainToken" = gen_random_uuid()::text;
ALTER TABLE "Issuer" ALTER COLUMN "domainToken" SET NOT NULL;
