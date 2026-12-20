import type { NextFunction, Request, Response } from "express";
import type { PlatformRole } from "../generated/prisma/enums.js";
import { ApiError } from "./errorHandler.js";
import {
  parseSessionCookie,
  resolveSession,
  SESSION_COOKIE_NAME,
} from "../services/authService.js";
import { prisma } from "../config/prisma.js";

export async function requireSession(
  request: Request,
  _response: Response,
  next: NextFunction,
) {
  try {
    const token = parseSessionCookie(request.headers.cookie);

    if (!token) {
      throw new ApiError(401, "Authentification requise.");
    }

    const resolved = await resolveSession(token);

    if (!resolved) {
      throw new ApiError(401, "Session invalide ou expiree.");
    }

    request.auth = {
      userId: resolved.user.id,
      sessionId: resolved.session.id,
      institutionId: resolved.institutionId,
      platformRole: resolved.user.platformRole,
      roleCodes: resolved.roleCodes,
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function requirePlatformRole(role: PlatformRole) {
  return (request: Request, _response: Response, next: NextFunction) => {
    if (request.auth?.platformRole !== role) {
      next(new ApiError(403, "Acces interdit."));
      return;
    }
    next();
  };
}

export function requireRole(roleCode: string | string[]) {
  const allowed = Array.isArray(roleCode) ? roleCode : [roleCode];
  return (request: Request, _response: Response, next: NextFunction) => {
    if (!request.auth?.roleCodes.some((code) => allowed.includes(code))) {
      next(new ApiError(403, "Acces interdit."));
      return;
    }
    next();
  };
}

export async function requireActiveInstitution(
  request: Request,
  _response: Response,
  next: NextFunction,
) {
  const institutionId = request.auth?.institutionId;

  if (!institutionId) {
    next(new ApiError(403, "Aucune institution associee."));
    return;
  }

  try {
    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { status: true },
    });

    if (!institution) {
      next(new ApiError(404, "Institution introuvable."));
      return;
    }

    if (institution.status === "SUSPENDED") {
      next(new ApiError(403, "Cette institution est suspendue."));
      return;
    }

    if (institution.status !== "ACTIVE") {
      next(new ApiError(403, "Cette institution n'est pas active."));
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}

export function clearSessionCookie(response: Response): void {
  response.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}
