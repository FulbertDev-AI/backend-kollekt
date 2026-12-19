import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../generated/prisma/client.js";
import type { TransactionStatus, TransactionType } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  listAgentOperations,
  summarizeAgentOperations,
  type AgentOperationsDb,
  type AgentOperationItem,
} from "./agentOperationsService.js";

const defaultAccount = {
  id: "account-1",
  accountNumber: "CPT-00000001",
  epargnant: { firstName: "Awa", lastName: "Test", clientCode: "CLI-00000001" },
  produit: { name: "Epargne quotidienne", code: "EQ-001" },
};

function makeOperation(
  input: Pick<AgentOperationItem, "id" | "institutionId" | "agentId" | "type" | "status" | "amount" | "operationDate">
    & Partial<AgentOperationItem>,
): AgentOperationItem {
  return {
    compteEpargneId: "account-1",
    reference: `REF-${input.id}`,
    idempotencyKey: `KEY-${input.id}`,
    balanceBefore: null,
    balanceAfter: null,
    description: null,
    syncedAt: input.operationDate,
    compteEpargne: defaultAccount,
    ...input,
  };
}

type FakeWorld = {
  agents: Array<{ institutionId: string; userId: string; id: string }>;
  transactions: AgentOperationItem[];
};

function matchesText(value: string, expected: unknown): boolean {
  const filter = expected as { contains?: string; mode?: string } | undefined;
  if (!filter || typeof filter.contains !== "string") return true;
  const haystack = filter.mode === "insensitive" ? value.toLowerCase() : value;
  const needle = filter.mode === "insensitive" ? filter.contains.toLowerCase() : filter.contains;
  return haystack.includes(needle);
}

function matchesWhere(operation: AgentOperationItem, rawWhere: Record<string, unknown>): boolean {
  if (operation.institutionId !== rawWhere.institutionId) return false;
  if (operation.agentId !== rawWhere.agentId) return false;
  if (typeof rawWhere.type === "string" && operation.type !== rawWhere.type) return false;
  if (typeof rawWhere.status === "string" && operation.status !== rawWhere.status) return false;

  const operationDate = rawWhere.operationDate as { gte?: Date; lt?: Date } | undefined;
  if (operationDate?.gte && operation.operationDate.getTime() < operationDate.gte.getTime()) return false;
  if (operationDate?.lt && operation.operationDate.getTime() >= operationDate.lt.getTime()) return false;

  const or = rawWhere.OR as Array<Record<string, unknown>> | undefined;
  if (or) {
    const textMatch = or.some((clause) => {
      if (typeof clause.reference === "object") {
        return matchesText(operation.reference, clause.reference);
      }
      const accountClause = clause.compteEpargne as
        | { accountNumber?: unknown }
        | undefined;
      if (accountClause?.accountNumber) {
        return matchesText(operation.compteEpargne.accountNumber, accountClause.accountNumber);
      }
      return false;
    });
    if (!textMatch) return false;
  }

  return true;
}

function createFakeDb(world: FakeWorld) {
  const calls: Array<{ method: string; args: unknown }> = [];

  const db: AgentOperationsDb = {
    agent: {
      async findFirst(args) {
        calls.push({ method: "agent.findFirst", args });
        const match = world.agents.find((agent) =>
          agent.institutionId === args.where.institutionId
          && agent.userId === args.where.userId,
        );
        return match ? { id: match.id } : null;
      },
    },
    transaction: {
      async findMany(args) {
        calls.push({ method: "transaction.findMany", args });
        return world.transactions
          .filter((transaction) => matchesWhere(transaction, args.where))
          .sort((left, right) =>
            right.operationDate.getTime() - left.operationDate.getTime()
            || right.id.localeCompare(left.id),
          )
          .slice(args.skip, args.skip + args.take);
      },
      async count(args) {
        calls.push({ method: "transaction.count", args });
        return world.transactions.filter((transaction) => matchesWhere(transaction, args.where)).length;
      },
      async groupBy(args) {
        calls.push({ method: "transaction.groupBy", args });
        const groups = new Map<string, {
          type: TransactionType;
          status: TransactionStatus;
          _count: { _all: number };
          _sum: { amount: Prisma.Decimal };
        }>();

        for (const transaction of world.transactions) {
          if (!matchesWhere(transaction, args.where)) continue;
          const key = `${transaction.type}:${transaction.status}`;
          const existing = groups.get(key) ?? {
            type: transaction.type,
            status: transaction.status,
            _count: { _all: 0 },
            _sum: { amount: new Prisma.Decimal(0) },
          };
          existing._count._all += 1;
          existing._sum.amount = existing._sum.amount.plus(
            new Prisma.Decimal(transaction.amount.toString()),
          );
          groups.set(key, existing);
        }

        return [...groups.values()].map((group) => ({
          type: group.type,
          status: group.status,
          _count: group._count,
          _sum: { amount: group._sum.amount },
        }));
      },
    },
    async $transaction(operations) {
      calls.push({ method: "$transaction", args: operations.length });
      return Promise.all(operations) as Promise<[
        AgentOperationItem[],
        number,
        Array<{
          type: TransactionType;
          status: TransactionStatus;
          _count: { _all: number };
          _sum: { amount: Prisma.Decimal | string | null };
        }>,
      ]>;
    },
  };

  return { db, calls };
}

test("filtre sur une periode semi-ouverte Africa/Lome", async () => {
  const world: FakeWorld = {
    agents: [{ institutionId: "inst-1", userId: "user-a", id: "agent-a" }],
    transactions: [
      makeOperation({
        id: "previous-day",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "50.00",
        operationDate: new Date("2026-12-18T23:59:59.999Z"),
      }),
      makeOperation({
        id: "start",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "10.00",
        operationDate: new Date("2026-12-19T00:00:00.000Z"),
      }),
      makeOperation({
        id: "end",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "5.00",
        operationDate: new Date("2026-12-19T23:59:59.999Z"),
      }),
      makeOperation({
        id: "next-day",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "70.00",
        operationDate: new Date("2026-12-20T00:00:00.000Z"),
      }),
    ],
  };
  const fake = createFakeDb(world);
  const result = await listAgentOperations(
    "inst-1",
    "user-a",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19" },
    fake.db,
  );

  assert.deepEqual(result.items.map((item) => item.id), ["end", "start"]);
  assert.equal(result.pagination.total, 2);
  const findManyCall = fake.calls.find((call) => call.method === "transaction.findMany");
  const where = (findManyCall?.args as { where: { operationDate: { gte: Date; lt: Date } } }).where;
  assert.equal(where.operationDate.gte.toISOString(), "2026-12-19T00:00:00.000Z");
  assert.equal(where.operationDate.lt.toISOString(), "2026-12-20T00:00:00.000Z");
});

test("recherche par reference ou compte et filtre par type et statut", async () => {
  const world: FakeWorld = {
    agents: [{ institutionId: "inst-1", userId: "user-a", id: "agent-a" }],
    transactions: [
      makeOperation({
        id: "dep-1",
        institutionId: "inst-1",
        agentId: "agent-a",
        reference: "DEP-0000000001",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "10.00",
        operationDate: new Date("2026-12-19T08:00:00.000Z"),
      }),
      makeOperation({
        id: "dep-2",
        institutionId: "inst-1",
        agentId: "agent-a",
        reference: "DEP-0000000002",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "20.00",
        operationDate: new Date("2026-12-19T09:00:00.000Z"),
        compteEpargne: { ...defaultAccount, accountNumber: "CPT-SPECIAL-77" },
      }),
      makeOperation({
        id: "ret-1",
        institutionId: "inst-1",
        agentId: "agent-a",
        reference: "RET-0000000001",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "5.00",
        operationDate: new Date("2026-12-19T10:00:00.000Z"),
      }),
      makeOperation({
        id: "dep-rejected",
        institutionId: "inst-1",
        agentId: "agent-a",
        reference: "DEP-0000000003",
        type: "DEPOSIT",
        status: "REJECTED",
        amount: "99.00",
        operationDate: new Date("2026-12-19T11:00:00.000Z"),
      }),
    ],
  };
  const fake = createFakeDb(world);

  const byReference = await listAgentOperations(
    "inst-1",
    "user-a",
    { search: "dep-0000000002", type: "DEPOSIT", status: "CONFIRMED" },
    fake.db,
  );
  assert.deepEqual(byReference.items.map((item) => item.id), ["dep-2"]);

  const byAccount = await listAgentOperations(
    "inst-1",
    "user-a",
    { search: "special-77" },
    fake.db,
  );
  assert.deepEqual(byAccount.items.map((item) => item.id), ["dep-2"]);

  const withdrawals = await listAgentOperations(
    "inst-1",
    "user-a",
    { type: "WITHDRAWAL" },
    fake.db,
  );
  assert.deepEqual(withdrawals.items.map((item) => item.id), ["ret-1"]);
  assert.deepEqual(withdrawals.summary.withdrawals, { count: 1, amount: "5.00" });
  assert.deepEqual(withdrawals.summary.deposits, { count: 0, amount: "0.00" });

  const rejected = await listAgentOperations(
    "inst-1",
    "user-a",
    { status: "REJECTED" },
    fake.db,
  );
  assert.deepEqual(rejected.items.map((item) => item.id), ["dep-rejected"]);
  assert.equal(rejected.summary.rejectedCount, 1);
  assert.equal(rejected.summary.totals.confirmedCount, 0);
  assert.equal(rejected.summary.totals.netAmount, "0.00");
});

test("pagine globalement les depots et retraits et calcule le resume sur tous les resultats filtres", async () => {
  const transactions: AgentOperationItem[] = [];
  for (let index = 1; index <= 25; index += 1) {
    transactions.push(makeOperation({
      id: `dep-${String(index).padStart(2, "0")}`,
      institutionId: "inst-1",
      agentId: "agent-a",
      reference: `DEP-${String(index).padStart(10, "0")}`,
      type: "DEPOSIT",
      status: "CONFIRMED",
      amount: index === 1 ? "0.10" : index === 2 ? "0.20" : "100.00",
      operationDate: new Date(Date.UTC(2026, 11, 19, 0, index)),
    }));
  }
  for (let index = 1; index <= 5; index += 1) {
    transactions.push(makeOperation({
      id: `ret-${String(index).padStart(2, "0")}`,
      institutionId: "inst-1",
      agentId: "agent-a",
      reference: `RET-${String(index).padStart(10, "0")}`,
      type: "WITHDRAWAL",
      status: "CONFIRMED",
      amount: "40.00",
      operationDate: new Date(Date.UTC(2026, 11, 19, 1, index)),
    }));
  }
  transactions.push(makeOperation({
    id: "dep-rejected",
    institutionId: "inst-1",
    agentId: "agent-a",
    type: "DEPOSIT",
    status: "REJECTED",
    amount: "9999.99",
    operationDate: new Date("2026-12-19T14:00:00.000Z"),
  }));

  const fake = createFakeDb({
    agents: [{ institutionId: "inst-1", userId: "user-a", id: "agent-a" }],
    transactions,
  });

  const page1 = await listAgentOperations(
    "inst-1",
    "user-a",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19", page: 1, limit: 10 },
    fake.db,
  );
  assert.equal(page1.items.length, 10);
  assert.equal(page1.pagination.total, 31);
  assert.equal(page1.pagination.totalPages, 4);
  assert.equal(page1.items[0].id, "dep-rejected");
  assert.equal(page1.items[1].id, "ret-05");
  assert.equal(page1.items[2].id, "ret-04");

  const page2 = await listAgentOperations(
    "inst-1",
    "user-a",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19", page: 2, limit: 10 },
    fake.db,
  );
  assert.equal(page2.items.length, 10);
  assert.equal(new Set([...page1.items, ...page2.items].map((item) => item.id)).size, 20);

  const page4 = await listAgentOperations(
    "inst-1",
    "user-a",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19", page: 4, limit: 10 },
    fake.db,
  );
  assert.deepEqual(page4.items.map((item) => item.id), ["dep-01"]);

  assert.equal(page1.summary.deposits.count, 25);
  assert.equal(page1.summary.deposits.amount, "2300.30");
  assert.equal(page1.summary.withdrawals.count, 5);
  assert.equal(page1.summary.withdrawals.amount, "200.00");
  assert.equal(page1.summary.rejectedCount, 1);
  assert.equal(page1.summary.totals.confirmedCount, 30);
  assert.equal(page1.summary.totals.netAmount, "2100.30");

  const summaryCall = fake.calls.find((call) => call.method === "transaction.groupBy");
  assert.ok(summaryCall);
});

test("additionne les montants en Decimal sans arrondi flottant", () => {
  const summary = summarizeAgentOperations([
    {
      type: "DEPOSIT",
      status: "CONFIRMED",
      _count: { _all: 2 },
      _sum: { amount: new Prisma.Decimal("0.10").plus("0.20") },
    },
    {
      type: "WITHDRAWAL",
      status: "CONFIRMED",
      _count: { _all: 1 },
      _sum: { amount: "0.05" },
    },
    {
      type: "DEPOSIT",
      status: "REJECTED",
      _count: { _all: 1 },
      _sum: { amount: "999.99" },
    },
  ]);

  assert.deepEqual(summary, {
    deposits: { count: 2, amount: "0.30" },
    withdrawals: { count: 1, amount: "0.05" },
    rejectedCount: 1,
    totals: { confirmedCount: 3, netAmount: "0.25" },
  });
});

test("isole les operations par agent et par institution", async () => {
  const world: FakeWorld = {
    agents: [
      { institutionId: "inst-1", userId: "user-a", id: "agent-a" },
      { institutionId: "inst-1", userId: "user-b", id: "agent-b" },
      { institutionId: "inst-2", userId: "user-a", id: "agent-c" },
    ],
    transactions: [
      makeOperation({
        id: "a-deposit",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "10.00",
        operationDate: new Date("2026-12-19T08:00:00.000Z"),
      }),
      makeOperation({
        id: "b-deposit",
        institutionId: "inst-1",
        agentId: "agent-b",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "500.00",
        operationDate: new Date("2026-12-19T09:00:00.000Z"),
      }),
      makeOperation({
        id: "c-withdrawal",
        institutionId: "inst-2",
        agentId: "agent-c",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "20.00",
        operationDate: new Date("2026-12-19T10:00:00.000Z"),
      }),
    ],
  };
  const fake = createFakeDb(world);

  const agentA = await listAgentOperations("inst-1", "user-a", {}, fake.db);
  assert.deepEqual(agentA.items.map((item) => item.id), ["a-deposit"]);
  assert.equal(agentA.summary.totals.netAmount, "10.00");

  const agentB = await listAgentOperations("inst-1", "user-b", {}, fake.db);
  assert.deepEqual(agentB.items.map((item) => item.id), ["b-deposit"]);
  assert.equal(agentB.summary.totals.netAmount, "500.00");

  const sameUserOtherInstitution = await listAgentOperations("inst-2", "user-a", {}, fake.db);
  assert.deepEqual(sameUserOtherInstitution.items.map((item) => item.id), ["c-withdrawal"]);
  assert.equal(sameUserOtherInstitution.summary.totals.netAmount, "-20.00");

  await assert.rejects(
    listAgentOperations("inst-2", "user-b", {}, fake.db),
    (error: unknown) => error instanceof ApiError && error.statusCode === 403,
  );
});

test("rejette les filtres et parametres invalides", async () => {
  const fake = createFakeDb({
    agents: [{ institutionId: "inst-1", userId: "user-a", id: "agent-a" }],
    transactions: [],
  });

  const invalidQueries = [
    { dateFrom: "2026-02-30" },
    { dateTo: "19-12-2026" },
    { dateFrom: "2026-12-20", dateTo: "2026-12-19" },
    { type: "TRANSFER" },
    { status: "PENDING" },
    { page: 0 },
    { page: Number.NaN },
    { limit: -1 },
    { limit: 1.5 },
  ];

  for (const query of invalidQueries) {
    await assert.rejects(
      listAgentOperations("inst-1", "user-a", query, fake.db),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      JSON.stringify(query),
    );
  }
});
