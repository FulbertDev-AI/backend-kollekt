import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type { TransactionStatus, TransactionType } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { getDailyClosePeriod } from "./dailyCloseService.js";

export type AgentOperationItem = {
  id: string;
  institutionId: string;
  compteEpargneId: string;
  agentId: string | null;
  reference: string;
  idempotencyKey: string;
  type: TransactionType;
  amount: Prisma.Decimal | string;
  balanceBefore: Prisma.Decimal | string | null;
  balanceAfter: Prisma.Decimal | string | null;
  status: TransactionStatus;
  description: string | null;
  operationDate: Date;
  syncedAt: Date | null;
  compteEpargne: {
    id: string;
    accountNumber: string;
    epargnant: { firstName: string; lastName: string; clientCode: string };
    produit: { name: string; code: string };
  };
};

type GroupedTransactionRow = {
  type: TransactionType;
  status: TransactionStatus;
  _count: { _all: number };
  _sum: { amount: Prisma.Decimal | string | null };
};

type AgentOperationsWhere = Record<string, unknown>;

export type AgentOperationsDb = {
  agent: {
    findFirst(args: {
      where: { institutionId: string; userId: string };
      select: { id: true };
    }): Promise<{ id: string } | null>;
  };
  transaction: {
    findMany(args: {
      where: AgentOperationsWhere;
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true; lastName: true; clientCode: true } };
            produit: { select: { name: true; code: true } };
          };
        };
      };
      orderBy: Array<{ operationDate: "desc" } | { id: "desc" }>;
      skip: number;
      take: number;
    }): Promise<AgentOperationItem[]>;
    count(args: { where: AgentOperationsWhere }): Promise<number>;
    groupBy(args: {
      by: ["type", "status"];
      where: AgentOperationsWhere;
      _count: { _all: true };
      _sum: { amount: true };
    }): Promise<GroupedTransactionRow[]>;
  };
  $transaction(
    operations: [
      Promise<AgentOperationItem[]>,
      Promise<number>,
      Promise<GroupedTransactionRow[]>,
    ],
  ): Promise<[AgentOperationItem[], number, GroupedTransactionRow[]]>;
};

export type AgentOperationsQuery = {
  search?: string;
  type?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
};

export type AgentOperationsSummary = {
  deposits: { count: number; amount: string };
  withdrawals: { count: number; amount: string };
  rejectedCount: number;
  totals: { confirmedCount: number; netAmount: string };
};

function decimal(value: Prisma.Decimal | string | number | null | undefined): Prisma.Decimal {
  return new Prisma.Decimal(value?.toString() ?? 0);
}

function parseDateStart(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  return getDailyClosePeriod(value).start;
}

function parseDateEndExclusive(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  return getDailyClosePeriod(value).end;
}

function parsePageNumber(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, "Parametre de pagination invalide.");
  }
  return value;
}

export function summarizeAgentOperations(
  grouped: Array<{
    type: TransactionType;
    status: TransactionStatus;
    _count: { _all: number };
    _sum: { amount: Prisma.Decimal | string | null };
  }>,
): AgentOperationsSummary {
  let depositCount = 0;
  let withdrawalCount = 0;
  let rejectedCount = 0;
  let depositTotal = new Prisma.Decimal(0);
  let withdrawalTotal = new Prisma.Decimal(0);

  for (const row of grouped) {
    const count = row._count._all;
    if (row.status === "REJECTED") {
      rejectedCount += count;
      continue;
    }
    if (row.status !== "CONFIRMED") continue;

    const amount = decimal(row._sum.amount);
    if (row.type === "DEPOSIT") {
      depositCount += count;
      depositTotal = depositTotal.plus(amount);
    } else if (row.type === "WITHDRAWAL") {
      withdrawalCount += count;
      withdrawalTotal = withdrawalTotal.plus(amount);
    }
  }

  return {
    deposits: { count: depositCount, amount: depositTotal.toFixed(2) },
    withdrawals: { count: withdrawalCount, amount: withdrawalTotal.toFixed(2) },
    rejectedCount,
    totals: {
      confirmedCount: depositCount + withdrawalCount,
      netAmount: depositTotal.minus(withdrawalTotal).toFixed(2),
    },
  };
}

export async function listAgentOperations(
  institutionId: string,
  agentUserId: string,
  query: AgentOperationsQuery = {},
  database: AgentOperationsDb = prisma as unknown as AgentOperationsDb,
) {
  const agent = await database.agent.findFirst({
    where: { institutionId, userId: agentUserId },
    select: { id: true },
  });
  if (!agent) throw new ApiError(403, "Agent introuvable.");

  const safeLimit = Math.min(parsePageNumber(query.limit, 20), 100);
  const safePage = parsePageNumber(query.page, 1);

  const type = query.type?.trim();
  if (type && type !== "DEPOSIT" && type !== "WITHDRAWAL") {
    throw new ApiError(400, "Type d'operation invalide.");
  }

  const status = query.status?.trim();
  if (status && status !== "CONFIRMED" && status !== "REJECTED") {
    throw new ApiError(400, "Statut d'operation invalide.");
  }

  const start = parseDateStart(query.dateFrom?.trim());
  const endExclusive = parseDateEndExclusive(query.dateTo?.trim());
  if (start && endExclusive && start.getTime() >= endExclusive.getTime()) {
    throw new ApiError(400, "La date de debut doit preceder ou egaler la date de fin.");
  }

  const term = query.search?.trim();
  const operationDate = start || endExclusive
    ? {
        ...(start ? { gte: start } : {}),
        ...(endExclusive ? { lt: endExclusive } : {}),
      }
    : undefined;

  const where: AgentOperationsWhere = {
    institutionId,
    agentId: agent.id,
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(operationDate ? { operationDate } : {}),
    ...(term ? {
      OR: [
        { reference: { contains: term, mode: "insensitive" } },
        { compteEpargne: { accountNumber: { contains: term, mode: "insensitive" } } },
      ],
    } : {}),
  };

  const [items, total, grouped] = await database.$transaction([
    database.transaction.findMany({
      where,
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
            produit: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: [{ operationDate: "desc" }, { id: "desc" }],
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    database.transaction.count({ where }),
    database.transaction.groupBy({
      by: ["type", "status"],
      where,
      _count: { _all: true },
      _sum: { amount: true },
    }),
  ]);

  return {
    items,
    summary: summarizeAgentOperations(grouped),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}
