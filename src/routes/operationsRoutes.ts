import { Router, type Request, type Response } from "express";
import { requireRole, requireSession } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { listAgentOperations } from "../services/agentOperationsService.js";

export const operationsAgentRouter = Router();

function agentContext(request: Request) {
  const institutionId = request.auth?.institutionId;
  const agentUserId = request.auth?.userId;
  if (!institutionId || !agentUserId) {
    throw new ApiError(403, "Aucune institution ou aucun agent associe.");
  }
  return { institutionId, agentUserId };
}

function optionalQueryString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new ApiError(400, `Parametre ${name} invalide.`);
  }
  return value;
}

function paginationValue(value: unknown, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new ApiError(400, `Parametre ${name} invalide.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ApiError(400, `Parametre ${name} invalide.`);
  }
  return parsed;
}

operationsAgentRouter.get(
  "/",
  requireSession,
  requireRole("AGENT_COLLECTEUR"),
  async (request: Request, response: Response) => {
    const { institutionId, agentUserId } = agentContext(request);
    const result = await listAgentOperations(institutionId, agentUserId, {
      search: optionalQueryString(request.query.search, "search"),
      type: optionalQueryString(request.query.type, "type"),
      status: optionalQueryString(request.query.status, "status"),
      dateFrom: optionalQueryString(request.query.dateFrom, "dateFrom"),
      dateTo: optionalQueryString(request.query.dateTo, "dateTo"),
      page: paginationValue(request.query.page, "page", 1),
      limit: paginationValue(request.query.limit, "limit", 20),
    });
    response.status(200).json({ data: result });
  },
);
