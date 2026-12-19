import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type { TransactionStatus, TransactionType } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";

export const CLOSING_TIME_ZONE = "Africa/Lome";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DailyClosePeriod = {
  start: Date;
  end: Date;
};

export type DailyCloseOperation = {
  id: string;
  institutionId: string;
  compteEpargneId: string;
  agentId: string | null;
  reference: string;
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
    epargnant: {
      firstName: string;
      lastName: string;
      clientCode: string;
    };
    produit: {
      name: string;
      code: string;
    };
  };
};

export type DailyCloseAgentRecord = {
  id: string;
  matricule: string;
  user: {
    firstName: string;
    lastName: string;
  };
  institution: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  };
};

export type DailyCloseDb = {
  agent: {
    findFirst(args: {
      where: { institutionId: string; userId: string };
      select: {
        id: true;
        matricule: true;
        user: { select: { firstName: true; lastName: true } };
        institution: { select: { id: true; name: true; slug: true; logoUrl: true } };
      };
    }): Promise<DailyCloseAgentRecord | null>;
  };
  transaction: {
    findMany(args: {
      where: {
        institutionId: string;
        agentId: string;
        operationDate: { gte: Date; lt: Date };
      };
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true; lastName: true; clientCode: true } };
            produit: { select: { name: true; code: true } };
          };
        };
      };
      orderBy: Array<{ operationDate: "desc" } | { reference: "desc" }>;
    }): Promise<DailyCloseOperation[]>;
  };
};

export type DailyCloseSummary = {
  deposits: { count: number; amount: string };
  withdrawals: { count: number; amount: string };
  totals: { operationsCount: number; netAmount: string };
};

type DateParts = { year: number; month: number; day: number };

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

function getDateParts(date: string): DateParts | null {
  const match = DATE_PATTERN.exec(date);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() !== month - 1
    || check.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function getOffsetFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = offsetFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    offsetFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function getTimeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = getOffsetFormatter(timeZone).formatToParts(instant);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }

  const representedAsUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    Number(values.hour),
    Number(values.minute),
    Number(values.second),
  );
  const instantWithoutMilliseconds = Math.floor(instant.getTime() / 1000) * 1000;
  return representedAsUtc - instantWithoutMilliseconds;
}

function localMidnightToUtc(parts: DateParts, timeZone: string): Date {
  const naiveUtc = Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0);
  let guess = naiveUtc - getTimeZoneOffsetMs(new Date(naiveUtc), timeZone);
  const corrected = naiveUtc - getTimeZoneOffsetMs(new Date(guess), timeZone);
  if (corrected !== guess) {
    guess = naiveUtc - getTimeZoneOffsetMs(new Date(corrected), timeZone);
  }
  return new Date(guess);
}

export function todayInClosingTimeZone(now: Date = new Date()): string {
  const parts = getOffsetFormatter(CLOSING_TIME_ZONE).formatToParts(now);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return `${values.year}-${values.month}-${values.day}`;
}

export function getDailyClosePeriod(
  date: string,
  timeZone: string = CLOSING_TIME_ZONE,
): DailyClosePeriod {
  const parts = getDateParts(date);
  if (!parts) {
    throw new ApiError(400, "Date invalide. Format attendu : AAAA-MM-JJ.");
  }

  const nextDay = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
  const nextParts: DateParts = {
    year: nextDay.getUTCFullYear(),
    month: nextDay.getUTCMonth() + 1,
    day: nextDay.getUTCDate(),
  };

  return {
    start: localMidnightToUtc(parts, timeZone),
    end: localMidnightToUtc(nextParts, timeZone),
  };
}

function toMoney(value: Prisma.Decimal | string): string {
  return new Prisma.Decimal(value.toString()).toFixed(2);
}

export function summarizeDailyCloseOperations(
  operations: Array<Pick<DailyCloseOperation, "type" | "status" | "amount">>,
): DailyCloseSummary {
  let depositCount = 0;
  let withdrawalCount = 0;
  let depositTotal = new Prisma.Decimal(0);
  let withdrawalTotal = new Prisma.Decimal(0);

  for (const operation of operations) {
    if (operation.status !== "CONFIRMED") continue;

    const amount = new Prisma.Decimal(operation.amount.toString());
    if (operation.type === "DEPOSIT") {
      depositCount += 1;
      depositTotal = depositTotal.plus(amount);
    } else if (operation.type === "WITHDRAWAL") {
      withdrawalCount += 1;
      withdrawalTotal = withdrawalTotal.plus(amount);
    }
  }

  const netAmount = depositTotal.minus(withdrawalTotal);

  return {
    deposits: {
      count: depositCount,
      amount: depositTotal.toFixed(2),
    },
    withdrawals: {
      count: withdrawalCount,
      amount: withdrawalTotal.toFixed(2),
    },
    totals: {
      operationsCount: depositCount + withdrawalCount,
      netAmount: netAmount.toFixed(2),
    },
  };
}

function serializeOperation(operation: DailyCloseOperation) {
  return {
    id: operation.id,
    reference: operation.reference,
    type: operation.type,
    amount: toMoney(operation.amount),
    status: operation.status,
    operationDate: operation.operationDate,
    syncedAt: operation.syncedAt,
    balanceBefore: operation.balanceBefore === null ? null : toMoney(operation.balanceBefore),
    balanceAfter: operation.balanceAfter === null ? null : toMoney(operation.balanceAfter),
    description: operation.description,
    account: {
      id: operation.compteEpargne.id,
      accountNumber: operation.compteEpargne.accountNumber,
    },
    saver: operation.compteEpargne.epargnant,
    product: operation.compteEpargne.produit,
  };
}

export async function getAgentDailyClose(
  institutionId: string,
  agentUserId: string,
  date: string,
  db: DailyCloseDb = prisma as unknown as DailyCloseDb,
  now: Date = new Date(),
) {
  const period = getDailyClosePeriod(date);

  const agent = await db.agent.findFirst({
    where: { institutionId, userId: agentUserId },
    select: {
      id: true,
      matricule: true,
      user: { select: { firstName: true, lastName: true } },
      institution: { select: { id: true, name: true, slug: true, logoUrl: true } },
    },
  });
  if (!agent) throw new ApiError(403, "Agent collecteur introuvable pour cette institution.");

  const operations = await db.transaction.findMany({
    where: {
      institutionId,
      agentId: agent.id,
      operationDate: { gte: period.start, lt: period.end },
    },
    include: {
      compteEpargne: {
        include: {
          epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
          produit: { select: { name: true, code: true } },
        },
      },
    },
    orderBy: [{ operationDate: "desc" }, { reference: "desc" }],
  });

  const summary = summarizeDailyCloseOperations(operations);

  return {
    date,
    timezone: CLOSING_TIME_ZONE,
    period,
    isCurrentDay: date === todayInClosingTimeZone(now),
    generatedAt: now,
    institution: agent.institution,
    agent: {
      id: agent.id,
      matricule: agent.matricule,
      firstName: agent.user.firstName,
      lastName: agent.user.lastName,
    },
    ...summary,
    operations: operations.map(serializeOperation),
  };
}
