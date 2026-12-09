import { describe, expect, it } from "vitest";
import app, { bootstrapSaltSchema } from "../src/index";
import {
  getCanonicalPasswordIdentifier,
  getDummyPasswordSalt,
  getStoredPasswordSalt,
  hashPasswordVerifier,
  isValidAuthPepper,
  verifyLoginProof,
} from "../src/auth";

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

const authReadyEnv = {
  ...env,
  AUTH_PEPPER: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
} as Env;

describe("authentication boundary", () => {
  it("accepts either bootstrap identifier and normalizes blank optional fields", () => {
    expect(bootstrapSaltSchema.safeParse({ email: "admin@example.invalid", mobile: "" }).success).toBe(true);
    expect(bootstrapSaltSchema.safeParse({ email: "", mobile: "+989121234567" }).success).toBe(true);
    expect(bootstrapSaltSchema.safeParse({ email: "", mobile: "989121234567" }).success).toBe(true);
    expect(bootstrapSaltSchema.safeParse({ email: "", mobile: "" }).success).toBe(false);
    expect(bootstrapSaltSchema.safeParse({ email: "admin@example.invalid", mobile: "+989121234567" }).success).toBe(true);
  });

  it("encrypts password verifiers at rest and verifies one-time challenge proofs", async () => {
    const userId = "00000000-0000-4000-8000-000000000001";
    const otherUserId = "00000000-0000-4000-8000-000000000002";
    const identifier = "admin@example.invalid";
    const salt = "AAECAwQFBgcICQoLDA0ODw";
    const verifier = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    const pepper = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const challengeId = "f42d18aa-43e1-4b20-b8b0-43bc9f1a229c";
    const nonce = "AQECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    const proof = await import("../src/password").then(({ createLoginProof }) =>
      createLoginProof(verifier, identifier, challengeId, nonce),
    );
    const encoded = await hashPasswordVerifier(userId, salt, verifier, pepper);

    expect(encoded.startsWith("kardad-pbkdf2-aesgcm$600000$")).toBe(true);
    expect(encoded.split("$")).toHaveLength(5);
    expect(encoded).not.toContain(verifier);
    expect(getStoredPasswordSalt(encoded)).toBe(salt);
    await expect(verifyLoginProof(userId, encoded, identifier, challengeId, nonce, proof, pepper)).resolves.toBe(true);
    await expect(verifyLoginProof(userId, encoded, identifier, challengeId, "AgECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8", proof, pepper)).resolves.toBe(false);
    await expect(verifyLoginProof(otherUserId, encoded, identifier, challengeId, nonce, proof, pepper)).resolves.toBe(false);
    await expect(verifyLoginProof(userId, encoded, identifier, challengeId, nonce, proof, "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).resolves.toBe(false);
    await expect(verifyLoginProof(userId, encoded, identifier, challengeId, nonce, "not-a-proof", pepper)).resolves.toBe(false);
  });

  it("uses the same canonical salt identifier for email and mobile aliases", async () => {
    const fromEmail = getCanonicalPasswordIdentifier(
      "Expert@Example.com",
      "+989121234567",
      "Expert@Example.com",
    );
    const fromMobile = getCanonicalPasswordIdentifier(
      "Expert@Example.com",
      "+989121234567",
      "+989121234567",
    );
    expect(fromEmail).toBe("expert@example.com");
    expect(fromMobile).toBe(fromEmail);
    const pepper = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    await expect(getDummyPasswordSalt(fromEmail, pepper))
      .resolves.toBe(await getDummyPasswordSalt(fromMobile, pepper));
  });


  it("returns the same login salt for both aliases through the real salt endpoint", async () => {
    const pepper = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const storedUser = {
      id: "00000000-0000-4000-8000-000000000003",
      email: "Expert@Example.com",
      mobile: "+989121234567",
      status: "ACTIVE",
    };
    const db = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          first: async () => {
            if (sql.includes("auth_login_limits")) return null;
            if (sql.includes("SELECT COUNT(*) AS count FROM auth_login_challenges")) return { count: 0 };
            if (sql.includes("SELECT id, email, mobile, status FROM users")) {
              const supplied = String(values[0]);
              return supplied === "expert@example.com" || supplied === "+989121234567"
                ? storedUser
                : null;
            }
            return null;
          },
          run: async () => ({ success: true, meta: { changes: 1 } }),
        }),
      }),
    } as unknown as D1Database;
    const testEnv = { ...authReadyEnv, DB: db } as unknown as Env;
    const request = (identifier: string) => app.request(
      "/api/auth/salt",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier }),
      },
      testEnv,
    );

    const emailResponse = await request("Expert@Example.com");
    const mobileResponse = await request("+989121234567");
    expect(emailResponse.status).toBe(200);
    expect(mobileResponse.status).toBe(200);
    const emailPayload = await emailResponse.json() as { salt: string };
    const mobilePayload = await mobileResponse.json() as { salt: string };
    expect(emailPayload.salt).toBe(mobilePayload.salt);
    await expect(getDummyPasswordSalt("expert@example.com", pepper))
      .resolves.toBe(emailPayload.salt);
  });

  it("validates AUTH_PEPPER and generates stable opaque dummy salts", async () => {
    const pepper = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    expect(isValidAuthPepper(pepper)).toBe(true);
    expect(isValidAuthPepper("short")).toBe(false);
    const first = await getDummyPasswordSalt("missing@example.invalid", pepper);
    await expect(getDummyPasswordSalt("missing@example.invalid", pepper)).resolves.toBe(first);
    await expect(getDummyPasswordSalt("other@example.invalid", pepper)).resolves.not.toBe(first);
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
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

  it("reports missing AUTH_PEPPER before returning a login salt", async () => {
    const response = await app.request(
      "/api/auth/salt",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "admin@example.invalid" }),
      },
      env,
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "AUTH_CONFIGURATION_ERROR" });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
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
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: "bad", salt: "short", verifier: "short" }) },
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
        body: JSON.stringify({
          token: "a".repeat(64),
          salt: "AAECAwQFBgcICQoLDA0ODw",
          verifier: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
        }),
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
      authReadyEnv,
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "INVALID_CREDENTIALS" });
  });
});
