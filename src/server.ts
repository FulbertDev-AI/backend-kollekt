import "dotenv/config";
import { app } from "./app.js";
import { prisma } from "./config/prisma.js";

const port = Number(process.env.PORT ?? 5000);

const server = app.listen(port, () => {
  console.log(`KOLLEKT API listening on port ${port}`);
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}; shutting down`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
