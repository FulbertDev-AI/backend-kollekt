import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../generated/prisma/client.js";
import type {
  AccountStatus,
  TransactionStatus,
  TransactionType,
} from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  getSaverDashboard,
  getSaverOperationDetail,
  getSaverProfile,
  listSaverAccounts,
  listSaverOperations,
  updateSaverProfile,
  type SaverEspaceDb,
} from "./saverEspaceService.js";

type FakeAccount = {
  id: string;
  institutionId: string;
  epargnantId: string;
  accountNumber: string;
  balance: Prisma.Decimal;
  status: AccountStatus;
  openedAt: Date;
  produit: { id: string; name: string; code: string; category: "DAILY"; frequency: "DAILY" };
};
type FakeTransaction = {
  id: string;
  institutionId: string;
  compteEpargneId: string;
  epargnantId: string;
  reference: string;
  type: TransactionType;
  status: TransactionStatus;
  amount: Prisma.Decimal;
  balanceBefore: Prisma.Decimal | null;
  balanceAfter: Prisma.Decimal | null;
  operationDate: Date;
  description: string | null;
  agentName: { firstName: string; lastName: string } | null;
  accountNumber: string;
  produitName: string;
  produitCode: string;
  saverFirstName: string;
  saverLastName: string;
  saverClientCode: string;
};

function makeWorld(accountCount = 2) {
  const accounts: FakeAccount[] = [];
  for (let index = 1; index <= accountCount; index += 1) {
    accounts.push({
      id: `account-${index}`,
      institutionId: "inst-1",
      epargnantId: "saver-a",
      accountNumber: `CPT-${String(index).padStart(8, "0")}`,
      balance: new Prisma.Decimal(index === 1 ? "100.10" : index === 2 ? "50.00" : "0"),
      status: index === 1 ? "ACTIVE" : "INACTIVE",
      openedAt: new Date("2026-12-01T10:00:00Z"),
      produit: { id: `product-${index}`, name: `Epargne ${index}`, code: `EP-${index}`, category: "DAILY", frequency: "DAILY" },
    });
  }
  accounts.push({
    id: "account-b", institutionId: "inst-1", epargnantId: "saver-b", accountNumber: "CPT-90000001",
    balance: new Prisma.Decimal("999"), status: "ACTIVE", openedAt: new Date("2026-12-01T10:00:00Z"),
    produit: { id: "product-b", name: "Epargne B", code: "EP-B", category: "DAILY", frequency: "DAILY" },
  });
  accounts.push({
    id: "account-other", institutionId: "inst-2", epargnantId: "saver-other", accountNumber: "CPT-80000001",
    balance: new Prisma.Decimal("777"), status: "ACTIVE", openedAt: new Date("2026-12-01T10:00:00Z"),
    produit: { id: "product-other", name: "Epargne Autre", code: "EP-O", category: "DAILY", frequency: "DAILY" },
  });

  const makeTransaction = (
    id: string,
    account: FakeAccount,
    saverName: [string, string],
    clientCode: string,
    type: TransactionType,
    status: TransactionStatus,
    amount: string,
    day: number,
  ): FakeTransaction => ({
    id,
    institutionId: account.institutionId,
    compteEpargneId: account.id,
    epargnantId: account.epargnantId,
    reference: `REF-${id}`,
    type,
    status,
    amount: new Prisma.Decimal(amount),
    balanceBefore: new Prisma.Decimal("0"),
    balanceAfter: new Prisma.Decimal(amount),
    operationDate: new Date(`2026-12-${String(day).padStart(2, "0")}T10:00:00Z`),
    description: null,
    agentName: { firstName: "Agent", lastName: "Terrain" },
    accountNumber: account.accountNumber,
    produitName: account.produit.name,
    produitCode: account.produit.code,
    saverFirstName: saverName[0],
    saverLastName: saverName[1],
    saverClientCode: clientCode,
  });

  const transactions: FakeTransaction[] = [
    makeTransaction("t1", accounts[0], ["Awa", "Test"], "CLI-A", "DEPOSIT", "CONFIRMED", "100.10", 18),
    makeTransaction("t2", accounts[0], ["Awa", "Test"], "CLI-A", "DEPOSIT", "CONFIRMED", "0.20", 19),
    makeTransaction("t3", accounts[0], ["Awa", "Test"], "CLI-A", "WITHDRAWAL", "CONFIRMED", "50.00", 20),
    makeTransaction("t4", accounts[0], ["Awa", "Test"], "CLI-A", "DEPOSIT", "REJECTED", "30.00", 20),
    makeTransaction("t5", accounts[accountCount], ["Koffi", "B"], "CLI-B", "DEPOSIT", "CONFIRMED", "999.00", 18),
    makeTransaction("t6", accounts[accountCount + 1], ["Autre", "IMF"], "CLI-O", "DEPOSIT", "CONFIRMED", "777.00", 18),
  ];

  const profiles = [
    {
      id: "saver-a", institutionId: "inst-1", clientCode: "CLI-A", firstName: "Awa", lastName: "Test",
      phone: "90000001", address: "Rue A", city: "Lome", status: "ACTIVE" as const,
      createdAt: new Date("2026-12-01T10:00:00Z"),
      user: { lastLoginAt: new Date("2026-12-20T08:00:00Z") },
      institution: { id: "inst-1", name: "Institution Un", slug: "institution-un", commercialName: "Coopec AD", logoUrl: null },
    },
    {
      id: "saver-b", institutionId: "inst-1", clientCode: "CLI-B", firstName: "Koffi", lastName: "B",
      phone: "90000002", address: null, city: null, status: "ACTIVE" as const,
      createdAt: new Date("2026-12-01T10:00:00Z"),
      user: { lastLoginAt: null },
      institution: { id: "inst-1", name: "Institution Un", slug: "institution-un", commercialName: "Coopec AD", logoUrl: null },
    },
  ];
  const audits: Array<{ action: string; details: Record<string, unknown> }> = [];

  const db = {
    compteEpargne: {
      findMany: async ({ where, skip, take }: { where: { institutionId: string; epargnantId: string }; skip?: number; take?: number }) => {
        const found = accounts.filter((account) => account.institutionId === where.institutionId
          && account.epargnantId === where.epargnantId)
          .sort((left, right) => left.accountNumber.localeCompare(right.accountNumber));
        return skip !== undefined || take !== undefined
          ? found.slice(skip ?? 0, (skip ?? 0) + (take ?? found.length))
          : found;
      },
      count: async ({ where }: { where: { institutionId: string; epargnantId: string } }) =>
        accounts.filter((account) => account.institutionId === where.institutionId
          && account.epargnantId === where.epargnantId).length,
    },
    transaction: {
      findMany: async ({ where, skip, take }: { where: Record<string, unknown>; skip?: number; take?: number }) => {
        const found = transactions.filter((transaction) => matchesTransaction(transaction, where))
          .sort((left, right) => right.operationDate.getTime() - left.operationDate.getTime() || right.id.localeCompare(left.id));
        const slice = skip !== undefined || take !== undefined
          ? found.slice(skip ?? 0, (skip ?? 0) + (take ?? found.length))
          : found;
        return slice.map((transaction) => ({
          id: transaction.id,
          reference: transaction.reference,
          type: transaction.type,
          amount: transaction.amount,
          balanceBefore: transaction.balanceBefore,
          balanceAfter: transaction.balanceAfter,
          status: transaction.status,
          description: transaction.description,
          operationDate: transaction.operationDate,
          agent: transaction.agentName ? { user: transaction.agentName } : null,
          compteEpargne: {
            id: transaction.compteEpargneId,
            accountNumber: transaction.accountNumber,
            produit: { name: transaction.produitName, code: transaction.produitCode },
          },
        }));
      },
      count: async ({ where }: { where: Record<string, unknown> }) =>
        transactions.filter((transaction) => matchesTransaction(transaction, where)).length,
      groupBy: async ({ where }: { where: Record<string, unknown> }) => {
        const grouped = new Map<string, { type: TransactionType; status: TransactionStatus; _count: { _all: number }; _sum: { amount: Prisma.Decimal } }>();
        for (const transaction of transactions.filter((item) => matchesTransaction(item, where))) {
          const key = `${transaction.type}|${transaction.status}`;
          const current = grouped.get(key) ?? {
            type: transaction.type,
            status: transaction.status,
            _count: { _all: 0 },
            _sum: { amount: new Prisma.Decimal(0) },
          };
          current._count._all += 1;
          current._sum.amount = current._sum.amount.plus(transaction.amount);
          grouped.set(key, current);
        }
        return [...grouped.values()];
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const transaction = transactions.find((item) => matchesTransaction(item, where));
        if (!transaction) return null;
        const institution = transaction.institutionId === "inst-1"
          ? { id: "inst-1", name: "Institution Un", slug: "institution-un", logoUrl: null, commercialName: "Coopec AD" }
          : { id: "inst-2", name: "Institution Deux", slug: "institution-deux", logoUrl: null, commercialName: null };
        return {
          id: transaction.id,
          reference: transaction.reference,
          type: transaction.type,
          amount: transaction.amount,
          balanceBefore: transaction.balanceBefore,
          balanceAfter: transaction.balanceAfter,
          status: transaction.status,
          description: transaction.description,
          operationDate: transaction.operationDate,
          agent: transaction.agentName ? { user: transaction.agentName } : null,
          institution,
          compteEpargne: {
            id: transaction.compteEpargneId,
            accountNumber: transaction.accountNumber,
            produit: { name: transaction.produitName, code: transaction.produitCode },
            epargnant: {
              firstName: transaction.saverFirstName,
              lastName: transaction.saverLastName,
              clientCode: transaction.saverClientCode,
            },
          },
        };
      },
    },
    epargnant: {
      findFirst: async ({ where }: { where: { id: string; institutionId: string } }) =>
        profiles.find((profile) => profile.id === where.id && profile.institutionId === where.institutionId) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<{ phone: string; city: string | null; address: string | null }> }) => {
        const profile = profiles.find((item) => item.id === where.id);
        if (!profile) throw new Error("Profile not found");
        Object.assign(profile, data);
        return profile;
      },
    },
    journalAudit: {
      create: async ({ data }: { data: { action: string; details: Record<string, unknown> } }) => {
        audits.push({ action: data.action, details: data.details });
        return data;
      },
    },
  };

  return { database: db as unknown as SaverEspaceDb, transactions, accounts, profiles, audits };
}

function matchesTransaction(transaction: FakeTransaction, where: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(where)) {
    if (key === "institutionId" && transaction.institutionId !== expected) return false;
    if (key === "id" && transaction.id !== expected && !(expected as { not?: string })?.not) return false;
    if (key === "type" && transaction.type !== expected) return false;
    if (key === "status" && transaction.status !== expected) return false;
    if (key === "compteEpargne" && typeof expected === "object" && expected !== null) {
      const clause = expected as { epargnantId?: string };
      if (clause.epargnantId && transaction.epargnantId !== clause.epargnantId) return false;
    }
    if (key === "operationDate" && typeof expected === "object" && expected !== null) {
      const clause = expected as { gte?: Date; lt?: Date };
      if (clause.gte && transaction.operationDate < clause.gte) return false;
      if (clause.lt && transaction.operationDate >= clause.lt) return false;
    }
    if (key === "OR" && Array.isArray(expected)) {
      const matched = expected.some((clause) => {
        const [field, filter] = Object.entries(clause as Record<string, unknown>)[0] ?? [];
        if (field === "reference") return transaction.reference.toLowerCase().includes(String((filter as { contains: string }).contains).toLowerCase());
        if (field === "compteEpargne") return transaction.accountNumber.toLowerCase().includes(String((filter as { accountNumber: { contains: string } }).accountNumber.contains).toLowerCase());
        return false;
      });
      if (!matched) return false;
    }
  }
  return true;
}

test("espace epargnant : tableau de bord en Decimal sur les seuls comptes actifs", async () => {
  const world = makeWorld();
  const dashboard = await getSaverDashboard("inst-1", "saver-a", world.database);
  assert.equal(dashboard.totalBalance, "100.10");
  assert.equal(dashboard.accountsCount, 2);
  assert.equal(dashboard.activeAccounts, 1);
  assert.equal(dashboard.products.length, 2);
  assert.equal(dashboard.products[0].balance, "100.10");
  assert.deepEqual(dashboard.recentOperations.map((operation) => operation.id), ["t3", "t2", "t1"]);
  assert.ok(dashboard.recentOperations.every((operation) => operation.status === "CONFIRMED"));
});

test("espace epargnant : historique filtre, resume confirme et rejetes distingues", async () => {
  const world = makeWorld();
  const all = await listSaverOperations("inst-1", "saver-a", {}, world.database);
  assert.equal(all.pagination.total, 4);
  assert.equal(all.summary.deposits.amount, "100.30");
  assert.equal(all.summary.withdrawals.amount, "50.00");
  assert.equal(all.summary.rejectedCount, 1);
  assert.equal(all.summary.totals.netAmount, "50.30");
  assert.equal(all.items.filter((item) => item.status === "REJECTED").length, 1);

  const deposits = await listSaverOperations("inst-1", "saver-a", { type: "DEPOSIT" }, world.database);
  assert.equal(deposits.pagination.total, 3);
  const rejected = await listSaverOperations("inst-1", "saver-a", { status: "REJECTED" }, world.database);
  assert.equal(rejected.pagination.total, 1);
  assert.equal(rejected.summary.deposits.amount, "0.00");
  const period = await listSaverOperations("inst-1", "saver-a", { dateFrom: "2026-12-19", dateTo: "2026-12-19" }, world.database);
  assert.equal(period.pagination.total, 1);
  assert.equal(period.items[0].id, "t2");
});

test("espace epargnant : isolation entre epargnants et entre institutions", async () => {
  const world = makeWorld();
  const accounts = await listSaverAccounts("inst-1", "saver-a", {}, world.database);
  assert.ok(accounts.items.every((account) => account.accountNumber !== "CPT-90000001"));
  const operations = await listSaverOperations("inst-1", "saver-a", {}, world.database);
  assert.ok(operations.items.every((operation) => operation.id !== "t5" && operation.id !== "t6"));

  await assert.rejects(
    () => getSaverOperationDetail("inst-1", "saver-a", "t5", world.database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
  await assert.rejects(
    () => getSaverOperationDetail("inst-2", "saver-a", "t1", world.database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
  const own = await getSaverOperationDetail("inst-1", "saver-a", "t1", world.database);
  assert.equal(own.compteEpargne.epargnant.clientCode, "CLI-A");
  assert.equal(own.institution.commercialName, "Coopec AD");
});

test("espace epargnant : pagination sans plafond metier (150 comptes)", async () => {
  const world = makeWorld(150);
  const lastPage = await listSaverAccounts("inst-1", "saver-a", { page: 8, limit: 20 }, world.database);
  assert.equal(lastPage.pagination.total, 150);
  assert.equal(lastPage.items.length, 10);
  const bounded = await listSaverAccounts("inst-1", "saver-a", { limit: 500 }, world.database);
  assert.equal(bounded.pagination.limit, 100);
  assert.equal(bounded.items.length, 100);
});

test("espace epargnant : profil consultable et seuls les champs autorises modifiables", async () => {
  const world = makeWorld();
  const profile = await getSaverProfile("inst-1", "saver-a", world.database);
  assert.equal(profile.institution.displayName, "Coopec AD");
  assert.equal(profile.lastLoginAt?.toISOString(), "2026-12-20T08:00:00.000Z");

  const inputWithForbiddenField: Parameters<typeof updateSaverProfile>[2] = { phone: "91000000", city: "Kara", status: "BLOCKED" } as unknown as Parameters<typeof updateSaverProfile>[2];
  const updated = await updateSaverProfile(
    "inst-1",
    "saver-a",
    inputWithForbiddenField,
    "user-1",
    world.database,
  );
  assert.equal(updated.phone, "91000000");
  assert.equal(updated.city, "Kara");
  assert.equal(updated.status, "ACTIVE");
  assert.equal(world.audits.length, 1);
  assert.deepEqual(world.audits[0].details.fields, ["phone", "city"]);

  await assert.rejects(
    () => updateSaverProfile("inst-1", "saver-a", { phone: "12" }, undefined, world.database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
  await assert.rejects(
    () => updateSaverProfile("inst-1", "saver-a", {}, undefined, world.database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
});
