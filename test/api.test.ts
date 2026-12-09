import { describe, expect, it } from "vitest";
import app from "../src/index";

const healthyDb = {
  prepare: () => ({
    first: async () => ({ ok: 1 }),
  }),
} as unknown as D1Database;

const makeEnv = (db: D1Database, allowedOrigins = ""): Env =>
  ({
    DB: db,
    APP_ENV: "development",
    ALLOWED_ORIGINS: allowedOrigins,
    ASSETS: {
      fetch: async () => new Response(null, { status: 404 }),
    } as unknown as Fetcher,
  }) as unknown as Env;

describe("API foundation", () => {
  it("returns the service scaffold at the root", async () => {
    const response = await app.request("/");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      service: "kardad",
      status: "scaffold",
    });
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("Strict-Transport-Security")).toBe("max-age=31536000");
    expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  });

  it("reports database connectivity from the health endpoint", async () => {
    const response = await app.request(
      "/api/health",
      {},
      makeEnv(healthyDb),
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
      makeEnv(healthyDb, "https://app.kardad.example"),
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
      makeEnv(brokenDb),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: "degraded",
      database: "unavailable",
    });
  });
});
