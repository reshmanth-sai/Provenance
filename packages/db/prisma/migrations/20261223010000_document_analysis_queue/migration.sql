SET lock_timeout = '5s';

-- Documents uploaded before this were analysed inside the request, so they start as 'done'.
ALTER TABLE "Document" ADD COLUMN "analysisStatus" TEXT NOT NULL DEFAULT 'done';
ALTER TABLE "Document" ALTER COLUMN "analysisStatus" SET DEFAULT 'queued';
ALTER TABLE "Document" ADD COLUMN "analysisAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Document" ADD COLUMN "analysisStartedAt" TIMESTAMP(3);
CREATE INDEX "Document_analysisStatus_uploadedAt_idx" ON "Document"("analysisStatus", "uploadedAt");
