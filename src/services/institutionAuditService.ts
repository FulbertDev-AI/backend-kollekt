import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { getDailyClosePeriod } from "./dailyCloseService.js";

type Where = Record<string, unknown>;

export type InstitutionAuditQuery = {
  action?: string;
  entity?: string;
  actorId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
};

export type InstitutionAuditRecord = {
  id: string;
  institutionId: string | null;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  details: unknown;
  createdAt: Date;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  } | null;
};

export type InstitutionAuditDb = {
  journalAudit: {
    findMany(args: {
      where: Where;
      include: { user: { select: { id: true; email: true; firstName: true; lastName: true } } };
      orderBy: Array<{ createdAt: "desc" } | { id: "desc" }>;
      skip?: number;
      take?: number;
    }): Promise<InstitutionAuditRecord[]>;
    count(args: { where: Where }): Promise<number>;
    groupBy(args: { by: ["action"]; where: Where }): Promise<Array<{ action: string }>>;
  };
};

function parsePage(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, `Parametre ${name} invalide.`);
  }
  return value;
}

export function serializeInstitutionAudit(record: InstitutionAuditRecord) {
  return {
    id: record.id,
    action: record.action,
    entity: record.entity,
    entityId: record.entityId,
    details: record.details ?? null,
    createdAt: record.createdAt,
    actor: record.user
      ? {
          id: record.user.id,
          email: record.user.email,
          firstName: record.user.firstName,
          lastName: record.user.lastName,
        }
      : null,
  };
}

export async function listInstitutionAuditLogs(
  institutionId: string,
  query: InstitutionAuditQuery = {},
  database: InstitutionAuditDb = prisma as unknown as InstitutionAuditDb,
) {
  const from = query.dateFrom?.trim() || undefined;
  const to = query.dateTo?.trim() || undefined;
  const fromPeriod = from ? getDailyClosePeriod(from) : undefined;
  const toPeriod = to ? getDailyClosePeriod(to) : undefined;
  if (fromPeriod && toPeriod && fromPeriod.start.getTime() >= toPeriod.end.getTime()) {
    throw new ApiError(400, "La date de debut doit preceder ou egaler la date de fin.");
  }

  const page = parsePage(query.page, 1, "page");
  const limit = Math.min(parsePage(query.limit, 20, "limit"), 100);
  const term = query.search?.trim();
  const action = query.action?.trim() || undefined;
  const entity = query.entity?.trim() || undefined;
  const actorId = query.actorId?.trim() || undefined;

  const where: Where = {
    institutionId,
    ...(action ? { action } : {}),
    ...(entity ? { entity } : {}),
    ...(actorId ? { userId: actorId } : {}),
    ...(fromPeriod || toPeriod ? {
      createdAt: {
        ...(fromPeriod ? { gte: fromPeriod.start } : {}),
        ...(toPeriod ? { lt: toPeriod.end } : {}),
      },
    } : {}),
    ...(term ? {
      OR: [
        { action: { contains: term, mode: "insensitive" } },
        { entity: { contains: term, mode: "insensitive" } },
        { entityId: { contains: term, mode: "insensitive" } },
        { user: { email: { contains: term, mode: "insensitive" } } },
        { user: { firstName: { contains: term, mode: "insensitive" } } },
        { user: { lastName: { contains: term, mode: "insensitive" } } },
      ],
    } : {}),
  };

  const [records, total, groupedActions] = await Promise.all([
    database.journalAudit.findMany({
      where,
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    database.journalAudit.count({ where }),
    database.journalAudit.groupBy({ by: ["action"], where: { institutionId } }),
  ]);

  return {
    items: records.map(serializeInstitutionAudit),
    actions: groupedActions.map((row) => row.action).sort((left, right) => left.localeCompare(right)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    },
  };
}
