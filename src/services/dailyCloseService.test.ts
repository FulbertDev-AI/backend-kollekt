import assert from "node:assert/strict";
import test from "node:test";
import {
  CLOSING_TIME_ZONE,
  getAgentDailyClose,
  getDailyClosePeriod,
  summarizeDailyCloseOperations,
  todayInClosingTimeZone,
  type DailyCloseAgentRecord,
  type DailyCloseDb,
  type DailyCloseOperation,
} from "./dailyCloseService.js";
import { ApiError } from "../middlewares/errorHandler.js";

const defaultAccount = {
  id: "account-1",
  accountNumber: "CPT-00000001",
  epargnant: {
    firstName: "Awa",
    lastName: "Test",
    clientCode: "CLI-00000001",
  },
  produit: {
    name: "Epargne quotidienne",
    code: "EQ-001",
  },
};

function makeOperation(
  input: Pick<DailyCloseOperation, "id" | "institutionId" | "agentId" | "type" | "status" | "amount" | "operationDate">
    & Partial<DailyCloseOperation>,
): DailyCloseOperation {
  return {
    compteEpargneId: "account-1",
    reference: `REF-${input.id}`,
    balanceBefore: null,
    balanceAfter: null,
    description: null,
    syncedAt: input.operationDate,
    compteEpargne: defaultAccount,
    ...input,
  };
}

function makeAgentRecord(
  id: string,
  institutionId: string,
  institutionName: string,
): DailyCloseAgentRecord {
  return {
    id,
    matricule: `MAT-${id}`,
    user: { firstName: "Agent", lastName: id },
    institution: {
      id: institutionId,
      name: institutionName,
      slug: institutionId,
      logoUrl: null,
    },
  };
}

function createFakeDb(world: {
  agents: Array<{ institutionId: string; userId: string; record: DailyCloseAgentRecord }>;
  transactions: DailyCloseOperation[];
}) {
  const agentLookups: Array<Parameters<DailyCloseDb["agent"]["findFirst"]>[0]> = [];
  const transactionQueries: Array<Parameters<DailyCloseDb["transaction"]["findMany"]>[0]> = [];

  const db: DailyCloseDb = {
    agent: {
      async findFirst(args) {
        agentLookups.push(args);
        const match = world.agents.find((agent) =>
          agent.institutionId === args.where.institutionId
          && agent.userId === args.where.userId,
        );
        return match?.record ?? null;
      },
    },
    transaction: {
      async findMany(args) {
        transactionQueries.push(args);
        const { institutionId, agentId, operationDate } = args.where;
        return world.transactions
          .filter((transaction) =>
            transaction.institutionId === institutionId
            && transaction.agentId === agentId
            && transaction.operationDate.getTime() >= operationDate.gte.getTime()
            && transaction.operationDate.getTime() < operationDate.lt.getTime(),
          )
          .sort((left, right) =>
            right.operationDate.getTime() - left.operationDate.getTime()
            || right.reference.localeCompare(left.reference),
          );
      },
    },
  };

  return { db, agentLookups, transactionQueries };
}

test("calcule une periode semi-ouverte de minuit a minuit dans Africa/Lome", () => {
  const period = getDailyClosePeriod("2026-12-19");
  assert.equal(CLOSING_TIME_ZONE, "Africa/Lome");
  assert.equal(period.start.toISOString(), "2026-12-19T00:00:00.000Z");
  assert.equal(period.end.toISOString(), "2026-12-20T00:00:00.000Z");
});

test("calcule correctement la date du jour dans Africa/Lome", () => {
  assert.equal(todayInClosingTimeZone(new Date("2026-12-19T23:59:59.999Z")), "2026-12-19");
  assert.equal(todayInClosingTimeZone(new Date("2026-12-20T00:00:00.000Z")), "2026-12-20");
});

test("rejette les dates invalides", () => {
  for (const value of ["", "2026-02-30", "2026-2-3", "2026-13-01", "2026-12-19T00:00:00Z"]) {
    assert.throws(
      () => getDailyClosePeriod(value),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      value,
    );
  }
});

test("additionne les montants en Decimal et ignore les operations non confirmees", () => {
  const summary = summarizeDailyCloseOperations([
    { type: "DEPOSIT", status: "CONFIRMED", amount: "0.10" },
    { type: "DEPOSIT", status: "CONFIRMED", amount: "0.20" },
    { type: "WITHDRAWAL", status: "CONFIRMED", amount: "0.05" },
    { type: "DEPOSIT", status: "REJECTED", amount: "9999.99" },
    { type: "WITHDRAWAL", status: "REJECTED", amount: "9999.99" },
  ]);

  assert.deepEqual(summary, {
    deposits: { count: 2, amount: "0.30" },
    withdrawals: { count: 1, amount: "0.05" },
    totals: { operationsCount: 3, netAmount: "0.25" },
  });
});

test("calcule les totaux et la liste depuis le meme ensemble, avec isolation agent et institution", async () => {
  const agentA = makeAgentRecord("agent-a", "inst-1", "Institution Un");
  const agentB = makeAgentRecord("agent-b", "inst-1", "Institution Un");
  const agentC = makeAgentRecord("agent-c", "inst-2", "Institution Deux");
  const accountA = defaultAccount;
  const accountB = { ...defaultAccount, id: "account-2", accountNumber: "CPT-00000002" };
  const accountC = { ...defaultAccount, id: "account-3", accountNumber: "CPT-00000003" };

  const world = {
    agents: [
      { institutionId: "inst-1", userId: "user-a", record: agentA },
      { institutionId: "inst-1", userId: "user-b", record: agentB },
      { institutionId: "inst-2", userId: "user-a", record: agentC },
    ],
    transactions: [
      makeOperation({
        id: "a-dep-start",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "0.10",
        operationDate: new Date("2026-12-19T00:00:00.000Z"),
        compteEpargne: accountA,
      }),
      makeOperation({
        id: "a-dep-end",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "0.20",
        operationDate: new Date("2026-12-19T23:59:59.999Z"),
        compteEpargne: accountA,
      }),
      makeOperation({
        id: "a-withdrawal",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "0.05",
        operationDate: new Date("2026-12-19T12:00:00.000Z"),
        compteEpargne: accountA,
      }),
      makeOperation({
        id: "a-rejected",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "REJECTED",
        amount: "999.00",
        operationDate: new Date("2026-12-19T13:00:00.000Z"),
        compteEpargne: accountA,
      }),
      makeOperation({
        id: "a-previous-day",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "50.00",
        operationDate: new Date("2026-12-18T23:59:59.999Z"),
        compteEpargne: accountA,
      }),
      makeOperation({
        id: "a-next-day",
        institutionId: "inst-1",
        agentId: "agent-a",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "70.00",
        operationDate: new Date("2026-12-20T00:00:00.000Z"),
        compteEpargne: accountA,
      }),
      makeOperation({
        id: "b-deposit",
        institutionId: "inst-1",
        agentId: "agent-b",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "500.00",
        operationDate: new Date("2026-12-19T10:00:00.000Z"),
        compteEpargne: accountB,
      }),
      makeOperation({
        id: "c-withdrawal",
        institutionId: "inst-2",
        agentId: "agent-c",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "20.00",
        operationDate: new Date("2026-12-19T11:00:00.000Z"),
        compteEpargne: accountC,
      }),
    ],
  };

  const fake = createFakeDb(world);
  const result = await getAgentDailyClose(
    "inst-1",
    "user-a",
    "2026-12-19",
    fake.db,
    new Date("2026-12-19T15:00:00.000Z"),
  );

  assert.deepEqual(result.period, {
    start: new Date("2026-12-19T00:00:00.000Z"),
    end: new Date("2026-12-20T00:00:00.000Z"),
  });
  assert.equal(result.deposits.count, 2);
  assert.equal(result.deposits.amount, "0.30");
  assert.equal(result.withdrawals.count, 1);
  assert.equal(result.withdrawals.amount, "0.05");
  assert.equal(result.totals.operationsCount, 3);
  assert.equal(result.totals.netAmount, "0.25");
  assert.equal(result.operations.length, 4);
  assert.deepEqual(
    new Set(result.operations.map((operation) => operation.id)),
    new Set(["a-dep-start", "a-dep-end", "a-withdrawal", "a-rejected"]),
  );
  assert.equal(result.agent.id, "agent-a");
  assert.equal(result.institution.id, "inst-1");
  assert.equal(result.isCurrentDay, true);

  assert.equal(fake.agentLookups.length, 1);
  assert.deepEqual(fake.agentLookups[0].where, {
    institutionId: "inst-1",
    userId: "user-a",
  });
  assert.equal(fake.transactionQueries.length, 1);
  assert.deepEqual(fake.transactionQueries[0].where, {
    institutionId: "inst-1",
    agentId: "agent-a",
    operationDate: {
      gte: new Date("2026-12-19T00:00:00.000Z"),
      lt: new Date("2026-12-20T00:00:00.000Z"),
    },
  });

  const otherAgent = await getAgentDailyClose(
    "inst-1",
    "user-b",
    "2026-12-19",
    fake.db,
    new Date("2026-12-19T15:00:00.000Z"),
  );
  assert.deepEqual(otherAgent.operations.map((operation) => operation.id), ["b-deposit"]);
  assert.equal(otherAgent.totals.netAmount, "500.00");

  const otherInstitution = await getAgentDailyClose(
    "inst-2",
    "user-a",
    "2026-12-19",
    fake.db,
    new Date("2026-12-19T15:00:00.000Z"),
  );
  assert.deepEqual(otherInstitution.operations.map((operation) => operation.id), ["c-withdrawal"]);
  assert.equal(otherInstitution.agent.id, "agent-c");
  assert.equal(otherInstitution.totals.netAmount, "-20.00");
});

test("refuse un agent absent de l'institution demandee", async () => {
  const agentA = makeAgentRecord("agent-a", "inst-1", "Institution Un");
  const fake = createFakeDb({
    agents: [{ institutionId: "inst-1", userId: "user-a", record: agentA }],
    transactions: [],
  });

  await assert.rejects(
    getAgentDailyClose("inst-2", "user-a", "2026-12-19", fake.db),
    (error: unknown) => error instanceof ApiError && error.statusCode === 403,
  );
  assert.equal(fake.transactionQueries.length, 0);
});
