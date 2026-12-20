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
import { getInstitutionAgentPerformance } from "../services/agentPerformanceService.js";
import { listInstitutionAuditLogs } from "../services/institutionAuditService.js";
import { getInstitutionReconciliation } from "../services/institutionReconciliationService.js";
import {
  getInstitutionBranding,
  resetInstitutionBranding,
  updateInstitutionBranding,
} from "../services/institutionBrandingService.js";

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
  "/performance/agents",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await getInstitutionAgentPerformance(institutionId, {
      search: optionalQueryString(request.query.search, "search"),
      agentId: optionalQueryString(request.query.agentId, "agentId"),
      agenceId: optionalQueryString(request.query.agenceId, "agenceId"),
      dateFrom: optionalQueryString(request.query.dateFrom, "dateFrom"),
      dateTo: optionalQueryString(request.query.dateTo, "dateTo"),
      page: paginationValue(request.query.page, "page", 1),
      limit: paginationValue(request.query.limit, "limit", 20),
    });
    response.status(200).json({ data: result });
  },
);

institutionSupervisionRouter.get(
  "/audit",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await listInstitutionAuditLogs(institutionId, {
      action: optionalQueryString(request.query.action, "action"),
      entity: optionalQueryString(request.query.entity, "entity"),
      actorId: optionalQueryString(request.query.actorId, "actorId"),
      search: optionalQueryString(request.query.search, "search"),
      dateFrom: optionalQueryString(request.query.dateFrom, "dateFrom"),
      dateTo: optionalQueryString(request.query.dateTo, "dateTo"),
      page: paginationValue(request.query.page, "page", 1),
      limit: paginationValue(request.query.limit, "limit", 20),
    });
    response.status(200).json({ data: result });
  },
);

institutionSupervisionRouter.get(
  "/reconciliation",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await getInstitutionReconciliation(institutionId, {
      search: optionalQueryString(request.query.search, "search"),
      signal: optionalQueryString(request.query.signal, "signal"),
      status: optionalQueryString(request.query.status, "status"),
      page: paginationValue(request.query.page, "page", 1),
      limit: paginationValue(request.query.limit, "limit", 20),
    });
    response.status(200).json({ data: result });
  },
);

institutionSupervisionRouter.get(
  "/branding",
  requireSession,
  requireRole(["RESPONSABLE_IMF", "AGENT_COLLECTEUR", "EPARGNANT"]),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    response.status(200).json({ data: await getInstitutionBranding(institutionId) });
  },
);

institutionSupervisionRouter.patch(
  "/branding",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const body = request.body && typeof request.body === "object" ? request.body : {};
    const result = await updateInstitutionBranding(
      institutionId,
      body,
      request.auth?.userId,
    );
    response.status(200).json({ data: result });
  },
);

institutionSupervisionRouter.post(
  "/branding/reset",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    rejectClientInstitutionId(request);
    const institutionId = institutionContext(request);
    const result = await resetInstitutionBranding(institutionId, request.auth?.userId);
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
