import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { getDailyClosePeriod } from "./dailyCloseService.js";
import { assertIdempotentTransactionMatches } from "./transactionIdempotency.js";

export type DepositInput = {
  accountId: string;
  amount: number;
  idempotencyKey?: string;
};

export function normalizeDepositInput(body: unknown): DepositInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  const accountId = typeof value.accountId === "string" ? value.accountId.trim() : "";
  const amount = typeof value.amount === "number"
    ? value.amount
    : typeof value.amount === "string" && value.amount.trim()
      ? Number(value.amount)
      : NaN;
  const idempotencyKey = typeof value.idempotencyKey === "string" && value.idempotencyKey.trim()
    ? value.idempotencyKey.trim()
    : undefined;

  if (!accountId || !Number.isInteger(amount) || amount <= 0) return null;
  if (idempotencyKey && idempotencyKey.length > 100) return null;
  return { accountId, amount, idempotencyKey };
}

export async function createDeposit(
  institutionId: string,
  agentUserId: string,
  input: DepositInput,
) {
  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, name: true, slug: true, logoUrl: true, status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (institution.status !== "ACTIVE") {
      throw new ApiError(403, "Cette institution n'est pas active.");
    }

    const agent = await tx.agent.findFirst({
      where: {
        institutionId,
        userId: agentUserId,
        status: "ACTIVE",
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });
    if (!agent) throw new ApiError(403, "Agent collecteur actif introuvable.");

    const idempotencyKey = input.idempotencyKey ?? randomUUID();
    const existing = await tx.transaction.findFirst({
      where: { institutionId, idempotencyKey },
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
            produit: { select: { name: true, code: true } },
          },
        },
        agent: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    if (existing) {
      assertIdempotentTransactionMatches(existing, {
        institutionId,
        agentId: agent.id,
        type: "DEPOSIT",
        compteEpargneId: input.accountId,
        amount: input.amount,
      });
      return { transaction: existing, institution, agent, idempotent: true };
    }

    const account = await tx.compteEpargne.findFirst({
      where: { id: input.accountId, institutionId },
      include: {
        epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true, status: true } },
        produit: { select: { id: true, name: true, code: true, status: true, minAmount: true, maxAmount: true } },
      },
    });
    if (!account) throw new ApiError(404, "Compte introuvable dans cette institution.");
    if (account.status !== "ACTIVE") throw new ApiError(409, "Ce compte d'epargne n'est pas actif.");
    if (account.produit.status !== "ACTIVE") throw new ApiError(409, "Le produit d'epargne n'est pas actif.");
    if (account.epargnant.status) {
      if (account.epargnant.status !== "ACTIVE") {
        throw new ApiError(409, "Cet epargnant n'est pas actif.");
      }
    }

    if (account.produit.minAmount && input.amount < Number(account.produit.minAmount)) {
      throw new ApiError(400, `Le montant minimum est de ${account.produit.minAmount.toString()} FCFA.`);
    }
    if (account.produit.maxAmount && input.amount > Number(account.produit.maxAmount)) {
      throw new ApiError(400, `Le montant maximum est de ${account.produit.maxAmount.toString()} FCFA.`);
    }

    let reference = "";
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const count = await tx.transaction.count({ where: { institutionId } });
      reference = `DEP-${String(count + attempt + 1).padStart(10, "0")}`;
      const referenceExists = await tx.transaction.findFirst({
        where: { institutionId, reference },
      });
      if (!referenceExists) break;
    }
    if (!reference) throw new ApiError(409, "Impossible de generer une reference de depot.");

    const balanceBefore = Number(account.balance);
    const balanceAfter = balanceBefore + input.amount;

    const transaction = await tx.transaction.create({
      data: {
        institutionId,
        compteEpargneId: account.id,
        agentId: agent.id,
        reference,
        idempotencyKey,
        type: "DEPOSIT",
        amount: input.amount,
        balanceBefore,
        balanceAfter,
        status: "CONFIRMED",
        description: "Depot d'epargne",
        operationDate: new Date(),
        syncedAt: new Date(),
      },
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
            produit: { select: { name: true, code: true } },
          },
        },
        agent: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    await tx.compteEpargne.update({
      where: { id: account.id },
      data: { balance: balanceAfter },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: agentUserId,
        action: "DEPOSIT_CONFIRMED",
        entity: "Transaction",
        entityId: transaction.id,
        details: {
          reference,
          accountId: account.id,
          accountNumber: account.accountNumber,
          amount: input.amount,
          balanceBefore,
          balanceAfter,
          idempotencyKey,
        },
      },
    });

    return { transaction, institution, agent, idempotent: false };
  });
}

export async function listAgentDeposits(
  institutionId: string,
  agentUserId: string,
  search?: string,
  status?: string,
  dateFrom?: string,
  dateTo?: string,
  page = 1,
  limit = 20,
) {
  const agent = await prisma.agent.findFirst({
    where: { institutionId, userId: agentUserId },
    select: { id: true },
  });
  if (!agent) throw new ApiError(403, "Agent introuvable.");

  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const term = search?.trim();
  const validStatus = ["CONFIRMED", "REJECTED"].includes(status ?? "")
    ? status as "CONFIRMED" | "REJECTED"
    : undefined;
  const start = dateFrom ? getDailyClosePeriod(dateFrom).start : undefined;
  const endExclusive = dateTo ? getDailyClosePeriod(dateTo).end : undefined;
  if (start && endExclusive && start.getTime() >= endExclusive.getTime()) {
    throw new ApiError(400, "La date de debut doit preceder ou egaler la date de fin.");
  }
  const operationDate = start || endExclusive
    ? {
        ...(start ? { gte: start } : {}),
        ...(endExclusive ? { lt: endExclusive } : {}),
      }
    : undefined;

  const where = {
    institutionId,
    agentId: agent.id,
    type: "DEPOSIT" as const,
    ...(validStatus ? { status: validStatus } : {}),
    ...(operationDate ? { operationDate } : {}),
    ...(term ? {
      OR: [
        { reference: { contains: term, mode: "insensitive" as const } },
        { compteEpargne: { accountNumber: { contains: term, mode: "insensitive" as const } } },
      ],
    } : {}),
  };

  const [items, total, confirmedAggregate] = await prisma.$transaction([
    prisma.transaction.findMany({
      where,
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
            produit: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: { operationDate: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.transaction.count({ where }),
    prisma.transaction.aggregate({
      where: {
        institutionId,
        agentId: agent.id,
        type: "DEPOSIT",
        status: "CONFIRMED",
        ...(operationDate ? { operationDate } : {}),
      },
      _sum: { amount: true },
      _count: { id: true },
    }),
  ]);

  return {
    items,
    summary: {
      confirmedCount: confirmedAggregate._count.id,
      confirmedAmount: confirmedAggregate._sum.amount?.toString() ?? "0",
      pendingSyncCount: 0,
    },
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

export async function getAgentDepositDetail(
  institutionId: string,
  agentUserId: string,
  transactionId: string,
) {
  const agent = await prisma.agent.findFirst({
    where: { institutionId, userId: agentUserId },
    select: { id: true },
  });
  if (!agent) throw new ApiError(403, "Agent introuvable.");

  const transaction = await prisma.transaction.findFirst({
    where: {
      id: transactionId,
      institutionId,
      agentId: agent.id,
      type: "DEPOSIT",
    },
    include: {
      institution: { select: { id: true, name: true, slug: true, logoUrl: true } },
      compteEpargne: {
        include: {
          epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
          produit: { select: { name: true, code: true } },
        },
      },
      agent: {
        include: {
          user: { select: { firstName: true, lastName: true, email: true } },
        },
      },
    },
  });
  if (!transaction) throw new ApiError(404, "Depot introuvable.");
  return transaction;
}
