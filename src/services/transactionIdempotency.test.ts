import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../generated/prisma/client.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  assertIdempotentTransactionMatches,
  type ExistingIdempotentTransaction,
  type ExpectedIdempotentTransaction,
} from "./transactionIdempotency.js";

function existing(
  overrides: Partial<ExistingIdempotentTransaction> = {},
): ExistingIdempotentTransaction {
  return {
    institutionId: "inst-1",
    agentId: "agent-a",
    type: "DEPOSIT",
    compteEpargneId: "account-1",
    amount: new Prisma.Decimal("1500.00"),
    status: "CONFIRMED",
    ...overrides,
  };
}

function expected(
  overrides: Partial<ExpectedIdempotentTransaction> = {},
): ExpectedIdempotentTransaction {
  return {
    institutionId: "inst-1",
    agentId: "agent-a",
    type: "DEPOSIT",
    compteEpargneId: "account-1",
    amount: 1500,
    ...overrides,
  };
}

test("accepte une cle d'idempotence pour une operation strictement identique", () => {
  assert.doesNotThrow(() => assertIdempotentTransactionMatches(existing(), expected()));
  assert.doesNotThrow(() =>
    assertIdempotentTransactionMatches(
      existing({ amount: "1500" }),
      expected({ amount: "1500.00" }),
    ),
  );
});

test("refuse une cle d'idempotence si une information diverge", () => {
  const cases: Array<[string, ExistingIdempotentTransaction, ExpectedIdempotentTransaction]> = [
    ["institution", existing({ institutionId: "inst-2" }), expected()],
    ["agent", existing({ agentId: "agent-b" }), expected()],
    ["agent null", existing({ agentId: null }), expected()],
    ["type", existing({ type: "WITHDRAWAL" }), expected()],
    ["compte", existing({ compteEpargneId: "account-2" }), expected()],
    ["montant", existing({ amount: "1500.01" }), expected()],
    ["statut", existing({ status: "REJECTED" }), expected()],
  ];

  for (const [label, existingTransaction, expectedTransaction] of cases) {
    assert.throws(
      () => assertIdempotentTransactionMatches(existingTransaction, expectedTransaction),
      (error: unknown) => error instanceof ApiError && error.statusCode === 409,
      label,
    );
  }
});
