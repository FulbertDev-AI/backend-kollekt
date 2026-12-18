export type CreateRegistrationInput = {
  institutionName: string;
  institutionAcronym?: string;
  address: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  responsibleFirstName: string;
  responsibleLastName: string;
  position: string;
  website?: string;
  message?: string;
};

const fields: Record<keyof CreateRegistrationInput, [number, number]> = {
  institutionName: [2, 180],
  institutionAcronym: [0, 30],
  address: [2, 255],
  city: [2, 100],
  country: [2, 100],
  email: [5, 320],
  phone: [6, 32],
  responsibleFirstName: [1, 100],
  responsibleLastName: [1, 100],
  position: [2, 120],
  website: [0, 255],
  message: [0, 2000],
};

export type ValidationIssue = {
  field: string;
  message: string;
};

function cleanOptional(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const cleaned = value.trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function cleanRequired(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

export function validateCreateRegistration(payload: unknown):
  | { success: true; data: CreateRegistrationInput }
  | { success: false; issues: ValidationIssue[] } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      success: false,
      issues: [{ field: "form", message: "Le contenu de la demande est invalide." }],
    };
  }

  const source = payload as Record<string, unknown>;
  const data: CreateRegistrationInput = {
    institutionName: cleanRequired(source.institutionName),
    institutionAcronym: cleanOptional(source.institutionAcronym),
    address: cleanRequired(source.address),
    city: cleanRequired(source.city),
    country: cleanRequired(source.country),
    email: cleanRequired(source.email).toLowerCase(),
    phone: cleanRequired(source.phone),
    responsibleFirstName: cleanRequired(source.responsibleFirstName),
    responsibleLastName: cleanRequired(source.responsibleLastName),
    position: cleanRequired(source.position),
    website: cleanOptional(source.website),
    message: cleanOptional(source.message),
  };

  const issues: ValidationIssue[] = [];

  for (const field of ["institutionName", "address", "city", "country", "email", "phone", "responsibleFirstName", "responsibleLastName", "position"] as const) {
    const [minimum, maximum] = fields[field];
    const value = data[field];

    if (!value || value.length < minimum) {
      issues.push({ field, message: "Cette information est obligatoire." });
    } else if (value.length > maximum) {
      issues.push({ field, message: `Maximum ${maximum} caractères.` });
    }
  }

  for (const field of ["institutionAcronym", "website", "message"] as const) {
    const [, maximum] = fields[field];
    const value = data[field];
    if (value && value.length > maximum) {
      issues.push({ field, message: `Maximum ${maximum} caractères.` });
    }
  }

  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    issues.push({ field: "email", message: "Adresse e-mail professionnelle invalide." });
  }

  if (data.phone && !/^\+?[0-9][0-9 ()-]{5,31}$/.test(data.phone)) {
    issues.push({ field: "phone", message: "Numéro de téléphone invalide." });
  }

  if (data.website) {
    try {
      const url = new URL(data.website);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("Invalid protocol");
      }
    } catch {
      issues.push({ field: "website", message: "Adresse du site web invalide." });
    }
  }

  return issues.length > 0
    ? { success: false, issues }
    : { success: true, data };
}

export function validateRejectReason(payload: unknown):
  | { success: true; reason: string }
  | { success: false; issues: ValidationIssue[] } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      success: false,
      issues: [{ field: "reason", message: "Le motif de rejet est requis." }],
    };
  }

  const reason = typeof (payload as Record<string, unknown>).reason === "string"
    ? ((payload as Record<string, unknown>).reason as string).trim()
    : "";

  if (reason.length < 10) {
    return {
      success: false,
      issues: [{ field: "reason", message: "Expliquez le rejet en au moins 10 caractères." }],
    };
  }

  if (reason.length > 1000) {
    return {
      success: false,
      issues: [{ field: "reason", message: "Maximum 1000 caractères." }],
    };
  }

  return { success: true, reason };
}

export function slugifyInstitution(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80)
    .replace(/-$/, "");
}
