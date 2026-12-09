import { describe, expect, it } from "vitest";
import app from "../src/index";

const unusedDb = {
  prepare: () => {
    throw new Error("Database should not be accessed by this test");
  },
} as unknown as D1Database;

const env = {
  DB: unusedDb,
  APP_ENV: "test",
  ALLOWED_ORIGINS: "",
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
} as unknown as Env;

describe("authentication boundary", () => {
  it("does not disclose a session for an unauthenticated request", async () => {
    const response = await app.request("/api/auth/me", {}, env);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "UNAUTHENTICATED" });
  });

  it("revokes an absent session safely and clears the cookie", async () => {
    const response = await app.request("/api/auth/logout", { method: "POST" }, env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });

  it("keeps administrator bootstrap disabled unless a Worker secret is configured", async () => {
    const response = await app.request(
      "/api/auth/bootstrap",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Kardad-Bootstrap-Secret": "not-configured" },
        body: JSON.stringify({
          displayName: "Initial Administrator",
          email: "admin@example.invalid",
          password: "a-long-test-password-123",
        }),
      },
      env,
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "BOOTSTRAP_UNAVAILABLE" });
  });

  it("rejects malformed login requests without querying the database", async () => {
    const response = await app.request(
      "/api/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" } },
      env,
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "INVALID_CREDENTIALS" });
  });
});
