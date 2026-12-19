import { Router, type Request, type Response } from "express";
import { requireRole, requireSession } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  getInstitutionDashboard,
  getInstitutionOperationDetail,
  listInstitutionOperations,
  listSupervisionAgentOptions,
  listSupervisionAgencyOptions,
} from "../services/institutionSupervisionService.js";

export const institutionSupervisionRouter = Router();

function institutionContext(request: Request) {
  const institutionId = request.auth?.institutionId;
  if (!institutionId) {
    throw new ApiError(403, "Aucune institution associee.");
  }
  return institutionId;
}

function rejectClientInstitutionId(request: Request) {
  if (request.query.institutionId !== undefined) {
    throw new ApiError(400, "Le parametre institutionId n'est pas autorise.");
  }
  if (
    request.body
    && typeof request.body === "object"
    && Object.prototype.hasOwnProperty.call(request.body, "institutionId")
  ) {
    throw new ApiError(400, "Le parametre institutionId n'est pas autorise.");
  }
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

institutionSupervisionRouter.get(
  "/dashboard",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await getInstitutionDashboard(institutionId, {
      dateFrom: optionalQueryString(request.query.dateFrom, "dateFrom"),
      dateTo: optionalQueryString(request.query.dateTo, "dateTo"),
    });
    response.status(200).json({ data: result });
  },
);

institutionSupervisionRouter.get(
  "/operations",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await listInstitutionOperations(institutionId, {
      search: optionalQueryString(request.query.search, "search"),
      agentId: optionalQueryString(request.query.agentId, "agentId"),
      agenceId: optionalQueryString(request.query.agenceId, "agenceId"),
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

institutionSupervisionRouter.get(
  "/supervision/agents",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await listSupervisionAgentOptions(institutionId, {
      search: optionalQueryString(request.query.search, "search"),
      page: paginationValue(request.query.page, "page", 1),
      limit: paginationValue(request.query.limit, "limit", 20),
    });
    response.status(200).json({ data: result });
  },
);

institutionSupervisionRouter.get(
  "/supervision/agencies",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await listSupervisionAgencyOptions(institutionId, {
      search: optionalQueryString(request.query.search, "search"),
      page: paginationValue(request.query.page, "page", 1),
      limit: paginationValue(request.query.limit, "limit", 20),
    });
    response.status(200).json({ data: result });
  },
);

institutionSupervisionRouter.get(
  "/operations/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await getInstitutionOperationDetail(
      institutionId,
      String(request.params.id),
    );
    response.status(200).json({ data: result });
  },
);
