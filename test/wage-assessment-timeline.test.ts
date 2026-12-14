import { describe, expect, it } from "vitest";
import {
  calculateDualWageAssessmentTotals,
  calculateWageAssessmentTrack,
  type WageAssessmentServicePeriodInput,
  type WageAssessmentTrackPeriodInput,
} from "../src/data/wage-assessment-timeline";

const firstService: WageAssessmentServicePeriodInput = {
  id: "service-2025-01",
  employmentPeriodId: "employment-1",
  periodStart: "2025-01-01",
  periodEnd: "2025-01-31",
  insuredDays: 20,
  actualPaidDailyBaseWageRialHundredths: 9_000_000,
};

const secondService: WageAssessmentServicePeriodInput = {
  id: "service-2025-02",
  employmentPeriodId: "employment-1",
  periodStart: "2025-02-01",
  periodEnd: "2025-02-28",
  insuredDays: 18,
  actualPaidDailyBaseWageRialHundredths: 9_500_000,
};

const employerRows: WageAssessmentTrackPeriodInput[] = [
  {
    servicePeriodId: firstService.id,
    sourceVersionId: "employer-version-1403",
    recordedGroup: 7,
    expertAssessedGroup: 9,
    recordedJobWageRialHundredths: 8_000_000,
    recordedCumulativeSeniorityRialHundredths: 1_000_000,
    expertJobWageRialHundredths: 10_000_000,
    expertCumulativeSeniorityRialHundredths: 1_000_000,
  },
  {
    servicePeriodId: secondService.id,
    sourceVersionId: "employer-version-1404",
    recordedGroup: 8,
    expertAssessedGroup: 10,
    recordedJobWageRialHundredths: 8_500_000,
    recordedCumulativeSeniorityRialHundredths: 1_100_000,
    expertJobWageRialHundredths: 10_500_000,
    expertCumulativeSeniorityRialHundredths: 1_100_000,
  },
];

const nationalRows: WageAssessmentTrackPeriodInput[] = [
  {
    servicePeriodId: firstService.id,
    sourceVersionId: "national-version-1403",
    recordedGroup: 3,
    expertAssessedGroup: 5,
    recordedJobWageRialHundredths: 7_000_000,
    recordedCumulativeSeniorityRialHundredths: 1_000_000,
    expertJobWageRialHundredths: 9_000_000,
    expertCumulativeSeniorityRialHundredths: 1_000_000,
  },
  {
    servicePeriodId: secondService.id,
    sourceVersionId: "national-version-1404",
    recordedGroup: 4,
    expertAssessedGroup: 6,
    recordedJobWageRialHundredths: 7_500_000,
    recordedCumulativeSeniorityRialHundredths: 1_100_000,
    expertJobWageRialHundredths: 9_500_000,
    expertCumulativeSeniorityRialHundredths: 1_100_000,
  },
];

describe("dual-track wage assessment aggregation", () => {
  it("calculates two independent results using each track's own recorded and expert groups", () => {
    const result = calculateDualWageAssessmentTotals({
      servicePeriods: [firstService, secondService],
      employerTrackPeriods: employerRows,
      nationalTrackPeriods: nationalRows,
    });

    expect(result.eligibleInsuredDays).toBe(38);
    expect(result.tracks.EMPLOYER_HANDBOOK.calculationTrack).toBe("EMPLOYER_HANDBOOK");
    expect(result.tracks.NATIONAL_SCHEME.calculationTrack).toBe("NATIONAL_SCHEME");

    expect(result.tracks.EMPLOYER_HANDBOOK.periods.map((row) => [
      row.recordedGroup, row.expertAssessedGroup,
    ])).toEqual([[7, 9], [8, 10]]);
    expect(result.tracks.NATIONAL_SCHEME.periods.map((row) => [
      row.recordedGroup, row.expertAssessedGroup,
    ])).toEqual([[3, 5], [4, 6]]);

    expect(result.tracks.EMPLOYER_HANDBOOK.recordedEntitlementTotalRialHundredths)
      .toBe(9_000_000 * 20 + 9_600_000 * 18);
    expect(result.tracks.EMPLOYER_HANDBOOK.expertVsRecordedDifferenceRialHundredths)
      .toBe(2_000_000 * 20 + 2_000_000 * 18);
    expect(result.tracks.NATIONAL_SCHEME.recordedEntitlementTotalRialHundredths)
      .toBe(8_000_000 * 20 + 8_600_000 * 18);
    expect(result.tracks.NATIONAL_SCHEME.expertVsRecordedDifferenceRialHundredths)
      .toBe(2_000_000 * 20 + 2_000_000 * 18);

    expect(result.tracks.EMPLOYER_HANDBOOK.sourceVersionIds).toEqual([
      "employer-version-1403", "employer-version-1404",
    ]);
    expect(result.tracks.NATIONAL_SCHEME.sourceVersionIds).toEqual([
      "national-version-1403", "national-version-1404",
    ]);
  });

  it("compares against actual paid daily base wage only when the verified component baseline is complete", () => {
    const result = calculateWageAssessmentTrack({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [firstService, { ...secondService, actualPaidDailyBaseWageRialHundredths: null }],
      trackPeriods: employerRows,
    });

    expect(result.actualPaidCoverageDays).toBe(20);
    expect(result.actualPaidMissingDays).toBe(18);
    expect(result.actualPaidPartialTotalRialHundredths).toBe(180_000_000);
    expect(result.actualPaidTotalRialHundredths).toBeNull();
    expect(result.expertVsActualPaidDifferenceRialHundredths).toBeNull();
    expect(result.warnings).toContain("ACTUAL_PAID_BASELINE_INCOMPLETE");
  });

  it("keeps a negative expert-versus-recorded difference instead of silently clamping it to zero", () => {
    const result = calculateWageAssessmentTrack({
      calculationTrack: "NATIONAL_SCHEME",
      servicePeriods: [firstService],
      trackPeriods: [{
        ...nationalRows[0],
        expertJobWageRialHundredths: 6_000_000,
      }],
    });

    expect(result.expertVsRecordedDifferenceRialHundredths).toBe(-1_000_000 * 20);
  });

  it("rejects a service row that is not mapped in a calculation track", () => {
    expect(() => calculateWageAssessmentTrack({
      calculationTrack: "NATIONAL_SCHEME",
      servicePeriods: [firstService, secondService],
      trackPeriods: [nationalRows[0]],
    })).toThrow("TRACK_PERIODS_MISSING_SERVICE_ROWS:service-2025-02");
  });

  it("rejects duplicate track mappings for one insurance service row", () => {
    expect(() => calculateWageAssessmentTrack({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [firstService],
      trackPeriods: [employerRows[0], employerRows[0]],
    })).toThrow("DUPLICATE_TRACK_PERIOD:service-2025-01");
  });

  it("rejects overlapping service periods for the same employment", () => {
    expect(() => calculateWageAssessmentTrack({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [
        firstService,
        { ...secondService, periodStart: "2025-01-31" },
      ],
      trackPeriods: employerRows,
    })).toThrow("OVERLAPPING_SERVICE_PERIODS");
  });

  it("rejects service days above the calendar-day interval", () => {
    expect(() => calculateWageAssessmentTrack({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [{ ...firstService, insuredDays: 32 }],
      trackPeriods: [employerRows[0]],
    })).toThrow("INVALID_INSURED_DAYS");
  });

  it("rejects wage values with fractional hundredths or negative amounts", () => {
    expect(() => calculateWageAssessmentTrack({
      calculationTrack: "NATIONAL_SCHEME",
      servicePeriods: [firstService],
      trackPeriods: [{
        ...nationalRows[0],
        recordedJobWageRialHundredths: -1,
      }],
    })).toThrow("INVALID_AMOUNT:recordedJobWage:service-2025-01");
  });

  it("rejects a dual calculation when the tracks do not cover the same insured days", () => {
    expect(() => calculateDualWageAssessmentTotals({
      servicePeriods: [firstService],
      employerTrackPeriods: [employerRows[0]],
      nationalTrackPeriods: [{
        ...nationalRows[0],
        servicePeriodId: "missing-service-row",
      }],
    })).toThrow("UNKNOWN_SERVICE_PERIOD:missing-service-row");
  });
});
