SET lock_timeout = '5s';

-- Fixed value lists, so a typo is refused by the database instead of becoming a bug.
CREATE TYPE "UserRole" AS ENUM ('candidate', 'issuer_staff', 'platform_admin');
CREATE TYPE "ReviewStatus" AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE "TeamRole" AS ENUM ('owner', 'staff');
CREATE TYPE "AnalysisStatus" AS ENUM ('queued', 'processing', 'done', 'failed');
CREATE TYPE "SignalSeverity" AS ENUM ('low_concern', 'review_recommended', 'inconclusive');
CREATE TYPE "CredentialSource" AS ENUM ('self_submitted', 'issuer_issued');
CREATE TYPE "CredentialStatus" AS ENUM ('unverified', 'pending', 'verified', 'rejected', 'revoked');
CREATE TYPE "ChainEventType" AS ENUM ('issued', 'verified', 'rejected', 'revoked');
CREATE TYPE "AuditSeverity" AS ENUM ('info', 'warning', 'security_alert');
CREATE TYPE "LookupOutcome" AS ENUM ('name_match', 'name_mismatch', 'code_not_found', 'unavailable');
CREATE TYPE "LookupCodeSource" AS ENUM ('candidate_entered', 'ocr_exact', 'ocr_reconstructed');
CREATE TYPE "InstitutionInviteStatus" AS ENUM ('sent', 'joined');
CREATE TYPE "EmailTokenPurpose" AS ENUM ('verify_email', 'reset_password');

ALTER TABLE "User" ALTER COLUMN "role" TYPE "UserRole" USING "role"::"UserRole";
ALTER TABLE "EmailToken" ALTER COLUMN "purpose" TYPE "EmailTokenPurpose" USING "purpose"::"EmailTokenPurpose";
ALTER TABLE "StaffInvite" ALTER COLUMN "role" TYPE "TeamRole" USING "role"::"TeamRole";
ALTER TABLE "Issuer" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Issuer" ALTER COLUMN "status" TYPE "ReviewStatus" USING "status"::"ReviewStatus";
ALTER TABLE "Issuer" ALTER COLUMN "status" SET DEFAULT 'pending';
ALTER TABLE "IssuerUser" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "IssuerUser" ALTER COLUMN "role" TYPE "TeamRole" USING "role"::"TeamRole";
ALTER TABLE "IssuerUser" ALTER COLUMN "role" SET DEFAULT 'staff';
ALTER TABLE "Document" ALTER COLUMN "analysisStatus" DROP DEFAULT;
ALTER TABLE "Document" ALTER COLUMN "analysisStatus" TYPE "AnalysisStatus" USING "analysisStatus"::"AnalysisStatus";
ALTER TABLE "Document" ALTER COLUMN "analysisStatus" SET DEFAULT 'queued';
ALTER TABLE "DocumentAnalysis" ALTER COLUMN "severity" TYPE "SignalSeverity" USING "severity"::"SignalSeverity";
ALTER TABLE "IssuerLookup" ALTER COLUMN "codeSource" TYPE "LookupCodeSource" USING "codeSource"::"LookupCodeSource";
ALTER TABLE "IssuerLookup" ALTER COLUMN "outcome" TYPE "LookupOutcome" USING "outcome"::"LookupOutcome";
ALTER TABLE "Credential" ALTER COLUMN "source" TYPE "CredentialSource" USING "source"::"CredentialSource";
ALTER TABLE "Credential" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Credential" ALTER COLUMN "status" TYPE "CredentialStatus" USING "status"::"CredentialStatus";
ALTER TABLE "Credential" ALTER COLUMN "status" SET DEFAULT 'unverified';
ALTER TABLE "VerificationRequest" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "VerificationRequest" ALTER COLUMN "status" TYPE "ReviewStatus" USING "status"::"ReviewStatus";
ALTER TABLE "VerificationRequest" ALTER COLUMN "status" SET DEFAULT 'pending';
ALTER TABLE "CredentialEvent" ALTER COLUMN "eventType" TYPE "ChainEventType" USING "eventType"::"ChainEventType";
ALTER TABLE "InstitutionInvite" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "InstitutionInvite" ALTER COLUMN "status" TYPE "InstitutionInviteStatus" USING "status"::"InstitutionInviteStatus";
ALTER TABLE "InstitutionInvite" ALTER COLUMN "status" SET DEFAULT 'sent';
ALTER TABLE "AuditLog" ALTER COLUMN "severity" DROP DEFAULT;
ALTER TABLE "AuditLog" ALTER COLUMN "severity" TYPE "AuditSeverity" USING "severity"::"AuditSeverity";
ALTER TABLE "AuditLog" ALTER COLUMN "severity" SET DEFAULT 'info';

-- One institution per account.
CREATE UNIQUE INDEX "IssuerUser_userId_key" ON "IssuerUser"("userId");

-- Deleting a user, institution or credential used to delete its hash-chain entries, which breaks the chain.
ALTER TABLE "CredentialEvent" DROP CONSTRAINT "CredentialEvent_credentialId_fkey";
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "Credential"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CredentialEvent" DROP CONSTRAINT "CredentialEvent_issuerId_fkey";
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_issuerId_fkey" FOREIGN KEY ("issuerId") REFERENCES "Issuer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CredentialEvent" DROP CONSTRAINT "CredentialEvent_createdBy_fkey";
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Issuer" ADD CONSTRAINT "Issuer_reservedDomain_own" CHECK ("reservedDomain" = "domain");
ALTER TABLE "Issuer" ADD CONSTRAINT "Issuer_approved_reserves" CHECK ("status" <> 'approved' OR "reservedDomain" IS NOT NULL);
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_resolved" CHECK (("status" = 'pending') = ("resolvedAt" IS NULL));

ALTER TABLE "Document"
  ADD COLUMN "previewKeys" TEXT[],
  ADD COLUMN "pageCount" INTEGER,
  ADD COLUMN "filesDeletedAt" TIMESTAMP(3),
  -- The full text of people's documents was stored but never read.
  DROP COLUMN "ocrText";
