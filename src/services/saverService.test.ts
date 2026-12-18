import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSaverInput } from "./saverService.js";

test("normalise les informations personnelles d'un epargnant", () => {
  assert.deepEqual(
    normalizeSaverInput({
      firstName: " Afi ",
      lastName: " Mensah ",
      phone: " +22890000021 ",
      address: " Rue 4 ",
      city: " Lome ",
      clientCode: " ep-1001 ",
    }),
    {
      firstName: "Afi",
      lastName: "Mensah",
      phone: "+22890000021",
      address: "Rue 4",
      city: "Lome",
      clientCode: "EP-1001",
    },
  );
});

test("rejette un epargnant incomplet", () => {
  assert.equal(normalizeSaverInput({
    firstName: "A",
    lastName: "",
    phone: "123",
  }), null);
});
