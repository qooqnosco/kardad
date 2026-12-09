import { describe, expect, it } from "vitest";
import { createCasePartySchema } from "../src/index";

describe("case party validation", () => {
  it("accepts a person claimant and trims the display name", () => {
    const result = createCasePartySchema.safeParse({
      partyType: "PERSON",
      partyRole: "CLAIMANT",
      displayName: "  کارگر خواهان  ",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.displayName).toBe("کارگر خواهان");
  });

  it("accepts an organization respondent", () => {
    const result = createCasePartySchema.safeParse({
      partyType: "ORGANIZATION",
      partyRole: "RESPONDENT",
      displayName: "شرکت نمونه",
      employerId: "00000000-0000-4000-8000-000000000001",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a person with an employer link", () => {
    expect(createCasePartySchema.safeParse({
      partyType: "PERSON",
      partyRole: "CLAIMANT",
      displayName: "خواهان پرونده",
      employerId: "00000000-0000-4000-8000-000000000001",
    }).success).toBe(false);
  });

  it("rejects an organization with a worker link", () => {
    expect(createCasePartySchema.safeParse({
      partyType: "ORGANIZATION",
      partyRole: "RESPONDENT",
      displayName: "شرکت طرف دعوا",
      workerId: "00000000-0000-4000-8000-000000000001",
    }).success).toBe(false);
  });

  it("does not accept raw national identifiers", () => {
    expect(createCasePartySchema.safeParse({
      partyType: "PERSON",
      partyRole: "CLAIMANT",
      displayName: "کارگر",
      nationalId: "0012345678",
    }).success).toBe(false);
  });

  it("rejects unsupported legal party roles", () => {
    expect(createCasePartySchema.safeParse({
      partyType: "PERSON",
      partyRole: "EMPLOYEE",
      displayName: "کارگر",
    }).success).toBe(false);
  });
});
