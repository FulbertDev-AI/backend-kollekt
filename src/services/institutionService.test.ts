import assert from "node:assert/strict";
import test from "node:test";
import { validateSuspensionReason } from "./institutionService.js";

test("exige un motif de suspension suffisamment explicite", () => {
  assert.equal(validateSuspensionReason("court"), null);
  assert.equal(
    validateSuspensionReason("  Activite non conforme aux engagements contractuels.  "),
    "Activite non conforme aux engagements contractuels.",
  );
});
