import { Router, type Request, type Response } from "express";
import { requirePlatformRole, requireRole, requireSession } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { prisma } from "../config/prisma.js";
import {
  activateInstitution,
  getInstitutionDetail,
  listInstitutions,
  suspendInstitution,
  validateSuspensionReason,
} from "../services/institutionService.js";

export const institutionRouter = Router();
export const institutionAdminRouter = Router();

institutionRouter.get(
  "/me",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = request.auth?.institutionId;

    if (!institutionId) {
      throw new ApiError(403, "Aucune institution associee.");
    }

    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
      include: {
        _count: {
          select: {
            agencies: true,
            agents: true,
            savers: true,
            products: true,
            savingsAccounts: true,
            transactions: true,
          },
        },
        transactions: {
          take: 8,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            reference: true,
            type: true,
            amount: true,
            status: true,
            operationDate: true,
            createdAt: true,
          },
        },
        demandeInscription: {
          select: {
            sigle: true,
            nomResponsable: true,
            fonctionResponsable: true,
          },
        },
        memberships: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
              },
            },
            role: { select: { code: true, name: true } },
          },
        },
      },
    });

    if (!institution) {
      throw new ApiError(404, "Institution introuvable.");
    }

    response.status(200).json({
      data: institution,
    });
  },
);

institutionAdminRouter.get(
  "/",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const page = Number(request.query.page ?? 1);
    const limit = Number(request.query.limit ?? 20);
    const search = typeof request.query.search === "string"
      ? request.query.search
      : undefined;
    const status = typeof request.query.status === "string"
      ? request.query.status
      : undefined;

    const result = await listInstitutions(search, status, page, limit);
    response.status(200).json({ data: result });
  },
);

institutionAdminRouter.get(
  "/:id",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const institution = await getInstitutionDetail(String(request.params.id));
    response.status(200).json({ data: institution });
  },
);

institutionAdminRouter.post(
  "/:id/activate",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const institution = await activateInstitution(
      String(request.params.id),
      request.auth?.userId,
    );
    response.status(200).json({ data: institution });
  },
);

institutionAdminRouter.post(
  "/:id/suspend",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const reason = validateSuspensionReason(request.body?.reason);
    if (!reason) {
      throw new ApiError(400, "Le motif de suspension est obligatoire.");
    }

    const institution = await suspendInstitution(
      String(request.params.id),
      reason,
      request.auth?.userId,
    );
    response.status(200).json({ data: institution });
  },
);
