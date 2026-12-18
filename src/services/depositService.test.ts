import assert from "node:assert/strict";
import test from "node:test";
import { normalizeDepositInput } from "./depositService.js";

test("normalise un depot valide", () => {
  assert.deepEqual(
    normalizeDepositInput({
      accountId: " compte-1 ",
      amount: "500",
      idempotencyKey: " operation-1 ",
    }),
    {
      accountId: "compte-1",
      amount: 500,
      idempotencyKey: "operation-1",
    },
  );
});

test("rejette un montant nul, negatif ou decimal", () => {
  assert.equal(normalizeDepositInput({ accountId: "compte-1", amount: 0 }), null);
  assert.equal(normalizeDepositInput({ accountId: "compte-1", amount: -100 }), null);
  assert.equal(normalizeDepositInput({ accountId: "compte-1", amount: 100.5 }), null);
});
