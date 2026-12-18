import assert from "node:assert/strict";
import test from "node:test";
import {
  slugifyInstitution,
  validateCreateRegistration,
  validateRejectReason,
} from "./registrationValidator.js";

const validPayload = {
  institutionName: "Microfinance du Togo",
  institutionAcronym: "MFT",
  address: "Rue 123",
  city: "Lome",
  country: "Togo",
  email: "contact@mft.tg",
  phone: "+228 90 00 00 00",
  responsibleFirstName: "Afi",
  responsibleLastName: "Mensah",
  position: "Directrice generale",
  website: "https://mft.tg",
  message: "Demande d'etude.",
};

test("accepte une demande institutionnelle valide", () => {
  const result = validateCreateRegistration(validPayload);
  assert.equal(result.success, true);
});

test("rejette une demande avec email ou telephone invalide", () => {
  const result = validateCreateRegistration({
    ...validPayload,
    email: "invalide",
    phone: "abc",
  });

  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.issues.some((issue) => issue.field === "email"));
    assert.ok(result.issues.some((issue) => issue.field === "phone"));
  }
});

test("exige un motif de rejet suffisamment explicite", () => {
  assert.equal(validateRejectReason({ reason: "court" }).success, false);
  assert.equal(
    validateRejectReason({
      reason: "Informations juridiques insuffisantes.",
    }).success,
    true,
  );
});

test("genere un slug KOLLEKT sans caractere special", () => {
  assert.equal(
    slugifyInstitution("Microfinance Épargne & Crédit"),
    "microfinance-epargne-credit",
  );
});
