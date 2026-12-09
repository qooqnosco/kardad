import { describe, expect, it } from "vitest";
import { acceptInvitationSchema, createInvitationSchema } from "../src/index";

describe("staff invitation validation", () => {
  it("accepts an expert invitation by email", () => {
    expect(createInvitationSchema.safeParse({
      displayName: "کارشناس نمونه",
      email: "Expert@Example.com",
      roleCode: "EXPERT",
    }).success).toBe(true);
  });

  it("normalizes email addresses to lowercase", () => {
    const result = createInvitationSchema.safeParse({
      displayName: "کارشناس نمونه",
      email: "Expert@Example.com",
      roleCode: "EXPERT",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.email).toBe("expert@example.com");
  });

  it("accepts an international mobile number", () => {
    expect(createInvitationSchema.safeParse({
      displayName: "بازبین نمونه",
      mobile: "+989121234567",
      roleCode: "REVIEWER",
    }).success).toBe(true);
  });

  it("rejects local mobile numbers without an international prefix", () => {
    expect(createInvitationSchema.safeParse({
      displayName: "بازبین نمونه",
      mobile: "09121234567",
      roleCode: "REVIEWER",
    }).success).toBe(false);
  });

  it("requires an email address or mobile number", () => {
    expect(createInvitationSchema.safeParse({
      displayName: "کارشناس نمونه",
      roleCode: "EXPERT",
    }).success).toBe(false);
  });

  it("does not allow administrator privileges through invitations", () => {
    expect(createInvitationSchema.safeParse({
      displayName: "مدیر نمونه",
      email: "admin@example.com",
      roleCode: "SYSTEM_ADMIN",
    }).success).toBe(false);
  });

  it("accepts only a 64-character token with valid derived password material", () => {
    const material = {
      salt: "AAECAwQFBgcICQoLDA0ODw",
      verifier: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
    };
    expect(acceptInvitationSchema.safeParse({ token: "a".repeat(64), ...material }).success).toBe(true);
    expect(acceptInvitationSchema.safeParse({ token: "bad-token", ...material }).success).toBe(false);
    expect(acceptInvitationSchema.safeParse({
      token: "a".repeat(64), ...material, password: "plaintext-must-not-be-accepted",
    }).success).toBe(false);
  });
});
