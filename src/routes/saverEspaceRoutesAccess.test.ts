import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { app } from "../app.js";

test("les routes de l'espace epargnant sont enregistrees des le demarrage et exigent une session", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address() as AddressInfo;
    const routes: Array<[string, string]> = [
      ["GET", "/api/espace/me"],
      ["GET", "/api/espace/dashboard"],
      ["GET", "/api/espace/comptes"],
      ["GET", "/api/espace/operations"],
      ["GET", "/api/espace/operations/00000000-0000-0000-0000-000000000000"],
      ["GET", "/api/espace/profil"],
      ["PUT", "/api/espace/profil"],
      ["POST", "/api/espace/password"],
    ];

    for (const [method, route] of routes) {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, {
        method,
        ...(method === "GET" ? {} : {
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }),
      });
      assert.equal(response.status, 401, `${method} ${route}`);
    }

    const login = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(login.status, 400, "identifiants manquants");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
