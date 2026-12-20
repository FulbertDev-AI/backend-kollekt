import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../generated/prisma/client.js";
import type { AgentStatus, TransactionStatus, TransactionType } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { getDailyClosePeriod } from "./dailyCloseService.js";
import {
  getInstitutionAgentPerformance,
  type AgentPerformanceActivityRow,
  type AgentPerformanceDb,
  type AgentPerformanceGroupRow,
} from "./agentPerformanceService.js";

type FakeAgent = {
  id: string;
  institutionId: string;
  matricule: string;
  status: AgentStatus;
  agenceId: string | null;
  user: { firstName: string; lastName: string };
};
type FakeAgency = { id: string; institutionId: string; name: string; code: string };
type FakeTransaction = {
  id: string;
  institutionId: string;
  agentId: string;
  type: TransactionType;
  status: TransactionStatus;
  amount: Prisma.Decimal;
  operationDate: Date;
};

type World = {
  agencies: FakeAgency[];
  agents: FakeAgent[];
  transactions: FakeTransaction[];
};

function valueAt(row: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (!value || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[key];
  }, row);
}

function matchesClause(row: unknown, key: string, expected: unknown): boolean {
  if (key === "OR" && Array.isArray(expected)) {
    return expected.some((clause) => Object.entries(clause as Record<string, unknown>)
      .every(([nestedKey, nestedValue]) => matchesClause(row, nestedKey, nestedValue)));
  }
  const actual = valueAt(row, key);
  if (expected && typeof expected === "object") {
    const clause = expected as Record<string, unknown>;
    if (Array.isArray(clause.in)) {
      return (clause.in as unknown[]).includes(actual);
    }
    if (clause.contains !== undefined) {
      if (typeof actual !== "string" || typeof clause.contains !== "string") return false;
      const needle = clause.mode === "insensitive"
        ? clause.contains.toLowerCase()
        : clause.contains;
      const haystack = clause.mode === "insensitive" ? actual.toLowerCase() : actual;
      return haystack.includes(needle);
    }
    if (clause.gte instanceof Date || clause.lt instanceof Date) {
      if (!(actual instanceof Date)) return false;
      if (clause.gte instanceof Date && actual.getTime() < clause.gte.getTime()) return false;
      if (clause.lt instanceof Date && actual.getTime() >= clause.lt.getTime()) return false;
      return true;
    }
  }
  return actual === expected;
}

function matches(row: unknown, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, value]) => matchesClause(row, key, value));
}

function makeDb(world: World): AgentPerformanceDb {
  const agencyById = new Map(world.agencies.map((agency) => [agency.id, agency]));
  const sortAgents = (agents: FakeAgent[]) => [...agents].sort((left, right) => (
    left.matricule.localeCompare(right.matricule) || left.id.localeCompare(right.id)
  ));
  const projectAgent = (agent: FakeAgent, select: Record<string, unknown>) => {
    const agency = agent.agenceId ? agencyById.get(agent.agenceId) ?? null : null;
    if (Object.keys(select).length === 1 && select.id) return { id: agent.id };
    return {
      id: agent.id,
      matricule: agent.matricule,
      status: agent.status,
      user: agent.user,
      agence: agency ? { id: agency.id, name: agency.name, code: agency.code } : null,
    };
  };

  return {
    agent: {
      count: async ({ where }) => world.agents.filter((agent) => matches(agent, where)).length,
      findFirst: async ({ where }) => {
        const found = world.agents.find((agent) => matches(agent, where));
        return found ? { id: found.id } : null;
      },
      findMany: async ({ where, select, skip, take }) => {
        const found = sortAgents(world.agents.filter((agent) => matches(agent, where)));
        const slice = skip !== undefined || take !== undefined
          ? found.slice(skip ?? 0, (skip ?? 0) + (take ?? found.length))
          : found;
        return slice.map((agent) => projectAgent(agent, select));
      },
    },
    agence: {
      findFirst: async ({ where }) => {
        const found = world.agencies.find((agency) => matches(agency, where));
        return found ? { id: found.id } : null;
      },
    },
    transaction: {
      groupBy: async ({ where }) => {
        const grouped = new Map<string, AgentPerformanceGroupRow>();
        for (const row of world.transactions.filter((item) => matches(item, where))) {
          const key = `${row.agentId}|${row.type}|${row.status}`;
          const current = grouped.get(key) ?? {
            agentId: row.agentId,
            type: row.type,
            status: row.status,
            _count: { _all: 0 },
            _sum: { amount: null },
            _max: { operationDate: null },
          };
          current._count._all += 1;
          current._sum.amount = new Prisma.Decimal(current._sum.amount?.toString() ?? "0")
            .plus(row.amount);
          if (!current._max.operationDate || row.operationDate > current._max.operationDate) {
            current._max.operationDate = row.operationDate;
          }
          grouped.set(key, current);
        }
        return [...grouped.values()];
      },
      findMany: async ({ where }) => world.transactions
        .filter((item) => matches(item, where))
        .map((item): AgentPerformanceActivityRow => ({
          agentId: item.agentId,
          operationDate: item.operationDate,
          status: item.status,
        })),
    },
  };
}

function makeWorld(): World {
  const agencies: FakeAgency[] = [
    { id: "agency-a", institutionId: "inst-1", name: "Agence A", code: "AG-A" },
    { id: "agency-b", institutionId: "inst-1", name: "Agence B", code: "AG-B" },
    { id: "agency-other", institutionId: "inst-2", name: "Agence Autre", code: "AG-O" },
  ];
  const agents: FakeAgent[] = [];
  for (let index = 1; index <= 150; index += 1) {
    agents.push({
      id: `agent-${String(index).padStart(3, "0")}`,
      institutionId: "inst-1",
      matricule: `AGT-${String(index).padStart(3, "0")}`,
      status: index === 150 ? "INACTIVE" : "ACTIVE",
      agenceId: index % 2 === 0 ? "agency-a" : "agency-b",
      user: { firstName: `Agent${index}`, lastName: "Test" },
    });
  }
  agents.push({
    id: "agent-other",
    institutionId: "inst-2",
    matricule: "AGT-OTHER",
    status: "ACTIVE",
    agenceId: "agency-other",
    user: { firstName: "Autre", lastName: "Institution" },
  });

  const day18 = getDailyClosePeriod("2026-12-18").start;
  const day18Later = new Date(day18.getTime() + 60 * 60 * 1000);
  const day19 = getDailyClosePeriod("2026-12-19").start;
  const transaction = (
    id: string,
    institutionId: string,
    agentId: string,
    type: TransactionType,
    status: TransactionStatus,
    amount: string,
    operationDate: Date,
  ): FakeTransaction => ({
    id, institutionId, agentId, type, status,
    amount: new Prisma.Decimal(amount),
    operationDate,
  });

  const transactions: FakeTransaction[] = [
    transaction("t1", "inst-1", "agent-001", "DEPOSIT", "CONFIRMED", "1000", day18),
    transaction("t2", "inst-1", "agent-001", "WITHDRAWAL", "CONFIRMED", "200", day18Later),
    transaction("t3", "inst-1", "agent-001", "DEPOSIT", "REJECTED", "5000", day18Later),
    transaction("t4", "inst-1", "agent-002", "DEPOSIT", "CONFIRMED", "500", day18Later),
    transaction("t5", "inst-1", "agent-003", "DEPOSIT", "CONFIRMED", "700", day19),
    transaction("t6", "inst-2", "agent-other", "DEPOSIT", "CONFIRMED", "9999", day18),
  ];

  return { agencies, agents, transactions };
}

const now = new Date("2026-12-20T12:00:00Z");

test("performances agents : volumes Decimal, periodeAfrica/Lome, rejetes comptes separes et jour actif", async () => {
  const result = await getInstitutionAgentPerformance(
    "inst-1",
    { dateFrom: "2026-12-18", dateTo: "2026-12-18" },
    makeDb(makeWorld()),
    now,
  );

  assert.equal(result.pagination.total, 150);
  assert.equal(result.items.length, 20);
  const first = result.items[0];
  assert.equal(first.matricule, "AGT-001");
  assert.equal(first.deposits.count, 1);
  assert.equal(first.deposits.amount, "1000.00");
  assert.equal(first.withdrawals.count, 1);
  assert.equal(first.withdrawals.amount, "200.00");
  assert.equal(first.netAmount, "800.00");
  assert.equal(first.rejectedCount, 1);
  assert.equal(first.activeDays, 1);
  assert.equal(first.confirmedCount, 2);
  assert.equal(first.agence?.code, "AG-B");
  assert.equal(result.summary.deposits.amount, "1500.00");
  assert.equal(result.summary.withdrawals.amount, "200.00");
  assert.equal(result.summary.netAmount, "1300.00");
  assert.equal(result.summary.rejectedCount, 1);
  assert.equal(result.summary.activeAgentsCount, 2);
  assert.equal(result.summary.agentsTotal, 150);
  assert.equal(result.timezone, "Africa/Lome");
});

test("performances agents : acces au-dela de 100 agents, recherche et pagination sans plafond", async () => {
  const database = makeDb(makeWorld());
  const lastPage = await getInstitutionAgentPerformance(
    "inst-1",
    { dateFrom: "2026-12-18", dateTo: "2026-12-18", page: 6, limit: 20 },
    database,
    now,
  );
  assert.equal(lastPage.items.length, 20);
  assert.equal(lastPage.items[0].matricule, "AGT-101");
  assert.equal(lastPage.items[19].matricule, "AGT-120");

  const found = await getInstitutionAgentPerformance(
    "inst-1",
    { search: "agt-149", dateFrom: "2026-12-18", dateTo: "2026-12-18" },
    database,
    now,
  );
  assert.equal(found.pagination.total, 1);
  assert.equal(found.items[0].matricule, "AGT-149");
  assert.equal(found.summary.deposits.amount, "0.00");

  const bounded = await getInstitutionAgentPerformance(
    "inst-1",
    { limit: 500, dateFrom: "2026-12-18", dateTo: "2026-12-18" },
    database,
    now,
  );
  assert.equal(bounded.pagination.limit, 100);
});

test("performances agents : isolation inter-institution et periode autre jour", async () => {
  const database = makeDb(makeWorld());
  const other = await getInstitutionAgentPerformance(
    "inst-2",
    { dateFrom: "2026-12-18", dateTo: "2026-12-18" },
    database,
    now,
  );
  assert.equal(other.pagination.total, 1);
  assert.equal(other.items[0].matricule, "AGT-OTHER");
  assert.equal(other.summary.deposits.amount, "9999.00");

  const nextDay = await getInstitutionAgentPerformance(
    "inst-1",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19" },
    database,
    now,
  );
  assert.equal(nextDay.summary.deposits.amount, "700.00");
  assert.equal(nextDay.summary.rejectedCount, 0);
});

test("performances agents : filtres agent/agence et refus des parametres invalides", async () => {
  const database = makeDb(makeWorld());
  const byAgency = await getInstitutionAgentPerformance(
    "inst-1",
    { agenceId: "agency-a", dateFrom: "2026-12-18", dateTo: "2026-12-18" },
    database,
    now,
  );
  assert.equal(byAgency.pagination.total, 75);
  assert.equal(byAgency.summary.deposits.amount, "500.00");

  const byAgent = await getInstitutionAgentPerformance(
    "inst-1",
    { agentId: "agent-001", dateFrom: "2026-12-18", dateTo: "2026-12-18" },
    database,
    now,
  );
  assert.equal(byAgent.pagination.total, 1);
  assert.equal(byAgent.summary.withdrawals.amount, "200.00");

  await assert.rejects(
    () => getInstitutionAgentPerformance(
      "inst-1",
      { agentId: "agent-other", dateFrom: "2026-12-18", dateTo: "2026-12-18" },
      database,
      now,
    ),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
  await assert.rejects(
    () => getInstitutionAgentPerformance(
      "inst-1",
      { agenceId: "agency-other", dateFrom: "2026-12-18", dateTo: "2026-12-18" },
      database,
      now,
    ),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
  await assert.rejects(
    () => getInstitutionAgentPerformance(
      "inst-1",
      { dateFrom: "2026-12-19", dateTo: "2026-12-18" },
      database,
      now,
    ),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
  await assert.rejects(
    () => getInstitutionAgentPerformance(
      "inst-1",
      { dateFrom: "2026-12-32", dateTo: "2026-12-18" },
      database,
      now,
    ),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
  await assert.rejects(
    () => getInstitutionAgentPerformance("inst-1", { page: 0 }, database, now),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
});
