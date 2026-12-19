import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { assertIdempotentTransactionMatches } from "./transactionIdempotency.js";

export type WithdrawalInput = {
  accountId: string;
  amount: number;
  idempotencyKey?: string;
};

export function normalizeWithdrawalInput(body: unknown): WithdrawalInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  const accountId = typeof value.accountId === "string" ? value.accountId.trim() : "";
  const amount = typeof value.amount === "number"
    ? value.amount
    : typeof value.amount === "string" && value.amount.trim()
      ? Number(value.amount)
      : NaN;
  const idempotencyKey =
    typeof value.idempotencyKey === "string" && value.idempotencyKey.trim()
      ? value.idempotencyKey.trim()
      : undefined;

  if (!accountId || !Number.isInteger(amount) || amount <= 0) return null;
  if (idempotencyKey && idempotencyKey.length > 100) return null;
  return { accountId, amount, idempotencyKey };
}

export async function createWithdrawal(
  institutionId: string,
  agentUserId: string,
  input: WithdrawalInput,
) {
  return prisma.$transaction(async (tx) => {
    const institution = await tx.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, name: true, slug: true, logoUrl: true, status: true },
    });
    if (!institution) throw new ApiError(404, "Institution introuvable.");
    if (institution.status !== "ACTIVE") {
      throw new ApiError(403, "Cette institution n'est pas active.");
    }

    const agent = await tx.agent.findFirst({
      where: { institutionId, userId: agentUserId, status: "ACTIVE" },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });
    if (!agent) throw new ApiError(403, "Agent collecteur actif introuvable.");

    const idempotencyKey = input.idempotencyKey ?? randomUUID();
    const existing = await tx.transaction.findFirst({
      where: { institutionId, idempotencyKey },
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
            produit: { select: { name: true, code: true } },
          },
        },
        agent: { include: { user: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (existing) {
      assertIdempotentTransactionMatches(existing, {
        institutionId,
        agentId: agent.id,
        type: "WITHDRAWAL",
        compteEpargneId: input.accountId,
        amount: input.amount,
      });
      return { transaction: existing, institution, agent, idempotent: true };
    }

    const account = await tx.compteEpargne.findFirst({
      where: { id: input.accountId, institutionId },
      include: {
        epargnant: { select: { id: true, firstName: true, lastName: true, clientCode: true, status: true } },
        produit: { select: { id: true, name: true, code: true, status: true } },
      },
    });
    if (!account) throw new ApiError(404, "Compte introuvable dans cette institution.");
    if (account.status !== "ACTIVE") throw new ApiError(409, "Ce compte d'epargne n'est pas actif.");
    if (account.produit.status !== "ACTIVE") throw new ApiError(409, "Le produit d'epargne n'est pas actif.");
    if (account.epargnant.status !== "ACTIVE") throw new ApiError(409, "Cet epargnant n'est pas actif.");

    const balanceBefore = Number(account.balance);
    if (input.amount > balanceBefore) {
      throw new ApiError(400, "Le montant du retrait depasse le solde disponible.");
    }
    const balanceAfter = balanceBefore - input.amount;
    if (balanceAfter < 0) {
      throw new ApiError(400, "Le retrait ne peut pas rendre le solde negatif.");
    }

    let reference = "";
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const count = await tx.transaction.count({ where: { institutionId } });
      reference = `RET-${String(count + attempt + 1).padStart(10, "0")}`;
      const referenceExists = await tx.transaction.findFirst({
        where: { institutionId, reference },
      });
      if (!referenceExists) break;
    }
    if (!reference) throw new ApiError(409, "Impossible de generer une reference de retrait.");

    const transaction = await tx.transaction.create({
      data: {
        institutionId,
        compteEpargneId: account.id,
        agentId: agent.id,
        reference,
        idempotencyKey,
        type: "WITHDRAWAL",
        amount: input.amount,
        balanceBefore,
        balanceAfter,
        status: "CONFIRMED",
        description: "Retrait d'epargne",
        operationDate: new Date(),
        syncedAt: new Date(),
      },
      include: {
        compteEpargne: {
          include: {
            epargnant: { select: { firstName: true, lastName: true, clientCode: true } },
            produit: { select: { name: true, code: true } },
          },
        },
        agent: { include: { user: { select: { firstName: true, lastName: true } } } },
      },
    });

    await tx.compteEpargne.update({
      where: { id: account.id },
      data: { balance: balanceAfter },
    });

    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: agentUserId,
        action: "WITHDRAWAL_CONFIRMED",
        entity: "Transaction",
        entityId: transaction.id,
        details: {
          reference,
          accountId: account.id,
          accountNumber: account.accountNumber,
          amount: input.amount,
          balanceBefore,
          balanceAfter,
          idempotencyKey,
        },
      },
    });

    return { transaction, institution, agent, idempotent: false };
  });
}
