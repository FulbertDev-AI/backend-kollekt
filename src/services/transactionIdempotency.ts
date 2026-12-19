import { Prisma } from "../generated/prisma/client.js";
import type { TransactionStatus, TransactionType } from "../generated/prisma/enums.js";
import { ApiError } from "../middlewares/errorHandler.js";

export type ExistingIdempotentTransaction = {
  institutionId: string;
  agentId: string | null;
  type: TransactionType;
  compteEpargneId: string;
  amount: Prisma.Decimal | string | number;
  status: TransactionStatus;
};

export type ExpectedIdempotentTransaction = {
  institutionId: string;
  agentId: string;
  type: TransactionType;
  compteEpargneId: string;
  amount: Prisma.Decimal | string | number;
};

export function assertIdempotentTransactionMatches(
  existing: ExistingIdempotentTransaction,
  expected: ExpectedIdempotentTransaction,
): void {
  const existingAmount = new Prisma.Decimal(existing.amount.toString());
  const expectedAmount = new Prisma.Decimal(expected.amount.toString());

  const matches =
    existing.institutionId === expected.institutionId
    && existing.agentId === expected.agentId
    && existing.type === expected.type
    && existing.compteEpargneId === expected.compteEpargneId
    && existing.status === "CONFIRMED"
    && existingAmount.equals(expectedAmount);

  if (!matches) {
    throw new ApiError(
      409,
      "Cette cle d'idempotence correspond deja a une operation differente. Aucune nouvelle operation n'a ete creee.",
    );
  }
}
