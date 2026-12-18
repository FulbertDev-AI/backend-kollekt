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
    }
  }
}

export {};
