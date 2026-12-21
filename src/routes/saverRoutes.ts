import { Router, type Request, type Response } from "express";
import {
  requireActiveInstitution,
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
import {
  getSaverAccessState,
  resetSaverPassword,
  setSaverAccessStatus,
  type SaverAccessAction,
} from "../services/saverAccessService.js";

export const saverInstitutionRouter = Router();
export const saverAgentRouter = Router();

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
    const result = await createSaver(institutionId, input, request.auth?.userId);
    response.setHeader("Cache-Control", "no-store");
    response.status(201).json({ data: result });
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

saverInstitutionRouter.get(
  "/:id/access",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const result = await getSaverAccessState(
      institutionId,
      String(request.params.id),
    );
    response.status(200).json({ data: result });
  },
);

for (const action of ["suspend", "reactivate", "block"] as const) {
  saverInstitutionRouter.post(
    `/:id/access/${action}`,
    requireSession,
    requireRole("RESPONSABLE_IMF"),
    requireActiveInstitution,
    async (request: Request, response: Response) => {
      const institutionId = institutionIdFromRequest(request);
      const result = await setSaverAccessStatus(
        institutionId,
        String(request.params.id),
        action as SaverAccessAction,
        request.auth?.userId,
      );
      response.status(200).json({ data: result });
    },
  );
}

saverInstitutionRouter.post(
  "/:id/access/reset-password",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const result = await resetSaverPassword(
      institutionId,
      String(request.params.id),
      request.auth?.userId,
    );
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json({ data: result });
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
    const result = await createSaver(institutionId, input, request.auth?.userId);
    response.setHeader("Cache-Control", "no-store");
    response.status(201).json({ data: result });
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


