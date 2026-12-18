import { Router, type Request, type Response } from "express";
import {
  requireActiveInstitution,
  requirePlatformRole,
  requireRole,
  requireSession,
} from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  createSaver,
  getSaverDetail,
  listSavers,
  normalizeSaverInput,
  setSaverStatus,
  updateSaver,
} from "../services/saverService.js";

export const saverInstitutionRouter = Router();
export const saverAgentRouter = Router();
export const saverAdminRouter = Router();

function institutionIdFromRequest(request: Request) {
  const institutionId = request.auth?.institutionId;
  if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
  return institutionId;
}

saverInstitutionRouter.get(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const result = await listSavers(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

saverInstitutionRouter.post(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const input = normalizeSaverInput(request.body);
    if (!input) throw new ApiError(400, "Les informations personnelles sont invalides.");
    const saver = await createSaver(institutionId, input, request.auth?.userId);
    response.status(201).json({ data: saver });
  },
);

saverInstitutionRouter.get(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const saver = await getSaverDetail(String(request.params.id), institutionId);
    response.status(200).json({ data: saver });
  },
);

saverInstitutionRouter.patch(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const input = normalizeSaverInput(request.body);
    if (!input) throw new ApiError(400, "Les informations personnelles sont invalides.");
    const saver = await updateSaver(
      String(request.params.id),
      institutionId,
      input,
      request.auth?.userId,
    );
    response.status(200).json({ data: saver });
  },
);

saverInstitutionRouter.post(
  "/:id/activate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const saver = await setSaverStatus(
      String(request.params.id),
      institutionId,
      "ACTIVE",
      request.auth?.userId,
    );
    response.status(200).json({ data: saver });
  },
);

saverInstitutionRouter.post(
  "/:id/deactivate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const saver = await setSaverStatus(
      String(request.params.id),
      institutionId,
      "INACTIVE",
      request.auth?.userId,
    );
    response.status(200).json({ data: saver });
  },
);

saverAgentRouter.get(
  "/",
  requireSession,
  requireRole("AGENT_COLLECTEUR"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const result = await listSavers(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

saverAgentRouter.post(
  "/",
  requireSession,
  requireRole("AGENT_COLLECTEUR"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const input = normalizeSaverInput(request.body);
    if (!input) throw new ApiError(400, "Les informations personnelles sont invalides.");
    const saver = await createSaver(institutionId, input, request.auth?.userId);
    response.status(201).json({ data: saver });
  },
);

saverAgentRouter.get(
  "/:id",
  requireSession,
  requireRole("AGENT_COLLECTEUR"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const saver = await getSaverDetail(String(request.params.id), institutionId);
    response.status(200).json({ data: saver });
  },
);

saverAdminRouter.get(
  "/",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const institutionId = typeof request.query.institutionId === "string"
      ? request.query.institutionId
      : undefined;
    const result = await listSavers(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

saverAdminRouter.get(
  "/:id",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const saver = await getSaverDetail(String(request.params.id));
    response.status(200).json({ data: saver });
  },
);
