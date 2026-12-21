import assert from "node:assert/strict";
import test from "node:test";
import { nextClientCodeFromLast, normalizeSaverInput } from "./saverService.js";

test("reference client : suite deterministe a partir de la derniere reference EPG", () => {
  assert.equal(nextClientCodeFromLast(null), "EPG-000001");
  assert.equal(nextClientCodeFromLast(undefined), "EPG-000001");
  assert.equal(nextClientCodeFromLast("EPG-000125"), "EPG-000126");
  assert.equal(nextClientCodeFromLast("EPG-999999"), "EPG-1000000");
  assert.equal(nextClientCodeFromLast("EP_DEPOT_TEST"), "EPG-000001");
});

test("normalisation epargnant : la reference client n'est plus acceptee en entree", () => {
  const input = normalizeSaverInput({
    firstName: "Awa",
    lastName: "Test",
    phone: "90000001",
    city: "Lome",
    clientCode: "CLI-ARBITRAIRE",
  });
  assert.ok(input);
  assert.equal("clientCode" in input, false);
  assert.equal(input.city, "Lome");
});

test("normalisation epargnant : champs obligatoires", () => {
  assert.equal(normalizeSaverInput({ firstName: "A", lastName: "Test", phone: "90000001" }), null);
  assert.equal(normalizeSaverInput({ firstName: "Awa", lastName: "Test", phone: "12" }), null);
  assert.equal(normalizeSaverInput(null), null);
});
