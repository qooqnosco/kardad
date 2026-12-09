import { describe, expect, it } from "vitest";
import { PASSWORD_ITERATIONS } from "../src/auth-constants";
import { createLoginProof, derivePasswordMaterial } from "../src/password";

describe("client-side password derivation", () => {
  it("uses 600,000 PBKDF2 rounds and a random 16-byte salt", async () => {
    expect(PASSWORD_ITERATIONS).toBe(600_000);
    const material = await derivePasswordMaterial("a-strong-test-password-123");
    expect(material.salt).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(material.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("is deterministic for a supplied salt and normalizes Unicode consistently", async () => {
    const salt = "AAECAwQFBgcICQoLDA0ODw";
    const first = await derivePasswordMaterial("Cafe\u0301-password-12345", salt);
    const second = await derivePasswordMaterial("Café-password-12345", salt);
    expect(first).toEqual(second);
  });

  it("creates distinct HMAC proofs for different one-time challenges", async () => {
    const material = await derivePasswordMaterial("a-strong-test-password-123", "AAECAwQFBgcICQoLDA0ODw");
    const challengeId = "f42d18aa-43e1-4b20-b8b0-43bc9f1a229c";
    const nonce = "AQECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    const first = await createLoginProof(material.verifier, "expert@example.invalid", challengeId, nonce);
    const second = await createLoginProof(
      material.verifier,
      "expert@example.invalid",
      "b42d18aa-43e1-4b20-b8b0-43bc9f1a229c",
      nonce,
    );
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
    await expect(createLoginProof(material.verifier, "expert@example.invalid", challengeId, "bad"))
      .rejects.toThrow();
  });

  it("rejects passwords outside the local policy", async () => {
    await expect(derivePasswordMaterial("too-short")).rejects.toThrow();
    await expect(derivePasswordMaterial("x".repeat(129))).rejects.toThrow();
  });
});
