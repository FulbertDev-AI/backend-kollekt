import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type {
  AccountStatus,
  AgentStatus,
  InstitutionStatus,
  ProductStatus,
  SaverStatus,
  TransactionStatus,
  TransactionType,
} from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  summarizeAgentOperations,
  type AgentOperationsSummary,
} from "./agentOperationsService.js";
import {
  CLOSING_TIME_ZONE,
  getDailyClosePeriod,
  todayInClosingTimeZone,
} from "./dailyCloseService.js";

type Money = Prisma.Decimal | string;
type OperationWhere = Record<string, unknown>;

export type GroupedTransactionRow = {
  type: TransactionType;
  status: TransactionStatus;
  _count: { _all: number };
  _sum: { amount: Money | null };
};

export type InstitutionOperationItem = {
  id: string;
  institutionId: string;
  compteEpargneId: string;
  agentId: string | null;
  reference: string;
  type: TransactionType;
  amount: Money;
  balanceBefore: Money | null;
  balanceAfter: Money | null;
  status: TransactionStatus;
  description: string | null;
  operationDate: Date;
  syncedAt: Date | null;
  agent: {
    id: string;
    matricule: string;
    user: { firstName: string; lastName: string };
    agence: { id: string; name: string; code: string } | null;
  } | null;
  compteEpargne: {
    id: string;
    accountNumber: string;
    epargnant: { id: string; firstName: string; lastName: string; clientCode: string };
    produit: { id: string; name: string; code: string };
  };
};

export type InstitutionOperationDetailRecord = InstitutionOperationItem & {
  institution: {
    id: string;
    name: string;
    logoUrl: string | null;
  };
};

export type InstitutionDashboardProfile = {
  id: string;
  name: string;
  slug: string;
  status: InstitutionStatus;
  logoUrl: string | null;
  demandeInscription: { sigle: string | null } | null;
};

const operationInclude = {
  agent: {
    select: {
      id: true,
      matricule: true,
      user: { select: { firstName: true, lastName: true } },
      agence: { select: { id: true, name: true, code: true } },
    },
  },
  compteEpargne: {
    select: {
      id: true,
      accountNumber: true,
      epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true } },
      produit: { select: { id: true, name: true, code: true } },
    },
  },
} as const;

const operationDetailInclude = {
  institution: { select: { id: true, name: true, logoUrl: true } },
  agent: operationInclude.agent,
  compteEpargne: operationInclude.compteEpargne,
} as const;

export type SupervisionAgentOptionRecord = {
  id: string;
  matricule: string;
  user: { firstName: string; lastName: string };
  agence: { id: string; name: string; code: string } | null;
};

export type SupervisionAgencyOptionRecord = {
  id: string;
  name: string;
  code: string;
  city: string | null;
};

export type InstitutionSupervisionDb = {
  institution: {
    findUnique(args: {
      where: { id: string };
      select: {
        id: true;
        name: true;
        slug: true;
        status: true;
        logoUrl: true;
        demandeInscription: { select: { sigle: true } };
      };
    }): Promise<InstitutionDashboardProfile | null>;
  };
  agence: {
    count(args: { where: Record<string, unknown> }): Promise<number>;
    findFirst(args: {
      where: { id: string; institutionId: string };
      select: { id: true };
    }): Promise<{ id: string } | null>;
    findMany(args: {
      where: Record<string, unknown>;
      select: {
        id: true;
        name: true;
        code: true;
        city: true;
      };
      orderBy: Array<{ name: "asc" } | { code: "asc" } | { id: "asc" }>;
      skip: number;
      take: number;
    }): Promise<SupervisionAgencyOptionRecord[]>;
  };
  agent: {
    count(args: { where: Record<string, unknown> }): Promise<number>;
    findFirst(args: {
      where: { id: string; institutionId: string };
      select: { id: true };
    }): Promise<{ id: string } | null>;
    findMany(args: {
      where: Record<string, unknown>;
      select: {
        id: true;
        matricule: true;
        user: { select: { firstName: true; lastName: true } };
        agence: { select: { id: true; name: true; code: true } };
      };
      orderBy: Array<{ matricule: "asc" } | { id: "asc" }>;
      skip: number;
      take: number;
    }): Promise<SupervisionAgentOptionRecord[]>;
  };
  epargnant: {
    count(args: { where: { institutionId: string; status?: SaverStatus } }): Promise<number>;
  };
  compteEpargne: {
    count(args: { where: { institutionId: string; status?: AccountStatus } }): Promise<number>;
  };
  produitEpargne: {
    count(args: { where: { institutionId: string; status?: ProductStatus } }): Promise<number>;
  };
  transaction: {
    findMany(args: {
      where: OperationWhere;
      include: typeof operationInclude;
      orderBy: Array<{ operationDate: "desc" } | { id: "desc" }>;
      skip?: number;
      take?: number;
    }): Promise<InstitutionOperationItem[]>;
    count(args: { where: OperationWhere }): Promise<number>;
    groupBy(args: {
      by: ["type", "status"];
      where: OperationWhere;
      _count: { _all: true };
      _sum: { amount: true };
    }): Promise<GroupedTransactionRow[]>;
    findFirst(args: {
      where: { id: string; institutionId: string };
      include: typeof operationDetailInclude;
    }): Promise<InstitutionOperationDetailRecord | null>;
  };
  $transaction(
    operations: [
      Promise<InstitutionOperationItem[]>,
      Promise<number>,
      Promise<GroupedTransactionRow[]>,
    ],
  ): Promise<[InstitutionOperationItem[], number, GroupedTransactionRow[]]>;
};

export type InstitutionOperationsQuery = {
  search?: string;
  agentId?: string;
  agenceId?: string;
  type?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
};

export type InstitutionDashboardQuery = {
  dateFrom?: string;
  dateTo?: string;
};

export type InstitutionActiveTotal = {
  active: number;
  total: number;
};

export type InstitutionDashboardCounts = {
  agencies: InstitutionActiveTotal;
  agents: InstitutionActiveTotal;
  savers: InstitutionActiveTotal;
  accounts: InstitutionActiveTotal;
  products: InstitutionActiveTotal;
};

function toMoney(value: Money): string {
  return new Prisma.Decimal(value.toString()).toFixed(2);
}

function toNullableMoney(value: Money | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return toMoney(value);
}

export function serializeInstitutionOperation(item: InstitutionOperationItem) {
  return {
    id: item.id,
    reference: item.reference,
    type: item.type,
    amount: toMoney(item.amount),
    balanceBefore: toNullableMoney(item.balanceBefore),
    balanceAfter: toNullableMoney(item.balanceAfter),
    status: item.status,
    description: item.description,
    operationDate: item.operationDate,
    syncedAt: item.syncedAt,
    agent: item.agent
      ? {
          id: item.agent.id,
          matricule: item.agent.matricule,
          firstName: item.agent.user.firstName,
          lastName: item.agent.user.lastName,
          agence: item.agent.agence
            ? {
                id: item.agent.agence.id,
                name: item.agent.agence.name,
                code: item.agent.agence.code,
              }
            : null,
        }
      : null,
    compteEpargne: {
      id: item.compteEpargne.id,
      accountNumber: item.compteEpargne.accountNumber,
      epargnant: item.compteEpargne.epargnant,
      produit: item.compteEpargne.produit,
    },
  };
}

export function serializeInstitutionOperationDetail(item: InstitutionOperationDetailRecord) {
  return {
    ...serializeInstitutionOperation(item),
    institution: {
      id: item.institution.id,
      name: item.institution.name,
      logoUrl: item.institution.logoUrl,
    },
  };
}

function parsePageNumber(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, "Parametre de pagination invalide.");
  }
  return value;
}

function parseDateRange(dateFrom?: string, dateTo?: string) {
  const from = dateFrom?.trim() || undefined;
  const to = dateTo?.trim() || undefined;
  const start = from ? getDailyClosePeriod(from).start : undefined;
  const endExclusive = to ? getDailyClosePeriod(to).end : undefined;
  if (start && endExclusive && start.getTime() >= endExclusive.getTime()) {
    throw new ApiError(400, "La date de debut doit preceder ou egaler la date de fin.");
  }
  return { start, endExclusive };
}

function parseDashboardPeriod(
  query: InstitutionDashboardQuery,
  now: Date,
) {
  const today = todayInClosingTimeZone(now);
  const dateTo = query.dateTo?.trim() || today;
  const dateFrom = query.dateFrom?.trim() || dateTo;
  const { start, endExclusive } = parseDateRange(dateFrom, dateTo);
  if (!start || !endExclusive) {
    throw new ApiError(400, "Periode invalide.");
  }
  return { today, dateFrom, dateTo, start, endExclusive };
}

function buildOperationWhere(
  institutionId: string,
  filters: {
    type?: string;
    status?: string;
    agentId?: string;
    agenceId?: string;
    start?: Date;
    endExclusive?: Date;
    term?: string;
  },
): OperationWhere {
  const operationDate = filters.start || filters.endExclusive
    ? {
        ...(filters.start ? { gte: filters.start } : {}),
        ...(filters.endExclusive ? { lt: filters.endExclusive } : {}),
      }
    : undefined;

  return {
    institutionId,
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.agentId ? { agentId: filters.agentId } : {}),
    ...(filters.agenceId ? { agent: { agenceId: filters.agenceId } } : {}),
    ...(operationDate ? { operationDate } : {}),
    ...(filters.term ? {
      OR: [
        { reference: { contains: filters.term, mode: "insensitive" } },
        { compteEpargne: { accountNumber: { contains: filters.term, mode: "insensitive" } } },
        { compteEpargne: { epargnant: { firstName: { contains: filters.term, mode: "insensitive" } } } },
        { compteEpargne: { epargnant: { lastName: { contains: filters.term, mode: "insensitive" } } } },
        { compteEpargne: { epargnant: { clientCode: { contains: filters.term, mode: "insensitive" } } } },
      ],
    } : {}),
  };
}

async function assertFilterBelongsToInstitution(
  institutionId: string,
  query: Pick<InstitutionOperationsQuery, "agentId" | "agenceId">,
  database: InstitutionSupervisionDb,
) {
  const agentId = query.agentId?.trim() || undefined;
  const agenceId = query.agenceId?.trim() || undefined;

  if (agentId) {
    const agent = await database.agent.findFirst({
      where: { id: agentId, institutionId },
      select: { id: true },
    });
    if (!agent) {
      throw new ApiError(404, "Agent introuvable pour cette institution.");
    }
  }

  if (agenceId) {
    const agence = await database.agence.findFirst({
      where: { id: agenceId, institutionId },
      select: { id: true },
    });
    if (!agence) {
      throw new ApiError(404, "Agence introuvable pour cette institution.");
    }
  }

  return { agentId, agenceId };
}

export type InstitutionOperationsSummary = AgentOperationsSummary;

export type SupervisionOptionsQuery = {
  search?: string;
  page?: number;
  limit?: number;
};

const SUPERVISION_OPTIONS_MAX_PAGE_SIZE = 100;

function parseSupervisionOptionsPagination(query: SupervisionOptionsQuery) {
  const page = parsePageNumber(query.page, 1);
  const requestedLimit = parsePageNumber(query.limit, 20);
  return {
    page,
    // Garde technique de taille de page par requete (pas un plafond metier) :
    // l'ensemble des agents/agences reste accessible via la pagination.
    limit: Math.min(requestedLimit, SUPERVISION_OPTIONS_MAX_PAGE_SIZE),
  };
}

export async function listSupervisionAgentOptions(
  institutionId: string,
  query: SupervisionOptionsQuery = {},
  database: InstitutionSupervisionDb = prisma as unknown as InstitutionSupervisionDb,
) {
  const { page, limit } = parseSupervisionOptionsPagination(query);
  const term = query.search?.trim() || undefined;

  const where: Record<string, unknown> = {
    institutionId,
    ...(term ? {
      OR: [
        { matricule: { contains: term, mode: "insensitive" } },
        { user: { firstName: { contains: term, mode: "insensitive" } } },
        { user: { lastName: { contains: term, mode: "insensitive" } } },
        { user: { phone: { contains: term, mode: "insensitive" } } },
        { agence: { name: { contains: term, mode: "insensitive" } } },
        { agence: { code: { contains: term, mode: "insensitive" } } },
      ],
    } : {}),
  };

  const [records, total] = await Promise.all([
    database.agent.findMany({
      where,
      select: {
        id: true,
        matricule: true,
        user: { select: { firstName: true, lastName: true } },
        agence: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ matricule: "asc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    database.agent.count({ where }),
  ]);

  return {
    items: records.map((agent) => ({
      id: agent.id,
      matricule: agent.matricule,
      firstName: agent.user.firstName,
      lastName: agent.user.lastName,
      agence: agent.agence
        ? { id: agent.agence.id, name: agent.agence.name, code: agent.agence.code }
        : null,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function listSupervisionAgencyOptions(
  institutionId: string,
  query: SupervisionOptionsQuery = {},
  database: InstitutionSupervisionDb = prisma as unknown as InstitutionSupervisionDb,
) {
  const { page, limit } = parseSupervisionOptionsPagination(query);
  const term = query.search?.trim() || undefined;

  const where: Record<string, unknown> = {
    institutionId,
    ...(term ? {
      OR: [
        { name: { contains: term, mode: "insensitive" } },
        { code: { contains: term, mode: "insensitive" } },
        { city: { contains: term, mode: "insensitive" } },
      ],
    } : {}),
  };

  const [records, total] = await Promise.all([
    database.agence.findMany({
      where,
      select: {
        id: true,
        name: true,
        code: true,
        city: true,
      },
      orderBy: [{ name: "asc" }, { code: "asc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    database.agence.count({ where }),
  ]);

  return {
    items: records.map((agency) => ({
      id: agency.id,
      name: agency.name,
      code: agency.code,
      city: agency.city,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function listInstitutionOperations(
  institutionId: string,
  query: InstitutionOperationsQuery = {},
  database: InstitutionSupervisionDb = prisma as unknown as InstitutionSupervisionDb,
) {
  const safeLimit = Math.min(parsePageNumber(query.limit, 20), 100);
  const safePage = parsePageNumber(query.page, 1);

  const type = query.type?.trim() || undefined;
  if (type && type !== "DEPOSIT" && type !== "WITHDRAWAL") {
    throw new ApiError(400, "Type d'operation invalide.");
  }

  const status = query.status?.trim() || undefined;
  if (status && status !== "CONFIRMED" && status !== "REJECTED") {
    throw new ApiError(400, "Statut d'operation invalide.");
  }

  const { start, endExclusive } = parseDateRange(query.dateFrom, query.dateTo);
  const { agentId, agenceId } = await assertFilterBelongsToInstitution(
    institutionId,
    query,
    database,
  );

  const where = buildOperationWhere(institutionId, {
    type,
    status,
    agentId,
    agenceId,
    start,
    endExclusive,
    term: query.search?.trim() || undefined,
  });

  const [items, total, grouped] = await database.$transaction([
    database.transaction.findMany({
      where,
      include: operationInclude,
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
    items: items.map(serializeInstitutionOperation),
    summary: summarizeAgentOperations(grouped),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

export async function getInstitutionOperationDetail(
  institutionId: string,
  transactionId: string,
  database: InstitutionSupervisionDb = prisma as unknown as InstitutionSupervisionDb,
) {
  const transaction = await database.transaction.findFirst({
    where: { id: transactionId, institutionId },
    include: operationDetailInclude,
  });

  if (!transaction) {
    throw new ApiError(404, "Operation introuvable.");
  }

  return serializeInstitutionOperationDetail(transaction);
}

export async function getInstitutionDashboard(
  institutionId: string,
  query: InstitutionDashboardQuery = {},
  database: InstitutionSupervisionDb = prisma as unknown as InstitutionSupervisionDb,
  now: Date = new Date(),
) {
  const period = parseDashboardPeriod(query, now);
  const todayPeriod = getDailyClosePeriod(period.today);

  const [
    institution,
    agenciesTotal,
    agenciesActive,
    agentsTotal,
    agentsActive,
    saversTotal,
    saversActive,
    accountsTotal,
    accountsActive,
    productsTotal,
    productsActive,
    todayGrouped,
    periodGrouped,
    recentOperations,
  ] = await Promise.all([
    database.institution.findUnique({
      where: { id: institutionId },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        logoUrl: true,
        demandeInscription: { select: { sigle: true } },
      },
    }),
    database.agence.count({ where: { institutionId } }),
    database.agence.count({ where: { institutionId, isActive: true } }),
    database.agent.count({ where: { institutionId } }),
    database.agent.count({ where: { institutionId, status: "ACTIVE" } }),
    database.epargnant.count({ where: { institutionId } }),
    database.epargnant.count({ where: { institutionId, status: "ACTIVE" } }),
    database.compteEpargne.count({ where: { institutionId } }),
    database.compteEpargne.count({ where: { institutionId, status: "ACTIVE" } }),
    database.produitEpargne.count({ where: { institutionId } }),
    database.produitEpargne.count({ where: { institutionId, status: "ACTIVE" } }),
    database.transaction.groupBy({
      by: ["type", "status"],
      where: {
        institutionId,
        operationDate: { gte: todayPeriod.start, lt: todayPeriod.end },
      },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    database.transaction.groupBy({
      by: ["type", "status"],
      where: {
        institutionId,
        operationDate: { gte: period.start, lt: period.endExclusive },
      },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    database.transaction.findMany({
      where: { institutionId },
      include: operationInclude,
      orderBy: [{ operationDate: "desc" }, { id: "desc" }],
      take: 8,
    }),
  ]);

  if (!institution) {
    throw new ApiError(404, "Institution introuvable.");
  }

  const counts: InstitutionDashboardCounts = {
    agencies: { active: agenciesActive, total: agenciesTotal },
    agents: { active: agentsActive, total: agentsTotal },
    savers: { active: saversActive, total: saversTotal },
    accounts: { active: accountsActive, total: accountsTotal },
    products: { active: productsActive, total: productsTotal },
  };

  return {
    timezone: CLOSING_TIME_ZONE,
    generatedAt: now,
    institution: {
      id: institution.id,
      name: institution.name,
      slug: institution.slug,
      status: institution.status,
      logoUrl: institution.logoUrl,
      sigle: institution.demandeInscription?.sigle ?? null,
    },
    date: period.today,
    counts,
    today: {
      date: period.today,
      ...summarizeAgentOperations(todayGrouped),
    },
    period: {
      dateFrom: period.dateFrom,
      dateTo: period.dateTo,
      ...summarizeAgentOperations(periodGrouped),
    },
    recentOperations: recentOperations.map(serializeInstitutionOperation),
  };
}
