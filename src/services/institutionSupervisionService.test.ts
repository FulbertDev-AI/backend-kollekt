import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../generated/prisma/client.js";
import type {
  AccountStatus,
  AgentStatus,
  ProductStatus,
  SaverStatus,
} from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  getInstitutionDashboard,
  getInstitutionOperationDetail,
  listInstitutionOperations,
  listSupervisionAgencyOptions,
  listSupervisionAgentOptions,
  type GroupedTransactionRow,
  type InstitutionDashboardProfile,
  type InstitutionOperationDetailRecord,
  type InstitutionOperationItem,
  type InstitutionSupervisionDb,
} from "./institutionSupervisionService.js";

const defaultInstitution: InstitutionDashboardProfile = {
  id: "inst-1",
  name: "Institution Un",
  slug: "institution-un",
  status: "ACTIVE",
  logoUrl: null,
  demandeInscription: { sigle: "IU" },
};

const defaultAccount = {
  id: "account-1",
  accountNumber: "CPT-00000001",
  epargnant: { id: "saver-1", firstName: "Awa", lastName: "Test", clientCode: "CLI-00000001" },
  produit: { id: "product-1", name: "Epargne quotidienne", code: "EQ-001" },
};

const defaultAgent = {
  id: "agent-a",
  matricule: "AGT-001",
  user: { firstName: "Agent", lastName: "Un" },
  agence: { id: "agency-a", name: "Agence A", code: "AG-A" },
};

function makeOperation(
  input: Pick<
    InstitutionOperationItem,
    "id" | "institutionId" | "type" | "status" | "amount" | "operationDate"
  > & Partial<InstitutionOperationItem>,
): InstitutionOperationItem {
  return {
    compteEpargneId: "account-1",
    agentId: "agent-a",
    reference: `REF-${input.id}`,
    balanceBefore: null,
    balanceAfter: null,
    description: null,
    syncedAt: input.operationDate,
    agent: defaultAgent,
    compteEpargne: defaultAccount,
    ...input,
  };
}

type FakeAgency = {
  id: string;
  institutionId: string;
  isActive: boolean;
  name?: string;
  code?: string;
  city?: string | null;
};
type FakeAgent = {
  id: string;
  institutionId: string;
  status: AgentStatus;
  matricule?: string;
  user?: { firstName: string; lastName: string; phone?: string };
  agence?: { id: string; name: string; code: string } | null;
};
type FakeSaver = { id: string; institutionId: string; status: SaverStatus };
type FakeAccount = { id: string; institutionId: string; status: AccountStatus };
type FakeProduct = { id: string; institutionId: string; status: ProductStatus };

type FakeWorld = {
  institution?: InstitutionDashboardProfile | null;
  agencies?: FakeAgency[];
  agents?: FakeAgent[];
  savers?: FakeSaver[];
  accounts?: FakeAccount[];
  products?: FakeProduct[];
  transactions?: InstitutionOperationItem[];
};

function matchesCountWhere(
  row: { institutionId: string } & Record<string, unknown>,
  where: { institutionId: string } & Record<string, unknown>,
): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "institutionId") return row.institutionId === value;
    return row[key] === value;
  });
}

function matchesContainsClause(rowValue: unknown, clause: unknown): boolean {
  if (clause && typeof clause === "object" && "contains" in clause) {
    const filter = clause as { contains?: unknown; mode?: unknown };
    if (typeof filter.contains !== "string") return false;
    if (typeof rowValue !== "string") return false;
    return filter.mode === "insensitive"
      ? rowValue.toLowerCase().includes(filter.contains.toLowerCase())
      : rowValue.includes(filter.contains);
  }
  if (clause && typeof clause === "object") {
    return Object.entries(clause as Record<string, unknown>).some(([key, nested]) =>
      matchesContainsClause(
        rowValue && typeof rowValue === "object"
          ? (rowValue as Record<string, unknown>)[key]
          : undefined,
        nested,
      ),
    );
  }
  return false;
}

function matchesOptionWhere(
  row: { institutionId: string } & Record<string, unknown>,
  where: Record<string, unknown>,
): boolean {
  if (row.institutionId !== where.institutionId) return false;
  const or = where.OR as unknown[] | undefined;
  if (!or) return true;
  return or.some((clause) => matchesContainsClause(row, clause));
}

function textFilterMatches(value: string, filter: unknown): boolean {
  const expected = filter as { contains?: string; mode?: string } | undefined;
  if (!expected || typeof expected.contains !== "string") return true;
  const haystack = expected.mode === "insensitive" ? value.toLowerCase() : value;
  const needle = expected.mode === "insensitive"
    ? expected.contains.toLowerCase()
    : expected.contains;
  return haystack.includes(needle);
}

function matchesOperationWhere(
  operation: InstitutionOperationItem,
  rawWhere: Record<string, unknown>,
): boolean {
  if (operation.institutionId !== rawWhere.institutionId) return false;
  if (typeof rawWhere.type === "string" && operation.type !== rawWhere.type) return false;
  if (typeof rawWhere.status === "string" && operation.status !== rawWhere.status) return false;
  if (typeof rawWhere.agentId === "string" && operation.agentId !== rawWhere.agentId) return false;

  const agentWhere = rawWhere.agent as { agenceId?: string } | undefined;
  if (agentWhere?.agenceId && operation.agent?.agence?.id !== agentWhere.agenceId) {
    return false;
  }

  const operationDate = rawWhere.operationDate as { gte?: Date; lt?: Date } | undefined;
  if (operationDate?.gte && operation.operationDate.getTime() < operationDate.gte.getTime()) {
    return false;
  }
  if (operationDate?.lt && operation.operationDate.getTime() >= operationDate.lt.getTime()) {
    return false;
  }

  const or = rawWhere.OR as Array<Record<string, unknown>> | undefined;
  if (or) {
    const textMatch = or.some((clause) => {
      if (clause.reference !== undefined) {
        return textFilterMatches(operation.reference, clause.reference);
      }
      const account = clause.compteEpargne as
        | { accountNumber?: unknown; epargnant?: Record<string, unknown> }
        | undefined;
      if (!account) return false;
      if (account.accountNumber !== undefined) {
        return textFilterMatches(operation.compteEpargne.accountNumber, account.accountNumber);
      }
      if (account.epargnant) {
        for (const key of ["firstName", "lastName", "clientCode"] as const) {
          if (
            account.epargnant[key] !== undefined
            && textFilterMatches(operation.compteEpargne.epargnant[key], account.epargnant[key])
          ) {
            return true;
          }
        }
      }
      return false;
    });
    if (!textMatch) return false;
  }

  return true;
}

function createFakeDb(rawWorld: FakeWorld) {
  const world = {
    institution: rawWorld.institution === undefined ? defaultInstitution : rawWorld.institution,
    agencies: rawWorld.agencies ?? [],
    agents: rawWorld.agents ?? [],
    savers: rawWorld.savers ?? [],
    accounts: rawWorld.accounts ?? [],
    products: rawWorld.products ?? [],
    transactions: rawWorld.transactions ?? [],
  };
  const calls: Array<{ method: string; args: unknown }> = [];

  const db: InstitutionSupervisionDb = {
    institution: {
      async findUnique(args) {
        calls.push({ method: "institution.findUnique", args });
        return world.institution && world.institution.id === args.where.id
          ? world.institution
          : null;
      },
    },
    agence: {
      async count(args) {
        calls.push({ method: "agence.count", args });
        return world.agencies.filter((agency) =>
          "OR" in args.where
            ? matchesOptionWhere(agency as FakeAgency & Record<string, unknown>, args.where)
            : matchesCountWhere(
                agency as FakeAgency & Record<string, unknown>,
                args.where as { institutionId: string } & Record<string, unknown>,
              ),
        ).length;
      },
      async findFirst(args) {
        calls.push({ method: "agence.findFirst", args });
        const match = world.agencies.find((agency) =>
          agency.id === args.where.id && agency.institutionId === args.where.institutionId,
        );
        return match ? { id: match.id } : null;
      },
      async findMany(args) {
        calls.push({ method: "agence.findMany", args });
        const matching = world.agencies
          .filter((agency) =>
            matchesOptionWhere(agency as FakeAgency & Record<string, unknown>, args.where),
          )
          .sort((left, right) =>
            (left.name ?? "").localeCompare(right.name ?? "")
            || (left.code ?? "").localeCompare(right.code ?? "")
            || left.id.localeCompare(right.id),
          );
        return matching.slice(args.skip, args.skip + args.take).map((agency) => ({
          id: agency.id,
          name: agency.name ?? agency.id,
          code: agency.code ?? "",
          city: agency.city ?? null,
        }));
      },
    },
    agent: {
      async count(args) {
        calls.push({ method: "agent.count", args });
        return world.agents.filter((agent) =>
          "OR" in args.where
            ? matchesOptionWhere(agent as FakeAgent & Record<string, unknown>, args.where)
            : matchesCountWhere(
                agent as FakeAgent & Record<string, unknown>,
                args.where as { institutionId: string } & Record<string, unknown>,
              ),
        ).length;
      },
      async findFirst(args) {
        calls.push({ method: "agent.findFirst", args });
        const match = world.agents.find((agent) =>
          agent.id === args.where.id && agent.institutionId === args.where.institutionId,
        );
        return match ? { id: match.id } : null;
      },
      async findMany(args) {
        calls.push({ method: "agent.findMany", args });
        const matching = world.agents
          .filter((agent) =>
            matchesOptionWhere(agent as FakeAgent & Record<string, unknown>, args.where),
          )
          .sort((left, right) =>
            (left.matricule ?? "").localeCompare(right.matricule ?? "")
            || left.id.localeCompare(right.id),
          );
        return matching.slice(args.skip, args.skip + args.take).map((agent) => ({
          id: agent.id,
          matricule: agent.matricule ?? agent.id,
          user: agent.user ?? { firstName: "Agent", lastName: agent.id },
          agence: agent.agence ?? null,
        }));
      },
    },
    epargnant: {
      async count(args) {
        calls.push({ method: "epargnant.count", args });
        return world.savers.filter((saver) =>
          matchesCountWhere(
            saver as FakeSaver & Record<string, unknown>,
            args.where as { institutionId: string } & Record<string, unknown>,
          ),
        ).length;
      },
    },
    compteEpargne: {
      async count(args) {
        calls.push({ method: "compteEpargne.count", args });
        return world.accounts.filter((account) =>
          matchesCountWhere(
            account as FakeAccount & Record<string, unknown>,
            args.where as { institutionId: string } & Record<string, unknown>,
          ),
        ).length;
      },
    },
    produitEpargne: {
      async count(args) {
        calls.push({ method: "produitEpargne.count", args });
        return world.products.filter((product) =>
          matchesCountWhere(
            product as FakeProduct & Record<string, unknown>,
            args.where as { institutionId: string } & Record<string, unknown>,
          ),
        ).length;
      },
    },
    transaction: {
      async findMany(args) {
        calls.push({ method: "transaction.findMany", args });
        const matching = world.transactions
          .filter((transaction) => matchesOperationWhere(transaction, args.where))
          .sort((left, right) =>
            right.operationDate.getTime() - left.operationDate.getTime()
            || right.id.localeCompare(left.id),
          );
        const start = args.skip ?? 0;
        const end = args.take === undefined ? undefined : start + args.take;
        return matching.slice(start, end);
      },
      async count(args) {
        calls.push({ method: "transaction.count", args });
        return world.transactions.filter((transaction) =>
          matchesOperationWhere(transaction, args.where),
        ).length;
      },
      async groupBy(args) {
        calls.push({ method: "transaction.groupBy", args });
        const groups = new Map<string, GroupedTransactionRow>();

        for (const transaction of world.transactions) {
          if (!matchesOperationWhere(transaction, args.where)) continue;
          const key = `${transaction.type}:${transaction.status}`;
          const existing = groups.get(key) ?? {
            type: transaction.type,
            status: transaction.status,
            _count: { _all: 0 },
            _sum: { amount: new Prisma.Decimal(0) },
          };
          existing._count._all += 1;
          existing._sum.amount = new Prisma.Decimal(existing._sum.amount?.toString() ?? "0")
            .plus(new Prisma.Decimal(transaction.amount.toString()));
          groups.set(key, existing);
        }

        return [...groups.values()];
      },
      async findFirst(args) {
        calls.push({ method: "transaction.findFirst", args });
        const match = world.transactions.find((transaction) =>
          transaction.id === args.where.id
          && transaction.institutionId === args.where.institutionId,
        );
        if (!match || !world.institution) return null;
        const detail: InstitutionOperationDetailRecord = {
          ...match,
          institution: {
            id: world.institution.id,
            name: world.institution.name,
            logoUrl: world.institution.logoUrl,
          },
        };
        return detail;
      },
    },
    async $transaction(operations) {
      calls.push({ method: "$transaction", args: operations.length });
      return Promise.all(operations) as Promise<[
        InstitutionOperationItem[],
        number,
        GroupedTransactionRow[],
      ]>;
    },
  };

  return { db, calls };
}

test("calcule les compteurs, les finances du jour, la periode et les dernieres operations en Decimal", async () => {
  const world: FakeWorld = {
    institution: defaultInstitution,
    agencies: [
      { id: "agency-a", institutionId: "inst-1", isActive: true },
      { id: "agency-b", institutionId: "inst-1", isActive: false },
      { id: "agency-other", institutionId: "inst-2", isActive: true },
    ],
    agents: [
      { id: "agent-a", institutionId: "inst-1", status: "ACTIVE" },
      { id: "agent-b", institutionId: "inst-1", status: "ACTIVE" },
      { id: "agent-c", institutionId: "inst-1", status: "INACTIVE" },
      { id: "agent-other", institutionId: "inst-2", status: "ACTIVE" },
    ],
    savers: [
      { id: "saver-1", institutionId: "inst-1", status: "ACTIVE" },
      { id: "saver-2", institutionId: "inst-1", status: "ACTIVE" },
      { id: "saver-3", institutionId: "inst-1", status: "INACTIVE" },
      { id: "saver-other", institutionId: "inst-2", status: "ACTIVE" },
    ],
    accounts: [
      { id: "account-1", institutionId: "inst-1", status: "ACTIVE" },
      { id: "account-2", institutionId: "inst-1", status: "ACTIVE" },
      { id: "account-3", institutionId: "inst-1", status: "BLOCKED" },
      { id: "account-other", institutionId: "inst-2", status: "ACTIVE" },
    ],
    products: [
      { id: "product-1", institutionId: "inst-1", status: "ACTIVE" },
      { id: "product-2", institutionId: "inst-1", status: "ARCHIVED" },
      { id: "product-other", institutionId: "inst-2", status: "ACTIVE" },
    ],
    transactions: [
      makeOperation({
        id: "today-dep-1",
        institutionId: "inst-1",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "0.10",
        balanceBefore: "100.00",
        balanceAfter: "100.10",
        operationDate: new Date("2026-12-19T00:00:00.000Z"),
      }),
      makeOperation({
        id: "today-dep-2",
        institutionId: "inst-1",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "0.20",
        operationDate: new Date("2026-12-19T23:59:59.999Z"),
      }),
      makeOperation({
        id: "today-withdrawal",
        institutionId: "inst-1",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "0.05",
        operationDate: new Date("2026-12-19T10:00:00.000Z"),
      }),
      makeOperation({
        id: "today-rejected",
        institutionId: "inst-1",
        type: "DEPOSIT",
        status: "REJECTED",
        amount: "999.99",
        operationDate: new Date("2026-12-19T11:00:00.000Z"),
      }),
      makeOperation({
        id: "other-tenant-today",
        institutionId: "inst-2",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "500.00",
        operationDate: new Date("2026-12-19T12:00:00.000Z"),
      }),
      makeOperation({
        id: "previous-day",
        institutionId: "inst-1",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "50.00",
        operationDate: new Date("2026-12-18T23:59:59.999Z"),
      }),
      makeOperation({
        id: "next-day",
        institutionId: "inst-1",
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "70.00",
        operationDate: new Date("2026-12-20T00:00:00.000Z"),
      }),
    ],
  };
  const fake = createFakeDb(world);
  const now = new Date("2026-12-19T12:00:00.000Z");

  const dashboard = await getInstitutionDashboard("inst-1", {}, fake.db, now);

  assert.equal(dashboard.timezone, "Africa/Lome");
  assert.equal(dashboard.date, "2026-12-19");
  assert.equal(dashboard.institution.id, "inst-1");
  assert.equal(dashboard.institution.sigle, "IU");

  assert.deepEqual(dashboard.counts, {
    agencies: { active: 1, total: 2 },
    agents: { active: 2, total: 3 },
    savers: { active: 2, total: 3 },
    accounts: { active: 2, total: 3 },
    products: { active: 1, total: 2 },
  });

  assert.deepEqual(dashboard.today, {
    date: "2026-12-19",
    deposits: { count: 2, amount: "0.30" },
    withdrawals: { count: 1, amount: "0.05" },
    rejectedCount: 1,
    totals: { confirmedCount: 3, netAmount: "0.25" },
  });
  assert.deepEqual(dashboard.period, {
    dateFrom: "2026-12-19",
    dateTo: "2026-12-19",
    deposits: { count: 2, amount: "0.30" },
    withdrawals: { count: 1, amount: "0.05" },
    rejectedCount: 1,
    totals: { confirmedCount: 3, netAmount: "0.25" },
  });

  assert.deepEqual(
    dashboard.recentOperations.map((operation) => operation.id),
    [
      "next-day",
      "today-dep-2",
      "today-rejected",
      "today-withdrawal",
      "today-dep-1",
      "previous-day",
    ],
  );
  const first = dashboard.recentOperations.find((operation) => operation.id === "today-dep-1");
  assert.ok(first);
  assert.equal(first.amount, "0.10");
  assert.equal(first.balanceBefore, "100.00");
  assert.equal(first.balanceAfter, "100.10");
  assert.deepEqual(first.agent, {
    id: "agent-a",
    matricule: "AGT-001",
    firstName: "Agent",
    lastName: "Un",
    agence: { id: "agency-a", name: "Agence A", code: "AG-A" },
  });
  assert.deepEqual(first.compteEpargne, defaultAccount);

  const recentCall = fake.calls.find(
    (call) => call.method === "transaction.findMany"
      && (call.args as { take?: number }).take === 8,
  );
  assert.ok(recentCall);

  const periodDashboard = await getInstitutionDashboard(
    "inst-1",
    { dateFrom: "2026-12-18", dateTo: "2026-12-20" },
    fake.db,
    now,
  );
  assert.deepEqual(periodDashboard.period, {
    dateFrom: "2026-12-18",
    dateTo: "2026-12-20",
    deposits: { count: 3, amount: "50.30" },
    withdrawals: { count: 2, amount: "70.05" },
    rejectedCount: 1,
    totals: { confirmedCount: 5, netAmount: "-19.75" },
  });
  assert.equal(periodDashboard.today.deposits.amount, "0.30");
});

test("applique le jour courant Africa/Lome par defaut et rejette les periodes invalides", async () => {
  const fake = createFakeDb({ institution: defaultInstitution });

  const dashboard = await getInstitutionDashboard(
    "inst-1",
    {},
    fake.db,
    new Date("2026-12-20T00:00:00.000Z"),
  );
  assert.equal(dashboard.date, "2026-12-20");
  assert.equal(dashboard.period.dateFrom, "2026-12-20");
  assert.equal(dashboard.period.dateTo, "2026-12-20");
  assert.deepEqual(dashboard.today.deposits, { count: 0, amount: "0.00" });
  assert.deepEqual(dashboard.today.withdrawals, { count: 0, amount: "0.00" });
  assert.equal(dashboard.today.totals.netAmount, "0.00");
  assert.deepEqual(dashboard.recentOperations, []);

  for (const query of [
    { dateFrom: "2026-02-30" },
    { dateTo: "19-12-2026" },
    { dateFrom: "2026-12-20", dateTo: "2026-12-19" },
  ]) {
    await assert.rejects(
      getInstitutionDashboard("inst-1", query, fake.db, new Date("2026-12-19T12:00:00.000Z")),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      JSON.stringify(query),
    );
  }

  const missing = createFakeDb({ institution: null });
  await assert.rejects(
    getInstitutionDashboard("inst-1", {}, missing.db, new Date("2026-12-19T12:00:00.000Z")),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
});

test("filtre les operations par recherche, agent, agence, type, statut et periode", async () => {
  const world: FakeWorld = {
    institution: defaultInstitution,
    agencies: [
      { id: "agency-a", institutionId: "inst-1", isActive: true },
      { id: "agency-b", institutionId: "inst-1", isActive: true },
      { id: "agency-other", institutionId: "inst-2", isActive: true },
    ],
    agents: [
      { id: "agent-a", institutionId: "inst-1", status: "ACTIVE" },
      { id: "agent-b", institutionId: "inst-1", status: "ACTIVE" },
      { id: "agent-c", institutionId: "inst-2", status: "ACTIVE" },
    ],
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
        agentId: "agent-b",
        agent: { ...defaultAgent, id: "agent-b", agence: { id: "agency-b", name: "Agence B", code: "AG-B" } },
        reference: "DEP-0000000002",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "20.00",
        operationDate: new Date("2026-12-19T09:00:00.000Z"),
        compteEpargne: {
          ...defaultAccount,
          accountNumber: "CPT-SPECIAL-77",
          epargnant: { id: "saver-2", firstName: "Kofi", lastName: "Mensah", clientCode: "CLI-00000002" },
        },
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
        id: "next-day",
        institutionId: "inst-1",
        agentId: "agent-b",
        agent: { ...defaultAgent, id: "agent-b", agence: { id: "agency-b", name: "Agence B", code: "AG-B" } },
        type: "WITHDRAWAL",
        status: "CONFIRMED",
        amount: "70.00",
        operationDate: new Date("2026-12-20T00:00:00.000Z"),
      }),
      makeOperation({
        id: "other-tenant",
        institutionId: "inst-2",
        agentId: "agent-c",
        agent: { ...defaultAgent, id: "agent-c", agence: { id: "agency-other", name: "Agence Autre", code: "AG-O" } },
        reference: "DEP-OTHER-0001",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "1000.00",
        operationDate: new Date("2026-12-19T12:00:00.000Z"),
      }),
    ],
  };
  const fake = createFakeDb(world);

  const all = await listInstitutionOperations("inst-1", {}, fake.db);
  assert.deepEqual(
    all.items.map((item) => item.id),
    ["next-day", "dep-rejected", "ret-1", "dep-2", "dep-1", "previous-day"],
  );
  assert.deepEqual(all.summary, {
    deposits: { count: 3, amount: "80.00" },
    withdrawals: { count: 2, amount: "75.00" },
    rejectedCount: 1,
    totals: { confirmedCount: 5, netAmount: "5.00" },
  });
  assert.equal(all.pagination.total, 6);

  const byReference = await listInstitutionOperations(
    "inst-1",
    { search: "dep-0000000002" },
    fake.db,
  );
  assert.deepEqual(byReference.items.map((item) => item.id), ["dep-2"]);

  const byAccount = await listInstitutionOperations(
    "inst-1",
    { search: "special-77" },
    fake.db,
  );
  assert.deepEqual(byAccount.items.map((item) => item.id), ["dep-2"]);

  const bySaver = await listInstitutionOperations(
    "inst-1",
    { search: "kofi" },
    fake.db,
  );
  assert.deepEqual(bySaver.items.map((item) => item.id), ["dep-2"]);

  const byClientCode = await listInstitutionOperations(
    "inst-1",
    { search: "cli-00000002" },
    fake.db,
  );
  assert.deepEqual(byClientCode.items.map((item) => item.id), ["dep-2"]);

  const byAgent = await listInstitutionOperations(
    "inst-1",
    { agentId: "agent-b" },
    fake.db,
  );
  assert.deepEqual(byAgent.items.map((item) => item.id), ["next-day", "dep-2"]);
  assert.deepEqual(byAgent.summary, {
    deposits: { count: 1, amount: "20.00" },
    withdrawals: { count: 1, amount: "70.00" },
    rejectedCount: 0,
    totals: { confirmedCount: 2, netAmount: "-50.00" },
  });

  const byAgency = await listInstitutionOperations(
    "inst-1",
    { agenceId: "agency-a" },
    fake.db,
  );
  assert.deepEqual(
    byAgency.items.map((item) => item.id),
    ["dep-rejected", "ret-1", "dep-1", "previous-day"],
  );
  assert.deepEqual(byAgency.summary, {
    deposits: { count: 2, amount: "60.00" },
    withdrawals: { count: 1, amount: "5.00" },
    rejectedCount: 1,
    totals: { confirmedCount: 3, netAmount: "55.00" },
  });

  const withdrawals = await listInstitutionOperations(
    "inst-1",
    { type: "WITHDRAWAL" },
    fake.db,
  );
  assert.deepEqual(withdrawals.items.map((item) => item.id), ["next-day", "ret-1"]);
  assert.deepEqual(withdrawals.summary.withdrawals, { count: 2, amount: "75.00" });

  const rejected = await listInstitutionOperations(
    "inst-1",
    { status: "REJECTED" },
    fake.db,
  );
  assert.deepEqual(rejected.items.map((item) => item.id), ["dep-rejected"]);
  assert.deepEqual(rejected.summary, {
    deposits: { count: 0, amount: "0.00" },
    withdrawals: { count: 0, amount: "0.00" },
    rejectedCount: 1,
    totals: { confirmedCount: 0, netAmount: "0.00" },
  });

  const singleDay = await listInstitutionOperations(
    "inst-1",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19" },
    fake.db,
  );
  assert.deepEqual(
    singleDay.items.map((item) => item.id),
    ["dep-rejected", "ret-1", "dep-2", "dep-1"],
  );
  assert.deepEqual(singleDay.summary, {
    deposits: { count: 2, amount: "30.00" },
    withdrawals: { count: 1, amount: "5.00" },
    rejectedCount: 1,
    totals: { confirmedCount: 3, netAmount: "25.00" },
  });

  const filtered = await listInstitutionOperations(
    "inst-1",
    { search: "dep", status: "REJECTED", dateFrom: "2026-12-19", dateTo: "2026-12-19" },
    fake.db,
  );
  assert.deepEqual(filtered.items.map((item) => item.id), ["dep-rejected"]);

  const otherTenant = await listInstitutionOperations("inst-2", {}, fake.db);
  assert.deepEqual(otherTenant.items.map((item) => item.id), ["other-tenant"]);
  assert.equal(otherTenant.summary.totals.netAmount, "1000.00");

  await assert.rejects(
    listInstitutionOperations("inst-1", { agentId: "agent-c" }, fake.db),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
  await assert.rejects(
    listInstitutionOperations("inst-1", { agenceId: "agency-other" }, fake.db),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );

  const dateCall = fake.calls.find(
    (call) => call.method === "transaction.findMany"
      && (call.args as { where: { institutionId?: string; operationDate?: { gte?: Date; lt?: Date } } })
        .where.operationDate?.gte?.toISOString() === "2026-12-19T00:00:00.000Z",
  );
  assert.ok(dateCall);
  const dateWhere = (dateCall.args as {
    where: { operationDate: { gte: Date; lt: Date } };
  }).where;
  assert.equal(dateWhere.operationDate.lt.toISOString(), "2026-12-20T00:00:00.000Z");
});

test("pagine les resultats et calcule le resume sur tous les resultats filtres", async () => {
  const transactions: InstitutionOperationItem[] = [];
  for (let index = 1; index <= 25; index += 1) {
    transactions.push(makeOperation({
      id: `dep-${String(index).padStart(2, "0")}`,
      institutionId: "inst-1",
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
    type: "DEPOSIT",
    status: "REJECTED",
    amount: "9999.99",
    operationDate: new Date("2026-12-19T14:00:00.000Z"),
  }));

  const fake = createFakeDb({ institution: defaultInstitution, transactions });

  const page1 = await listInstitutionOperations(
    "inst-1",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19", page: 1, limit: 10 },
    fake.db,
  );
  assert.equal(page1.items.length, 10);
  assert.equal(page1.pagination.total, 31);
  assert.equal(page1.pagination.totalPages, 4);
  assert.equal(page1.pagination.page, 1);
  assert.equal(page1.pagination.limit, 10);
  assert.equal(page1.items[0].id, "dep-rejected");
  assert.equal(page1.items[1].id, "ret-05");
  assert.equal(page1.items[2].id, "ret-04");

  const page2 = await listInstitutionOperations(
    "inst-1",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19", page: 2, limit: 10 },
    fake.db,
  );
  assert.equal(page2.items.length, 10);
  assert.equal(
    new Set([...page1.items, ...page2.items].map((item) => item.id)).size,
    20,
  );

  const page4 = await listInstitutionOperations(
    "inst-1",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19", page: 4, limit: 10 },
    fake.db,
  );
  assert.deepEqual(page4.items.map((item) => item.id), ["dep-01"]);

  for (const page of [page1, page2, page4]) {
    assert.deepEqual(page.summary, {
      deposits: { count: 25, amount: "2300.30" },
      withdrawals: { count: 5, amount: "200.00" },
      rejectedCount: 1,
      totals: { confirmedCount: 30, netAmount: "2100.30" },
    });
  }

  const capped = await listInstitutionOperations(
    "inst-1",
    { page: 1, limit: 500 },
    fake.db,
  );
  assert.equal(capped.pagination.limit, 100);
  const cappedCall = fake.calls.filter((call) => call.method === "transaction.findMany").at(-1);
  assert.equal((cappedCall?.args as { take?: number } | undefined)?.take, 100);
});

test("rejette les filtres et parametres invalides", async () => {
  const fake = createFakeDb({ institution: defaultInstitution });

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
      listInstitutionOperations("inst-1", query, fake.db),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      JSON.stringify(query),
    );
  }
});

test("retourne le detail complet et isole les operations par institution", async () => {
  const world: FakeWorld = {
    institution: defaultInstitution,
    transactions: [
      makeOperation({
        id: "inst-1-operation",
        institutionId: "inst-1",
        reference: "DEP-0000000001",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "1234.50",
        balanceBefore: "0.00",
        balanceAfter: "1234.50",
        operationDate: new Date("2026-12-19T08:00:00.000Z"),
      }),
      makeOperation({
        id: "inst-2-operation",
        institutionId: "inst-2",
        agentId: null,
        agent: null,
        reference: "DEP-OTHER-0001",
        type: "DEPOSIT",
        status: "CONFIRMED",
        amount: "77.00",
        operationDate: new Date("2026-12-19T09:00:00.000Z"),
      }),
    ],
  };
  const fake = createFakeDb(world);

  const detail = await getInstitutionOperationDetail("inst-1", "inst-1-operation", fake.db);
  assert.equal(detail.id, "inst-1-operation");
  assert.equal(detail.reference, "DEP-0000000001");
  assert.equal(detail.amount, "1234.50");
  assert.equal(detail.balanceBefore, "0.00");
  assert.equal(detail.balanceAfter, "1234.50");
  assert.deepEqual(detail.institution, {
    id: "inst-1",
    name: "Institution Un",
    logoUrl: null,
  });
  assert.deepEqual(detail.agent, {
    id: "agent-a",
    matricule: "AGT-001",
    firstName: "Agent",
    lastName: "Un",
    agence: { id: "agency-a", name: "Agence A", code: "AG-A" },
  });
  assert.deepEqual(detail.compteEpargne, defaultAccount);

  await assert.rejects(
    getInstitutionOperationDetail("inst-1", "inst-2-operation", fake.db),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
  await assert.rejects(
    getInstitutionOperationDetail("inst-1", "unknown-id", fake.db),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );

  const otherInstitutionDetail = await getInstitutionOperationDetail(
    "inst-2",
    "inst-2-operation",
    fake.db,
  );
  assert.equal(otherInstitutionDetail.agent, null);
  assert.equal(otherInstitutionDetail.amount, "77.00");
});

test("options supervision : acces au-dela des 100 premiers agents et agences, recherche serveur et isolation", async () => {
  const agencies: FakeAgency[] = [];
  for (let index = 1; index <= 150; index += 1) {
    agencies.push({
      id: `agency-${String(index).padStart(3, "0")}`,
      institutionId: "inst-1",
      isActive: true,
      name: `Agence ${String(index).padStart(3, "0")}`,
      code: `AG-${String(index).padStart(3, "0")}`,
      city: index === 149 ? "Ville Lointaine" : "Lome",
    });
  }
  agencies.push(
    { id: "agency-other-1", institutionId: "inst-2", isActive: true, name: "Agence Autre Un", code: "AG-O01", city: "Autreville" },
    { id: "agency-other-2", institutionId: "inst-2", isActive: true, name: "Agence Autre Deux", code: "AG-O02", city: "Autreville" },
  );

  const agents: FakeAgent[] = [];
  for (let index = 1; index <= 250; index += 1) {
    const suffix = String(index).padStart(4, "0");
    agents.push({
      id: `agent-${suffix}`,
      institutionId: "inst-1",
      status: "ACTIVE",
      matricule: `AGT-${suffix}`,
      user: {
        firstName: `Prenom${suffix}`,
        lastName: index === 248 ? "Rechercheloin" : `Nom${suffix}`,
        phone: `900000${suffix}`,
      },
      agence: {
        id: `agency-${String(((index - 1) % 150) + 1).padStart(3, "0")}`,
        name: `Agence ${String(((index - 1) % 150) + 1).padStart(3, "0")}`,
        code: `AG-${String(((index - 1) % 150) + 1).padStart(3, "0")}`,
      },
    });
  }
  for (let index = 1; index <= 5; index += 1) {
    agents.push({
      id: `agent-other-${index}`,
      institutionId: "inst-2",
      status: "ACTIVE",
      matricule: `AGT-OTHER-${index}`,
      user: { firstName: "Autre", lastName: "Institution", phone: "91000000" },
      agence: { id: "agency-other-1", name: "Agence Autre Un", code: "AG-O01" },
    });
  }

  const fake = createFakeDb({ institution: defaultInstitution, agencies, agents });

  // Pagination progressive : les 250 agents sont tous accessibles, page par page.
  const firstPage = await listSupervisionAgentOptions("inst-1", { page: 1, limit: 20 }, fake.db);
  assert.equal(firstPage.items.length, 20);
  assert.equal(firstPage.pagination.total, 250);
  assert.equal(firstPage.pagination.totalPages, 13);
  assert.equal(firstPage.items[0].matricule, "AGT-0001");

  const collected: string[] = [];
  for (let page = 1; page <= 13; page += 1) {
    const result = await listSupervisionAgentOptions("inst-1", { page, limit: 20 }, fake.db);
    collected.push(...result.items.map((item) => item.id));
  }
  assert.equal(collected.length, 250);
  assert.equal(new Set(collected).size, 250);
  assert.ok(collected.includes("agent-0248"), "agent au-dela des 100 premiers accessible");

  const lastPage = await listSupervisionAgentOptions("inst-1", { page: 13, limit: 20 }, fake.db);
  assert.equal(lastPage.items.length, 10);
  assert.equal(lastPage.items.at(-1)?.matricule, "AGT-0250");

  // Un limit superieur a la taille de page maximale est borne par requete, sans plafond total.
  const capped = await listSupervisionAgentOptions("inst-1", { page: 1, limit: 500 }, fake.db);
  assert.equal(capped.pagination.limit, 100);
  assert.equal(capped.items.length, 100);
  assert.equal(capped.pagination.total, 250);

  // Recherche serveur ciblant un element situe au-dela des 100 premiers.
  const byMatricule = await listSupervisionAgentOptions("inst-1", { search: "agt-0248" }, fake.db);
  assert.deepEqual(byMatricule.items.map((item) => item.id), ["agent-0248"]);
  assert.equal(byMatricule.items[0].lastName, "Rechercheloin");

  const byLastName = await listSupervisionAgentOptions("inst-1", { search: "rechercheloin" }, fake.db);
  assert.deepEqual(byLastName.items.map((item) => item.id), ["agent-0248"]);

  const byPhone = await listSupervisionAgentOptions("inst-1", { search: "9000000249" }, fake.db);
  assert.deepEqual(byPhone.items.map((item) => item.id), ["agent-0249"]);

  const byAgencyName = await listSupervisionAgentOptions("inst-1", { search: "Agence 149" }, fake.db);
  assert.ok(byAgencyName.items.length >= 1);
  assert.ok(byAgencyName.items.every((item) => item.agence?.name === "Agence 149"));

  // Isolation stricte par institution.
  const otherInstitution = await listSupervisionAgentOptions("inst-2", {}, fake.db);
  assert.equal(otherInstitution.pagination.total, 5);
  assert.ok(otherInstitution.items.every((item) => item.matricule.startsWith("AGT-OTHER-")));
  const leakedSearch = await listSupervisionAgentOptions("inst-1", { search: "AGT-OTHER" }, fake.db);
  assert.equal(leakedSearch.pagination.total, 0);

  // Agences : meme propriete d'acces progressif et de recherche au-dela de 100.
  const agencyPage1 = await listSupervisionAgencyOptions("inst-1", { page: 1, limit: 20 }, fake.db);
  assert.equal(agencyPage1.pagination.total, 150);
  assert.equal(agencyPage1.pagination.totalPages, 8);

  const collectedAgencies: string[] = [];
  for (let page = 1; page <= 8; page += 1) {
    const result = await listSupervisionAgencyOptions("inst-1", { page, limit: 20 }, fake.db);
    collectedAgencies.push(...result.items.map((item) => item.id));
  }
  assert.equal(collectedAgencies.length, 150);
  assert.equal(new Set(collectedAgencies).size, 150);
  assert.ok(collectedAgencies.includes("agency-149"));

  const agencyByCity = await listSupervisionAgencyOptions("inst-1", { search: "Ville Lointaine" }, fake.db);
  assert.deepEqual(agencyByCity.items.map((item) => item.id), ["agency-149"]);

  const agencyByCode = await listSupervisionAgencyOptions("inst-1", { search: "ag-150" }, fake.db);
  assert.deepEqual(agencyByCode.items.map((item) => item.id), ["agency-150"]);

  const otherAgencies = await listSupervisionAgencyOptions("inst-2", {}, fake.db);
  assert.equal(otherAgencies.pagination.total, 2);
  const leakedAgencySearch = await listSupervisionAgencyOptions("inst-1", { search: "Autreville" }, fake.db);
  assert.equal(leakedAgencySearch.pagination.total, 0);

  // Parametres invalides rejetes.
  for (const query of [{ page: 0 }, { page: 1.5 }, { limit: 0 }, { limit: Number.NaN }]) {
    await assert.rejects(
      listSupervisionAgentOptions("inst-1", query, fake.db),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      JSON.stringify(query),
    );
    await assert.rejects(
      listSupervisionAgencyOptions("inst-1", query, fake.db),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      JSON.stringify(query),
    );
  }
});
