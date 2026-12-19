import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { Request, Response } from "express";
import { app } from "../app.js";
import { requireRole } from "../middlewares/authMiddleware.js";
import { ApiError } from "../middlewares/errorHandler.js";

test("les routes agent sont enregistrees des le demarrage et exigent une session", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address() as AddressInfo;
    const routes = [
      "/api/collecte/depots",
      "/api/collecte/retraits",
      "/api/collecte/operations",
      "/api/collecte/operations?type=DEPOSIT&page=2&limit=10",
      "/api/collecte/cloture-journaliere",
      "/api/collecte/cloture-journaliere?date=2026-12-19",
    ];

    for (const route of routes) {
      const response = await fetch(`http://127.0.0.1:${port}${route}`);
      assert.equal(response.status, 401, route);
      const body = await response.json() as { error?: { code?: number } };
      assert.equal(body.error?.code, 401, route);
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("requireRole autorise uniquement le role agent collecteur", () => {
  const middleware = requireRole("AGENT_COLLECTEUR");
  let allowedError: unknown;
  middleware(
    { auth: { roleCodes: ["AGENT_COLLECTEUR"] } } as Request,
    {} as Response,
    (error?: unknown) => {
      allowedError = error;
    },
  );
  assert.equal(allowedError, undefined);

  let deniedError: unknown;
  middleware(
    { auth: { roleCodes: ["RESPONSABLE_IMF"] } } as Request,
    {} as Response,
    (error?: unknown) => {
      deniedError = error;
    },
  );
  assert.ok(deniedError instanceof ApiError);
  assert.equal(deniedError.statusCode, 403);
});
