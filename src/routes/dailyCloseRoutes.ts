import { Router, type Request, type Response } from "express";
import { requireRole, requireSession } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  getAgentDailyClose,
  todayInClosingTimeZone,
} from "../services/dailyCloseService.js";

export const dailyCloseAgentRouter = Router();

function agentContext(request: Request) {
  const institutionId = request.auth?.institutionId;
  const agentUserId = request.auth?.userId;
  if (!institutionId || !agentUserId) {
    throw new ApiError(403, "Aucune institution ou aucun agent associe.");
  }
  return { institutionId, agentUserId };
}

dailyCloseAgentRouter.get(
  "/",
  requireSession,
  requireRole("AGENT_COLLECTEUR"),
  async (request: Request, response: Response) => {
    const { institutionId, agentUserId } = agentContext(request);

    if (request.query.date !== undefined && typeof request.query.date !== "string") {
      throw new ApiError(400, "Date invalide. Format attendu : AAAA-MM-JJ.");
    }

    const date = request.query.date ?? todayInClosingTimeZone();
    const result = await getAgentDailyClose(institutionId, agentUserId, date);
    response.status(200).json({ data: result });
  },
);
