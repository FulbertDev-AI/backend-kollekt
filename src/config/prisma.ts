import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is not configured");
}

const adapter = new PrismaPg({ connectionString: databaseUrl });

// Le hash du PIN ne doit jamais quitter le serveur par defaut :
// il faut un select explicite pour le lire (services d'authentification uniquement).
export const prisma = new PrismaClient({
  adapter,
  omit: {
    epargnant: { pinHash: true },
  },
});
