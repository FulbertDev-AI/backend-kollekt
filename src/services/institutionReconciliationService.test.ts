import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../generated/prisma/client.js";
import type { AccountStatus, TransactionStatus, TransactionType } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  getInstitutionReconciliation,
  type ReconciliationAccountRecord,
  type ReconciliationDb,
} from "./institutionReconciliationService.js";

type FakeAccount = ReconciliationAccountRecord;
type FakeTransaction = {
  id: string;
  institutionId: string;
  compteEpargneId: string;
  agentId: string | null;
  type: TransactionType;
  status: TransactionStatus;
  amount: Prisma.Decimal;
};

function matches(row: unknown, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR" && Array.isArray(expected)) {
      return expected.some((clause) => matches(row, clause as Record<string, unknown>));
    }
    const parts = key.split(".");
    const actual = parts.reduce<unknown>((value, part) => {
      if (!value || typeof value !== "object") return undefined;
      return (value as Record<string, unknown>)[part];
    }, row);
    if (expected && typeof expected === "object") {
      const clause = expected as Record<string, unknown>;
      if (Array.isArray(clause.in)) return (clause.in as unknown[]).includes(actual);
      if (clause.contains !== undefined && typeof actual === "string") {
        const term = String(clause.contains).toLowerCase();
        return actual.toLowerCase().includes(term);
      }
      if (actual && typeof actual === "object") return matches(actual, clause);
    }
    return actual === expected;
  });
}

function makeDb(accounts: FakeAccount[], transactions: FakeTransaction[]): ReconciliationDb {
  return {
    compteEpargne: {
      findMany: async ({ where, skip, take }) => {
        const found = accounts.filter((account) => matches(account, where))
          .sort((left, right) => left.accountNumber.localeCompare(right.accountNumber) || left.id.localeCompare(right.id));
        return skip !== undefined || take !== undefined
          ? found.slice(skip ?? 0, (skip ?? 0) + (take ?? found.length))
          : found;
      },
      count: async ({ where }) => accounts.filter((account) => matches(account, where)).length,
    },
    transaction: {
      groupBy: async ({ where }) => {
        const grouped = new Map<string, {
          compteEpargneId: string;
          type: TransactionType;
          status: TransactionStatus;
          _count: { _all: number };
          _sum: { amount: Prisma.Decimal | null };
        }>();
        for (const row of transactions.filter((item) => matches(item, where))) {
          const key = `${row.compteEpargneId}|${row.type}|${row.status}`;
          const current = grouped.get(key) ?? {
            compteEpargneId: row.compteEpargneId,
            type: row.type,
            status: row.status,
            _count: { _all: 0 },
            _sum: { amount: new Prisma.Decimal(0) },
          };
          current._count._all += 1;
          current._sum.amount = (current._sum.amount ?? new Prisma.Decimal(0)).plus(row.amount);
          grouped.set(key, current);
        }
        return [...grouped.values()];
      },
      findMany: async ({ where }) => transactions
        .filter((item) => matches(item, where))
        .map((item) => ({ id: item.id, compteEpargneId: item.compteEpargneId })),
    },
  };
}

function makeWorld() {
  const accounts: FakeAccount[] = [];
  const transactions: FakeTransaction[] = [];
  for (let index = 1; index <= 150; index += 1) {
    const number = `CPT-${String(index).padStart(8, "0")}`;
    const balance = index === 1 ? "900" : index === 2 ? "1000" : "1000";
    accounts.push({
      id: `account-${index}`,
      accountNumber: number,
      status: "ACTIVE" as AccountStatus,
      balance,
      institutionId: "inst-1",
      epargnant: { firstName: `Saver${index}`, lastName: "Test", clientCode: `CLI-${index}` },
      produit: { name: "Epargne", code: "EP-001" },
    });
    transactions.push({
      id: `tx-${index}`,
      institutionId: "inst-1",
      compteEpargneId: `account-${index}`,
      agentId: index === 2 ? null : "agent-1",
      type: "DEPOSIT" as TransactionType,
      status: "CONFIRMED" as TransactionStatus,
      amount: new Prisma.Decimal("1000"),
    });
  }
  transactions.push({
    id: "tx-rejected",
    institutionId: "inst-1",
    compteEpargneId: "account-3",
    agentId: "agent-1",
    type: "WITHDRAWAL" as TransactionType,
    status: "REJECTED" as TransactionStatus,
    amount: new Prisma.Decimal("100"),
  });
  accounts.push({
    id: "account-other",
    accountNumber: "CPT-99999999",
    status: "ACTIVE",
    balance: "5000",
    institutionId: "inst-2",
    epargnant: { firstName: "Autre", lastName: "Institution", clientCode: "CLI-OTHER" },
    produit: { name: "Epargne", code: "EP-002" },
  });
  transactions.push({
    id: "tx-other",
    institutionId: "inst-2",
    compteEpargneId: "account-other",
    agentId: "agent-other",
    type: "DEPOSIT",
    status: "CONFIRMED",
    amount: new Prisma.Decimal("5000"),
  });
  return { accounts, transactions };
}

test("rapprochement : ecart de solde, transaction sans agent et rejet sont des signaux neutres", async () => {
  const world = makeWorld();
  const result = await getInstitutionReconciliation("inst-1", {}, makeDb(world.accounts, world.transactions));
  assert.equal(result.pagination.total, 150);
  assert.equal(result.items.length, 20);
  assert.equal(result.summary.accountsToReview, 3);
  assert.equal(result.summary.balanceDifferences, 1);
  assert.equal(result.summary.unattributedOperations, 1);
  assert.equal(result.summary.rejectedOperations, 1);

  const first = result.items[0];
  assert.equal(first.accountNumber, "CPT-00000001");
  assert.equal(first.officialBalance, "900.00");
  assert.equal(first.computedBalance, "1000.00");
  assert.equal(first.difference, "100.00");
  assert.deepEqual(first.signals, ["ECART"]);

  const bySignal = await getInstitutionReconciliation(
    "inst-1",
    { signal: "SANS_AGENT" },
    makeDb(world.accounts, world.transactions),
  );
  assert.equal(bySignal.pagination.total, 1);
  assert.equal(bySignal.items[0].accountNumber, "CPT-00000002");
  const rejected = await getInstitutionReconciliation(
    "inst-1",
    { signal: "REJETEE" },
    makeDb(world.accounts, world.transactions),
  );
  assert.equal(rejected.pagination.total, 1);
  assert.equal(rejected.items[0].accountNumber, "CPT-00000003");
});

test("rapprochement : pagination au-dela de 100, recherche et isolation", async () => {
  const world = makeWorld();
  const database = makeDb(world.accounts, world.transactions);
  const lastPage = await getInstitutionReconciliation("inst-1", { page: 8, limit: 20 }, database);
  assert.equal(lastPage.items.length, 10);
  assert.equal(lastPage.items[0].accountNumber, "CPT-00000141");

  const bounded = await getInstitutionReconciliation("inst-1", { limit: 500 }, database);
  assert.equal(bounded.pagination.limit, 100);

  const searched = await getInstitutionReconciliation("inst-1", { search: "CPT-00000149" }, database);
  assert.equal(searched.pagination.total, 1);
  assert.equal(searched.items[0].accountNumber, "CPT-00000149");
  assert.equal(searched.items[0].difference, "0.00");

  const other = await getInstitutionReconciliation("inst-2", {}, database);
  assert.equal(other.pagination.total, 1);
  assert.equal(other.summary.accountsToReview, 0);
  assert.equal(other.items[0].computedBalance, "5000.00");
});

test("rapprochement : refus des parametres invalides", async () => {
  const world = makeWorld();
  const database = makeDb(world.accounts, world.transactions);
  await assert.rejects(
    () => getInstitutionReconciliation("inst-1", { signal: "FRAUDE" }, database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
  await assert.rejects(
    () => getInstitutionReconciliation("inst-1", { status: "UNKNOWN" }, database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
  await assert.rejects(
    () => getInstitutionReconciliation("inst-1", { page: 0 }, database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
});
