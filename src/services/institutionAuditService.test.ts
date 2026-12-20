import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../middlewares/errorHandler.js";
import { getDailyClosePeriod } from "./dailyCloseService.js";
import {
  listInstitutionAuditLogs,
  type InstitutionAuditDb,
  type InstitutionAuditRecord,
} from "./institutionAuditService.js";

type FakeLog = Omit<InstitutionAuditRecord, "user"> & { user: InstitutionAuditRecord["user"] };

function valueAt(row: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (!value || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[key];
  }, row);
}

function matches(row: unknown, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR" && Array.isArray(expected)) {
      return expected.some((clause) => matches(row, clause as Record<string, unknown>));
    }
    const actual = valueAt(row, key);
    if (expected && typeof expected === "object") {
      const clause = expected as Record<string, unknown>;
      if (clause.contains !== undefined && typeof actual === "string") {
        const needle = clause.mode === "insensitive"
          ? String(clause.contains).toLowerCase()
          : String(clause.contains);
        const haystack = clause.mode === "insensitive" ? actual.toLowerCase() : actual;
        return haystack.includes(needle);
      }
      if (clause.gte instanceof Date || clause.lt instanceof Date) {
        if (!(actual instanceof Date)) return false;
        if (clause.gte instanceof Date && actual.getTime() < clause.gte.getTime()) return false;
        if (clause.lt instanceof Date && actual.getTime() >= clause.lt.getTime()) return false;
        return true;
      }
      if (actual && typeof actual === "object") {
        return matches(actual, clause);
      }
    }
    return actual === expected;
  });
}

function makeDb(logs: FakeLog[]): InstitutionAuditDb {
  return {
    journalAudit: {
      findMany: async ({ where, skip, take }) => {
        const found = logs
          .filter((log) => matches(log, where))
          .sort((left, right) => (
            right.createdAt.getTime() - left.createdAt.getTime() || left.id.localeCompare(right.id)
          ));
        const slice = skip !== undefined || take !== undefined
          ? found.slice(skip ?? 0, (skip ?? 0) + (take ?? found.length))
          : found;
        return slice;
      },
      count: async ({ where }) => logs.filter((log) => matches(log, where)).length,
      groupBy: async ({ where }) => {
        const actions = new Set(
          logs.filter((log) => matches(log, where)).map((log) => log.action),
        );
        return [...actions].map((action) => ({ action }));
      },
    },
  };
}

function makeWorld() {
  const start = getDailyClosePeriod("2026-12-18").start;
  const logs: FakeLog[] = [];
  for (let index = 1; index <= 150; index += 1) {
    const action = index % 2 === 0 ? "AGENT_UPDATED" : "DEPOSIT_CONFIRMED";
    logs.push({
      id: `log-${String(index).padStart(3, "0")}`,
      institutionId: "inst-1",
      userId: index <= 10 ? "user-a" : "user-b",
      action,
      entity: index % 2 === 0 ? "Agent" : "Transaction",
      entityId: `entity-${index}`,
      details: { value: index },
      createdAt: new Date(start.getTime() + index * 60_000),
      user: {
        id: index <= 10 ? "user-a" : "user-b",
        email: index <= 10 ? "responsable@test.tg" : "agent@test.tg",
        firstName: index <= 10 ? "Responsable" : "Agent",
        lastName: "Test",
      },
    });
  }
  logs.push({
    id: "log-other",
    institutionId: "inst-2",
    userId: "user-other",
    action: "AGENCY_CREATED",
    entity: "Agence",
    entityId: "entity-other",
    details: null,
    createdAt: new Date(start.getTime() + 200 * 60_000),
    user: { id: "user-other", email: "other@test.tg", firstName: "Autre", lastName: "Institution" },
  });
  return logs;
}

test("journal audit : liste paginee au-dela de 100, actions disponibles et tri recent", async () => {
  const result = await listInstitutionAuditLogs("inst-1", {}, makeDb(makeWorld()));
  assert.equal(result.pagination.total, 150);
  assert.equal(result.items.length, 20);
  assert.equal(result.items[0].id, "log-150");
  assert.deepEqual(result.actions, ["AGENT_UPDATED", "DEPOSIT_CONFIRMED"]);
  assert.equal(result.items[0].actor?.email, "agent@test.tg");

  const lastPage = await listInstitutionAuditLogs(
    "inst-1",
    { page: 8, limit: 20 },
    makeDb(makeWorld()),
  );
  assert.equal(lastPage.items.length, 10);
  assert.equal(lastPage.items[0].id, "log-010");

  const bounded = await listInstitutionAuditLogs("inst-1", { limit: 500 }, makeDb(makeWorld()));
  assert.equal(bounded.pagination.limit, 100);
});

test("journal audit : filtres action, entite, acteur, recherche et periode", async () => {
  const database = makeDb(makeWorld());
  const byAction = await listInstitutionAuditLogs("inst-1", { action: "DEPOSIT_CONFIRMED" }, database);
  assert.equal(byAction.pagination.total, 75);
  const byEntity = await listInstitutionAuditLogs("inst-1", { entity: "Agent" }, database);
  assert.equal(byEntity.pagination.total, 75);
  const byActor = await listInstitutionAuditLogs("inst-1", { actorId: "user-a" }, database);
  assert.equal(byActor.pagination.total, 10);
  const bySearch = await listInstitutionAuditLogs("inst-1", { search: "entity-149" }, database);
  assert.equal(bySearch.pagination.total, 1);
  assert.equal(bySearch.items[0].entityId, "entity-149");
  const byActorSearch = await listInstitutionAuditLogs("inst-1", { search: "responsable@test.tg" }, database);
  assert.equal(byActorSearch.pagination.total, 10);
  const byDate = await listInstitutionAuditLogs(
    "inst-1",
    { dateFrom: "2026-12-19", dateTo: "2026-12-19" },
    database,
  );
  assert.equal(byDate.pagination.total, 0);
  assert.deepEqual(byDate.actions, ["AGENT_UPDATED", "DEPOSIT_CONFIRMED"]);
});

test("journal audit : isolation inter-institution et refus des parametres invalides", async () => {
  const database = makeDb(makeWorld());
  const other = await listInstitutionAuditLogs("inst-2", {}, database);
  assert.equal(other.pagination.total, 1);
  assert.equal(other.items[0].action, "AGENCY_CREATED");

  await assert.rejects(
    () => listInstitutionAuditLogs(
      "inst-1",
      { dateFrom: "2026-12-19", dateTo: "2026-12-18" },
      database,
    ),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
  await assert.rejects(
    () => listInstitutionAuditLogs("inst-1", { dateFrom: "2026-12-32" }, database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
  await assert.rejects(
    () => listInstitutionAuditLogs("inst-1", { page: 0 }, database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 400,
  );
});
