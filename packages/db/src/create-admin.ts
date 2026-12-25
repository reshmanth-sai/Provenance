import dotenv from "dotenv";
dotenv.config();

import { prisma, hashPassword, clearSecondStep } from "./index.js";

async function main() {
  const args = process.argv.slice(2);
  const email = args[0] || "admin@provenance.test";
  const password = args[1];
  // No default password: a known default on a real database is a live admin login.
  if (!password || password.length < 12) {
    console.error("Usage: npm run admin:create -- <email> <password>   (password: at least 12 characters)");
    process.exit(1);
  }

  console.log(`\nProvisioning Platform Admin account for: ${email}...`);

  const passwordHash = await hashPassword(password);

  const adminUser = await prisma.user.upsert({
    where: { email: email.toLowerCase().trim() },
    update: {
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "platform_admin",
    },
    create: {
      email: email.toLowerCase().trim(),
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "platform_admin",
    },
  });

  await clearSecondStep(adminUser.id);

  console.log(`
================================================================================
PLATFORM ADMIN ACCOUNT READY
================================================================================
Email:     ${adminUser.email}
Password:  (as provided)
Role:      ${adminUser.role}
Login URL: http://localhost:3000/login
Admin URL: http://localhost:3000/admin
================================================================================
`);
}

main().catch((err) => {
  console.error("Error creating admin user:", err);
  process.exit(1);
});
