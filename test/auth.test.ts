import { describe, expect, it } from "vitest";
import app from "../src/index";
import { hashPassword, verifyStoredPassword } from "../src/auth";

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

const allowedOriginEnv = {
  ...env,
  ALLOWED_ORIGINS: "https://kardad.qooqnos.workers.dev",
} as Env;

describe("authentication boundary", () => {
  it("stores passwords as salted PBKDF2 hashes and verifies them", async () => {
    const password = "a-strong-test-password-123";
    const encoded = await hashPassword(password);
    expect(encoded.startsWith("pbkdf2-sha256$600000$")).toBe(true);
    await expect(verifyStoredPassword(password, encoded)).resolves.toBe(true);
    await expect(verifyStoredPassword("incorrect-password", encoded)).resolves.toBe(false);
  });

  it("does not disclose a session for an unauthenticated request", async () => {
    const response = await app.request("/api/auth/me", {}, env);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "UNAUTHENTICATED" });
  });

  it("rejects browser requests from an origin outside the allowlist", async () => {
    const response = await app.request(
      "/api/auth/me",
      { headers: { Origin: "https://attacker.invalid" } },
      allowedOriginEnv,
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "ORIGIN_NOT_ALLOWED" });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("returns credentialed CORS headers only for the configured origin", async () => {
    const response = await app.request(
      "/api/auth/me",
      { headers: { Origin: "https://kardad.qooqnos.workers.dev" } },
      allowedOriginEnv,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://kardad.qooqnos.workers.dev");
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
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

  it("does not list cases without an authenticated session", async () => {
    const response = await app.request("/api/cases", {}, env);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "UNAUTHENTICATED" });
  });

  it("does not create cases without an authenticated session", async () => {
    const response = await app.request(
      "/api/cases",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      env,
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "UNAUTHENTICATED" });
  });

  it("does not list case questions without an authenticated session", async () => {
    const response = await app.request("/api/cases/00000000-0000-4000-8000-000000000001/questions", {}, env);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "UNAUTHENTICATED" });
  });

  it("does not create case questions without an authenticated session", async () => {
    const response = await app.request(
      "/api/cases/00000000-0000-4000-8000-000000000001/questions",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionText: "پرسش کارشناسی" }) },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("does not update case-question responses without an authenticated session", async () => {
    const response = await app.request(
      "/api/cases/00000000-0000-4000-8000-000000000001/questions/00000000-0000-4000-8000-000000000002/response",
      { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ responseText: "پاسخ مستند" }) },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("does not list case parties without an authenticated session", async () => {
    const response = await app.request("/api/cases/00000000-0000-4000-8000-000000000001/parties", {}, env);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "UNAUTHENTICATED" });
  });

  it("does not create case parties without an authenticated session", async () => {
    const response = await app.request(
      "/api/cases/00000000-0000-4000-8000-000000000001/parties",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partyType: "PERSON", partyRole: "CLAIMANT", displayName: "کارگر خواهان" }) },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("does not expose the staff directory without an administrator session", async () => {
    const response = await app.request("/api/admin/users", {}, env);
    expect(response.status).toBe(401);
  });

  it("does not expose assignable users without an administrator session", async () => {
    const response = await app.request("/api/admin/assignable-users", {}, env);
    expect(response.status).toBe(401);
  });

  it("does not create staff invitations without an administrator session", async () => {
    const response = await app.request(
      "/api/admin/invitations",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName: "کارشناس", email: "expert@example.com", roleCode: "EXPERT" }) },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("does not list staff invitations without an administrator session", async () => {
    const response = await app.request("/api/admin/invitations", {}, env);
    expect(response.status).toBe(401);
  });

  it("does not revoke staff invitations without an administrator session", async () => {
    const response = await app.request(
      "/api/admin/invitations/00000000-0000-4000-8000-000000000001",
      { method: "DELETE" },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("does not list case assignments without an administrator session", async () => {
    const response = await app.request("/api/cases/00000000-0000-4000-8000-000000000001/assignments", {}, env);
    expect(response.status).toBe(401);
  });

  it("does not create case assignments without an administrator session", async () => {
    const response = await app.request(
      "/api/cases/00000000-0000-4000-8000-000000000001/assignments",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: "00000000-0000-4000-8000-000000000002", assignmentRole: "REVIEWER" }) },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("does not revoke case assignments without an administrator session", async () => {
    const response = await app.request(
      "/api/cases/00000000-0000-4000-8000-000000000001/assignments/00000000-0000-4000-8000-000000000002",
      { method: "DELETE" },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("rejects malformed invitation acceptance input before accessing the database", async () => {
    const response = await app.request(
      "/api/auth/accept-invitation",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: "bad", password: "short" }) },
      env,
    );
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toEqual({ error: "VALIDATION_FAILED" });
  });

  it("does not expose assignable staff without an administrator session", async () => {
    const response = await app.request("/api/admin/assignable-users", {}, env);
    expect(response.status).toBe(401);
  });

  it("does not list case assignments without a session", async () => {
    const response = await app.request("/api/cases/00000000-0000-4000-8000-000000000001/assignments", {}, env);
    expect(response.status).toBe(401);
  });

  it("does not create case assignments without a session", async () => {
    const response = await app.request(
      "/api/cases/00000000-0000-4000-8000-000000000001/assignments",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: "00000000-0000-4000-8000-000000000002", assignmentRole: "REVIEWER" }) },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("does not revoke case assignments without a session", async () => {
    const response = await app.request(
      "/api/cases/00000000-0000-4000-8000-000000000001/assignments/00000000-0000-4000-8000-000000000002",
      { method: "DELETE" },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("rejects an invitation token that is well-formed but not found", async () => {
    const invitationDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => null,
        }),
      }),
    } as unknown as D1Database;
    const invitationEnv = { ...env, DB: invitationDb } as unknown as Env;
    const response = await app.request(
      "/api/auth/accept-invitation",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "a".repeat(64), password: "strong-passphrase-123" }),
      },
      invitationEnv,
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "INVITATION_INVALID_OR_EXPIRED" });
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
