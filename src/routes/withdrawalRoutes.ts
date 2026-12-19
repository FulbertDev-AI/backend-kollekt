import { Router, type Request, type Response } from "express";
import { requireRole, requireSession } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  createWithdrawal,
  normalizeWithdrawalInput,
} from "../services/withdrawalService.js";
import { prisma } from "../config/prisma.js";
import { getDailyClosePeriod } from "../services/dailyCloseService.js";

export const withdrawalAgentRouter = Router();

function agentContext(request: Request) {
  const institutionId = request.auth?.institutionId;
  const agentUserId = request.auth?.userId;
  if (!institutionId || !agentUserId) {
    throw new ApiError(403, "Aucune institution ou aucun agent associe.");
  }
  return { institutionId, agentUserId };
}

withdrawalAgentRouter.get("/", requireSession, requireRole("AGENT_COLLECTEUR"), async (request: Request, response: Response) => {
  const { institutionId, agentUserId } = agentContext(request);
  const agent = await prisma.agent.findFirst({
    where: { institutionId, userId: agentUserId },
    select: { id: true },
  });
  if (!agent) throw new ApiError(403, "Agent introuvable.");
  const page = Math.max(Number(request.query.page ?? 1), 1);
  const limit = Math.min(Math.max(Number(request.query.limit ?? 20), 1), 100);
  const search = typeof request.query.search === "string" ? request.query.search.trim() : "";
  const status =
    typeof request.query.status === "string" &&
    ["CONFIRMED", "REJECTED"].includes(request.query.status)
      ? request.query.status as "CONFIRMED" | "REJECTED"
      : undefined;
  const dateFrom =
    typeof request.query.dateFrom === "string" ? request.query.dateFrom : undefined;
  const dateTo =
    typeof request.query.dateTo === "string" ? request.query.dateTo : undefined;
  const start = dateFrom ? getDailyClosePeriod(dateFrom).start : undefined;
  const endExclusive = dateTo ? getDailyClosePeriod(dateTo).end : undefined;
  if (start && endExclusive && start.getTime() >= endExclusive.getTime()) {
    throw new ApiError(400, "La date de debut doit preceder ou egaler la date de fin.");
  }
  const where = {
    institutionId,
    agentId: agent.id,
    type: "WITHDRAWAL" as const,
    ...(status ? { status } : {}),
    ...((start || endExclusive) ? {
      operationDate: {
        ...(start ? { gte: start } : {}),
        ...(endExclusive ? { lt: endExclusive } : {}),
      },
    } : {}),
    ...(search ? {
      OR: [
        { reference: { contains: search, mode: "insensitive" as const } },
        { compteEpargne: { accountNumber: { contains: search, mode: "insensitive" as const } } },
      ],
    } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.transaction.findMany({
      where,
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
            produit: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: { operationDate: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.transaction.count({ where }),
  ]);
  response.status(200).json({
    data: {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    },
  });
});

withdrawalAgentRouter.post("/", requireSession, requireRole("AGENT_COLLECTEUR"), async (request: Request, response: Response) => {
  const { institutionId, agentUserId } = agentContext(request);
  const input = normalizeWithdrawalInput(request.body);
  if (!input) throw new ApiError(400, "Le compte et un montant entier positif sont obligatoires.");
  const result = await createWithdrawal(institutionId, agentUserId, input);
  response.status(201).json({ data: result });
});

withdrawalAgentRouter.get("/:id", requireSession, requireRole("AGENT_COLLECTEUR"), async (request: Request, response: Response) => {
  const { institutionId, agentUserId } = agentContext(request);
  const agent = await prisma.agent.findFirst({
    where: { institutionId, userId: agentUserId },
    select: { id: true },
  });
  if (!agent) throw new ApiError(403, "Agent introuvable.");
  const transaction = await prisma.transaction.findFirst({
    where: {
      id: String(request.params.id),
      institutionId,
      agentId: agent.id,
      type: "WITHDRAWAL",
    },
    include: {
      institution: { select: { id: true, name: true, slug: true, logoUrl: true } },
      compteEpargne: {
        include: {
          epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
          produit: { select: { name: true, code: true } },
        },
      },
      agent: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
    },
  });
  if (!transaction) throw new ApiError(404, "Retrait introuvable.");
  response.status(200).json({ data: transaction });
});
