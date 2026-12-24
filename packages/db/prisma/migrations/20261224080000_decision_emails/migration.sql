SET lock_timeout = '5s';

-- Lets a graduate turn off emails about institutions' answers.
ALTER TABLE "User" ADD COLUMN "decisionEmails" BOOLEAN NOT NULL DEFAULT true;
