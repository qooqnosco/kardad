import { describe, expect, it } from "vitest";
import {
  createWageAssessmentEvidenceSchema,
  createWageAssessmentPeriodSchema,
  updateWageAssessmentPeriodSchema,
  createWageAssessmentSchema,
  createWagePayPeriodSchema,
  createWageServicePeriodSchema,
  createAssessmentEmploymentPeriodSchema,
  updateAssessmentEmploymentPeriodSchema,
  reviewAssessmentEmploymentPeriodSchema,
  wagePeriodsOverlap,
  wagePeriodContainsInterval,
  getJalaliYearFromIsoDate,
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
      recordedGroup: 7,
      expertAssessedGroup: 8,
      sourceVersionId: id,
    });
    const national = createWageAssessmentPeriodSchema.safeParse({
      employmentPeriodId: "00000000-0000-4000-8000-000000000004",
      calculationTrack: "NATIONAL_SCHEME",
      periodStart: "2020-01-01",
      periodEnd: "2020-12-31",
      recordedGroup: 5,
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
      recordedGroup: 7,
      expertAssessedGroup: 8,
    }).success).toBe(false);
  });

  it("rejects job groups outside the 1–20 wage-group range", () => {
    expect(createWageAssessmentPeriodSchema.safeParse({
      employmentPeriodId: "00000000-0000-4000-8000-000000000004",
      calculationTrack: "NATIONAL_SCHEME",
      periodStart: "2020-01-01",
      sourceVersionId: id,
      recordedGroup: 21,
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

  it("requires an explicit basis for each entered payslip wage component", () => {
    expect(createWagePayPeriodSchema.safeParse({
      evidenceId: id,
      periodStart: "2020-01-01",
      periodEnd: "2020-01-31",
      paidDays: 31,
      baseWageRialHundredths: 100000,
    }).success).toBe(false);
    expect(createWagePayPeriodSchema.safeParse({
      evidenceId: id,
      periodStart: "2020-01-01",
      periodEnd: "2020-01-31",
      paidDays: 31,
      baseWageRialHundredths: 100000,
      baseWageBasis: "PERIOD_TOTAL",
    }).success).toBe(true);
  });

  it("requires paid days when a base wage is a period total", () => {
    expect(createWagePayPeriodSchema.safeParse({
      evidenceId: id,
      periodStart: "2020-01-01",
      periodEnd: "2020-01-31",
      baseWageRialHundredths: 100000,
      baseWageBasis: "PERIOD_TOTAL",
    }).success).toBe(false);
  });

  it("does not allow an amount basis without its wage amount", () => {
    expect(createWagePayPeriodSchema.safeParse({
      evidenceId: id,
      periodStart: "2020-01-01",
      periodEnd: "2020-01-31",
      jobWageBasis: "DAILY_RATE",
    }).success).toBe(false);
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


describe("Jalali year resolution for the annual wage engine", () => {
  it("resolves Gregorian dates on both sides of Nowruz to the correct Jalali year", () => {
    expect(getJalaliYearFromIsoDate("2024-03-19")).toBe(1402);
    expect(getJalaliYearFromIsoDate("2024-03-20")).toBe(1403);
    expect(getJalaliYearFromIsoDate("2025-03-20")).toBe(1403);
    expect(getJalaliYearFromIsoDate("2025-03-21")).toBe(1404);
  });

  it("rejects malformed or impossible ISO dates instead of guessing a Jalali year", () => {
    expect(getJalaliYearFromIsoDate("2025-02-30")).toBeNull();
    expect(getJalaliYearFromIsoDate("not-a-date")).toBeNull();
  });
});


describe("assessment employment-period validation", () => {
  it("accepts a sourced employment period with an open end date", () => {
    expect(createAssessmentEmploymentPeriodSchema.safeParse({
      startDate: "2020-01-01",
      positionTitle: "راننده",
      recordedJobGroup: 7,
      contractReference: "حکم ۱۲۳",
    }).success).toBe(true);
  });

  it("rejects an employment period whose end date precedes its start", () => {
    expect(createAssessmentEmploymentPeriodSchema.safeParse({
      startDate: "2020-03-01",
      endDate: "2020-02-29",
    }).success).toBe(false);
  });

  it("rejects groups outside 1–20 in employment history", () => {
    expect(createAssessmentEmploymentPeriodSchema.safeParse({
      startDate: "2020-01-01",
      recordedJobGroup: 21,
    }).success).toBe(false);
  });

  it("requires at least one field in an employment-period update", () => {
    expect(updateAssessmentEmploymentPeriodSchema.safeParse({}).success).toBe(false);
  });

  it("accepts clearing an employment end date", () => {
    expect(updateAssessmentEmploymentPeriodSchema.safeParse({ endDate: null }).success).toBe(true);
  });

  it("rejects reversed dates in an update payload", () => {
    expect(updateAssessmentEmploymentPeriodSchema.safeParse({
      startDate: "2020-03-01",
      endDate: "2020-02-29",
    }).success).toBe(false);
  });

  it("accepts a review decision with a human review note", () => {
    expect(reviewAssessmentEmploymentPeriodSchema.safeParse({
      evidenceStatus: "VERIFIED",
      reviewNote: "با حکم کارگزینی تطبیق شد.",
    }).success).toBe(true);
  });
});


describe("wage assessment period update validation", () => {
  it("accepts a partial update that changes a recorded or expert group", () => {
    expect(updateWageAssessmentPeriodSchema.safeParse({ recordedGroup: 8, expertAssessedGroup: 9 }).success).toBe(true);
  });

  it("allows clearing an optional job title or rationale", () => {
    expect(updateWageAssessmentPeriodSchema.safeParse({ expertJobTitle: null, rationale: null }).success).toBe(true);
  });

  it("rejects an empty update", () => {
    expect(updateWageAssessmentPeriodSchema.safeParse({}).success).toBe(false);
  });

  it("rejects groups outside the supported 1–20 range", () => {
    expect(updateWageAssessmentPeriodSchema.safeParse({ expertAssessedGroup: 21 }).success).toBe(false);
  });

  it("rejects reversed date ranges when both endpoints are supplied", () => {
    expect(updateWageAssessmentPeriodSchema.safeParse({
      periodStart: "2025-06-01",
      periodEnd: "2025-05-31",
    }).success).toBe(false);
  });

  it("accepts changing the source or track independently", () => {
    expect(updateWageAssessmentPeriodSchema.safeParse({
      calculationTrack: "NATIONAL_SCHEME",
      sourceVersionId: "00000000-0000-4000-8000-000000000001",
    }).success).toBe(true);
  });
});
