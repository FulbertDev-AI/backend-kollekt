import assert from "node:assert/strict";
import test from "node:test";
import type { InstitutionStatus, UserStatus } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  generateTemporaryPassword,
  getSaverAccessState,
  resetSaverPassword,
  setSaverAccessStatus,
  validateNewPassword,
  type SaverAccessDb,
} from "./saverAccessService.js";

type FakeSaver = {
  id: string;
  institutionId: string;
  clientCode: string;
  firstName: string;
  lastName: string;
  userId: string | null;
  user: { id: string; status: UserStatus; mustChangePassword: boolean; lastLoginAt: Date | null } | null;
};

function makeDb() {
  const institutions: Array<{ id: string; slug: string; status: InstitutionStatus }> = [
    { id: "inst-1", slug: "institution-un", status: "ACTIVE" },
    { id: "inst-2", slug: "institution-deux", status: "ACTIVE" },
    { id: "inst-suspended", slug: "institution-suspendue", status: "SUSPENDED" },
  ];
  const savers: FakeSaver[] = [
    {
      id: "saver-1", institutionId: "inst-1", clientCode: "EPG-000001", firstName: "Awa", lastName: "Test",
      userId: "user-1", user: { id: "user-1", status: "ACTIVE", mustChangePassword: false, lastLoginAt: null },
    },
    {
      id: "saver-2", institutionId: "inst-2", clientCode: "EPG-000002", firstName: "Koffi", lastName: "Autre",
      userId: "user-2", user: { id: "user-2", status: "ACTIVE", mustChangePassword: false, lastLoginAt: null },
    },
    {
      id: "saver-no-access", institutionId: "inst-1", clientCode: "EPG-000003", firstName: "Sans", lastName: "Acces",
      userId: null, user: null,
    },
  ];
  const sessions = [
    { id: "session-a", userId: "user-1", revokedAt: null as Date | null },
    { id: "session-b", userId: "user-1", revokedAt: null as Date | null },
  ];
  const audits: Array<{ action: string; details: Record<string, unknown> }> = [];

  const db = {
    institution: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        institutions.find((institution) => institution.id === where.id) ?? null,
    },
    epargnant: {
      findFirst: async ({ where }: { where: { id: string; institutionId: string } }) =>
        savers.find((saver) => saver.id === where.id && saver.institutionId === where.institutionId) ?? null,
    },
    user: {
      update: async ({ where, data }: { where: { id: string }; data: Partial<{ status: UserStatus; passwordHash: string; mustChangePassword: boolean }> }) => {
        const saver = savers.find((item) => item.user?.id === where.id);
        if (saver?.user) Object.assign(saver.user, data);
        return saver?.user;
      },
    },
    session: {
      updateMany: async ({ where, data }: { where: { userId: string; revokedAt: null }; data: { revokedAt: Date } }) => {
        let count = 0;
        for (const session of sessions) {
          if (session.userId === where.userId && session.revokedAt === null) {
            session.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    journalAudit: {
      create: async ({ data }: { data: { action: string; details: Record<string, unknown> } }) => {
        audits.push({ action: data.action, details: data.details });
        return data;
      },
    },
    $transaction: async <T>(callback: (tx: never) => Promise<T>): Promise<T> => callback(db as never),
  };

  return { database: db as unknown as SaverAccessDb, savers, sessions, audits };
}

test("mot de passe temporaire : robuste, classes variees et aleatoire injectable", () => {
  let seed = 7;
  const deterministicRandom = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % max;
  };
  const first = generateTemporaryPassword(deterministicRandom);
  assert.equal(first.length, 16);
  assert.match(first, /[A-Z]/);
  assert.match(first, /[a-z]/);
  assert.match(first, /\d/);
  assert.match(first, /[-_.!@#]/);
  const passwords = new Set(Array.from({ length: 20 }, () => generateTemporaryPassword()));
  assert.equal(passwords.size, 20);
});

test("validation du nouveau mot de passe", () => {
  assert.equal(validateNewPassword("Epargne2026!"), "Epargne2026!");
  for (const invalid of ["court1", "sanschiffre", "12345678", "aaaaaaaa", null, 12345678]) {
    assert.equal(validateNewPassword(invalid), null, String(invalid));
  }
});

test("etat d'acces : lecture du compte utilisateur", async () => {
  const world = makeDb();
  const state = await getSaverAccessState("inst-1", "saver-1", world.database);
  assert.deepEqual(state, {
    hasAccess: true,
    userStatus: "ACTIVE",
    mustChangePassword: false,
    lastLoginAt: null,
  });
  const noAccess = await getSaverAccessState("inst-1", "saver-no-access", world.database);
  assert.equal(noAccess.hasAccess, false);
});

test("acces epargnant : suspension, blocage et reactivation avec revocation", async () => {
  const world = makeDb();
  const suspended = await setSaverAccessStatus("inst-1", "saver-1", "suspend", "actor-1", world.database);
  assert.equal(suspended.status, "SUSPENDED");
  assert.equal(suspended.revokedSessions, 2);
  assert.equal(world.savers[0].user?.status, "SUSPENDED");
  assert.ok(world.sessions.every((session) => session.revokedAt !== null));
  assert.equal(world.audits[0].action, "SAVER_ACCESS_SUSPENDED");

  const reactivated = await setSaverAccessStatus("inst-1", "saver-1", "reactivate", "actor-1", world.database);
  assert.equal(reactivated.status, "ACTIVE");
  assert.equal(world.audits[1].action, "SAVER_ACCESS_REACTIVATED");

  const blocked = await setSaverAccessStatus("inst-1", "saver-1", "block", "actor-1", world.database);
  assert.equal(blocked.status, "INACTIVE");
  assert.equal(world.audits[2].action, "SAVER_ACCESS_BLOCKED");

  await assert.rejects(
    () => setSaverAccessStatus("inst-1", "saver-2", "suspend", undefined, world.database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
  await assert.rejects(
    () => setSaverAccessStatus("inst-1", "saver-no-access", "suspend", undefined, world.database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 409,
  );
});

test("reinitialisation du mot de passe : hash, changement obligatoire et sessions revoquees", async () => {
  const world = makeDb();
  const result = await resetSaverPassword("inst-1", "saver-1", "actor-1", world.database, {
    generatePassword: () => "TempPass2026!",
    hashPassword: async (password) => `hashed:${password}`,
  });
  assert.equal(result.temporaryPassword, "TempPass2026!");
  assert.equal(result.revokedSessions, 2);
  assert.equal(world.savers[0].user?.mustChangePassword, true);
  assert.equal(world.savers[0].user?.status, "ACTIVE");
  assert.ok(world.sessions.every((session) => session.revokedAt !== null));
  const audit = world.audits.find((entry) => entry.action === "SAVER_PASSWORD_RESET");
  assert.ok(audit);
  assert.ok(!JSON.stringify(audit).includes("TempPass2026!"));
});

test("institution suspendue : gestion d'acces refusee", async () => {
  const world = makeDb();
  await assert.rejects(
    () => setSaverAccessStatus("inst-suspended", "saver-1", "suspend", undefined, world.database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 403,
  );
});
