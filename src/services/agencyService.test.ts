import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAgencyInput } from "./agencyService.js";

test("normalise et valide les informations d'une agence", () => {
  assert.deepEqual(
    normalizeAgencyInput({
      name: "Agence Centre",
      code: " ag_centre ",
      address: " Rue 12 ",
      city: " Lome ",
      phone: " +22890000000 ",
    }),
    {
      name: "Agence Centre",
      code: "AG_CENTRE",
      address: "Rue 12",
      city: "Lome",
      phone: "+22890000000",
    },
  );
});

test("rejette un code d'agence invalide", () => {
  assert.equal(normalizeAgencyInput({
    name: "Agence Test",
    code: "AG C",
  }), null);
});
