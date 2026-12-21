import argon2 from "argon2";
import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../middlewares/errorHandler.js";
import { changeSaverPassword, type SaverPasswordDb } from "./saverPasswordService.js";

async function makeDb() {
  const passwordHash = await argon2.hash("TempPass2026!", { type: argon2.argon2id });
  const saver = { id: "saver-1", institutionId: "inst-1", userId: "user-1" };
  const user = { id: "user-1", passwordHash, mustChangePassword: true };
  const sessions = [
    { id: "session-current", userId: "user-1", revokedAt: null as Date | null },
    { id: "session-other", userId: "user-1", revokedAt: null as Date | null },
  ];
  const audits: Array<{ action: string; details: Record<string, unknown> }> = [];
  const db = {
    epargnant: {
      findFirst: async ({ where }: { where: { id: string; institutionId: string } }) =>
        saver.id === where.id && saver.institutionId === where.institutionId ? saver : null,
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        user.id === where.id ? { passwordHash: user.passwordHash } : null,
      update: async ({ data }: { data: { passwordHash: string; mustChangePassword: false } }) => {
        user.passwordHash = data.passwordHash;
        user.mustChangePassword = data.mustChangePassword;
        return user;
      },
    },
    session: {
      updateMany: async ({ where, data }: { where: { userId: string; revokedAt: null; id: { not: string } }; data: { revokedAt: Date } }) => {
        let count = 0;
        for (const session of sessions) {
          if (session.userId === where.userId && session.revokedAt === null && session.id !== where.id.not) {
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
  };
  return { database: db as unknown as SaverPasswordDb, user, sessions, audits };
}

const options = {
  hashPassword: async (password: string) => `hashed:${password}`,
  now: () => new Date("2026-12-21T10:00:00Z"),
};

test("changement de mot de passe epargnant : succes, revocation des autres sessions et audit sans secret", async () => {
  const world = await makeDb();
  const result = await changeSaverPassword(
    "inst-1", "saver-1", "session-current", "user-1",
    { currentPassword: "TempPass2026!", newPassword: "Perso2026!", confirmPassword: "Perso2026!" },
    world.database,
    options,
  );
  assert.equal(result.revokedSessions, 1);
  assert.equal(world.user.passwordHash, "hashed:Perso2026!");
  assert.equal(world.user.mustChangePassword, false);
  assert.equal(world.sessions[0].revokedAt, null);
  assert.ok(world.sessions[1].revokedAt);
  assert.equal(world.audits[0].action, "SAVER_PASSWORD_CHANGED");
  assert.ok(!JSON.stringify(world.audits).includes("Perso2026!"));
});

test("changement de mot de passe epargnant : ancien mot de passe faux", async () => {
  const world = await makeDb();
  await assert.rejects(
    () => changeSaverPassword("inst-1", "saver-1", "session-current", undefined, { currentPassword: "Faux2026!", newPassword: "Perso2026!", confirmPassword: "Perso2026!" }, world.database, options),
    (error: unknown) => error instanceof ApiError && error.statusCode === 401,
  );
});

test("changement de mot de passe epargnant : nouveau mot de passe invalide ou confirmation differente", async () => {
  const world = await makeDb();
  const cases = [
    { currentPassword: "TempPass2026!", newPassword: "court", confirmPassword: "court" },
    { currentPassword: "TempPass2026!", newPassword: "sanschiffre", confirmPassword: "sanschiffre" },
    { currentPassword: "TempPass2026!", newPassword: "TempPass2026!", confirmPassword: "TempPass2026!" },
    { currentPassword: "TempPass2026!", newPassword: "Perso2026!", confirmPassword: "Autre2026!" },
  ];
  for (const input of cases) {
    await assert.rejects(
      () => changeSaverPassword("inst-1", "saver-1", "session-current", undefined, input, world.database, options),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      JSON.stringify(input),
    );
  }
});

test("changement de mot de passe epargnant : autre institution introuvable", async () => {
  const world = await makeDb();
  await assert.rejects(
    () => changeSaverPassword("inst-2", "saver-1", "session-current", undefined, { currentPassword: "TempPass2026!", newPassword: "Perso2026!", confirmPassword: "Perso2026!" }, world.database, options),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
});
