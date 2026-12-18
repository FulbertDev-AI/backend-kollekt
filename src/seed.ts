import argon2 from "argon2";
import { prisma } from "./config/prisma.js";

const adminEmail = "admin@kollekt.test";
const adminPassword = "AdminKollekt2026!";
const responsibleEmail = "responsable@institution-test.tg";
const responsiblePassword = "ResponsableKollekt2026!";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Le seed de test est interdit en production.");
  }

  const adminPasswordHash = await argon2.hash(adminPassword, {
    type: argon2.argon2id,
  });

  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      passwordHash: adminPasswordHash,
      status: "ACTIVE",
      platformRole: "SUPER_ADMIN",
      firstName: "Administrateur",
      lastName: "KOLLEKT",
    },
    create: {
      email: adminEmail,
      passwordHash: adminPasswordHash,
      firstName: "Administrateur",
      lastName: "KOLLEKT",
      platformRole: "SUPER_ADMIN",
      status: "ACTIVE",
    },
  });

  const institution = await prisma.institution.upsert({
    where: { slug: "institution-test-kollekt" },
    update: {
      name: "Institution Test KOLLEKT",
      email: "contact@institution-test.tg",
      phone: "+22890000000",
      address: "Zone test",
      city: "Lome",
      status: "ACTIVE",
    },
    create: {
      name: "Institution Test KOLLEKT",
      slug: "institution-test-kollekt",
      email: "contact@institution-test.tg",
      phone: "+22890000000",
      address: "Zone test",
      city: "Lome",
      status: "ACTIVE",
    },
  });

  const responsibleRole = await prisma.role.upsert({
    where: {
      institutionId_code: {
        institutionId: institution.id,
        code: "RESPONSABLE_IMF",
      },
    },
    update: {
      name: "Responsable IMF",
      description: "Responsable des operations de son institution",
    },
    create: {
      institutionId: institution.id,
      name: "Responsable IMF",
      code: "RESPONSABLE_IMF",
      description: "Responsable des operations de son institution",
    },
  });

  const responsiblePasswordHash = await argon2.hash(responsiblePassword, {
    type: argon2.argon2id,
  });

  const responsible = await prisma.user.upsert({
    where: { email: responsibleEmail },
    update: {
      passwordHash: responsiblePasswordHash,
      status: "ACTIVE",
      platformRole: null,
      firstName: "Responsable",
      lastName: "Institution Test",
    },
    create: {
      email: responsibleEmail,
      passwordHash: responsiblePasswordHash,
      firstName: "Responsable",
      lastName: "Institution Test",
      platformRole: null,
      status: "ACTIVE",
    },
  });

  await prisma.institutionUser.upsert({
    where: {
      userId_institutionId: {
        userId: responsible.id,
        institutionId: institution.id,
      },
    },
    update: {
      roleId: responsibleRole.id,
    },
    create: {
      userId: responsible.id,
      institutionId: institution.id,
      roleId: responsibleRole.id,
    },
  });

  const testAgency = await prisma.agence.upsert({
    where: {
      institutionId_code: {
        institutionId: institution.id,
        code: "AGT-TEST",
      },
    },
    update: {
      name: "Agence Test KOLLEKT",
      address: "Zone test",
      city: "Lome",
      phone: "+22890000001",
      isActive: true,
    },
    create: {
      institutionId: institution.id,
      name: "Agence Test KOLLEKT",
      code: "AGT-TEST",
      address: "Zone test",
      city: "Lome",
      phone: "+22890000001",
      isActive: true,
    },
  });

  const agentRole = await prisma.role.upsert({
    where: {
      institutionId_code: {
        institutionId: institution.id,
        code: "AGENT_COLLECTEUR",
      },
    },
    update: {
      name: "Agent collecteur",
      description: "Agent charge de la collecte d'epargne",
    },
    create: {
      institutionId: institution.id,
      name: "Agent collecteur",
      code: "AGENT_COLLECTEUR",
      description: "Agent charge de la collecte d'epargne",
    },
  });

  const agentEmail = "agent@kollekt.test";
  const agentPassword = "AgentKollekt2026!";
  const agentPasswordHash = await argon2.hash(agentPassword, {
    type: argon2.argon2id,
  });

  const agentUser = await prisma.user.upsert({
    where: { email: agentEmail },
    update: {
      passwordHash: agentPasswordHash,
      status: "ACTIVE",
      platformRole: null,
      firstName: "Test",
      lastName: "Agent",
    },
    create: {
      email: agentEmail,
      passwordHash: agentPasswordHash,
      firstName: "Test",
      lastName: "Agent",
      platformRole: null,
      status: "ACTIVE",
    },
  });

  await prisma.institutionUser.upsert({
    where: {
      userId_institutionId: {
        userId: agentUser.id,
        institutionId: institution.id,
      },
    },
    update: { roleId: agentRole.id },
    create: {
      userId: agentUser.id,
      institutionId: institution.id,
      roleId: agentRole.id,
    },
  });

  await prisma.agent.upsert({
    where: {
      institutionId_matricule: {
        institutionId: institution.id,
        matricule: "AGT-TEST-001",
      },
    },
    update: {
      userId: agentUser.id,
      agenceId: testAgency.id,
      status: "ACTIVE",
    },
    create: {
      institutionId: institution.id,
      userId: agentUser.id,
      agenceId: testAgency.id,
      matricule: "AGT-TEST-001",
      address: "Zone test",
      status: "ACTIVE",
    },
  });

  console.log("Seed KOLLEKT de test termine.");
  console.log(`Admin: ${adminEmail}`);
  console.log(`Responsable: ${responsibleEmail}`);
  console.log(`Agent: ${agentEmail}`);
  console.log("Agent agence: Agence Test KOLLEKT");
  console.log(`Institution: ${institution.name}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
