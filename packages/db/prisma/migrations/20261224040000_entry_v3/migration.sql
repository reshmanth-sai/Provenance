SET lock_timeout = '5s';

-- Version 3 entries hash their public and private parts separately, so one can be proved without showing the rest.
ALTER TABLE "CredentialEvent" DROP CONSTRAINT "CredentialEvent_hashVersion_known";
ALTER TABLE "CredentialEvent" ADD CONSTRAINT "CredentialEvent_hashVersion_known" CHECK ("hashVersion" IN (1, 2, 3));
