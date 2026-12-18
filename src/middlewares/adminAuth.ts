import type { NextFunction, Request, Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { ApiError } from "./errorHandler.js";

export function requireAdminKey(
  request: Request,
  _response: Response,
  next: NextFunction,
) {
  const configuredKey = process.env.KOLLEKT_ADMIN_API_KEY?.trim();

  if (!configuredKey) {
    throw new ApiError(503, "La cle administrateur n'est pas configuree.");
  }

  const suppliedKey = request.header("x-kollekt-admin-key");

  if (!suppliedKey) {
    throw new ApiError(401, "Cle administrateur requise.");
  }

  const configuredBuffer = Buffer.from(configuredKey);
  const suppliedBuffer = Buffer.from(suppliedKey);

  const matches =
    configuredBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(configuredBuffer, suppliedBuffer);

  if (!matches) {
    throw new ApiError(401, "Cle administrateur invalide.");
  }

  next();
}
