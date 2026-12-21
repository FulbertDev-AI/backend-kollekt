import argon2 from "argon2";
import { randomInt } from "node:crypto";
import { prisma } from "../config/prisma.js";
import type { InstitutionStatus, UserStatus } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";

const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const PASSWORD_SYMBOLS = "-_.!@#";

export function generateTemporaryPassword(random: (max: number) => number = randomInt): string {
  const chars: string[] = [];
  for (let index = 0; index < 12; index += 1) {
    chars.push(PASSWORD_ALPHABET[random(PASSWORD_ALPHABET.length)]);
  }
  chars.push("23456789"[random(8)]);
  chars.push("ABCDEFGHJKLMNPQRSTUVWXYZ"[random(24)]);
  chars.push("abcdefghijkmnopqrstuvwxyz"[random(24)]);
  chars.push(PASSWORD_SYMBOLS[random(PASSWORD_SYMBOLS.length)]);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = random(index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  return chars.join("");
}

export function validateNewPassword(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const password = value;
  if (password.length < 8 || password.length > 128) return null;
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return null;
  if (/^(.)\1+$/.test(password)) return null;
  if (["password", "motdepasse", "12345678", "azertyui"].includes(password.toLowerCase())) return null;
  return password;
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

type AccessUser = {
  id: string;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
};

type AccessSaver = {
  id: string;
  clientCode: string;
  firstName: string;
  lastName: string;
  institutionId: string;
  userId: string | null;
  user: AccessUser | null;
};

export type SaverAccessDb = {
  institution: {
    findUnique(args: {
      where: { id: string };
      select: { id: true; slug: true; status: true };
    }): Promise<{ id: string; slug: string; status: InstitutionStatus } | null>;
  };
  epargnant: {
    findFirst(args: {
      where: { id: string; institutionId: string };
      select: Record<string, unknown>;
    }): Promise<AccessSaver | null>;
  };
  user: {
    update(args: {
      where: { id: string };
      data: {
        status?: UserStatus;
        passwordHash?: string;
        mustChangePassword?: boolean;
        failedLoginAttempts?: number;
        lockedUntil?: Date | null;
      };
    }): Promise<unknown>;
  };
  session: {
    updateMany(args: {
      where: { userId: string; revokedAt: null };
      data: { revokedAt: Date };
    }): Promise<{ count: number }>;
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
  $transaction<T>(callback: (tx: SaverAccessDb) => Promise<T>): Promise<T>;
};

export type SaverAccessState = {
  hasAccess: boolean;
  userStatus: UserStatus | null;
  mustChangePassword: boolean | null;
  lastLoginAt: Date | null;
};

async function loadAccessSaver(
  tx: SaverAccessDb,
  institutionId: string,
  saverId: string,
): Promise<AccessSaver> {
  const saver = await tx.epargnant.findFirst({
    where: { id: saverId, institutionId },
    select: {
      id: true,
      clientCode: true,
      firstName: true,
      lastName: true,
      institutionId: true,
      userId: true,
      user: { select: { id: true, status: true, mustChangePassword: true, lastLoginAt: true } },
    },
  });
  if (!saver) throw new ApiError(404, "Epargnant introuvable dans cette institution.");
  return saver;
}

async function requireActiveInstitution(tx: SaverAccessDb, institutionId: string) {
  const institution = await tx.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, slug: true, status: true },
  });
  if (!institution) throw new ApiError(404, "Institution introuvable.");
  if (institution.status !== "ACTIVE") {
    throw new ApiError(403, "L'institution n'est pas active.");
  }
  return institution;
}

export async function getSaverAccessState(
  institutionId: string,
  saverId: string,
  database: SaverAccessDb = prisma as unknown as SaverAccessDb,
): Promise<SaverAccessState> {
  return database.$transaction(async (tx) => {
    const saver = await loadAccessSaver(tx, institutionId, saverId);
    return {
      hasAccess: Boolean(saver.userId && saver.user),
      userStatus: saver.user?.status ?? null,
      mustChangePassword: saver.user ? saver.user.mustChangePassword : null,
      lastLoginAt: saver.user?.lastLoginAt ?? null,
    };
  });
}

export type SaverAccessAction = "suspend" | "reactivate" | "block";

const accessActionAudit: Record<SaverAccessAction, { action: string; status: UserStatus }> = {
  suspend: { action: "SAVER_ACCESS_SUSPENDED", status: "SUSPENDED" },
  reactivate: { action: "SAVER_ACCESS_REACTIVATED", status: "ACTIVE" },
  block: { action: "SAVER_ACCESS_BLOCKED", status: "INACTIVE" },
};

export async function setSaverAccessStatus(
  institutionId: string,
  saverId: string,
  action: SaverAccessAction,
  actorUserId: string | undefined,
  database: SaverAccessDb = prisma as unknown as SaverAccessDb,
  now: () => Date = () => new Date(),
) {
  return database.$transaction(async (tx) => {
    await requireActiveInstitution(tx, institutionId);
    const saver = await loadAccessSaver(tx, institutionId, saverId);
    if (!saver.userId || !saver.user) {
      throw new ApiError(409, "Aucun compte d'acces numerique pour cet epargnant.");
    }
    const target = accessActionAudit[action];
    if (saver.user.status === target.status) {
      throw new ApiError(409, "L'acces numerique a deja ce statut.");
    }
    await tx.user.update({
      where: { id: saver.userId },
      data: { status: target.status },
    });
    let revokedSessions = 0;
    if (target.status !== "ACTIVE") {
      const revoked = await tx.session.updateMany({
        where: { userId: saver.userId, revokedAt: null },
        data: { revokedAt: now() },
      });
      revokedSessions = revoked.count;
    }
    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: target.action,
        entity: "Epargnant",
        entityId: saver.id,
        details: {
          saverUserId: saver.userId,
          previousStatus: saver.user.status,
          newStatus: target.status,
          revokedSessions,
        },
      },
    });
    return { saverId: saver.id, status: target.status, revokedSessions };
  });
}

export type ResetSaverPasswordResult = {
  saverId: string;
  clientCode: string;
  displayName: string;
  institutionSlug: string;
  temporaryPassword: string;
  revokedSessions: number;
};

export async function resetSaverPassword(
  institutionId: string,
  saverId: string,
  actorUserId: string | undefined,
  database: SaverAccessDb = prisma as unknown as SaverAccessDb,
  options: {
    generatePassword?: () => string;
    hashPassword?: (password: string) => Promise<string>;
    now?: () => Date;
  } = {},
): Promise<ResetSaverPasswordResult> {
  const generatePassword = options.generatePassword ?? generateTemporaryPassword;
  const hash = options.hashPassword ?? hashPassword;
  const now = options.now ?? (() => new Date());

  return database.$transaction(async (tx) => {
    const institution = await requireActiveInstitution(tx, institutionId);
    const saver = await loadAccessSaver(tx, institutionId, saverId);
    if (!saver.userId || !saver.user) {
      throw new ApiError(409, "Aucun compte d'acces numerique pour cet epargnant.");
    }

    const temporaryPassword = generatePassword();
    const passwordHash = await hash(temporaryPassword);
    await tx.user.update({
      where: { id: saver.userId },
      data: {
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    const revoked = await tx.session.updateMany({
      where: { userId: saver.userId, revokedAt: null },
      data: { revokedAt: now() },
    });
    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "SAVER_PASSWORD_RESET",
        entity: "Epargnant",
        entityId: saver.id,
        details: { saverUserId: saver.userId, revokedSessions: revoked.count },
      },
    });

    return {
      saverId: saver.id,
      clientCode: saver.clientCode,
      displayName: `${saver.firstName} ${saver.lastName}`,
      institutionSlug: institution.slug,
      temporaryPassword,
      revokedSessions: revoked.count,
    };
  });
}
