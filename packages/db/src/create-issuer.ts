import dotenv from "dotenv";
dotenv.config();

import { prisma, hashPassword, clearSecondStep } from "./index.js";

async function main() {
  const args = process.argv.slice(2);

  if (args.length < 4) {
    console.log(`
================================================================================
PROVENANCE: REGISTER NEW ISSUER & STAFF ACCOUNT
================================================================================
Usage:
  npx tsx packages/db/src/create-issuer.ts "<Institution Name>" "<domain>" "<staffEmail>" "<staffPassword>" [autoApprove: true|false]

Example:
  npx tsx packages/db/src/create-issuer.ts "Northbridge University" "northbridge.edu" "registrar@northbridge.edu" "<a long password>" true
================================================================================
`);
    process.exit(1);
  }

  const [name, domain, staffEmail, staffPassword, autoApproveArg] = args;
  const autoApprove = autoApproveArg !== "false";

  console.log(`\nRegistering new Issuer: "${name}" (${domain})...`);

  // 1. Create or Find Issuer
  const issuer = await prisma.issuer.upsert({
    where: { reservedDomain: domain.toLowerCase().trim() },
    update: {
      name: name.trim(),
      status: autoApprove ? "approved" : "pending",
      approvedAt: autoApprove ? new Date() : null,
    },
    create: {
      name: name.trim(),
      domain: domain.toLowerCase().trim(),
      reservedDomain: domain.toLowerCase().trim(),
      status: autoApprove ? "approved" : "pending",
      approvedAt: autoApprove ? new Date() : null,
    },
  });

  console.log(`   -> Institution created: ID: ${issuer.id} | Status: ${issuer.status}`);

  // 2. Create Staff User
  const passwordHash = await hashPassword(staffPassword);
  const staffUser = await prisma.user.upsert({
    where: { email: staffEmail.toLowerCase().trim() },
    update: {
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "issuer_staff",
    },
    create: {
      email: staffEmail.toLowerCase().trim(),
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "issuer_staff",
    },
  });

  await clearSecondStep(staffUser.id);

  console.log(`   -> Staff User created: ${staffUser.email} (Role: ${staffUser.role})`);

  // 3. Link Staff to Issuer
  // The old id was `${issuer.id}-${user.id}`.slice(0, 36), i.e. just issuer.id, so a second staff member replaced the first.
  const existingLink = await prisma.issuerUser.findFirst({ where: { issuerId: issuer.id, userId: staffUser.id } });
  if (!existingLink) {
    await prisma.issuerUser.create({ data: { issuerId: issuer.id, userId: staffUser.id, role: "owner" } });
  }

  console.log(`   -> Staff successfully linked to ${issuer.name}`);

  console.log(`
================================================================================
SUCCESSFULLY REGISTERED ISSUER
================================================================================
Institution:   ${issuer.name}
Domain:        ${issuer.domain}
Status:        ${issuer.status}
Staff Email:   ${staffUser.email}
Login URL:     http://localhost:3000/login
================================================================================
`);
}

main().catch((err) => {
  console.error("Error creating issuer:", err);
  process.exit(1);
});
