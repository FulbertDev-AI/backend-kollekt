import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  slugifyInstitution,
  type CreateRegistrationInput,
} from "../validators/registrationValidator.js";

export async function createRegistration(data: CreateRegistrationInput) {
  const existingPending = await prisma.demandeInscription.findFirst({
    where: {
      statut: "PENDING",
      emailContact: data.email,
    },
  });

  if (existingPending) {
    throw new ApiError(
      409,
      "Une demande en attente existe deja pour cette adresse e-mail.",
    );
  }

  return prisma.demandeInscription.create({
    data: {
      denomination: data.institutionName,
      sigle: data.institutionAcronym,
      adresse: data.address,
      ville: data.city,
      pays: data.country,
      emailContact: data.email,
      telephoneContact: data.phone,
      nomResponsable: `${data.responsibleFirstName} ${data.responsibleLastName}`,
      fonctionResponsable: data.position,
      siteWeb: data.website,
      message: data.message,
      statut: "PENDING",
    },
  });
}

export async function listRegistrations(status?: string, page = 1, limit = 20) {
  const validStatus = ["PENDING", "APPROVED", "REJECTED"].includes(status ?? "")
    ? (status as "PENDING" | "APPROVED" | "REJECTED")
    : undefined;

  const where = validStatus ? { statut: validStatus } : {};
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);

  const [items, total] = await prisma.$transaction([
    prisma.demandeInscription.findMany({
      where,
      include: { institution: { select: { id: true, name: true, slug: true, status: true } } },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.demandeInscription.count({ where }),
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

export async function getRegistration(id: string) {
  const registration = await prisma.demandeInscription.findUnique({
    where: { id },
    include: { institution: { select: { id: true, name: true, slug: true, status: true } } },
  });

  if (!registration) {
    throw new ApiError(404, "Demande d'inscription introuvable.");
  }

  return registration;
}

export async function approveRegistration(id: string, decidedByUserId?: string) {
  return prisma.$transaction(async (tx) => {
    const registration = await tx.demandeInscription.findUnique({
      where: { id },
    });

    if (!registration) {
      throw new ApiError(404, "Demande d'inscription introuvable.");
    }

    if (registration.statut !== "PENDING") {
      throw new ApiError(
        409,
        "Cette demande a deja ete traite; elle ne peut plus etre approuvee.",
      );
    }

    const existingInstitution = await tx.institution.findUnique({
      where: { email: registration.emailContact },
    });

    if (existingInstitution) {
      throw new ApiError(
        409,
        "Une institution utilise deja cette adresse e-mail.",
      );
    }

    const baseSlug = slugifyInstitution(registration.denomination);
    const safeBaseSlug = baseSlug || `institution-${registration.id.slice(0, 8)}`;

    let slug = safeBaseSlug;
    let attempt = 0;

    while (await tx.institution.findUnique({ where: { slug } })) {
      attempt += 1;
      slug = `${safeBaseSlug}-${registration.id.slice(0, 8)}${attempt > 1 ? `-${attempt}` : ""}`;
    }

    const institution = await tx.institution.create({
      data: {
        name: registration.denomination,
        slug,
        email: registration.emailContact,
        phone: registration.telephoneContact,
        address: registration.adresse,
        city: registration.ville,
        status: "ACTIVE",
        demandeInscriptionId: registration.id,
      },
      select: { id: true, name: true, slug: true, status: true, createdAt: true },
    });

    const updated = await tx.demandeInscription.update({
      where: { id },
      data: {
        statut: "APPROVED",
        dateDecision: new Date(),
        motifRejet: null,
        decidedByUserId,
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId: institution.id,
        userId: decidedByUserId,
        action: "REGISTRATION_APPROVED",
        entity: "DemandeInscription",
        entityId: registration.id,
        details: {
          institutionId: institution.id,
          slug,
        },
      },
    });

    return {
      registration: updated,
      institution,
    };
  });
}

export async function rejectRegistration(id: string, reason: string, decidedByUserId?: string) {
  return prisma.$transaction(async (tx) => {
    const registration = await tx.demandeInscription.findUnique({
      where: { id },
    });

    if (!registration) {
      throw new ApiError(404, "Demande d'inscription introuvable.");
    }

    if (registration.statut !== "PENDING") {
      throw new ApiError(
        409,
        "Cette demande a deja ete traitee; elle ne peut plus etre rejetee.",
      );
    }

    const updated = await tx.demandeInscription.update({
      where: { id },
      data: {
        statut: "REJECTED",
        dateDecision: new Date(),
        motifRejet: reason,
        decidedByUserId,
      },
    });

    await tx.journalAudit.create({
      data: {
        userId: decidedByUserId,
        action: "REGISTRATION_REJECTED",
        entity: "DemandeInscription",
        entityId: registration.id,
        details: {
          reason,
        },
      },
    });

    return updated;
  });
}
