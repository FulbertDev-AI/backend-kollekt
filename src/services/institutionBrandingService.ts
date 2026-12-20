import { prisma } from "../config/prisma.js";
import { ApiError } from "../middlewares/errorHandler.js";

export type BrandingValues = {
  commercialName: string | null;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
};

export const DEFAULT_BRANDING: BrandingValues = {
  commercialName: null,
  logoUrl: null,
  primaryColor: "#1F7A63",
  secondaryColor: "#E8F2EE",
  accentColor: "#C8E6D7",
  backgroundColor: "#F6F8F7",
};

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const MAX_LOGO_LENGTH = 2_000_000;

export type BrandingRecord = {
  id: string;
  name: string;
  commercialName: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  accentColor: string | null;
  backgroundColor: string | null;
};

export type BrandingDb = {
  institution: {
    findUnique(args: { where: { id: string }; select: Record<string, true> }): Promise<BrandingRecord | null>;
    update(args: {
      where: { id: string };
      data: Partial<BrandingValues>;
      select: Record<string, true>;
    }): Promise<BrandingRecord>;
  };
  journalAudit: {
    create(args: {
      data: {
        institutionId: string;
        userId?: string;
        action: string;
        entity: string;
        entityId: string;
        details: Record<string, unknown>;
      };
    }): Promise<unknown>;
  };
  $transaction<T>(callback: (tx: BrandingDb) => Promise<T>): Promise<T>;
};

function normalizeColor(value: unknown, field: string, fallback: string): string {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string" || !HEX_COLOR.test(value.trim())) {
    throw new ApiError(400, `${field} doit etre une couleur hexadecimale (#RRGGBB).`);
  }
  return value.trim().toUpperCase();
}

function normalizeCommercialName(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new ApiError(400, "Nom commercial invalide.");
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 100) {
    throw new ApiError(400, "Le nom commercial doit contenir entre 1 et 100 caracteres.");
  }
  return trimmed;
}

function normalizeLogo(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new ApiError(400, "Logo invalide.");
  if (value.length > MAX_LOGO_LENGTH) {
    throw new ApiError(400, "Le logo est trop volumineux (2 Mo maximum).");
  }
  const dataUrl = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.exec(value);
  if (dataUrl) return value.replace(/\s/g, "");
  if (/^https?:\/\/\S+$/.test(value)) return value;
  throw new ApiError(400, "Logo invalide : utilisez une image PNG, JPEG, WebP ou GIF.");
}

function serializeBranding(record: BrandingRecord) {
  return {
    name: record.name,
    displayName: record.commercialName ?? record.name,
    commercialName: record.commercialName,
    logoUrl: record.logoUrl,
    primaryColor: record.primaryColor ?? DEFAULT_BRANDING.primaryColor,
    secondaryColor: record.secondaryColor ?? DEFAULT_BRANDING.secondaryColor,
    accentColor: record.accentColor ?? DEFAULT_BRANDING.accentColor,
    backgroundColor: record.backgroundColor ?? DEFAULT_BRANDING.backgroundColor,
    defaults: DEFAULT_BRANDING,
  };
}

const brandingSelect = {
  id: true,
  name: true,
  commercialName: true,
  logoUrl: true,
  primaryColor: true,
  secondaryColor: true,
  accentColor: true,
  backgroundColor: true,
} as const;

export async function getInstitutionBranding(
  institutionId: string,
  database: BrandingDb = prisma as unknown as BrandingDb,
) {
  const institution = await database.institution.findUnique({
    where: { id: institutionId },
    select: brandingSelect,
  });
  if (!institution) throw new ApiError(404, "Institution introuvable.");
  return serializeBranding(institution);
}

export type BrandingUpdate = {
  commercialName?: unknown;
  logoUrl?: unknown;
  primaryColor?: unknown;
  secondaryColor?: unknown;
  accentColor?: unknown;
  backgroundColor?: unknown;
};

export async function updateInstitutionBranding(
  institutionId: string,
  input: BrandingUpdate,
  actorUserId: string | undefined,
  database: BrandingDb = prisma as unknown as BrandingDb,
) {
  const current = await database.institution.findUnique({
    where: { id: institutionId },
    select: brandingSelect,
  });
  if (!current) throw new ApiError(404, "Institution introuvable.");

  const next: Partial<BrandingValues> = {};
  if ("commercialName" in input) next.commercialName = normalizeCommercialName(input.commercialName);
  if ("logoUrl" in input) next.logoUrl = normalizeLogo(input.logoUrl);
  if ("primaryColor" in input) next.primaryColor = normalizeColor(input.primaryColor, "primaryColor", current.primaryColor ?? DEFAULT_BRANDING.primaryColor);
  if ("secondaryColor" in input) next.secondaryColor = normalizeColor(input.secondaryColor, "secondaryColor", current.secondaryColor ?? DEFAULT_BRANDING.secondaryColor);
  if ("accentColor" in input) next.accentColor = normalizeColor(input.accentColor, "accentColor", current.accentColor ?? DEFAULT_BRANDING.accentColor);
  if ("backgroundColor" in input) next.backgroundColor = normalizeColor(input.backgroundColor, "backgroundColor", current.backgroundColor ?? DEFAULT_BRANDING.backgroundColor);

  if (Object.keys(next).length === 0) {
    throw new ApiError(400, "Aucun parametre d'identite visuelle a mettre a jour.");
  }

  const changed = Object.keys(next);
  const details: Record<string, unknown> = { changed };
  for (const key of ["primaryColor", "secondaryColor", "accentColor", "backgroundColor", "commercialName"] as const) {
    if (key in next) {
      details[`previous_${key}`] = current[key];
      details[`new_${key}`] = next[key] ?? null;
    }
  }
  if ("logoUrl" in next) details.logoChanged = true;

  return database.$transaction(async (tx) => {
    const updated = await tx.institution.update({
      where: { id: institutionId },
      data: next,
      select: brandingSelect,
    });
    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "INSTITUTION_BRANDING_UPDATED",
        entity: "Institution",
        entityId: institutionId,
        details,
      },
    });
    return serializeBranding(updated);
  });
}

export async function resetInstitutionBranding(
  institutionId: string,
  actorUserId: string | undefined,
  database: BrandingDb = prisma as unknown as BrandingDb,
) {
  const current = await database.institution.findUnique({
    where: { id: institutionId },
    select: brandingSelect,
  });
  if (!current) throw new ApiError(404, "Institution introuvable.");

  return database.$transaction(async (tx) => {
    const updated = await tx.institution.update({
      where: { id: institutionId },
      data: {
        commercialName: DEFAULT_BRANDING.commercialName,
        logoUrl: DEFAULT_BRANDING.logoUrl,
        primaryColor: DEFAULT_BRANDING.primaryColor,
        secondaryColor: DEFAULT_BRANDING.secondaryColor,
        accentColor: DEFAULT_BRANDING.accentColor,
        backgroundColor: DEFAULT_BRANDING.backgroundColor,
      },
      select: brandingSelect,
    });
    await tx.journalAudit.create({
      data: {
        institutionId,
        userId: actorUserId,
        action: "INSTITUTION_BRANDING_RESET",
        entity: "Institution",
        entityId: institutionId,
        details: { restored: Object.keys(DEFAULT_BRANDING) },
      },
    });
    return serializeBranding(updated);
  });
}
