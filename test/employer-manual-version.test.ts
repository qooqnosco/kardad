import { describe, expect, it } from "vitest";
import { employerManualWageVersionSchema } from "../src/index";

const validVersion = {
  versionLabel: "1404",
  effectiveFromJalali: "1404/01/01",
  multiplier: "711.48",
  baseSalaryRial: "3463656",
  rows: [
    {
      sourceRowNumber: 1,
      jobGroup: 1,
      baseSeniorityRate: "94000",
      jobWageRial: "3463656",
      seniorityPoints: 0,
      rowMultiplier: "711.48",
      rowBaseSalaryRial: "3463656",
    },
    {
      sourceRowNumber: 2,
      jobGroup: 2,
      baseSeniorityRate: "94200",
      jobWageRial: "3474328.20",
      seniorityPoints: 15,
      rowMultiplier: "711.48",
      rowBaseSalaryRial: "3463656",
    },
  ],
};

describe("manual employer wage versions", () => {
  it("accepts a valid annual wage table with exact decimal amounts", () => {
    expect(employerManualWageVersionSchema.safeParse(validVersion).success).toBe(true);
  });

  it("rejects a year that differs from the effective Jalali date", () => {
    const parsed = employerManualWageVersionSchema.safeParse({
      ...validVersion,
      versionLabel: "1403",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects duplicate job groups", () => {
    const parsed = employerManualWageVersionSchema.safeParse({
      ...validVersion,
      rows: [validVersion.rows[0], { ...validVersion.rows[1], jobGroup: 1 }],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a zero daily job wage and amounts with more than two decimals", () => {
    const zeroWage = employerManualWageVersionSchema.safeParse({
      ...validVersion,
      rows: [{ ...validVersion.rows[0], jobWageRial: "0" }],
    });
    const extraDecimals = employerManualWageVersionSchema.safeParse({
      ...validVersion,
      rows: [{ ...validVersion.rows[0], jobWageRial: "3463656.001" }],
    });
    expect(zeroWage.success).toBe(false);
    expect(extraDecimals.success).toBe(false);
  });
});
