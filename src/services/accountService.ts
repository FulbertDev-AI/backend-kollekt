import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";

export type AccountInput = {
  epargnantId: string;
  produitId: string;
};

export function normalizeAccountInput(body: unknown): AccountInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  if (typeof value.epargnantId !== "string" || typeof value.produitId !== "string") return null;
  const epargnantId = value.epargnantId.trim();
  const produitId = value.produitId.trim();
  if (!epargnantId || !produitId) return null;
  return { epargnantId, produitId };
}

async function generateAccountNumber(institutionId: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const count = await prisma.compteEpargne.count({ where: { institutionId } });
    const candidate = `CPT-${String(count + attempt + 1).padStart(8, "0")}`;
    const exists = await prisma.compteEpargne.findFirst({
      where: { institutionId, accountNumber: candidate },
    });
    if (!exists) return candidate;
  }
  throw new ApiError(409, "Impossible de generer une reference de compte unique.");
}

export async function listAccounts(
  institutionId: string | undefined,
  search?: string,
  produitId?: string,
  status?: string,
  page = 1,
  limit = 20,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const validStatus = ["ACTIVE", "INACTIVE", "CLOSED", "BLOCKED"].includes(status ?? "")
    ? status as "ACTIVE" | "INACTIVE" | "CLOSED" | "BLOCKED"
    : undefined;

  const where = {
    ...(institutionId ? { institutionId } : {}),
    ...(produitId ? { produitId } : {}),
    ...(validStatus ? { status: validStatus } : {}),
    ...(term ? {
      OR: [
        { accountNumber: { contains: term, mode: "insensitive" as const } },
        { epargnant: {
          OR: [
            { firstName: { contains: term, mode: "insensitive" as const } },
            { lastName: { contains: term, mode: "insensitive" as const } },
            { clientCode: { contains: term, mode: "insensitive" as const } },
          ],
        } },
      ],
    } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.compteEpargne.findMany({
      where,
      include: {
        institution: { select: { id: true, name: true, slug: true, status: true } },
        epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true, phone: true } },
        produit: { select: { id: true, name: true, code: true, status: true } },
        _count: { select: { transactions: true } },
      },
      orderBy: { openedAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.compteEpargne.count({ where }),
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

export async function getAccountDetail(accountId: string, institutionId?: string) {
  const account = await prisma.compteEpargne.findFirst({
    where: {
      id: accountId,
      ...(institutionId ? { institutionId } : {}),
    },
    include: {
      institution: { select: { id: true, name: true, slug: true, status: true } },
      epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true, phone: true, address: true, city: true, status: true } },
      produit: { select: { id: true, name: true, code: true, category: true, frequency: true, minAmount: true, maxAmount: true, status: true } },
      transactions: {
        take: 10,
        orderBy: { operationDate: "desc" },
        select: { id: true, reference: true, type: true, amount: true, status: true, operationDate: true },
      },
    },
  });
  if (!account) throw new ApiError(404, "Compte d'epargne introuvable.");
  return account;
}

export async function createAccount(
  institutionId: string,
  input: AccountInput,
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (institution.status !== "ACTIVE") {
      throw new ApiError(403, "Cette institution n'est pas active.");
    }

    const saver = await tx.epargnant.findFirst({
      where: { id: input.epargnantId, institutionId },
      select: { id: true, status: true },
    });
    if (!saver) throw new ApiError(404, "Epargnant introuvable dans cette institution.");
    if (saver.status !== "ACTIVE") throw new ApiError(409, "Cet epargnant n'est pas actif.");

    const product = await tx.produitEpargne.findFirst({
      where: { id: input.produitId, institutionId },
      select: { id: true, status: true },
    });
    if (!product) throw new ApiError(404, "Produit d'epargne introuvable dans cette institution.");
    if (product.status !== "ACTIVE") throw new ApiError(409, "Ce produit d'epargne n'est pas actif.");

    const duplicate = await tx.compteEpargne.findFirst({
      where: {
        institutionId,
        epargnantId: input.epargnantId,
        produitId: input.produitId,
      },
    });
    if (duplicate) {
      throw new ApiError(409, "Cet epargnant possede deja un compte pour ce produit.");
    }

    const accountNumber = await generateAccountNumber(institutionId);
    const account = await tx.compteEpargne.create({
      data: {
        institutionId,
        epargnantId: input.epargnantId,
        produitId: input.produitId,
        accountNumber,
        balance: 0,
        status: "ACTIVE",
        openedAt: new Date(),
      },
      include: {
        epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true } },
        produit: { select: { id: true, name: true, code: true, status: true } },
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "SAVINGS_ACCOUNT_CREATED",
        entity: "CompteEpargne",
        entityId: account.id,
        details: { accountNumber, epargnantId: input.epargnantId, produitId: input.produitId },
      },
    });
    return account;
  });
}

export async function setAccountStatus(
  accountId: string,
  institutionId: string,
  status: "ACTIVE" | "INACTIVE" | "BLOCKED",
  actorUserId?: string,
) {
  return prisma.$transaction(async (tx) => {
    const account = await tx.compteEpargne.findFirst({
      where: { id: accountId, institutionId },
    });
    if (!account) throw new ApiError(404, "Compte d'epargne introuvable.");

    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (status === "ACTIVE" && institution.status !== "ACTIVE") {
      throw new ApiError(403, "Cette institution n'est pas active.");
    }
    if (account.status === status) throw new ApiError(409, "Ce compte a deja ce statut.");

    const updated = await tx.compteEpargne.update({
      where: { id: accountId },
      data: {
        status,
        closedAt: null,
      },
      include: {
        epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true } },
        produit: { select: { id: true, name: true, code: true, status: true } },
      },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: status === "ACTIVE" ? "SAVINGS_ACCOUNT_ACTIVATED" : "SAVINGS_ACCOUNT_SUSPENDED",
        entity: "CompteEpargne",
        entityId: accountId,
        details: { previousStatus: account.status, newStatus: status },
      },
    });
    return updated;
  });
}
