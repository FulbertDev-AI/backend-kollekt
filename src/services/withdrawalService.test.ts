import assert from "node:assert/strict";
import test from "node:test";
import { normalizeWithdrawalInput } from "./withdrawalService.js";

test("normalise un retrait valide", () => {
  assert.deepEqual(
    normalizeWithdrawalInput({
      accountId: " compte-1 ",
      amount: "2500",
      idempotencyKey: " retrait-1 ",
    }),
    {
      accountId: "compte-1",
      amount: 2500,
      idempotencyKey: "retrait-1",
    },
  );
});

test("rejette un montant nul, negatif ou decimal", () => {
  assert.equal(normalizeWithdrawalInput({ accountId: "compte-1", amount: 0 }), null);
  assert.equal(normalizeWithdrawalInput({ accountId: "compte-1", amount: -100 }), null);
  assert.equal(normalizeWithdrawalInput({ accountId: "compte-1", amount: 12.5 }), null);
});
