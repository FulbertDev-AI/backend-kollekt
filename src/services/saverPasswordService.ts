import argon2 from "argon2";
import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { hashPassword, validateNewPassword } from "./saverAccessService.js";

export type SaverPasswordDb = {
  epargnant: {
    findFirst(args: {
      where: { id: string; institutionId: string };
      select: { id: true; userId: true };
    }): Promise<{ id: string; userId: string | null } | null>;
  };
  user: {
    findUnique(args: {
      where: { id: string };
      select: { passwordHash: true };
    }): Promise<{ passwordHash: string } | null>;
    update(args: {
      where: { id: string };
      data: { passwordHash: string; mustChangePassword: false };
    }): Promise<unknown>;
  };
  session: {
    updateMany(args: {
      where: { userId: string; revokedAt: null; id: { not: string } };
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
};

export type SaverPasswordChangeInput = {
  currentPassword?: unknown;
  newPassword?: unknown;
  confirmPassword?: unknown;
};

export async function changeSaverPassword(
  institutionId: string,
  saverId: string,
  currentSessionId: string,
  actorUserId: string | undefined,
  input: SaverPasswordChangeInput,
  database: SaverPasswordDb = prisma as unknown as SaverPasswordDb,
  options: { hashPassword?: (password: string) => Promise<string>; now?: () => Date } = {},
) {
  const hash = options.hashPassword ?? hashPassword;
  const now = options.now ?? (() => new Date());

  const currentPassword = typeof input.currentPassword === "string" ? input.currentPassword : "";
  if (!currentPassword) {
    throw new ApiError(400, "Le mot de passe actuel est requis.");
  }
  const newPassword = validateNewPassword(input.newPassword);
  if (!newPassword) {
    throw new ApiError(400, "Le nouveau mot de passe doit contenir au moins 8 caracteres, avec lettres et chiffres.");
  }
  if (input.confirmPassword !== newPassword) {
    throw new ApiError(400, "La confirmation du nouveau mot de passe ne correspond pas.");
  }
  if (newPassword === currentPassword) {
    throw new ApiError(400, "Le nouveau mot de passe doit etre different de l'ancien.");
  }

  const saver = await database.epargnant.findFirst({
    where: { id: saverId, institutionId },
    select: { id: true, userId: true },
  });
  if (!saver || !saver.userId) {
    throw new ApiError(404, "Epargnant introuvable.");
  }

  const user = await database.user.findUnique({
    where: { id: saver.userId },
    select: { passwordHash: true },
  });
  if (!user) throw new ApiError(404, "Compte introuvable.");

  let valid = false;
  try {
    valid = await argon2.verify(user.passwordHash, currentPassword);
  } catch {
    valid = false;
  }
  if (!valid) throw new ApiError(401, "Mot de passe actuel incorrect.");

  const passwordHash = await hash(newPassword);
  await database.user.update({
    where: { id: saver.userId },
    data: { passwordHash, mustChangePassword: false },
  });
  const revoked = await database.session.updateMany({
    where: { userId: saver.userId, revokedAt: null, id: { not: currentSessionId } },
    data: { revokedAt: now() },
  });
  await database.journalAudit.create({
    data: {
      institutionId,
      userId: actorUserId,
      action: "SAVER_PASSWORD_CHANGED",
      entity: "Epargnant",
      entityId: saver.id,
      details: { revokedSessions: revoked.count },
    },
  });

  return { changed: true, revokedSessions: revoked.count };
}
