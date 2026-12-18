import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";

export type AgencyInput = {
  name: string;
  code: string;
  address?: string;
  city?: string;
  phone?: string;
};

export function normalizeAgencyInput(body: unknown): AgencyInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const code = typeof value.code === "string" ? value.code.trim().toUpperCase() : "";
  const address = typeof value.address === "string" && value.address.trim()
    ? value.address.trim()
    : undefined;
  const city = typeof value.city === "string" && value.city.trim()
    ? value.city.trim()
    : undefined;
  const phone = typeof value.phone === "string" && value.phone.trim()
    ? value.phone.trim()
    : undefined;

  if (name.length < 2 || code.length < 2 || code.length > 20) return null;
  if (!/^[A-Z0-9_-]+$/.test(code)) return null;

  return { name, code, address, city, phone };
}

export async function listInstitutionAgencies(
  institutionId: string,
  search?: string,
  status?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const isActive = status === "ACTIVE"
    ? true
    : status === "INACTIVE"
      ? false
      : undefined;

  const where = {
    institutionId,
    ...(isActive !== undefined ? { isActive } : {}),
    ...(term ? {
      OR: [
        { name: { contains: term, mode: "insensitive" as const } },
        { code: { contains: term, mode: "insensitive" as const } },
        { city: { contains: term, mode: "insensitive" as const } },
      ],
    } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.agence.findMany({
      where,
      include: { _count: { select: { agents: true } } },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.agence.count({ where }),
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

export async function listAdminAgencies(
  institutionId?: string,
  search?: string,
  status?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const isActive = status === "ACTIVE"
    ? true
    : status === "INACTIVE"
      ? false
      : undefined;

  const where = {
    ...(institutionId ? { institutionId } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
    ...(term ? {
      OR: [
        { name: { contains: term, mode: "insensitive" as const } },
        { code: { contains: term, mode: "insensitive" as const } },
        { city: { contains: term, mode: "insensitive" as const } },
      ],
    } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.agence.findMany({
      where,
      include: {
        institution: { select: { id: true, name: true, slug: true, status: true } },
        _count: { select: { agents: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.agence.count({ where }),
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

export async function getAgencyDetail(
  agencyId: string,
  institutionId?: string,
) {
  const agency = await prisma.agence.findFirst({
    where: {
      id: agencyId,
      ...(institutionId ? { institutionId } : {}),
    },
    include: {
      institution: { select: { id: true, name: true, slug: true, status: true } },
      agents: {
        select: {
          id: true,
          matricule: true,
          status: true,
          user: { select: { firstName: true, lastName: true, email: true, phone: true } },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!agency) {
    throw new ApiError(404, "Agence introuvable.");
  }

  return agency;
}

export async function createAgency(
  institutionId: string,
  input: AgencyInput,
  actorUserId?: string,
) {
  const duplicate = await prisma.agence.findFirst({
    where: { institutionId, code: input.code },
  });
  if (duplicate) {
    throw new ApiError(409, "Ce code d'agence existe deja dans cette institution.");
  }

  return prisma.$transaction(async (tx) => {
    const agency = await tx.agence.create({
      data: { institutionId, ...input },
    });
    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "AGENCY_CREATED",
        entity: "Agence",
        entityId: agency.id,
        details: { name: agency.name, code: agency.code },
      },
    });
    return agency;
  });
}

export async function updateAgency(
  agencyId: string,
  institutionId: string,
  input: AgencyInput,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.agence.findFirst({
      where: { id: agencyId, institutionId },
    });
    if (!existing) {
      throw new ApiError(404, "Agence introuvable.");
    }

    const duplicate = await tx.agence.findFirst({
      where: {
        institutionId,
        code: input.code,
        id: { not: agencyId },
      },
    });
    if (duplicate) {
      throw new ApiError(409, "Ce code d'agence existe deja dans cette institution.");
    }

    const updated = await tx.agence.update({
      where: { id: agencyId },
      data: input,
    });
    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "AGENCY_UPDATED",
        entity: "Agence",
        entityId: agencyId,
        details: {
          previous: {
            name: existing.name,
            code: existing.code,
            address: existing.address,
            city: existing.city,
            phone: existing.phone,
          },
          current: input,
        },
      },
    });
    return updated;
  });
}

export async function setAgencyStatus(
  agencyId: string,
  institutionId: string,
  isActive: boolean,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const agency = await tx.agence.findFirst({
      where: { id: agencyId, institutionId },
    });
    if (!agency) {
      throw new ApiError(404, "Agence introuvable.");
    }
    if (agency.isActive === isActive) {
      throw new ApiError(
        409,
        isActive ? "Cette agence est deja active." : "Cette agence est deja inactive.",
      );
    }

    if (!isActive) {
      const activeAgentCount = await tx.agent.count({
        where: {
          institutionId,
          agenceId: agencyId,
          status: "ACTIVE",
        },
      });
      if (activeAgentCount > 0) {
        throw new ApiError(
          409,
          "Cette agence ne peut pas etre inactive tant que des agents actifs lui sont affectes.",
        );
      }
    }

    const updated = await tx.agence.update({
      where: { id: agencyId },
      data: { isActive },
    });
    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: isActive ? "AGENCY_ACTIVATED" : "AGENCY_DEACTIVATED",
        entity: "Agence",
        entityId: agencyId,
        details: {
          previousStatus: agency.isActive ? "ACTIVE" : "INACTIVE",
          newStatus: isActive ? "ACTIVE" : "INACTIVE",
        },
      },
    });
    return updated;
  });
}
