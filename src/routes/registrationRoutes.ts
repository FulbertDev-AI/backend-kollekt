import { Router, type Request, type Response } from "express";
import { ApiError } from "../middlewares/errorHandler.js";
import { requirePlatformRole, requireSession } from "../middlewares/authMiddleware.js";
import {
  validateCreateRegistration,
  validateRejectReason,
} from "../validators/registrationValidator.js";
import {
  approveRegistration,
  createRegistration,
  getRegistration,
  listRegistrations,
  rejectRegistration,
} from "../services/registrationService.js";

export const registrationRouter = Router();

registrationRouter.post("/", async (request: Request, response: Response) => {
  const result = validateCreateRegistration(request.body);

  if (!result.success) {
    response.status(400).json({
      error: {
        code: 400,
        message: "Des informations sont invalides.",
        issues: result.issues,
      },
    });
    return;
  }

  const registration = await createRegistration(result.data);

  response.status(201).json({
    data: registration,
  });
});

registrationRouter.get("/", requireSession, requirePlatformRole("SUPER_ADMIN"), async (request: Request, response: Response) => {
  const page = Number(request.query.page ?? 1);
  const limit = Number(request.query.limit ?? 20);
  const status = typeof request.query.status === "string" ? request.query.status : undefined;

  const result = await listRegistrations(status, page, limit);
  response.status(200).json({ data: result });
});

registrationRouter.get("/:id", requireSession, requirePlatformRole("SUPER_ADMIN"), async (request: Request, response: Response) => {
  const registration = await getRegistration(String(request.params.id));
  response.status(200).json({ data: registration });
});

registrationRouter.post("/:id/approve", requireSession, requirePlatformRole("SUPER_ADMIN"), async (request: Request, response: Response) => {
  const result = await approveRegistration(
    String(request.params.id),
    request.auth?.userId,
  );
  response.status(200).json({ data: result });
});

registrationRouter.post("/:id/reject", requireSession, requirePlatformRole("SUPER_ADMIN"), async (request: Request, response: Response) => {
  const result = validateRejectReason(request.body);

  if (!result.success) {
    throw new ApiError(400, "Le motif de rejet est obligatoire.");
  }

  const registration = await rejectRegistration(
    String(request.params.id),
    result.reason,
    request.auth?.userId,
  );

  response.status(200).json({ data: registration });
});
