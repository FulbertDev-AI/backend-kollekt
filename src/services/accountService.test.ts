import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAccountInput } from "./accountService.js";

test("normalise une demande d'ouverture de compte", () => {
  assert.deepEqual(
    normalizeAccountInput({
      epargnantId: " epargnant-1 ",
      produitId: " produit-1 ",
    }),
    { epargnantId: "epargnant-1", produitId: "produit-1" },
  );
});

test("rejette une ouverture sans epargnant ou produit", () => {
  assert.equal(normalizeAccountInput({ epargnantId: "", produitId: "produit-1" }), null);
  assert.equal(normalizeAccountInput({ epargnantId: "epargnant-1", produitId: "" }), null);
});
