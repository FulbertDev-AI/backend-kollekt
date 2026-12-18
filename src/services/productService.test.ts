import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProductInput } from "./productService.js";

test("normalise un produit d'epargne valide", () => {
  assert.deepEqual(
    normalizeProductInput({
      name: "Tontine Hebdomadaire",
      code: " tontine_hebdo ",
      category: "WEEKLY",
      frequency: "WEEKLY",
      minAmount: "500",
      maxAmount: "50000",
      description: "Collecte chaque semaine",
    }),
    {
      name: "Tontine Hebdomadaire",
      code: "TONTINE_HEBDO",
      category: "WEEKLY",
      frequency: "WEEKLY",
      minAmount: 500,
      maxAmount: 50000,
      description: "Collecte chaque semaine",
    },
  );
});

test("rejette un montant maximum inferieur au minimum", () => {
  assert.equal(normalizeProductInput({
    name: "Produit Test",
    code: "TEST",
    category: "DAILY",
    frequency: "DAILY",
    minAmount: 1000,
    maxAmount: 500,
  }), null);
});
