import argon2 from "argon2";
import { randomBytes } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";

export type AgentInput = {
  firstName: string;
  lastName: string;
  phone: string;
  address?: string;
  matricule: string;
  agenceId: string;
  email?: string;
};

export function normalizeAgentInput(body: unknown): AgentInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  const firstName = typeof value.firstName === "string" ? value.firstName.trim() : "";
  const lastName = typeof value.lastName === "string" ? value.lastName.trim() : "";
  const phone = typeof value.phone === "string" ? value.phone.trim() : "";
  const matricule = typeof value.matricule === "string"
    ? value.matricule.trim().toUpperCase()
    : "";
  const agenceId = typeof value.agenceId === "string" ? value.agenceId.trim() : "";
  const address = typeof value.address === "string" && value.address.trim()
    ? value.address.trim()
    : undefined;
  const email = typeof value.email === "string" && value.email.trim()
    ? value.email.trim().toLowerCase()
    : undefined;

  if (
    firstName.length < 2 ||
    lastName.length < 2 ||
    phone.length < 6 ||
    matricule.length < 2 ||
    matricule.length > 30 ||
    !/^[A-Z0-9_-]+$/.test(matricule) ||
    !agenceId
  ) {
    return null;
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;

  return { firstName, lastName, phone, address, matricule, agenceId, email };
}

export async function listInstitutionAgents(
  institutionId: string,
  search?: string,
  agenceId?: string,
  status?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const validStatus = ["ACTIVE", "INACTIVE", "SUSPENDED"].includes(status ?? "")
    ? status as "ACTIVE" | "INACTIVE" | "SUSPENDED"
    : undefined;

  const where = {
    institutionId,
    ...(agenceId ? { agenceId } : {}),
    ...(validStatus ? { status: validStatus } : {}),
    ...(term ? {
      OR: [
        { matricule: { contains: term, mode: "insensitive" as const } },
        { address: { contains: term, mode: "insensitive" as const } },
        { user: {
          OR: [
            { firstName: { contains: term, mode: "insensitive" as const } },
            { lastName: { contains: term, mode: "insensitive" as const } },
            { phone: { contains: term, mode: "insensitive" as const } },
          ],
        } },
      ],
    } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.agent.findMany({
      where,
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true } },
        agence: { select: { id: true, name: true, code: true, isActive: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.agent.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

export async function listAdminAgents(
  institutionId?: string,
  agenceId?: string,
  status?: string,
  search?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const validStatus = ["ACTIVE", "INACTIVE", "SUSPENDED"].includes(status ?? "")
    ? status as "ACTIVE" | "INACTIVE" | "SUSPENDED"
    : undefined;

  const where = {
    ...(institutionId ? { institutionId } : {}),
    ...(agenceId ? { agenceId } : {}),
    ...(validStatus ? { status: validStatus } : {}),
    ...(term ? {
      OR: [
        { matricule: { contains: term, mode: "insensitive" as const } },
        { address: { contains: term, mode: "insensitive" as const } },
        { user: {
          OR: [
            { firstName: { contains: term, mode: "insensitive" as const } },
            { lastName: { contains: term, mode: "insensitive" as const } },
            { phone: { contains: term, mode: "insensitive" as const } },
          ],
        } },
      ],
    } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.agent.findMany({
      where,
      include: {
        institution: { select: { id: true, name: true, slug: true, status: true } },
        agence: { select: { id: true, name: true, code: true, isActive: true } },
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.agent.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

export async function getAgentDetail(agentId: string, institutionId?: string) {
  const agent = await prisma.agent.findFirst({
    where: {
      id: agentId,
      ...(institutionId ? { institutionId } : {}),
    },
    include: {
      institution: { select: { id: true, name: true, slug: true, status: true } },
      agence: { select: { id: true, name: true, code: true, isActive: true } },
      user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true, lastLoginAt: true } },
      transactions: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, reference: true, type: true, amount: true, status: true, operationDate: true },
      },
    },
  });
  if (!agent) throw new ApiError(404, "Agent introuvable.");
  return agent;
}

export async function createAgent(
  institutionId: string,
  input: AgentInput,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, slug: true, status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (institution.status === "SUSPENDED") {
      throw new ApiError(403, "Cette institution est suspendue.");
    }
    if (institution.status !== "ACTIVE") {
      throw new ApiError(403, "Cette institution n'est pas active.");
    }

    const agence = await tx.agence.findFirst({
      where: { id: input.agenceId, institutionId },
      select: { id: true, isActive: true },
    });
    if (!agence) throw new ApiError(404, "Agence introuvable dans cette institution.");
    if (!agence.isActive) throw new ApiError(409, "Cette agence est inactive.");

    const matriculeExists = await tx.agent.findFirst({
      where: { institutionId, matricule: input.matricule },
    });
    if (matriculeExists) {
      throw new ApiError(409, "Cet identifiant professionnel existe deja dans cette institution.");
    }

    const baseEmail = input.email ??
      `${institution.slug}-${input.matricule.toLowerCase()}@agent.kollekt.tg`;
    const existingUser = await tx.user.findUnique({ where: { email: baseEmail } });
    if (existingUser) {
      throw new ApiError(409, "Un compte professionnel utilise deja cette adresse e-mail.");
    }

    const role = await tx.role.upsert({
      where: { institutionId_code: { institutionId, code: "AGENT_COLLECTEUR" } },
      update: { name: "Agent collecteur" },
      create: {
        institutionId,
        name: "Agent collecteur",
        code: "AGENT_COLLECTEUR",
        description: "Agent charge de la collecte d'epargne",
      },
    });

    const temporaryPassword = randomBytes(12).toString("base64url");
    const passwordHash = await argon2.hash(temporaryPassword, { type: argon2.argon2id });
    const user = await tx.user.create({
      data: {
        email: baseEmail,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        status: "ACTIVE",
      },
    });

    await tx.institutionUser.create({
      data: { userId: user.id, institutionId, roleId: role.id },
    });

    const agent = await tx.agent.create({
      data: {
        institutionId,
        userId: user.id,
        agenceId: input.agenceId,
        matricule: input.matricule,
        address: input.address,
        status: "ACTIVE",
      },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true } },
        agence: { select: { id: true, name: true, code: true, isActive: true } },
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "AGENT_CREATED",
        entity: "Agent",
        entityId: agent.id,
        details: { matricule: agent.matricule, agenceId: agent.agenceId, loginEmail: baseEmail },
      },
    });

    return { agent, temporaryPassword };
  });
}

export async function updateAgent(
  agentId: string,
  institutionId: string,
  input: AgentInput,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.agent.findFirst({
      where: { id: agentId, institutionId },
      include: { user: true },
    });
    if (!existing) throw new ApiError(404, "Agent introuvable.");

    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (institution.status === "SUSPENDED") {
      throw new ApiError(403, "Cette institution est suspendue.");
    }

    const agence = await tx.agence.findFirst({
      where: { id: input.agenceId, institutionId },
      select: { id: true, isActive: true },
    });
    if (!agence) throw new ApiError(404, "Agence introuvable dans cette institution.");
    if (!agence.isActive) throw new ApiError(409, "Cette agence est inactive.");

    const duplicate = await tx.agent.findFirst({
      where: {
        institutionId,
        matricule: input.matricule,
        id: { not: agentId },
      },
    });
    if (duplicate) {
      throw new ApiError(409, "Cet identifiant professionnel existe deja dans cette institution.");
    }

    if (input.email && input.email !== existing.user.email) {
      const emailOwner = await tx.user.findUnique({ where: { email: input.email } });
      if (emailOwner) throw new ApiError(409, "Un compte utilise deja cette adresse e-mail.");
    }

    await tx.user.update({
      where: { id: existing.userId },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        ...(input.email ? { email: input.email } : {}),
      },
    });

    const updated = await tx.agent.update({
      where: { id: agentId },
      data: {
        matricule: input.matricule,
        address: input.address,
        agenceId: input.agenceId,
      },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true } },
        agence: { select: { id: true, name: true, code: true, isActive: true } },
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "AGENT_UPDATED",
        entity: "Agent",
        entityId: agentId,
        details: {
          previousMatricule: existing.matricule,
          previousAgenceId: existing.agenceId,
          matricule: input.matricule,
          agenceId: input.agenceId,
        },
      },
    });

    return updated;
  });
}

export async function setAgentStatus(
  agentId: string,
  institutionId: string,
  isActive: boolean,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const agent = await tx.agent.findFirst({
      where: { id: agentId, institutionId },
      include: { agence: true },
    });
    if (!agent) throw new ApiError(404, "Agent introuvable.");

    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (isActive && institution.status === "SUSPENDED") {
      throw new ApiError(403, "Cette institution est suspendue.");
    }

    if (isActive && agent.agence && !agent.agence.isActive) {
      throw new ApiError(409, "Cette agence est inactive.");
    }

    const targetStatus = isActive ? "ACTIVE" : "INACTIVE";
    if (agent.status === targetStatus) {
      throw new ApiError(409, isActive ? "Cet agent est deja actif." : "Cet agent est deja inactive.");
    }

    const updated = await tx.agent.update({
      where: { id: agentId },
      data: { status: targetStatus },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true } },
        agence: { select: { id: true, name: true, code: true, isActive: true } },
      },
    });

    await tx.user.update({
      where: { id: agent.userId },
      data: { status: isActive ? "ACTIVE" : "INACTIVE" },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: isActive ? "AGENT_ACTIVATED" : "AGENT_DEACTIVATED",
        entity: "Agent",
        entityId: agentId,
        details: {
          previousStatus: agent.status,
          newStatus: targetStatus,
        },
      },
    });

    return updated;
  });
}
