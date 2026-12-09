import { describe, expect, it, vi } from "vitest";
import app from "../src/index";

const healthyDb = {
  prepare: () => ({
    first: async () => ({ ok: 1 }),
  }),
} as unknown as D1Database;

describe("API foundation", () => {
  it("returns the service scaffold at the root", async () => {
    const response = await app.request("/");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      service: "kardad-api",
      status: "scaffold",
    });
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("reports database connectivity from the health endpoint", async () => {
    const response = await app.request(
      "/api/health",
      {},
      { DB: healthyDb, ALLOWED_ORIGINS: "" },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      database: "connected",
    });
    expect(response.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("does not allow an unlisted browser origin", async () => {
    const response = await app.request(
      "/api/health",
      { headers: { Origin: "https://untrusted.example" } },
      { DB: healthyDb, ALLOWED_ORIGINS: "https://app.kardad.example" },
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: "ORIGIN_NOT_ALLOWED",
    });
  });

  it("returns a degraded status when D1 is unavailable", async () => {
    const brokenDb = {
      prepare: () => ({
        first: async () => {
          throw new Error("database unavailable");
        },
      }),
    } as unknown as D1Database;

    const response = await app.request(
      "/api/health",
      {},
      { DB: brokenDb, ALLOWED_ORIGINS: "" },
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: "degraded",
      database: "unavailable",
    });
  });
});
