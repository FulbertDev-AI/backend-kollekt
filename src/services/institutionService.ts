import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";

export type InstitutionStatusFilter = "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED";

export function validateSuspensionReason(reason: unknown) {
  if (typeof reason !== "string" || reason.trim().length < 10) {
    return null;
  }
  return reason.trim();
}

export async function listInstitutions(
  search?: string,
  status?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const validStatus = ["PENDING", "ACTIVE", "SUSPENDED", "REJECTED"].includes(status ?? "")
    ? status as InstitutionStatusFilter
    : undefined;
  const term = search?.trim();

  const where = {
    ...(validStatus ? { status: validStatus } : {}),
    ...(term ? {
      OR: [
        { name: { contains: term, mode: "insensitive" as const } },
        { slug: { contains: term, mode: "insensitive" as const } },
        { email: { contains: term, mode: "insensitive" as const } },
        { demandeInscription: { is: { sigle: { contains: term, mode: "insensitive" as const } } } },
      ],
    } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.institution.findMany({
      where,
      select: {
        id: true,
        name: true,
        slug: true,
        email: true,
        phone: true,
        address: true,
        city: true,
        logoUrl: true,
        commercialName: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        demandeInscription: { select: { sigle: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.institution.count({ where }),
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

export async function getInstitutionDetail(id: string) {
  const institution = await prisma.institution.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      slug: true,
      email: true,
      phone: true,
      address: true,
      city: true,
      logoUrl: true,
      commercialName: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      demandeInscription: {
        select: {
          sigle: true,
          nomResponsable: true,
          fonctionResponsable: true,
          statut: true,
          dateDecision: true,
          createdAt: true,
        },
      },
      auditLogs: {
        where: {
          action: {
            in: [
              "INSTITUTION_ACTIVATED",
              "INSTITUTION_SUSPENDED",
              "REGISTRATION_APPROVED",
            ],
          },
        },
        select: { id: true, action: true, details: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!institution) {
    throw new ApiError(404, "Institution introuvable.");
  }

  return institution;
}

export async function activateInstitution(id: string, actorUserId?: string) {
  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({ where: { id } });
    if (!institution) {
      throw new ApiError(404, "Institution introuvable.");
    }
    if (institution.status === "ACTIVE") {
      throw new ApiError(409, "Cette institution est deja active.");
    }

    const updated = await tx.institution.update({
      where: { id },
      data: { status: "ACTIVE" },
      select: { id: true, name: true, slug: true, status: true, updatedAt: true },
    });

    await tx.journalAudit.create({
      data: {
        institutionId: id,
        userId: actorUserId,
        action: "INSTITUTION_ACTIVATED",
        entity: "Institution",
        entityId: id,
        details: { previousStatus: institution.status, newStatus: "ACTIVE" },
      },
    });

    return updated;
  });
}

export async function suspendInstitution(
  id: string,
  reason: string,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({ where: { id } });
    if (!institution) {
      throw new ApiError(404, "Institution introuvable.");
    }
    if (institution.status === "SUSPENDED") {
      throw new ApiError(409, "Cette institution est deja suspendue.");
    }

    const updated = await tx.institution.update({
      where: { id },
      data: { status: "SUSPENDED" },
      select: { id: true, name: true, slug: true, status: true, updatedAt: true },
    });

    await tx.journalAudit.create({
      data: {
        institutionId: id,
        userId: actorUserId,
        action: "INSTITUTION_SUSPENDED",
        entity: "Institution",
        entityId: id,
        details: {
          previousStatus: institution.status,
          newStatus: "SUSPENDED",
          reason,
        },
      },
    });

    return updated;
  });
}
