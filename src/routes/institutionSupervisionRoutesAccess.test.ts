import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { app } from "../app.js";

test("les routes de supervision institutionnelle sont enregistrees des le demarrage et exigent une session", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address() as AddressInfo;
    const routes = [
      "/api/institution/dashboard",
      "/api/institution/dashboard?dateFrom=2026-12-19&dateTo=2026-12-19",
      "/api/institution/operations",
      "/api/institution/operations?type=DEPOSIT&page=1&limit=10",
      "/api/institution/operations/00000000-0000-0000-0000-000000000000",
      "/api/institution/supervision/agents",
      "/api/institution/supervision/agents?search=Test&page=1&limit=20",
      "/api/institution/supervision/agencies",
      "/api/institution/supervision/agencies?search=Test&page=1&limit=20",
      "/api/institution/performance/agents",
      "/api/institution/performance/agents?dateFrom=2026-12-18&dateTo=2026-12-18&page=1&limit=20",
      "/api/institution/audit",
      "/api/institution/audit?search=AGENT&page=1&limit=20",
      "/api/institution/reconciliation",
      "/api/institution/reconciliation?signal=ECART&page=1&limit=20",
      "/api/institution/branding",
    ];

    for (const route of routes) {
      const response = await fetch(`http://127.0.0.1:${port}${route}`);
      assert.equal(response.status, 401, route);
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
