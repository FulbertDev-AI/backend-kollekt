import { Router, type Request, type Response } from "express";
import { requireRole, requireSession } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  createDeposit,
  getAgentDepositDetail,
  listAgentDeposits,
  normalizeDepositInput,
} from "../services/depositService.js";

export const depositAgentRouter = Router();

function agentContext(request: Request) {
  const institutionId = request.auth?.institutionId;
  const agentUserId = request.auth?.userId;
  if (!institutionId || !agentUserId) {
    throw new ApiError(403, "Aucune institution ou aucun agent associe.");
  }
  return { institutionId, agentUserId };
}

depositAgentRouter.post("/", requireSession, requireRole("AGENT_COLLECTEUR"), async (request: Request, response: Response) => {
  const { institutionId, agentUserId } = agentContext(request);
  const input = normalizeDepositInput(request.body);
  if (!input) throw new ApiError(400, "Le compte et un montant entier positif sont obligatoires.");
  const result = await createDeposit(institutionId, agentUserId, input);
  response.status(201).json({ data: result });
});

depositAgentRouter.get("/", requireSession, requireRole("AGENT_COLLECTEUR"), async (request: Request, response: Response) => {
  const { institutionId, agentUserId } = agentContext(request);
  const result = await listAgentDeposits(
    institutionId,
    agentUserId,
    typeof request.query.search === "string" ? request.query.search : undefined,
    typeof request.query.status === "string" ? request.query.status : undefined,
    typeof request.query.dateFrom === "string" ? request.query.dateFrom : undefined,
    typeof request.query.dateTo === "string" ? request.query.dateTo : undefined,
    Number(request.query.page ?? 1),
    Number(request.query.limit ?? 20),
  );
  response.status(200).json({ data: result });
});

depositAgentRouter.get("/dashboard", requireSession, requireRole("AGENT_COLLECTEUR"), async (request: Request, response: Response) => {
  const { institutionId, agentUserId } = agentContext(request);
  const result = await listAgentDeposits(institutionId, agentUserId, undefined, "CONFIRMED", undefined, undefined, 1, 5);
  response.status(200).json({ data: result });
});

depositAgentRouter.get("/:id", requireSession, requireRole("AGENT_COLLECTEUR"), async (request: Request, response: Response) => {
  const { institutionId, agentUserId } = agentContext(request);
  const transaction = await getAgentDepositDetail(institutionId, agentUserId, String(request.params.id));
  response.status(200).json({ data: transaction });
});
