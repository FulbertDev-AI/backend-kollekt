import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type {
  AgentStatus,
  TransactionStatus,
  TransactionType,
} from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { CLOSING_TIME_ZONE, getDailyClosePeriod, todayInClosingTimeZone } from "./dailyCloseService.js";

type Money = Prisma.Decimal | string;
type Where = Record<string, unknown>;

export type AgentPerformanceQuery = {
  search?: string;
  agentId?: string;
  agenceId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
};

export type AgentPerformanceAgentRecord = {
  id: string;
  matricule: string;
  status: AgentStatus;
  user: { firstName: string; lastName: string };
  agence: { id: string; name: string; code: string } | null;
};

export type AgentPerformanceActivityRow = {
  agentId: string | null;
  operationDate: Date;
  status: TransactionStatus;
};

export type AgentPerformanceGroupRow = {
  agentId: string | null;
  type: TransactionType;
  status: TransactionStatus;
  _count: { _all: number };
  _sum: { amount: Money | null };
  _max: { operationDate: Date | null };
};

export type AgentPerformanceDb = {
  agent: {
    count(args: { where: Where }): Promise<number>;
    findFirst(args: { where: { id: string; institutionId: string }; select: { id: true } }): Promise<{ id: string } | null>;
    findMany(args: {
      where: Where;
      select: Record<string, unknown>;
      orderBy: Array<{ matricule: "asc" } | { id: "asc" }>;
      skip?: number;
      take?: number;
    }): Promise<Array<{ id: string } & Partial<AgentPerformanceAgentRecord>>>;
  };
  agence: {
    findFirst(args: { where: { id: string; institutionId: string }; select: { id: true } }): Promise<{ id: string } | null>;
  };
  transaction: {
    groupBy(args: {
      by: ["agentId", "type", "status"];
      where: Where;
      _count: { _all: true };
      _sum: { amount: true };
      _max: { operationDate: true };
    }): Promise<AgentPerformanceGroupRow[]>;
    findMany(args: {
      where: Where;
      select: { agentId: true; operationDate: true; status: true };
    }): Promise<AgentPerformanceActivityRow[]>;
  };
};

function toMoney(value: Money | null | undefined): string {
  if (value === null || value === undefined) return "0.00";
  return new Prisma.Decimal(value.toString()).toFixed(2);
}

function localDay(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CLOSING_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return `${values.year}-${values.month}-${values.day}`;
}

function parsePage(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, `Parametre ${name} invalide.`);
  }
  return value;
}

type Stats = {
  deposits: { count: number; amount: Prisma.Decimal };
  withdrawals: { count: number; amount: Prisma.Decimal };
  rejectedCount: number;
  confirmedCount: number;
  activeDays: Set<string>;
  lastActivity: Date | null;
};

function emptyStats(): Stats {
  return {
    deposits: { count: 0, amount: new Prisma.Decimal(0) },
    withdrawals: { count: 0, amount: new Prisma.Decimal(0) },
    rejectedCount: 0,
    confirmedCount: 0,
    activeDays: new Set<string>(),
    lastActivity: null,
  };
}

function serializeStats(stats: Stats) {
  return {
    deposits: { count: stats.deposits.count, amount: toMoney(stats.deposits.amount) },
    withdrawals: { count: stats.withdrawals.count, amount: toMoney(stats.withdrawals.amount) },
    rejectedCount: stats.rejectedCount,
    confirmedCount: stats.confirmedCount,
    netAmount: toMoney(stats.deposits.amount.minus(stats.withdrawals.amount)),
    activeDays: stats.activeDays.size,
    lastActivity: stats.lastActivity,
  };
}

export async function getInstitutionAgentPerformance(
  institutionId: string,
  query: AgentPerformanceQuery = {},
  database: AgentPerformanceDb = prisma as unknown as AgentPerformanceDb,
  now: Date = new Date(),
) {
  const today = todayInClosingTimeZone(now);
  const dateTo = query.dateTo?.trim() || today;
  const dateFrom = query.dateFrom?.trim() || dateTo;
  const fromPeriod = getDailyClosePeriod(dateFrom);
  const toPeriod = getDailyClosePeriod(dateTo);
  if (fromPeriod.start.getTime() >= toPeriod.end.getTime()) {
    throw new ApiError(400, "La date de debut doit preceder ou egaler la date de fin.");
  }

  const page = parsePage(query.page, 1, "page");
  const limit = Math.min(parsePage(query.limit, 20, "limit"), 100);
  const term = query.search?.trim();
  const agentId = query.agentId?.trim() || undefined;
  const agenceId = query.agenceId?.trim() || undefined;

  if (agentId) {
    const agent = await database.agent.findFirst({
      where: { id: agentId, institutionId },
      select: { id: true },
    });
    if (!agent) throw new ApiError(404, "Agent introuvable dans cette institution.");
  }
  if (agenceId) {
    const agency = await database.agence.findFirst({
      where: { id: agenceId, institutionId },
      select: { id: true },
    });
    if (!agency) throw new ApiError(404, "Agence introuvable dans cette institution.");
  }

  const agentWhere: Where = {
    institutionId,
    ...(agentId ? { id: agentId } : {}),
    ...(agenceId ? { agenceId } : {}),
    ...(term ? {
      OR: [
        { matricule: { contains: term, mode: "insensitive" } },
        { user: { firstName: { contains: term, mode: "insensitive" } } },
        { user: { lastName: { contains: term, mode: "insensitive" } } },
      ],
    } : {}),
  };
  const orderBy: Array<{ matricule: "asc" } | { id: "asc" }> = [{ matricule: "asc" }, { id: "asc" }];

  const [matchedAgents, pagedAgents, total] = await Promise.all([
    database.agent.findMany({ where: agentWhere, select: { id: true }, orderBy }),
    database.agent.findMany({
      where: agentWhere,
      select: {
        id: true,
        matricule: true,
        status: true,
        user: { select: { firstName: true, lastName: true } },
        agence: { select: { id: true, name: true, code: true } },
      },
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    }),
    database.agent.count({ where: agentWhere }),
  ]);

  const matchedIds = matchedAgents.map((agent) => agent.id);
  const statsByAgent = new Map<string, Stats>();
  const overall = emptyStats();
  let grouped: AgentPerformanceGroupRow[] = [];
  let activity: AgentPerformanceActivityRow[] = [];

  if (matchedIds.length > 0) {
    const transactionWhere: Where = {
      institutionId,
      operationDate: { gte: fromPeriod.start, lt: toPeriod.end },
      agentId: { in: matchedIds },
    };
    [grouped, activity] = await Promise.all([
      database.transaction.groupBy({
        by: ["agentId", "type", "status"],
        where: transactionWhere,
        _count: { _all: true },
        _sum: { amount: true },
        _max: { operationDate: true },
      }),
      database.transaction.findMany({
        where: transactionWhere,
        select: { agentId: true, operationDate: true, status: true },
      }),
    ]);

    for (const row of grouped) {
      const stats = row.agentId
        ? statsByAgent.get(row.agentId) ?? emptyStats()
        : null;
      const amount = row._sum.amount ? new Prisma.Decimal(row._sum.amount.toString()) : new Prisma.Decimal(0);
      const count = row._count._all;
      if (stats && row.agentId) statsByAgent.set(row.agentId, stats);

      const apply = (target: Stats) => {
        if (row.status === "REJECTED") {
          target.rejectedCount += count;
          return;
        }
        if (row.status !== "CONFIRMED") return;
        target.confirmedCount += count;
        if (row.type === "DEPOSIT") {
          target.deposits.count += count;
          target.deposits.amount = target.deposits.amount.plus(amount);
        } else if (row.type === "WITHDRAWAL") {
          target.withdrawals.count += count;
          target.withdrawals.amount = target.withdrawals.amount.plus(amount);
        }
        if (row._max.operationDate) {
          const latest = row._max.operationDate;
          if (!target.lastActivity || latest.getTime() > target.lastActivity.getTime()) {
            target.lastActivity = latest;
          }
        }
      };
      apply(overall);
      if (stats) apply(stats);
    }

    for (const row of activity) {
      if (!row.agentId || row.status !== "CONFIRMED") continue;
      overall.activeDays.add(localDay(row.operationDate));
      const stats = statsByAgent.get(row.agentId);
      if (stats) stats.activeDays.add(localDay(row.operationDate));
    }
  }

  const items = pagedAgents.map((agent) => {
    const stats = statsByAgent.get(agent.id) ?? emptyStats();
    return {
      id: agent.id,
      matricule: agent.matricule ?? "",
      firstName: agent.user?.firstName ?? "",
      lastName: agent.user?.lastName ?? "",
      status: agent.status ?? "ACTIVE",
      agence: agent.agence ?? null,
      ...serializeStats(stats),
    };
  });

  return {
    timezone: CLOSING_TIME_ZONE,
    period: { dateFrom, dateTo },
    items,
    summary: {
      ...serializeStats(overall),
      agentsTotal: total,
      activeAgentsCount: [...statsByAgent.values()].filter((stats) => stats.confirmedCount > 0).length,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    },
  };
}
