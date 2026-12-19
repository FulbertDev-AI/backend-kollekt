import cors from "cors";
import express, { type Request, type Response } from "express";
import helmet from "helmet";
import morgan from "morgan";
import { prisma } from "./config/prisma.js";
import { registrationRouter } from "./routes/registrationRoutes.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { authRouter } from "./routes/authRoutes.js";
import { institutionAdminRouter, institutionRouter } from "./routes/institutionRoutes.js";
import { institutionSupervisionRouter } from "./routes/institutionSupervisionRoutes.js";
import { agencyAdminRouter, agencyInstitutionRouter } from "./routes/agencyRoutes.js";
import { agentAdminRouter, agentInstitutionRouter } from "./routes/agentRoutes.js";
import { saverAdminRouter, saverAgentRouter, saverInstitutionRouter } from "./routes/saverRoutes.js";
import { productAdminRouter, productInstitutionRouter } from "./routes/productRoutes.js";
import { accountAdminRouter, accountAgentRouter, accountInstitutionRouter } from "./routes/accountRoutes.js";
import { depositAgentRouter } from "./routes/depositRoutes.js";
import { withdrawalAgentRouter } from "./routes/withdrawalRoutes.js";
import { dailyCloseAgentRouter } from "./routes/dailyCloseRoutes.js";
import { operationsAgentRouter } from "./routes/operationsRoutes.js";

export const app = express();

app.use(helmet());
const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("Origin non autorisee"));
  },
  methods: ["GET", "POST", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-KOLLEKT-Admin-Key"],
  credentials: true,
}));
app.use(morgan("dev"));
app.use(express.json({ limit: "32kb" }));

app.get("/api/health", async (_request: Request, response: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    response.status(200).json({
      status: "ok",
      database: "connected",
    });
  } catch {
    response.status(503).json({
      status: "error",
      database: "unavailable",
    });
  }
});

app.use("/api/registrations", registrationRouter);
app.use("/api/auth", authRouter);
app.use("/api/institution", institutionSupervisionRouter);
app.use("/api/institution", institutionRouter);
app.use("/api/institutions", institutionAdminRouter);
app.use("/api/institution/agencies", agencyInstitutionRouter);
app.use("/api/agencies", agencyAdminRouter);
app.use("/api/institution/agents", agentInstitutionRouter);
app.use("/api/agents", agentAdminRouter);
app.use("/api/institution/epargnants", saverInstitutionRouter);
app.use("/api/collecte/epargnants", saverAgentRouter);
app.use("/api/epargnants", saverAdminRouter);
app.use("/api/institution/produits", productInstitutionRouter);
app.use("/api/produits", productAdminRouter);
app.use("/api/institution/comptes", accountInstitutionRouter);
app.use("/api/collecte/comptes", accountAgentRouter);
app.use("/api/comptes", accountAdminRouter);
app.use("/api/collecte/depots", depositAgentRouter);
app.use("/api/collecte/retraits", withdrawalAgentRouter);
app.use("/api/collecte/cloture-journaliere", dailyCloseAgentRouter);
app.use("/api/collecte/operations", operationsAgentRouter);
app.use(errorHandler);
