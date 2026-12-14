import { describe, expect, it } from "vitest";
import {
  createWageAssessmentEvidenceSchema,
  createWageAssessmentPeriodSchema,
  createWageAssessmentSchema,
  createWagePayPeriodSchema,
  createWageServicePeriodSchema,
  wagePeriodsOverlap,
  wagePeriodContainsInterval,
} from "../src/case-wage-assessments";

const id = "00000000-0000-4000-8000-000000000001";

describe("case wage assessment input validation", () => {
  it("accepts one assessment snapshot with a current monthly wage", () => {
    const result = createWageAssessmentSchema.safeParse({
      workerId: id,
      employerId: "00000000-0000-4000-8000-000000000002",
      assessmentDate: "2026-12-14",
      currentWageAmountRialHundredths: 125000000,
      currentWageUnit: "RIAL_PER_MONTH",
      currentWagePeriodStart: "2026-11-01",
      currentWagePeriodEnd: "2026-11-30",
      currentWageComponents: { base: 90000000, seniority: 25000000 },
    });
    expect(result.success).toBe(true);
  });

  it("rejects reversed assessment wage periods", () => {
    expect(createWageAssessmentSchema.safeParse({
      workerId: id,
      employerId: "00000000-0000-4000-8000-000000000002",
      assessmentDate: "2026-12-14",
      currentWagePeriodStart: "2026-11-30",
      currentWagePeriodEnd: "2026-11-01",
    }).success).toBe(false);
  });

  it("requires a separate valid source reference for each calculation track", () => {
    const employer = createWageAssessmentPeriodSchema.safeParse({
      employmentPeriodId: "00000000-0000-4000-8000-000000000004",
      calculationTrack: "EMPLOYER_HANDBOOK",
      periodStart: "2020-01-01",
      periodEnd: "2020-12-31",
      employerAssignedGroup: 7,
      expertAssessedGroup: 8,
      sourceVersionId: id,
    });
    const national = createWageAssessmentPeriodSchema.safeParse({
      employmentPeriodId: "00000000-0000-4000-8000-000000000004",
      calculationTrack: "NATIONAL_SCHEME",
      periodStart: "2020-01-01",
      periodEnd: "2020-12-31",
      employerAssignedGroup: 5,
      expertAssessedGroup: 6,
      sourceVersionId: "00000000-0000-4000-8000-000000000003",
    });
    expect(employer.success).toBe(true);
    expect(national.success).toBe(true);
  });

  it("requires an employment-period link for each wage-track period", () => {
    expect(createWageAssessmentPeriodSchema.safeParse({
      calculationTrack: "EMPLOYER_HANDBOOK",
      periodStart: "2020-01-01",
      sourceVersionId: id,
      employerAssignedGroup: 7,
      expertAssessedGroup: 8,
    }).success).toBe(false);
  });

  it("rejects job groups outside the 1–20 wage-group range", () => {
    expect(createWageAssessmentPeriodSchema.safeParse({
      employmentPeriodId: "00000000-0000-4000-8000-000000000004",
      calculationTrack: "NATIONAL_SCHEME",
      periodStart: "2020-01-01",
      sourceVersionId: id,
      employerAssignedGroup: 21,
    }).success).toBe(false);
  });

  it("does not allow a document evidence period to run backwards", () => {
    expect(createWageAssessmentEvidenceSchema.safeParse({
      documentId: id,
      evidenceRole: "PAYSLIP",
      periodStart: "2020-02-01",
      periodEnd: "2020-01-01",
    }).success).toBe(false);
  });

  it("does not allow paid days to exceed the payslip calendar period", () => {
    expect(createWagePayPeriodSchema.safeParse({
      evidenceId: id,
      periodStart: "2020-01-01",
      periodEnd: "2020-01-31",
      paidDays: 32,
    }).success).toBe(false);
  });

  it("accepts a verified-service row linked to the assessed employment period", () => {
    expect(createWageServicePeriodSchema.safeParse({
      evidenceId: id,
      employmentPeriodId: "00000000-0000-4000-8000-000000000004",
      periodStart: "2020-02-01",
      periodEnd: "2020-02-29",
      insuredDays: 29,
      reportedWageRialHundredths: 125000000,
    }).success).toBe(true);
  });

  it("rejects social-security days above the inclusive calendar interval", () => {
    expect(createWageServicePeriodSchema.safeParse({
      evidenceId: id,
      employmentPeriodId: "00000000-0000-4000-8000-000000000004",
      periodStart: "2020-02-01",
      periodEnd: "2020-02-29",
      insuredDays: 30,
    }).success).toBe(false);
  });
  it("requires a service record to fit wholly inside one wage timeline segment", () => {
    const segment = { period_start: "2020-01-01", period_end: "2020-12-31" };
    expect(wagePeriodContainsInterval(segment, {
      period_start: "2020-02-01", period_end: "2020-02-29",
    })).toBe(true);
    expect(wagePeriodContainsInterval(segment, {
      period_start: "2020-12-20", period_end: "2021-01-10",
    })).toBe(false);
    expect(wagePeriodContainsInterval(segment, {
      period_start: "2021-01-01", period_end: "2021-01-31",
    })).toBe(false);
  });

});

describe("assessment timeline overlap detection", () => {
  it("treats adjacent date ranges as non-overlapping", () => {
    expect(wagePeriodsOverlap(
      { period_start: "2020-01-01", period_end: "2020-01-31" },
      { period_start: "2020-02-01", period_end: "2020-02-29" },
    )).toBe(false);
  });

  it("detects inclusive overlap within one track", () => {
    expect(wagePeriodsOverlap(
      { period_start: "2020-01-01", period_end: "2020-01-31" },
      { period_start: "2020-01-31", period_end: "2020-02-29" },
    )).toBe(true);
  });

  it("treats an open-ended employment segment as overlapping later segments", () => {
    expect(wagePeriodsOverlap(
      { period_start: "2020-01-01", period_end: null },
      { period_start: "2022-01-01", period_end: "2022-12-31" },
    )).toBe(true);
  });
});
