import { Router, type Request, type Response } from "express";
import {
  requireActiveInstitution,
  requirePlatformRole,
  requireRole,
  requireSession,
} from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  createAgent,
  getAgentDetail,
  listAdminAgents,
  listInstitutionAgents,
  normalizeAgentInput,
  setAgentStatus,
  updateAgent,
} from "../services/agentService.js";

export const agentInstitutionRouter = Router();
export const agentAdminRouter = Router();

agentInstitutionRouter.get(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const result = await listInstitutionAgents(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.agenceId === "string" ? request.query.agenceId : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

agentInstitutionRouter.post(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const input = normalizeAgentInput(request.body);
    if (!input) throw new ApiError(400, "Les informations de l'agent sont invalides.");
    const result = await createAgent(institutionId, input, request.auth?.userId);
    response.status(201).json({ data: result });
  },
);

agentInstitutionRouter.get(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const agent = await getAgentDetail(String(request.params.id), institutionId);
    response.status(200).json({ data: agent });
  },
);

agentInstitutionRouter.patch(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const input = normalizeAgentInput(request.body);
    if (!input) throw new ApiError(400, "Les informations de l'agent sont invalides.");
    const agent = await updateAgent(
      String(request.params.id),
      institutionId,
      input,
      request.auth?.userId,
    );
    response.status(200).json({ data: agent });
  },
);

agentInstitutionRouter.post(
  "/:id/activate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const agent = await setAgentStatus(
      String(request.params.id),
      institutionId,
      true,
      request.auth?.userId,
    );
    response.status(200).json({ data: agent });
  },
);

agentInstitutionRouter.post(
  "/:id/deactivate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const agent = await setAgentStatus(
      String(request.params.id),
      institutionId,
      false,
      request.auth?.userId,
    );
    response.status(200).json({ data: agent });
  },
);

agentAdminRouter.get(
  "/",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const result = await listAdminAgents(
      typeof request.query.institutionId === "string" ? request.query.institutionId : undefined,
      typeof request.query.agenceId === "string" ? request.query.agenceId : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      typeof request.query.search === "string" ? request.query.search : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

agentAdminRouter.get(
  "/:id",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const agent = await getAgentDetail(String(request.params.id));
    response.status(200).json({ data: agent });
  },
);
