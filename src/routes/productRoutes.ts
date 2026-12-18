import { Router, type Request, type Response } from "express";
import {
  requireActiveInstitution,
  requirePlatformRole,
  requireRole,
  requireSession,
} from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  createProduct,
  getProductDetail,
  listProducts,
  normalizeProductInput,
  setProductStatus,
  updateProduct,
} from "../services/productService.js";

export const productInstitutionRouter = Router();
export const productAdminRouter = Router();

function institutionIdFromRequest(request: Request) {
  const institutionId = request.auth?.institutionId;
  if (!institutionId) throw new ApiError(403, "Aucune institution associee.");
  return institutionId;
}

productInstitutionRouter.get(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const result = await listProducts(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.category === "string" ? request.query.category : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

productInstitutionRouter.post(
  "/",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const input = normalizeProductInput(request.body);
    if (!input) throw new ApiError(400, "Les informations du produit sont invalides.");
    const product = await createProduct(institutionId, input, request.auth?.userId);
    response.status(201).json({ data: product });
  },
);

productInstitutionRouter.get(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const product = await getProductDetail(String(request.params.id), institutionId);
    response.status(200).json({ data: product });
  },
);

productInstitutionRouter.patch(
  "/:id",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const input = normalizeProductInput(request.body);
    if (!input) throw new ApiError(400, "Les informations du produit sont invalides.");
    const product = await updateProduct(
      String(request.params.id),
      institutionId,
      input,
      request.auth?.userId,
    );
    response.status(200).json({ data: product });
  },
);

productInstitutionRouter.post(
  "/:id/activate",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const product = await setProductStatus(
      String(request.params.id),
      institutionId,
      "ACTIVE",
      request.auth?.userId,
    );
    response.status(200).json({ data: product });
  },
);

productInstitutionRouter.post(
  "/:id/suspend",
  requireSession,
  requireRole("RESPONSABLE_IMF"),
  requireActiveInstitution,
  async (request: Request, response: Response) => {
    const institutionId = institutionIdFromRequest(request);
    const product = await setProductStatus(
      String(request.params.id),
      institutionId,
      "INACTIVE",
      request.auth?.userId,
    );
    response.status(200).json({ data: product });
  },
);

productAdminRouter.get(
  "/",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const institutionId = typeof request.query.institutionId === "string"
      ? request.query.institutionId
      : undefined;
    const result = await listProducts(
      institutionId,
      typeof request.query.search === "string" ? request.query.search : undefined,
      typeof request.query.category === "string" ? request.query.category : undefined,
      typeof request.query.status === "string" ? request.query.status : undefined,
      Number(request.query.page ?? 1),
      Number(request.query.limit ?? 20),
    );
    response.status(200).json({ data: result });
  },
);

productAdminRouter.get(
  "/:id",
  requireSession,
  requirePlatformRole("SUPER_ADMIN"),
  async (request: Request, response: Response) => {
    const product = await getProductDetail(String(request.params.id));
    response.status(200).json({ data: product });
  },
);
