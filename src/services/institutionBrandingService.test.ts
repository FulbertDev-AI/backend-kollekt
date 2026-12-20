import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  DEFAULT_BRANDING,
  getInstitutionBranding,
  resetInstitutionBranding,
  updateInstitutionBranding,
  type BrandingDb,
  type BrandingRecord,
} from "./institutionBrandingService.js";

type AuditEntry = {
  institutionId: string;
  userId?: string;
  action: string;
  entity: string;
  entityId: string;
  details: Record<string, unknown>;
};

function makeDb() {
  const institutions = new Map<string, BrandingRecord>([
    ["inst-1", {
      id: "inst-1",
      name: "Institution Un",
      commercialName: null,
      logoUrl: null,
      primaryColor: "#1F7A63",
      secondaryColor: "#E8F2EE",
      accentColor: "#C8E6D7",
      backgroundColor: "#F6F8F7",
    }],
    ["inst-2", {
      id: "inst-2",
      name: "Institution Deux",
      commercialName: "Autre marque",
      logoUrl: null,
      primaryColor: "#123456",
      secondaryColor: null,
      accentColor: null,
      backgroundColor: null,
    }],
  ]);
  const audit: AuditEntry[] = [];
  const select = (_record: BrandingRecord) => _record;
  const base = {
    institution: {
      findUnique: async ({ where }: { where: { id: string } }) => institutions.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<BrandingRecord> }) => {
        const current = institutions.get(where.id);
        if (!current) throw new Error("Institution introuvable");
        const updated = { ...current, ...data };
        institutions.set(where.id, updated);
        return select(updated);
      },
    },
    journalAudit: {
      create: async ({ data }: { data: AuditEntry }) => {
        audit.push(data);
        return data;
      },
    },
  };
  const database = {
    ...base,
    $transaction: async <T>(callback: (tx: typeof base) => Promise<T>): Promise<T> => callback(base),
  } as unknown as BrandingDb;
  return { database, institutions, audit, select };
}

test("branding : lecture des valeurs par defaut et nom affiche", async () => {
  const { database } = makeDb();
  const branding = await getInstitutionBranding("inst-1", database);
  assert.equal(branding.displayName, "Institution Un");
  assert.equal(branding.primaryColor, DEFAULT_BRANDING.primaryColor);
  assert.deepEqual(branding.defaults, DEFAULT_BRANDING);
  const other = await getInstitutionBranding("inst-2", database);
  assert.equal(other.displayName, "Autre marque");
});

test("branding : mise a jour validee, journalisee sans image et restauration", async () => {
  const { database, audit } = makeDb();
  const logo = "data:image/png;base64,aGVsbG8=";
  const updated = await updateInstitutionBranding("inst-1", {
    commercialName: "  Ma IMF  ",
    primaryColor: "#123abc",
    secondaryColor: "#abcdef",
    accentColor: "#FFAA00",
    backgroundColor: "#ffffff",
    logoUrl: logo,
  }, "user-1", database);

  assert.equal(updated.commercialName, "Ma IMF");
  assert.equal(updated.displayName, "Ma IMF");
  assert.equal(updated.primaryColor, "#123ABC");
  assert.equal(updated.logoUrl, logo);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].action, "INSTITUTION_BRANDING_UPDATED");
  assert.equal(audit[0].userId, "user-1");
  assert.ok(!JSON.stringify(audit[0].details).includes("aGVsbG8="), "le logo ne doit pas etre journalise");
  assert.equal((audit[0].details.changed as string[]).length, 6);

  const reset = await resetInstitutionBranding("inst-1", "user-1", database);
  assert.equal(reset.commercialName, null);
  assert.equal(reset.logoUrl, null);
  assert.equal(reset.primaryColor, DEFAULT_BRANDING.primaryColor);
  assert.equal(reset.secondaryColor, DEFAULT_BRANDING.secondaryColor);
  assert.equal(audit.length, 2);
  assert.equal(audit[1].action, "INSTITUTION_BRANDING_RESET");
});

test("branding : isolation entre institutions et refus des valeurs invalides", async () => {
  const { database, institutions } = makeDb();
  await updateInstitutionBranding("inst-1", { primaryColor: "#010203" }, undefined, database);
  assert.equal(institutions.get("inst-2")?.primaryColor, "#123456");
  assert.equal(institutions.get("inst-2")?.commercialName, "Autre marque");

  for (const [input, label] of [
    [{ primaryColor: "red" }, "couleur invalide"],
    [{ secondaryColor: "#12345" }, "couleur courte"],
    [{ commercialName: "x".repeat(101) }, "nom trop long"],
    [{ logoUrl: "javascript:alert(1)" }, "logo invalide"],
    [{}, "aucun champ"],
  ] as const) {
    await assert.rejects(
      () => updateInstitutionBranding("inst-1", input, undefined, database),
      (error: unknown) => error instanceof ApiError && error.statusCode === 400,
      label,
    );
  }
  await assert.rejects(
    () => getInstitutionBranding("inconnue", database),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404,
  );
});
