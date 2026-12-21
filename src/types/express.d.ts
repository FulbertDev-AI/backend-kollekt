import type { PlatformRole } from "../generated/prisma/enums.js";

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        sessionId: string;
        institutionId: string | null;
        platformRole: PlatformRole | null;
        roleCodes: string[];
      };
      saver?: {
        id: string;
        userId: string;
        institutionId: string;
        clientCode: string;
        firstName: string;
        lastName: string;
        mustChangePassword: boolean;
        institution: {
          name: string;
          slug: string;
          commercialName: string | null;
          logoUrl: string | null;
        };
      };
    }
  }
}

export {};
