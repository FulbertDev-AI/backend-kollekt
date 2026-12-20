import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type { AccountStatus, TransactionStatus, TransactionType } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";

type Money = Prisma.Decimal | string;
type Where = Record<string, unknown>;

export type ReconciliationQuery = {
  search?: string;
  signal?: string;
  status?: string;
  page?: number;
  limit?: number;
};

export type ReconciliationAccountRecord = {
  id: string;
  accountNumber: string;
  status: AccountStatus;
  balance: Money;
  institutionId: string;
  epargnant: { firstName: string; lastName: string; clientCode: string };
  produit: { name: string; code: string };
};

export type ReconciliationGroupRow = {
  compteEpargneId: string;
  type: TransactionType;
  status: TransactionStatus;
  _count: { _all: number };
  _sum: { amount: Money | null };
};

export type ReconciliationUnattributedRow = {
  id: string;
  compteEpargneId: string;
};

export type ReconciliationDb = {
  compteEpargne: {
    findMany(args: {
      where: Where;
      select: {
        id: true;
        accountNumber: true;
        status: true;
        balance: true;
        institutionId: true;
        epargnant: { select: { firstName: true; lastName: true; clientCode: true } };
        produit: { select: { name: true; code: true } };
      };
      orderBy: Array<{ accountNumber: "asc" } | { id: "asc" }>;
      skip?: number;
      take?: number;
    }): Promise<ReconciliationAccountRecord[]>;
    count(args: { where: Where }): Promise<number>;
  };
  transaction: {
    groupBy(args: {
      by: ["compteEpargneId", "type", "status"];
      where: Where;
      _count: { _all: number };
      _sum: { amount: true };
    }): Promise<ReconciliationGroupRow[]>;
    findMany(args: {
      where: Where;
      select: { id: true; compteEpargneId: true };
    }): Promise<ReconciliationUnattributedRow[]>;
  };
};

const accountSelect = {
  id: true,
  accountNumber: true,
  status: true,
  balance: true,
  institutionId: true,
  epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
  produit: { select: { name: true, code: true } },
} as const;

function money(value: Money | null | undefined): string {
  if (value === null || value === undefined) return "0.00";
  return new Prisma.Decimal(value.toString()).toFixed(2);
}

function parsePage(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, `Parametre ${name} invalide.`);
  }
  return value;
}

type Stats = {
  computed: Prisma.Decimal;
  confirmedCount: number;
  rejectedCount: number;
  unattributedCount: number;
};

function emptyStats(): Stats {
  return {
    computed: new Prisma.Decimal(0),
    confirmedCount: 0,
    rejectedCount: 0,
    unattributedCount: 0,
  };
}

export async function getInstitutionReconciliation(
  institutionId: string,
  query: ReconciliationQuery = {},
  database: ReconciliationDb = prisma as unknown as ReconciliationDb,
) {
  const page = parsePage(query.page, 1, "page");
  const limit = Math.min(parsePage(query.limit, 20, "limit"), 100);
  const term = query.search?.trim();
  const signal = query.signal?.trim() || "ALL";
  const status = query.status?.trim() || "";
  if (!["ALL", "ECART", "SANS_AGENT", "REJETEE"].includes(signal)) {
    throw new ApiError(400, "Signal de rapprochement invalide.");
  }
  if (status && !["ACTIVE", "INACTIVE", "BLOCKED", "CLOSED"].includes(status)) {
    throw new ApiError(400, "Statut de compte invalide.");
  }

  const accountWhere: Where = {
    institutionId,
    ...(status ? { status } : {}),
    ...(term ? {
      OR: [
        { accountNumber: { contains: term, mode: "insensitive" } },
        { epargnant: { firstName: { contains: term, mode: "insensitive" } } },
        { epargnant: { lastName: { contains: term, mode: "insensitive" } } },
        { epargnant: { clientCode: { contains: term, mode: "insensitive" } } },
        { produit: { name: { contains: term, mode: "insensitive" } } },
        { produit: { code: { contains: term, mode: "insensitive" } } },
      ],
    } : {}),
  };
  const orderBy: Array<{ accountNumber: "asc" } | { id: "asc" }> = [{ accountNumber: "asc" }, { id: "asc" }];

  const [matched, accounts, total] = await Promise.all([
    database.compteEpargne.findMany({ where: accountWhere, select: accountSelect, orderBy }),
    database.compteEpargne.findMany({
      where: accountWhere,
      select: accountSelect,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    }),
    database.compteEpargne.count({ where: accountWhere }),
  ]);

  const ids = matched.map((account) => account.id);
  const statsByAccount = new Map<string, Stats>();
  if (ids.length > 0) {
    const where: Where = { institutionId, compteEpargneId: { in: ids } };
    const [grouped, unattributed] = await Promise.all([
      database.transaction.groupBy({
        by: ["compteEpargneId", "type", "status"],
        where,
        _count: { _all: 1 },
        _sum: { amount: true },
      }),
      database.transaction.findMany({
        where: { ...where, status: "CONFIRMED", agentId: null },
        select: { id: true, compteEpargneId: true },
      }),
    ]);

    for (const row of grouped) {
      const stats = statsByAccount.get(row.compteEpargneId) ?? emptyStats();
      statsByAccount.set(row.compteEpargneId, stats);
      const count = row._count._all;
      if (row.status === "REJECTED") {
        stats.rejectedCount += count;
        continue;
      }
      if (row.status !== "CONFIRMED") continue;
      stats.confirmedCount += count;
      const amount = row._sum.amount ? new Prisma.Decimal(row._sum.amount.toString()) : new Prisma.Decimal(0);
      stats.computed = stats.computed.plus(row.type === "DEPOSIT" ? amount : amount.negated());
    }
    for (const row of unattributed) {
      const stats = statsByAccount.get(row.compteEpargneId);
      if (stats) stats.unattributedCount += 1;
    }
  }

  function signalsFor(stats: Stats, difference: Prisma.Decimal): string[] {
    const signals: string[] = [];
    if (!difference.isZero()) signals.push("ECART");
    if (stats.unattributedCount > 0) signals.push("SANS_AGENT");
    if (stats.rejectedCount > 0) signals.push("REJETEE");
    return signals;
  }

  const all = matched.map((account) => {
    const stats = statsByAccount.get(account.id) ?? emptyStats();
    const difference = stats.computed.minus(new Prisma.Decimal(account.balance.toString()));
    return {
      id: account.id,
      accountNumber: account.accountNumber,
      status: account.status,
      saver: account.epargnant,
      product: account.produit,
      officialBalance: money(account.balance),
      computedBalance: money(stats.computed),
      difference: money(difference),
      confirmedCount: stats.confirmedCount,
      rejectedCount: stats.rejectedCount,
      unattributedCount: stats.unattributedCount,
      signals: signalsFor(stats, difference),
    };
  });

  const filtered = signal === "ALL" ? all : all.filter((account) => account.signals.includes(signal));
  const items = filtered.slice((page - 1) * limit, (page - 1) * limit + limit);

  return {
    items,
    summary: {
      accountsTotal: total,
      accountsToReview: all.filter((account) => account.signals.length > 0).length,
      balanceDifferences: all.filter((account) => account.signals.includes("ECART")).length,
      unattributedOperations: all.reduce((sum, account) => sum + account.unattributedCount, 0),
      rejectedOperations: all.reduce((sum, account) => sum + account.rejectedCount, 0),
    },
    pagination: {
      page,
      limit,
      total: filtered.length,
      totalPages: Math.max(Math.ceil(filtered.length / limit), 1),
    },
  };
}
