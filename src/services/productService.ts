import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";

export type ProductInput = {
  name: string;
  code: string;
  category: "DAILY" | "WEEKLY" | "MONTHLY" | "FREE";
  frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "FLEXIBLE";
  minAmount?: number;
  maxAmount?: number;
  description?: string;
};

export function normalizeProductInput(body: unknown): ProductInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const code = typeof value.code === "string" ? value.code.trim().toUpperCase() : "";
  const category = value.category;
  const frequency = value.frequency;
  const minAmount = value.minAmount === "" || value.minAmount == null
    ? undefined
    : Number(value.minAmount);
  const maxAmount = value.maxAmount === "" || value.maxAmount == null
    ? undefined
    : Number(value.maxAmount);
  const description = typeof value.description === "string" && value.description.trim()
    ? value.description.trim()
    : undefined;

  if (
    name.length < 2 ||
    code.length < 2 ||
    code.length > 30 ||
    !/^[A-Z0-9_-]+$/.test(code) ||
    !["DAILY", "WEEKLY", "MONTHLY", "FREE"].includes(String(category)) ||
    !["DAILY", "WEEKLY", "MONTHLY", "FLEXIBLE"].includes(String(frequency))
  ) {
    return null;
  }

  if (minAmount !== undefined && (!Number.isFinite(minAmount) || minAmount < 0)) return null;
  if (maxAmount !== undefined && (!Number.isFinite(maxAmount) || maxAmount < 0)) return null;
  if (minAmount !== undefined && maxAmount !== undefined && maxAmount < minAmount) return null;

  return {
    name,
    code,
    category: category as ProductInput["category"],
    frequency: frequency as ProductInput["frequency"],
    minAmount,
    maxAmount,
    description,
  };
}

export async function listProducts(
  institutionId: string | undefined,
  search?: string,
  category?: string,
  status?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const validCategory = ["DAILY", "WEEKLY", "MONTHLY", "FREE"].includes(category ?? "")
    ? category as "DAILY" | "WEEKLY" | "MONTHLY" | "FREE"
    : undefined;
  const validStatus = ["ACTIVE", "INACTIVE", "ARCHIVED"].includes(status ?? "")
    ? status as "ACTIVE" | "INACTIVE" | "ARCHIVED"
    : undefined;

  const where = {
    ...(institutionId ? { institutionId } : {}),
    ...(validCategory ? { category: validCategory } : {}),
    ...(validStatus ? { status: validStatus } : {}),
    ...(term ? {
      OR: [
        { name: { contains: term, mode: "insensitive" as const } },
        { code: { contains: term, mode: "insensitive" as const } },
      ],
    } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.produitEpargne.findMany({
      where,
      include: {
        institution: { select: { id: true, name: true, slug: true, status: true } },
        _count: { select: { savingsAccounts: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.produitEpargne.count({ where }),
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

export async function getProductDetail(productId: string, institutionId?: string) {
  const product = await prisma.produitEpargne.findFirst({
    where: {
      id: productId,
      ...(institutionId ? { institutionId } : {}),
    },
    include: {
      institution: { select: { id: true, name: true, slug: true, status: true } },
      collectionDays: {
        orderBy: { dayOfWeek: "asc" },
        select: { id: true, dayOfWeek: true, collectionTime: true },
      },
      savingsAccounts: {
        take: 10,
        orderBy: { openedAt: "desc" },
        select: {
          id: true,
          accountNumber: true,
          balance: true,
          status: true,
          openedAt: true,
          epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true } },
        },
      },
      _count: { select: { savingsAccounts: true } },
    },
  });
  if (!product) throw new ApiError(404, "Produit d'epargne introuvable.");
  return product;
}

export async function createProduct(
  institutionId: string,
  input: ProductInput,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (institution.status === "SUSPENDED") throw new ApiError(403, "Cette institution est suspendue.");
    if (institution.status !== "ACTIVE") throw new ApiError(403, "Cette institution n'est pas active.");

    const existing = await tx.produitEpargne.findFirst({
      where: { institutionId, code: input.code },
    });
    if (existing) throw new ApiError(409, "Ce code produit existe deja dans cette institution.");

    const product = await tx.produitEpargne.create({
      data: {
        institutionId,
        name: input.name,
        code: input.code,
        category: input.category,
        frequency: input.frequency,
        minAmount: input.minAmount,
        maxAmount: input.maxAmount,
        description: input.description,
        status: "ACTIVE",
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "PRODUCT_CREATED",
        entity: "ProduitEpargne",
        entityId: product.id,
        details: { name: product.name, code: product.code, category: product.category, frequency: product.frequency },
      },
    });
    return product;
  });
}

export async function updateProduct(
  productId: string,
  institutionId: string,
  input: ProductInput,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.produitEpargne.findFirst({
      where: { id: productId, institutionId },
    });
    if (!existing) throw new ApiError(404, "Produit d'epargne introuvable.");

    const duplicate = await tx.produitEpargne.findFirst({
      where: { institutionId, code: input.code, id: { not: productId } },
    });
    if (duplicate) throw new ApiError(409, "Ce code produit existe deja dans cette institution.");

    const updated = await tx.produitEpargne.update({
      where: { id: productId },
      data: {
        name: input.name,
        code: input.code,
        category: input.category,
        frequency: input.frequency,
        minAmount: input.minAmount,
        maxAmount: input.maxAmount,
        description: input.description,
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "PRODUCT_UPDATED",
        entity: "ProduitEpargne",
        entityId: productId,
        details: { previousCode: existing.code, code: updated.code, category: updated.category, frequency: updated.frequency },
      },
    });
    return updated;
  });
}

export async function setProductStatus(
  productId: string,
  institutionId: string,
  status: "ACTIVE" | "INACTIVE" | "ARCHIVED",
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.produitEpargne.findFirst({
      where: { id: productId, institutionId },
    });
    if (!existing) throw new ApiError(404, "Produit d'epargne introuvable.");
    if (existing.status === status) throw new ApiError(409, "Ce produit a deja ce statut.");

    const updated = await tx.produitEpargne.update({
      where: { id: productId },
      data: { status },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: status === "ACTIVE" ? "PRODUCT_ACTIVATED" : "PRODUCT_SUSPENDED",
        entity: "ProduitEpargne",
        entityId: productId,
        details: { previousStatus: existing.status, newStatus: status },
      },
    });
    return updated;
  });
}
