import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  generateTemporaryPassword,
  hashPassword,
} from "./saverAccessService.js";

export type SaverInput = {
  firstName: string;
  lastName: string;
  phone: string;
  address?: string;
  city?: string;
};

export function normalizeSaverInput(body: unknown): SaverInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  const firstName = typeof value.firstName === "string" ? value.firstName.trim() : "";
  const lastName = typeof value.lastName === "string" ? value.lastName.trim() : "";
  const phone = typeof value.phone === "string" ? value.phone.trim() : "";
  const address = typeof value.address === "string" && value.address.trim()
    ? value.address.trim()
    : undefined;
  const city = typeof value.city === "string" && value.city.trim()
    ? value.city.trim()
    : undefined;

  if (firstName.length < 2 || lastName.length < 2 || phone.length < 6) return null;

  return { firstName, lastName, phone, address, city };
}

export function nextClientCodeFromLast(lastClientCode: string | null | undefined): string {
  const match = lastClientCode ? /^EPG-(\d+)$/.exec(lastClientCode) : null;
  const lastNumber = match ? Number(match[1]) : 0;
  const next = Number.isSafeInteger(lastNumber) ? lastNumber + 1 : 1;
  return `EPG-${String(next).padStart(6, "0")}`;
}

async function nextClientCode(tx: Prisma.TransactionClient): Promise<string> {
  const last = await tx.epargnant.findFirst({
    where: { clientCode: { startsWith: "EPG-" } },
    orderBy: { clientCode: "desc" },
    select: { clientCode: true },
  });
  return nextClientCodeFromLast(last?.clientCode);
}

function isClientCodeConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const target = error.meta?.target;
  return Array.isArray(target)
    ? target.includes("clientCode")
    : typeof target === "string" && target.includes("clientCode");
}

function whereSearch(institutionId: string | undefined, term?: string, status?: string) {
  const validStatus = ["ACTIVE", "INACTIVE", "BLOCKED"].includes(status ?? "")
    ? status as "ACTIVE" | "INACTIVE" | "BLOCKED"
    : undefined;

  return {
    ...(institutionId ? { institutionId } : {}),
    ...(validStatus ? { status: validStatus } : {}),
    ...(term ? {
      OR: [
        { firstName: { contains: term, mode: "insensitive" as const } },
        { lastName: { contains: term, mode: "insensitive" as const } },
        { phone: { contains: term, mode: "insensitive" as const } },
        { clientCode: { contains: term, mode: "insensitive" as const } },
      ],
    } : {}),
  };
}

export async function listSavers(
  institutionId: string | undefined,
  search?: string,
  status?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const where = whereSearch(institutionId, term, status);

  const [items, total] = await prisma.$transaction([
    prisma.epargnant.findMany({
      where,
      include: {
        institution: { select: { id: true, name: true, slug: true, status: true } },
        _count: { select: { savingsAccounts: true, notifications: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.epargnant.count({ where }),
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

export async function getSaverDetail(saverId: string, institutionId?: string) {
  const saver = await prisma.epargnant.findFirst({
    where: {
      id: saverId,
      ...(institutionId ? { institutionId } : {}),
    },
    include: {
      institution: { select: { id: true, name: true, slug: true, status: true } },
      user: { select: { id: true, email: true, status: true, lastLoginAt: true } },
      savingsAccounts: {
        include: {
          produit: { select: { id: true, name: true, code: true } },
        },
        orderBy: { openedAt: "desc" },
      },
      notifications: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, title: true, message: true, status: true, createdAt: true },
      },
    },
  });
  if (!saver) throw new ApiError(404, "Epargnant introuvable.");
  return saver;
}

export type CreatedSaver = {
  saver: {
    id: string;
    clientCode: string;
    firstName: string;
    lastName: string;
    phone: string;
    address: string | null;
    city: string | null;
    status: "ACTIVE" | "INACTIVE" | "BLOCKED";
    createdAt: Date;
  };
  credentials: {
    clientCode: string;
    temporaryPassword: string;
    institutionName: string;
    institutionSlug: string;
    displayName: string;
  };
};

export async function createSaver(
  institutionId: string,
  input: SaverInput,
  actorUserId?: string,
): Promise<CreatedSaver> {
  if (!input.city || input.city.trim().length < 2) {
    throw new ApiError(400, "La ville est obligatoire.");
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const institution = await tx.institution.findUnique({
          where: { id: institutionId },
          select: { name: true, slug: true, status: true },
        });
        if (!institution) throw new ApiError(404, "Institution introuvable.");
        if (institution.status === "SUSPENDED") {
          throw new ApiError(403, "Cette institution est suspendue.");
        }
        if (institution.status !== "ACTIVE") {
          throw new ApiError(403, "Cette institution n'est pas active.");
        }

        const phoneOwner = await tx.epargnant.findFirst({
          where: { institutionId, phone: input.phone },
        });
        if (phoneOwner) {
          throw new ApiError(409, "Ce numero de telephone est deja utilise par un epargnant.");
        }

        const clientCode = await nextClientCode(tx);

        const role = await tx.role.upsert({
          where: { institutionId_code: { institutionId, code: "EPARGNANT" } },
          update: {},
          create: {
            institutionId,
            code: "EPARGNANT",
            name: "Epargnant",
            description: "Acces de consultation de l'espace epargnant",
          },
          select: { id: true },
        });

        const user = await tx.user.create({
          data: {
            email: `saver.${randomUUID()}@epargnants.kollekt.invalid`,
            passwordHash,
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone,
            status: "ACTIVE",
            mustChangePassword: true,
          },
          select: { id: true },
        });

        const saver = await tx.epargnant.create({
          data: {
            institutionId,
            userId: user.id,
            clientCode,
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone,
            address: input.address,
            city: input.city,
            status: "ACTIVE",
          },
          select: {
            id: true,
            clientCode: true,
            firstName: true,
            lastName: true,
            phone: true,
            address: true,
            city: true,
            status: true,
            createdAt: true,
          },
        });

        await tx.institutionUser.create({
          data: { userId: user.id, institutionId, roleId: role.id },
        });

        await tx.journalAudit.create({
          data: {
            institutionId,
            userId: actorUserId,
            action: "SAVER_CREATED",
            entity: "Epargnant",
            entityId: saver.id,
            details: { clientCode: saver.clientCode, phone: saver.phone, saverUserId: user.id },
          },
        });

        return {
          saver,
          credentials: {
            clientCode,
            temporaryPassword,
            institutionName: institution.name,
            institutionSlug: institution.slug,
            displayName: `${input.firstName} ${input.lastName}`,
          },
        };
      });
    } catch (error) {
      if (isClientCodeConflict(error) && attempt < 4) continue;
      throw error;
    }
  }

  throw new ApiError(409, "Impossible de generer une reference client unique.");
}

export async function updateSaver(
  saverId: string,
  institutionId: string,
  input: SaverInput,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.epargnant.findFirst({
      where: { id: saverId, institutionId },
    });
    if (!existing) throw new ApiError(404, "Epargnant introuvable.");

    const phoneOwner = await tx.epargnant.findFirst({
      where: {
        institutionId,
        phone: input.phone,
        id: { not: saverId },
      },
    });
    if (phoneOwner) {
      throw new ApiError(409, "Ce numero de telephone est deja utilise par un autre epargnant.");
    }

    const updated = await tx.epargnant.update({
      where: { id: saverId },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        address: input.address,
        ...(input.city ? { city: input.city } : {}),
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "SAVER_UPDATED",
        entity: "Epargnant",
        entityId: saverId,
        details: {
          previousClientCode: existing.clientCode,
          clientCode: updated.clientCode,
        },
      },
    });

    return updated;
  });
}

export async function setSaverStatus(
  saverId: string,
  institutionId: string,
  status: "ACTIVE" | "INACTIVE" | "BLOCKED",
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.epargnant.findFirst({
      where: { id: saverId, institutionId },
    });
    if (!existing) throw new ApiError(404, "Epargnant introuvable.");
    if (existing.status === status) {
      throw new ApiError(409, "Cet epargnant a deja ce statut.");
    }

    if (status === "INACTIVE" || status === "BLOCKED") {
      const activeAccounts = await tx.compteEpargne.count({
        where: {
          institutionId,
          epargnantId: saverId,
          status: "ACTIVE",
        },
      });
      if (activeAccounts > 0) {
        throw new ApiError(
          409,
          "Cet epargnant ne peut pas etre desactive tant que des comptes actifs existent.",
        );
      }
    }

    const updated = await tx.epargnant.update({
      where: { id: saverId },
      data: { status },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: status === "ACTIVE" ? "SAVER_ACTIVATED" : "SAVER_DEACTIVATED",
        entity: "Epargnant",
        entityId: saverId,
        details: { previousStatus: existing.status, newStatus: status },
      },
    });

    return updated;
  });
}
