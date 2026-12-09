import { describe, expect, it } from "vitest";
import { createCaseSchema } from "../src/index";

describe("case input date validation", () => {
  it("accepts valid ISO calendar dates, including leap days", () => {
    const result = createCaseSchema.safeParse({
      caseNumber: "1405/123",
      authorityName: "شعبه اول",
      appointmentDate: "2024-02-29",
      dueDate: "2024-03-01",
    });
    expect(result.success).toBe(true);
  });

  it.each(["2024-02-30", "2024-13-01", "2024-00-10", "29/02/2024"])(
    "rejects an invalid ISO calendar date: %s",
    (date) => {
      const result = createCaseSchema.safeParse({
        caseNumber: "1405/123",
        authorityName: "شعبه اول",
        appointmentDate: date,
      });
      expect(result.success).toBe(false);
    },
  );

  it("rejects a response deadline earlier than the appointment date", () => {
    const result = createCaseSchema.safeParse({
      caseNumber: "1405/124",
      authorityName: "شعبه اول",
      appointmentDate: "2026-05-12",
      dueDate: "2026-05-11",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("dueDate"))).toBe(true);
    }
  });

  it("accepts a response deadline on the same day as the appointment", () => {
    const result = createCaseSchema.safeParse({
      caseNumber: "1405/125",
      authorityName: "شعبه اول",
      appointmentDate: "2026-05-12",
      dueDate: "2026-05-12",
    });
    expect(result.success).toBe(true);
  });
});
