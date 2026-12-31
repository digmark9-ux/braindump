import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Seeding database...");

  // Create a demo user (for local dev without OAuth)
  const user = await prisma.user.upsert({
    where: { email: "demo@braindump.dev" },
    update: {},
    create: {
      email: "demo@braindump.dev",
      name: "Demo User",
    },
  });

  console.log(`✅ Created demo user: ${user.email}`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
