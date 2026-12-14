import { describe, expect, it } from "vitest";
import {
  resolveActualPaidDailyBaseWage,
  type WagePayrollEvidenceRow,
} from "../src/data/wage-assessment-payroll";

const service = { periodStart: "2025-01-01", periodEnd: "2025-01-31" };

function payroll(overrides: Partial<WagePayrollEvidenceRow> = {}): WagePayrollEvidenceRow {
  return {
    id: "pay-1",
    periodStart: "2025-01-01",
    periodEnd: "2025-01-31",
    baseWageRialHundredths: 12_500_000,
    baseWageBasis: "DAILY_RATE",
    paidDays: null,
    reviewStatus: "VERIFIED",
    evidenceReviewStatus: "VERIFIED",
    ...overrides,
  };
}

describe("verified payslip daily-base-wage resolution", () => {
  it("uses an explicitly daily base-wage rate from a verified payslip", () => {
    const result = resolveActualPaidDailyBaseWage(service, [payroll()]);
    expect(result.dailyBaseWageRialHundredths).toBe(12_500_000);
    expect(result.coverageCalendarDays).toBe(31);
    expect(result.missingCalendarDays).toBe(0);
    expect(result.usedPayPeriodIds).toEqual(["pay-1"]);
    expect(result.warnings).toEqual([]);
  });

  it("converts a period total to a daily rate using paid days with integer rounding", () => {
    const result = resolveActualPaidDailyBaseWage(service, [payroll({
      baseWageRialHundredths: 5_000_001,
      baseWageBasis: "PERIOD_TOTAL",
      paidDays: 3,
    })]);
    expect(result.dailyBaseWageRialHundredths).toBe(1_666_667);
  });

  it("accepts adjacent verified payslip periods when the daily rate is unchanged", () => {
    const result = resolveActualPaidDailyBaseWage(service, [
      payroll({ id: "pay-a", periodStart: "2025-01-01", periodEnd: "2025-01-15" }),
      payroll({ id: "pay-b", periodStart: "2025-01-16", periodEnd: "2025-01-31" }),
    ]);
    expect(result.dailyBaseWageRialHundredths).toBe(12_500_000);
    expect(result.coverageCalendarDays).toBe(31);
    expect(result.usedPayPeriodIds).toEqual(["pay-a", "pay-b"]);
  });

  it("requires service intervals to be split when the daily base wage changes", () => {
    const result = resolveActualPaidDailyBaseWage(service, [
      payroll({ id: "pay-a", periodStart: "2025-01-01", periodEnd: "2025-01-15" }),
      payroll({
        id: "pay-b",
        periodStart: "2025-01-16",
        periodEnd: "2025-01-31",
        baseWageRialHundredths: 13_000_000,
      }),
    ]);
    expect(result.dailyBaseWageRialHundredths).toBeNull();
    expect(result.warnings).toContain("BASE_WAGE_CHANGED_SPLIT_SERVICE_INTERVAL");
  });

  it("does not fill missing payroll coverage by guessing", () => {
    const result = resolveActualPaidDailyBaseWage(service, [
      payroll({ periodStart: "2025-01-01", periodEnd: "2025-01-20" }),
    ]);
    expect(result.dailyBaseWageRialHundredths).toBeNull();
    expect(result.coverageCalendarDays).toBe(20);
    expect(result.missingCalendarDays).toBe(11);
    expect(result.warnings).toContain("PAYSLIP_COVERAGE_INCOMPLETE");
  });

  it("excludes unverified payslips and never falls back to gross or net totals", () => {
    const result = resolveActualPaidDailyBaseWage(service, [
      payroll({ reviewStatus: "NEEDS_REVIEW" }),
      payroll({
        id: "pay-no-base",
        baseWageRialHundredths: null,
        baseWageBasis: null,
      }),
    ]);
    expect(result.dailyBaseWageRialHundredths).toBeNull();
    expect(result.missingCalendarDays).toBe(31);
    expect(result.warnings).toContain("VERIFIED_PAY_PERIOD_WITHOUT_COMPARABLE_BASE_WAGE");
  });

  it("rejects ambiguous overlapping verified payslips", () => {
    const result = resolveActualPaidDailyBaseWage(service, [
      payroll({ id: "pay-a", periodStart: "2025-01-01", periodEnd: "2025-01-20" }),
      payroll({ id: "pay-b", periodStart: "2025-01-15", periodEnd: "2025-01-31" }),
    ]);
    expect(result.dailyBaseWageRialHundredths).toBeNull();
    expect(result.warnings).toContain("OVERLAPPING_VERIFIED_PAY_PERIODS");
  });

  it("rejects period totals without positive paid days", () => {
    const result = resolveActualPaidDailyBaseWage(service, [payroll({
      baseWageBasis: "PERIOD_TOTAL",
      paidDays: 0,
    })]);
    expect(result.dailyBaseWageRialHundredths).toBeNull();
    expect(result.warnings).toContain("VERIFIED_PAY_PERIOD_WITHOUT_COMPARABLE_BASE_WAGE");
  });

  it("rejects malformed service dates", () => {
    const result = resolveActualPaidDailyBaseWage(
      { periodStart: "2025-02-30", periodEnd: "2025-03-01" },
      [payroll()],
    );
    expect(result.dailyBaseWageRialHundredths).toBeNull();
    expect(result.warnings).toContain("INVALID_SERVICE_PERIOD_DATES");
  });
});
