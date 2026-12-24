SET lock_timeout = '5s';

-- Signed summaries of an institution's record. Rewriting the record contradicts them.
CREATE TABLE "Checkpoint" (
    "issuerId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "headHash" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stampedBy" TEXT,
    "stampedAt" TIMESTAMP(3),
    "stamp" BYTEA,

    CONSTRAINT "Checkpoint_pkey" PRIMARY KEY ("issuerId", "seq")
);

ALTER TABLE "Checkpoint" ADD CONSTRAINT "Checkpoint_issuerId_fkey" FOREIGN KEY ("issuerId") REFERENCES "Issuer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
