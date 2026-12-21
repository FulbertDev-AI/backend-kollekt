import { Router, type Request, type Response } from "express";
import { requireSaverAccess, requireSession } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  getSaverDashboard,
  getSaverOperationDetail,
  getSaverProfile,
  listSaverAccounts,
  listSaverOperations,
  updateSaverProfile,
} from "../services/saverEspaceService.js";
import { changeSaverPassword } from "../services/saverPasswordService.js";

export const saverEspaceRouter = Router();

function saverContext(request: Request) {
  if (!request.saver) throw new ApiError(403, "Acces epargnant indisponible.");
  return request.saver;
}

function rejectClientIdentity(request: Request) {
  const forbidden = ["institutionId", "saverId", "epargnantId", "userId"];
  for (const key of forbidden) {
    if (request.query[key] !== undefined) {
      throw new ApiError(400, `Le parametre ${key} n'est pas autorise.`);
    }
    if (request.body && typeof request.body === "object" && Object.prototype.hasOwnProperty.call(request.body, key)) {
      throw new ApiError(400, `Le parametre ${key} n'est pas autorise.`);
    }
  }
}

function optionalQueryString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ApiError(400, `Parametre ${name} invalide.`);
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

saverEspaceRouter.use(requireSession);

saverEspaceRouter.get(
  "/me",
  requireSaverAccess({ allowPendingPinChange: true }),
  async (request: Request, response: Response) => {
    const saver = saverContext(request);
    response.status(200).json({
      data: {
        id: saver.id,
        clientCode: saver.clientCode,
        firstName: saver.firstName,
        lastName: saver.lastName,
        mustChangePassword: saver.mustChangePassword,
        institution: saver.institution,
      },
    });
  },
);

saverEspaceRouter.post(
  "/password",
  requireSaverAccess({ allowPendingPinChange: true }),
  async (request: Request, response: Response) => {
    rejectClientIdentity(request);
    const saver = saverContext(request);
    const result = await changeSaverPassword(
      saver.institutionId,
      saver.id,
      request.auth?.sessionId ?? "",
      request.auth?.userId,
      request.body ?? {},
    );
    response.status(200).json({ data: result });
  },
);

saverEspaceRouter.get(
  "/dashboard",
  requireSaverAccess(),
  async (request: Request, response: Response) => {
    rejectClientIdentity(request);
    const saver = saverContext(request);
    const result = await getSaverDashboard(saver.institutionId, saver.id);
    response.status(200).json({ data: result });
  },
);

saverEspaceRouter.get(
  "/comptes",
  requireSaverAccess(),
  async (request: Request, response: Response) => {
    rejectClientIdentity(request);
    const saver = saverContext(request);
    const result = await listSaverAccounts(saver.institutionId, saver.id, {
      page: paginationValue(request.query.page, "page", 1),
      limit: paginationValue(request.query.limit, "limit", 20),
    });
    response.status(200).json({ data: result });
  },
);

saverEspaceRouter.get(
  "/operations",
  requireSaverAccess(),
  async (request: Request, response: Response) => {
    rejectClientIdentity(request);
    const saver = saverContext(request);
    const result = await listSaverOperations(saver.institutionId, saver.id, {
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

saverEspaceRouter.get(
  "/operations/:id",
  requireSaverAccess(),
  async (request: Request, response: Response) => {
    rejectClientIdentity(request);
    const saver = saverContext(request);
    const result = await getSaverOperationDetail(
      saver.institutionId,
      saver.id,
      String(request.params.id),
    );
    response.status(200).json({ data: result });
  },
);

saverEspaceRouter.get(
  "/profil",
  requireSaverAccess(),
  async (request: Request, response: Response) => {
    rejectClientIdentity(request);
    const saver = saverContext(request);
    const result = await getSaverProfile(saver.institutionId, saver.id);
    response.status(200).json({ data: result });
  },
);

saverEspaceRouter.put(
  "/profil",
  requireSaverAccess(),
  async (request: Request, response: Response) => {
    rejectClientIdentity(request);
    const saver = saverContext(request);
    const body = request.body && typeof request.body === "object" ? request.body : {};
    const result = await updateSaverProfile(
      saver.institutionId,
      saver.id,
      body,
      request.auth?.userId,
    );
    response.status(200).json({ data: result });
  },
);
