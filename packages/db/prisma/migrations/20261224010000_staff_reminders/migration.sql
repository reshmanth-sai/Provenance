SET lock_timeout = '5s';

-- When staff were last emailed about waiting requests, so they get at most one email a day.
ALTER TABLE "Issuer" ADD COLUMN "remindedAt" TIMESTAMP(3);
