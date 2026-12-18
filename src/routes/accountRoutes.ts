import { Router, type Request, type Response } from "express";
import {
  requireActiveInstitution,
  requirePlatformRole,
  requireRole,
  requireSession,
} from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  createAccount,
  getAccountDetail,
  listAccounts,
  normalizeAccountInput,
  setAccountStatus,
} from "../services/accountService.js";

export const accountInstitutionRouter = Router();
export const accountAgentRouter = Router();
export const accountAdminRouter = Router();

function institutionIdFromRequest(request: Request) {
  const institutionId = request.auth?.institutionId;
  if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
  return institutionId;
}

accountInstitutionRouter.get(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const result = await listAccounts(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.produitId === "string" ? request.query.produitId : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

accountInstitutionRouter.post(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const input = normalizeAccountInput(request.body);
    if (!input) throw new ApiError(400, "L'epargnant et le produit sont obligatoires.");
    const account = await createAccount(institutionId, input, request.auth?.userId);
    response.status(201).json({ data: account });
  },
);

accountInstitutionRouter.get(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const account = await getAccountDetail(String(request.params.id), institutionId);
    response.status(200).json({ data: account });
  },
);

accountInstitutionRouter.post(
  "/:id/activate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const account = await setAccountStatus(
      String(request.params.id),
      institutionId,
      "ACTIVE",
      request.auth?.userId,
    );
    response.status(200).json({ data: account });
  },
);

accountInstitutionRouter.post(
  "/:id/suspend",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const account = await setAccountStatus(
      String(request.params.id),
      institutionId,
      "BLOCKED",
      request.auth?.userId,
    );
    response.status(200).json({ data: account });
  },
);

accountAgentRouter.get(
  "/",
  requireSession,
  requireRole("AGENT_COLLECTEUR"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const result = await listAccounts(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.produitId === "string" ? request.query.produitId : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

accountAgentRouter.get(
  "/:id",
  requireSession,
  requireRole("AGENT_COLLECTEUR"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const account = await getAccountDetail(String(request.params.id), institutionId);
    response.status(200).json({ data: account });
  },
);

accountAdminRouter.get(
  "/",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const institutionId = typeof request.query.institutionId === "string"
      ? request.query.institutionId
      : undefined;
    const result = await listAccounts(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.produitId === "string" ? request.query.produitId : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

accountAdminRouter.get(
  "/:id",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const account = await getAccountDetail(String(request.params.id));
    response.status(200).json({ data: account });
  },
);
