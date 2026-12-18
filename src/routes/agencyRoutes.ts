import { Router, type Request, type Response } from "express";
import {
  requireActiveInstitution,
  requirePlatformRole,
  requireRole,
  requireSession,
} from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  createAgency,
  getAgencyDetail,
  listAdminAgencies,
  listInstitutionAgencies,
  normalizeAgencyInput,
  setAgencyStatus,
  updateAgency,
} from "../services/agencyService.js";

export const agencyInstitutionRouter = Router();
export const agencyAdminRouter = Router();

agencyInstitutionRouter.get(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");

    const page = Number(request.query.page ?? 1);
    const limit = Number(request.query.limit ?? 20);
    const search = typeof request.query.search === "string" ? request.query.search : undefined;
    const status = typeof request.query.status === "string" ? request.query.status : undefined;
    const result = await listInstitutionAgencies(institutionId, search, status, page, limit);
    response.status(200).json({ data: result });
  },
);

agencyInstitutionRouter.post(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");

    const input = normalizeAgencyInput(request.body);
    if (!input) throw new ApiError(400, "Nom ou code d'agence invalide.");
    const agency = await createAgency(institutionId, input, request.auth?.userId);
    response.status(201).json({ data: agency });
  },
);

agencyInstitutionRouter.get(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const agency = await getAgencyDetail(String(request.params.id), institutionId);
    response.status(200).json({ data: agency });
  },
);

agencyInstitutionRouter.patch(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const input = normalizeAgencyInput(request.body);
    if (!input) throw new ApiError(400, "Nom ou code d'agence invalide.");
    const agency = await updateAgency(
      String(request.params.id),
      institutionId,
      input,
      request.auth?.userId,
    );
    response.status(200).json({ data: agency });
  },
);

agencyInstitutionRouter.post(
  "/:id/activate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const agency = await setAgencyStatus(
      String(request.params.id),
      institutionId,
      true,
      request.auth?.userId,
    );
    response.status(200).json({ data: agency });
  },
);

agencyInstitutionRouter.post(
  "/:id/deactivate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;
    if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
    const agency = await setAgencyStatus(
      String(request.params.id),
      institutionId,
      false,
      request.auth?.userId,
    );
    response.status(200).json({ data: agency });
  },
);

agencyAdminRouter.get(
  "/",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const page = Number(request.query.page ?? 1);
    const limit = Number(request.query.limit ?? 20);
    const institutionId = typeof request.query.institutionId === "string"
      ? request.query.institutionId
      : undefined;
    const search = typeof request.query.search === "string" ? request.query.search : undefined;
    const status = typeof request.query.status === "string" ? request.query.status : undefined;
    const result = await listAdminAgencies(institutionId, search, status, page, limit);
    response.status(200).json({ data: result });
  },
);

agencyAdminRouter.get(
  "/:id",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const agency = await getAgencyDetail(String(request.params.id));
    response.status(200).json({ data: agency });
  },
);
