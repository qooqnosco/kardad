import { describe, expect, it } from "vitest";
import { PASSWORD_ITERATIONS } from "../src/auth-constants";
import { derivePasswordMaterial } from "../src/password";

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

  it("rejects passwords outside the local policy", async () => {
    await expect(derivePasswordMaterial("too-short")).rejects.toThrow();
    await expect(derivePasswordMaterial("x".repeat(129))).rejects.toThrow();
  });
});
