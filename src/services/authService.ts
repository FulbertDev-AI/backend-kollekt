import argon2 from "argon2";
import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";

export const SESSION_COOKIE_NAME = "kollekt_session";
export const SESSION_MAX_AGE_SECONDS = Number(process.env.SESSION_MAX_AGE_SECONDS ?? 43200);
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function hashIdentifier(value: string): string {
  return createHash("sha256").update(normalizeEmail(value)).digest("hex");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function getClientIp(request: Request): string | undefined {
  const forwarded = request.header("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim();
  }
  return request.ip;
}

function genericLoginError(): ApiError {
  return new ApiError(401, "Identifiant ou mot de passe incorrect.");
}

export async function authenticateCredentials(
  request: Request,
  identifier: string,
  password: string,
) {
  const normalizedIdentifier = identifier.trim();
  const fingerprint = hashIdentifier(normalizedIdentifier);
  const ipAddress = getClientIp(request);
  const userAgent = request.header("user-agent");

  const recentFailures = await prisma.authenticationAttempt.count({
    where: {
      identifierFingerprint: fingerprint,
      success: false,
      createdAt: { gte: new Date(Date.now() - LOCK_DURATION_MS) },
    },
  });

  if (recentFailures >= MAX_FAILED_LOGIN_ATTEMPTS) {
    await prisma.authenticationAttempt.create({
      data: {
        identifierFingerprint: fingerprint,
        success: false,
        ipAddress,
        userAgent,
      },
    });
    throw new ApiError(429, "Trop de tentatives. Reessayez dans quelques minutes.");
  }

  const isEmailIdentifier = normalizedIdentifier.includes("@");
  let saverInstitutionId: string | undefined;
  let user;

  if (isEmailIdentifier) {
    user = await prisma.user.findUnique({
      where: { email: normalizeEmail(normalizedIdentifier) },
      include: {
        memberships: {
          include: {
            institution: true,
            role: true,
          },
        },
      },
    });
  } else {
    // Reference client : unique globalement depuis la migration saver_common_auth.
    const saver = await prisma.epargnant.findUnique({
      where: { clientCode: normalizedIdentifier.toUpperCase() },
      select: { institutionId: true, userId: true, status: true },
    });
    if (saver?.userId && saver.status === "ACTIVE") {
      saverInstitutionId = saver.institutionId;
      user = await prisma.user.findUnique({
        where: { id: saver.userId },
        include: {
          memberships: {
            include: {
              institution: true,
              role: true,
            },
          },
        },
      });
    } else {
      user = null;
    }
  }

  if (saverInstitutionId && user) {
    const saverMembership = user.memberships.find(
      (membership) => membership.institutionId === saverInstitutionId
        && membership.role.code === "EPARGNANT",
    );
    if (!saverMembership || saverMembership.institution.status !== "ACTIVE") {
      user = null;
    }
  }

  if (!user || user.status !== "ACTIVE") {
    await prisma.authenticationAttempt.create({
      data: {
        identifierFingerprint: fingerprint,
        success: false,
        ipAddress,
        userAgent,
      },
    });
    throw genericLoginError();
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await prisma.authenticationAttempt.create({
      data: {
        identifierFingerprint: fingerprint,
        userId: user.id,
        success: false,
        ipAddress,
        userAgent,
      },
    });
    throw new ApiError(429, "Trop de tentatives. Reessayez dans quelques minutes.");
  }

  let passwordValid = false;
  try {
    passwordValid = await argon2.verify(user.passwordHash, password);
  } catch {
    passwordValid = false;
  }

  if (!passwordValid) {
    const failedAttempts = user.failedLoginAttempts + 1;
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: failedAttempts,
          lockedUntil: failedAttempts >= MAX_FAILED_LOGIN_ATTEMPTS
            ? new Date(Date.now() + LOCK_DURATION_MS)
            : null,
        },
      }),
      prisma.authenticationAttempt.create({
        data: {
          institutionId: user.memberships[0]?.institutionId,
          identifierFingerprint: fingerprint,
          userId: user.id,
          success: false,
          ipAddress,
          userAgent,
        },
      }),
    ]);

    if (failedAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
      throw new ApiError(429, "Trop de tentatives. Reessayez dans quelques minutes.");
    }
    throw genericLoginError();
  }

  const activeMemberships = user.memberships;

  const institutionId = saverInstitutionId ?? (activeMemberships.length === 1
    ? activeMemberships[0].institutionId
    : null);

  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);

  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.session.create({
      data: {
        userId: user.id,
        institutionId,
        tokenHash,
        expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
        ipAddress,
        userAgent,
        lastUsedAt: new Date(),
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    await tx.authenticationAttempt.create({
      data: {
        institutionId,
        identifierFingerprint: fingerprint,
        userId: user.id,
        success: true,
        ipAddress,
        userAgent,
      },
    });

    return created;
  });

  const platformAdmin = user.platformRole === "SUPER_ADMIN";
  const roleCodes = activeMemberships.map((membership) => membership.role.code);

  let redirectTo = "/connexion";
  if (platformAdmin) {
    redirectTo = "/administration";
  } else if (roleCodes.includes("RESPONSABLE_IMF")) {
    redirectTo = "/institution";
  } else if (roleCodes.includes("AGENT_COLLECTEUR")) {
    redirectTo = "/collecte";
  } else if (roleCodes.includes("EPARGNANT")) {
    redirectTo = "/espace";
  }

  return {
    token,
    session,
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      platformRole: user.platformRole,
      roleCodes,
      institutionId,
      institutionName: activeMemberships[0]?.institution.name ?? null,
    },
    mustChangePassword: user.mustChangePassword,
    redirectTo,
  };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  await prisma.session.updateMany({
    where: {
      tokenHash,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}

export function parseSessionCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;

  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return undefined;
}

export async function resolveSession(token: string) {
  const tokenHash = hashSessionToken(token);
  const session = await prisma.session.findFirst({
    where: {
      tokenHash,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    include: {
      user: {
        include: {
          memberships: {
            include: {
              institution: true,
              role: true,
            },
          },
        },
      },
    },
  });

  if (!session || session.user.status !== "ACTIVE") {
    return null;
  }

  const activeMemberships = session.user.memberships;
  const roleCodes = activeMemberships.map((membership) => membership.role.code);

  await prisma.session.update({
    where: { id: session.id },
    data: { lastUsedAt: new Date() },
  });

  return {
    session,
    user: session.user,
    institutionId: session.institutionId,
    roleCodes,
  };
}
