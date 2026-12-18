import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAgentInput } from "./agentService.js";

test("normalise et valide les informations d'un agent", () => {
  assert.deepEqual(
    normalizeAgentInput({
      firstName: "Afi",
      lastName: "Mensah",
      phone: "+22890000001",
      matricule: " ag-001 ",
      agenceId: "uuid-agence",
      address: " Rue 12 ",
      email: "afi@example.tg",
    }),
    {
      firstName: "Afi",
      lastName: "Mensah",
      phone: "+22890000001",
      matricule: "AG-001",
      agenceId: "uuid-agence",
      address: "Rue 12",
      email: "afi@example.tg",
    },
  );
});

test("rejette un matricule ou une affectation invalide", () => {
  assert.equal(normalizeAgentInput({
    firstName: "Afi",
    lastName: "Mensah",
    phone: "+22890000001",
    matricule: "AG 001",
    agenceId: "",
  }), null);
});
