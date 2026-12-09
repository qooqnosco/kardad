import { describe, expect, it } from "vitest";
import { createCaseAssignmentSchema } from "../src/index";

describe("case assignment validation", () => {
  it.each(["LEAD_EXPERT", "CONTRIBUTOR", "REVIEWER"])(
    "accepts the %s assignment role",
    (assignmentRole) => {
      const result = createCaseAssignmentSchema.safeParse({
        userId: "00000000-0000-4000-8000-000000000001",
        assignmentRole,
      });
      expect(result.success).toBe(true);
    },
  );

  it("requires a valid user UUID", () => {
    expect(createCaseAssignmentSchema.safeParse({
      userId: "not-a-uuid",
      assignmentRole: "CONTRIBUTOR",
    }).success).toBe(false);
  });

  it("rejects unsupported assignment roles", () => {
    expect(createCaseAssignmentSchema.safeParse({
      userId: "00000000-0000-4000-8000-000000000001",
      assignmentRole: "SYSTEM_ADMIN",
    }).success).toBe(false);
  });

  it("rejects unexpected fields", () => {
    expect(createCaseAssignmentSchema.safeParse({
      userId: "00000000-0000-4000-8000-000000000001",
      assignmentRole: "REVIEWER",
      isAdmin: true,
    }).success).toBe(false);
  });
});
