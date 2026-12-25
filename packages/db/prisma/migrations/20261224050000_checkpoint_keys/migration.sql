SET lock_timeout = '5s';

-- After a signing key is replaced, an unchanged record needs a second checkpoint under the new key, so the key joins the primary key.
ALTER TABLE "Checkpoint" ADD COLUMN "publicKey" TEXT;
UPDATE "Checkpoint" SET "publicKey" = substring("statement" from '#(z[1-9A-HJ-NP-Za-km-z]+)');
ALTER TABLE "Checkpoint" ALTER COLUMN "publicKey" SET NOT NULL;
ALTER TABLE "Checkpoint" DROP CONSTRAINT "Checkpoint_pkey";
ALTER TABLE "Checkpoint" ADD CONSTRAINT "Checkpoint_pkey" PRIMARY KEY ("issuerId", "seq", "publicKey");
