import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type {
  AccountStatus,
  ProductCategory,
  CollectionFrequency,
  SaverStatus,
  TransactionStatus,
  TransactionType,
} from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { summarizeAgentOperations } from "./agentOperationsService.js";
import { getDailyClosePeriod } from "./dailyCloseService.js";

type Money = Prisma.Decimal | string;
type Where = Record<string, unknown>;

export type SaverAccountItem = {
  id: string;
  accountNumber: string;
  balance: Money;
  status: AccountStatus;
  openedAt: Date;
  produit: {
    id: string;
    name: string;
    code: string;
    category: ProductCategory;
    frequency: CollectionFrequency;
  };
};

export type SaverOperationItem = {
  id: string;
  reference: string;
  type: TransactionType;
  amount: Money;
  balanceBefore: Money | null;
  balanceAfter: Money | null;
  status: TransactionStatus;
  description: string | null;
  operationDate: Date;
  agent: { user: { firstName: string; lastName: string } } | null;
  compteEpargne: {
    id: string;
    accountNumber: string;
    produit: { name: string; code: string };
  };
};

export type SaverOperationDetail = SaverOperationItem & {
  institution: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    commercialName: string | null;
  };
  compteEpargne: SaverOperationItem["compteEpargne"] & {
    epargnant: { firstName: string; lastName: string; clientCode: string };
  };
};

export type SaverProfileRecord = {
  id: string;
  institutionId: string;
  clientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  address: string | null;
  city: string | null;
  status: SaverStatus;
  createdAt: Date;
  user: { lastLoginAt: Date | null } | null;
  institution: {
    id: string;
    name: string;
    slug: string;
    commercialName: string | null;
    logoUrl: string | null;
  };
};

export type SaverGroupRow = {
  type: TransactionType;
  status: TransactionStatus;
  _count: { _all: number };
  _sum: { amount: Money | null };
};

export type SaverEspaceDb = {
  compteEpargne: {
    findMany(args: {
      where: Where;
      select: Record<string, unknown>;
      orderBy: Array<{ accountNumber: "asc" } | { id: "asc" }>;
      skip?: number;
      take?: number;
    }): Promise<SaverAccountItem[]>;
    count(args: { where: Where }): Promise<number>;
  };
  transaction: {
    findMany(args: {
      where: Where;
      include: Record<string, unknown>;
      orderBy: Array<{ operationDate: "desc" } | { id: "desc" }>;
      skip?: number;
      take?: number;
    }): Promise<SaverOperationItem[]>;
    count(args: { where: Where }): Promise<number>;
    groupBy(args: {
      by: ["type", "status"];
      where: Where;
      _count: { _all: true };
      _sum: { amount: true };
    }): Promise<SaverGroupRow[]>;
    findFirst(args: {
      where: Where;
      include: Record<string, unknown>;
    }): Promise<SaverOperationDetail | null>;
  };
  epargnant: {
    findFirst(args: {
      where: { id: string; institutionId: string };
      select: Record<string, unknown>;
    }): Promise<SaverProfileRecord | null>;
    update(args: {
      where: { id: string };
      data: { phone?: string; city?: string | null; address?: string | null };
      select: Record<string, unknown>;
    }): Promise<SaverProfileRecord>;
  };
  journalAudit: {
    create(args: {
      data: {
        institutionId: string;
        userId?: string;
        action: string;
        entity: string;
        entityId: string;
        details: Record<string, unknown>;
      };
    }): Promise<unknown>;
  };
};

function toMoney(value: Money | null | undefined): string {
  if (value === null || value === undefined) return "0.00";
  return new Prisma.Decimal(value.toString()).toFixed(2);
}

function toNullableMoney(value: Money | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return toMoney(value);
}

function parsePage(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, `Parametre ${name} invalide.`);
  }
  return value;
}

function parsePeriod(dateFrom?: string, dateTo?: string) {
  const from = dateFrom?.trim() || undefined;
  const to = dateTo?.trim() || undefined;
  const start = from ? getDailyClosePeriod(from).start : undefined;
  const endExclusive = to ? getDailyClosePeriod(to).end : undefined;
  if (start && endExclusive && start.getTime() >= endExclusive.getTime()) {
    throw new ApiError(400, "La date de debut doit preceder ou egaler la date de fin.");
  }
  return { start, endExclusive };
}

const accountSelect = {
  id: true,
  accountNumber: true,
  balance: true,
  status: true,
  openedAt: true,
  produit: { select: { id: true, name: true, code: true, category: true, frequency: true } },
} as const;

const operationInclude = {
  agent: { select: { user: { select: { firstName: true, lastName: true } } } },
  compteEpargne: {
    select: {
      id: true,
      accountNumber: true,
      produit: { select: { name: true, code: true } },
    },
  },
} as const;

const detailInclude = {
  institution: { select: { id: true, name: true, slug: true, logoUrl: true, commercialName: true } },
  agent: operationInclude.agent,
  compteEpargne: {
    select: {
      id: true,
      accountNumber: true,
      produit: { select: { name: true, code: true } },
      epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
    },
  },
} as const;

const profileSelect = {
  id: true,
  institutionId: true,
  clientCode: true,
  firstName: true,
  lastName: true,
  phone: true,
  address: true,
  city: true,
  status: true,
  createdAt: true,
  user: { select: { lastLoginAt: true } },
  institution: {
    select: { id: true, name: true, slug: true, commercialName: true, logoUrl: true },
  },
} as const;

export function serializeSaverOperation(item: SaverOperationItem) {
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
    agent: item.agent
      ? { firstName: item.agent.user.firstName, lastName: item.agent.user.lastName }
      : null,
    compteEpargne: {
      id: item.compteEpargne.id,
      accountNumber: item.compteEpargne.accountNumber,
      produit: item.compteEpargne.produit,
    },
  };
}

export function serializeSaverOperationDetail(item: SaverOperationDetail) {
  return {
    ...serializeSaverOperation(item),
    institution: item.institution,
    compteEpargne: {
      ...serializeSaverOperation(item).compteEpargne,
      epargnant: item.compteEpargne.epargnant,
    },
  };
}

function serializeAccount(account: SaverAccountItem) {
  return {
    id: account.id,
    accountNumber: account.accountNumber,
    balance: toMoney(account.balance),
    status: account.status,
    openedAt: account.openedAt,
    produit: account.produit,
  };
}

function serializeProfile(profile: SaverProfileRecord) {
  return {
    id: profile.id,
    clientCode: profile.clientCode,
    firstName: profile.firstName,
    lastName: profile.lastName,
    phone: profile.phone,
    address: profile.address,
    city: profile.city,
    status: profile.status,
    createdAt: profile.createdAt,
    lastLoginAt: profile.user?.lastLoginAt ?? null,
    institution: {
      id: profile.institution.id,
      name: profile.institution.name,
      displayName: profile.institution.commercialName ?? profile.institution.name,
      slug: profile.institution.slug,
      logoUrl: profile.institution.logoUrl,
    },
  };
}

export async function getSaverDashboard(
  institutionId: string,
  saverId: string,
  database: SaverEspaceDb = prisma as unknown as SaverEspaceDb,
) {
  const [accounts, recent] = await Promise.all([
    database.compteEpargne.findMany({
      where: { institutionId, epargnantId: saverId },
      select: accountSelect,
      orderBy: [{ accountNumber: "asc" }, { id: "asc" }],
    }),
    database.transaction.findMany({
      where: {
        institutionId,
        compteEpargne: { epargnantId: saverId },
        status: "CONFIRMED",
      },
      include: operationInclude,
      orderBy: [{ operationDate: "desc" }, { id: "desc" }],
      take: 6,
    }),
  ]);

  let totalBalance = new Prisma.Decimal(0);
  let activeAccounts = 0;
  const products = new Map<string, { id: string; name: string; code: string; accountCount: number; balance: Prisma.Decimal }>();
  for (const account of accounts) {
    const balance = new Prisma.Decimal(account.balance.toString());
    const product = products.get(account.produit.id) ?? {
      id: account.produit.id,
      name: account.produit.name,
      code: account.produit.code,
      accountCount: 0,
      balance: new Prisma.Decimal(0),
    };
    product.accountCount += 1;
    product.balance = product.balance.plus(balance);
    products.set(account.produit.id, product);
    if (account.status === "ACTIVE") {
      activeAccounts += 1;
      totalBalance = totalBalance.plus(balance);
    }
  }

  return {
    totalBalance: totalBalance.toFixed(2),
    accountsCount: accounts.length,
    activeAccounts,
    products: [...products.values()].map((product) => ({
      id: product.id,
      name: product.name,
      code: product.code,
      accountCount: product.accountCount,
      balance: product.balance.toFixed(2),
    })),
    accounts: accounts.slice(0, 5).map(serializeAccount),
    recentOperations: recent.map(serializeSaverOperation),
  };
}

export async function listSaverAccounts(
  institutionId: string,
  saverId: string,
  query: { page?: number; limit?: number } = {},
  database: SaverEspaceDb = prisma as unknown as SaverEspaceDb,
) {
  const page = parsePage(query.page, 1, "page");
  const limit = Math.min(parsePage(query.limit, 20, "limit"), 100);
  const where: Where = { institutionId, epargnantId: saverId };
  const orderBy: Array<{ accountNumber: "asc" } | { id: "asc" }> = [{ accountNumber: "asc" }, { id: "asc" }];

  const [items, total] = await Promise.all([
    database.compteEpargne.findMany({
      where,
      select: accountSelect,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    }),
    database.compteEpargne.count({ where }),
  ]);

  return {
    items: items.map(serializeAccount),
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) },
  };
}

export type SaverOperationsQuery = {
  search?: string;
  type?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
};

export async function listSaverOperations(
  institutionId: string,
  saverId: string,
  query: SaverOperationsQuery = {},
  database: SaverEspaceDb = prisma as unknown as SaverEspaceDb,
) {
  const page = parsePage(query.page, 1, "page");
  const limit = Math.min(parsePage(query.limit, 20, "limit"), 100);
  const type = query.type === "DEPOSIT" || query.type === "WITHDRAWAL" ? query.type : undefined;
  if (query.type && !type) throw new ApiError(400, "Type d'operation invalide.");
  const status = query.status === "CONFIRMED" || query.status === "REJECTED" ? query.status : undefined;
  if (query.status && !status) throw new ApiError(400, "Statut d'operation invalide.");
  const { start, endExclusive } = parsePeriod(query.dateFrom, query.dateTo);
  const term = query.search?.trim();

  const where: Where = {
    institutionId,
    compteEpargne: { epargnantId: saverId },
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(start || endExclusive ? {
      operationDate: {
        ...(start ? { gte: start } : {}),
        ...(endExclusive ? { lt: endExclusive } : {}),
      },
    } : {}),
    ...(term ? {
      OR: [
        { reference: { contains: term, mode: "insensitive" } },
        { compteEpargne: { accountNumber: { contains: term, mode: "insensitive" } } },
      ],
    } : {}),
  };

  const [items, total, grouped] = await Promise.all([
    database.transaction.findMany({
      where,
      include: operationInclude,
      orderBy: [{ operationDate: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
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
    items: items.map(serializeSaverOperation),
    summary: summarizeAgentOperations(grouped),
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) },
  };
}

export async function getSaverOperationDetail(
  institutionId: string,
  saverId: string,
  operationId: string,
  database: SaverEspaceDb = prisma as unknown as SaverEspaceDb,
) {
  const operation = await database.transaction.findFirst({
    where: {
      id: operationId,
      institutionId,
      compteEpargne: { epargnantId: saverId },
    },
    include: detailInclude,
  });
  if (!operation) throw new ApiError(404, "Operation introuvable.");
  return serializeSaverOperationDetail(operation);
}

export async function getSaverProfile(
  institutionId: string,
  saverId: string,
  database: SaverEspaceDb = prisma as unknown as SaverEspaceDb,
) {
  const profile = await database.epargnant.findFirst({
    where: { id: saverId, institutionId },
    select: profileSelect,
  });
  if (!profile) throw new ApiError(404, "Epargnant introuvable.");
  return serializeProfile(profile);
}

export type SaverProfileUpdate = {
  phone?: unknown;
  city?: unknown;
  address?: unknown;
};

export async function updateSaverProfile(
  institutionId: string,
  saverId: string,
  input: SaverProfileUpdate,
  actorUserId: string | undefined,
  database: SaverEspaceDb = prisma as unknown as SaverEspaceDb,
) {
  const data: { phone?: string; city?: string | null; address?: string | null } = {};
  if ("phone" in input) {
    if (typeof input.phone !== "string" || input.phone.trim().length < 6 || input.phone.trim().length > 32) {
      throw new ApiError(400, "Numero de telephone invalide.");
    }
    data.phone = input.phone.trim();
  }
  if ("city" in input) {
    if (input.city !== null && typeof input.city !== "string") throw new ApiError(400, "Ville invalide.");
    const city = typeof input.city === "string" ? input.city.trim() : "";
    if (city.length > 100) throw new ApiError(400, "Ville invalide.");
    data.city = city || null;
  }
  if ("address" in input) {
    if (input.address !== null && typeof input.address !== "string") throw new ApiError(400, "Adresse invalide.");
    const address = typeof input.address === "string" ? input.address.trim() : "";
    if (address.length > 255) throw new ApiError(400, "Adresse invalide.");
    data.address = address || null;
  }
  if (Object.keys(data).length === 0) {
    throw new ApiError(400, "Aucune information modifiable fournie.");
  }

  const updated = await database.epargnant.update({
    where: { id: saverId },
    data,
    select: profileSelect,
  });
  if (updated.institutionId !== institutionId) {
    throw new ApiError(404, "Epargnant introuvable.");
  }

  await database.journalAudit.create({
    data: {
      institutionId,
      userId: actorUserId,
      action: "SAVER_PROFILE_UPDATED",
      entity: "Epargnant",
      entityId: saverId,
      details: { fields: Object.keys(data) },
    },
  });

  return serializeProfile(updated);
}
