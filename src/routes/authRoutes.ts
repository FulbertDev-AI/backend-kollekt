import { Router, type Request, type Response } from "express";
import { ApiError } from "../middlewares/errorHandler.js";
import { clearSessionCookie, requireSession } from "../middlewares/authMiddleware.js";
import {
  authenticateEmailPassword,
  parseSessionCookie,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "../services/authService.js";
import { prisma } from "../config/prisma.js";

export const authRouter = Router();

authRouter.post("/login", async (request: Request, response: Response) => {
  const email = typeof request.body?.email === "string"
    ? request.body.email.trim()
    : "";
  const password = typeof request.body?.password === "string"
    ? request.body.password
    : "";

  if (!email || !password) {
    throw new ApiError(400, "Adresse e-mail et mot de passe requis.");
  }

  const result = await authenticateEmailPassword(request, email, password);

  response.cookie(SESSION_COOKIE_NAME, result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS * 1000,
    path: "/",
  });

  response.status(200).json({
    data: {
      user: result.user,
      redirectTo: result.redirectTo,
    },
  });
});

authRouter.get("/me", requireSession, async (request: Request, response: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: request.auth?.userId },
    select: { firstName: true, lastName: true, email: true },
  });
  response.status(200).json({
    data: {
      userId: request.auth?.userId,
      institutionId: request.auth?.institutionId,
      platformRole: request.auth?.platformRole,
      roleCodes: request.auth?.roleCodes,
      firstName: user?.firstName,
      lastName: user?.lastName,
      email: user?.email,
    },
  });
});

authRouter.post("/logout", requireSession, async (request: Request, response: Response) => {
  const token = parseSessionCookie(request.headers.cookie);
  if (token) {
    await revokeSessionByToken(token);
  }
  clearSessionCookie(response);
  response.status(200).json({
    data: {
      loggedOut: true,
    },
  });
});
