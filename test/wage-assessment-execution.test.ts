import { describe, expect, it } from "vitest";
import {
  calculateWageAssessmentTrackFromSources,
  type WageAssessmentAnnualProfile,
  type WageAssessmentExecutionServicePeriod,
} from "../src/data/wage-assessment-execution";
import type { CircularYear, CustomEmployerWageTable } from "../src/data/wageClassificationEngine";

function table(year: number): CustomEmployerWageTable {
  const wage = year === 1403 ? 10_000 : 12_000;
  return {
    sourceName: `verified-table-${year}`,
    mode: "EMPLOYER_TABLE",
    groupWages: Object.fromEntries(Array.from({ length: 20 }, (_, index) => [index + 1, wage + index * 1_000])),
    baseSeniorityByGroup: Object.fromEntries(Array.from({ length: 20 }, (_, index) => [index + 1, 200 + index * 50])),
  };
}

function circular(year: number): CircularYear {
  return {
    year,
    pct: 0.1,
    fixed: 0,
    minWage: 1,
    baseSenG1: 200,
    step1_11: 50,
    step12_20: 100,
  };
}

const service: WageAssessmentExecutionServicePeriod = {
  id: "service-1404-01",
  employmentPeriodId: "employment-1",
  periodStart: "2025-03-21",
  periodEnd: "2025-04-20",
  insuredDays: 10,
  jalaliYear: 1404,
  hireYear: 1403,
  actualPaidDailyBaseWageRialHundredths: 1_150_000,
};

function annualProfile(year: number, overrides: Partial<WageAssessmentAnnualProfile> = {}): WageAssessmentAnnualProfile {
  return {
    employmentPeriodId: "employment-1",
    jalaliYear: year,
    sourceVersionId: `source-${year}`,
    recordedGroup: 7,
    expertAssessedGroup: 8,
    circular: circular(year),
    wageTable: table(year),
    ...overrides,
  };
}

describe("source-backed wage assessment execution", () => {
  it("resolves annual tables and group history before aggregating recorded, expert, and paid wages", () => {
    const result = calculateWageAssessmentTrackFromSources({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [service],
      annualProfiles: [annualProfile(1403), annualProfile(1404)],
      roundEachYear: true,
    });

    const row = result.periods[0];
    expect(row.recordedGroup).toBe(7);
    expect(row.expertAssessedGroup).toBe(8);
    expect(row.recordedJobWageRialHundredths).toBe(1_800_000);
    expect(row.recordedCumulativeSeniorityRialHundredths).toBe(50_000);
    expect(row.expertJobWageRialHundredths).toBe(1_900_000);
    expect(row.expertCumulativeSeniorityRialHundredths).toBe(55_000);
    expect(row.expertVsRecordedDifferenceRialHundredths).toBe(1_050_000);
    expect(row.expertVsActualPaidDifferenceRialHundredths).toBe(8_050_000);
    expect(result.actualPaidTotalRialHundredths).toBe(11_500_000);
  });

  it("does not fill a missing prior-year table from the current year", () => {
    expect(() => calculateWageAssessmentTrackFromSources({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [service],
      annualProfiles: [annualProfile(1404)],
    })).toThrow("MISSING_ANNUAL_WAGE_PROFILE:employment-1:1403");
  });

  it("requires a review for employment histories before the supported employer-table range", () => {
    expect(() => calculateWageAssessmentTrackFromSources({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [{ ...service, hireYear: 1385 }],
      annualProfiles: [annualProfile(1385), annualProfile(1386), ...Array.from(
        { length: 18 }, (_, index) => annualProfile(1387 + index),
      )],
    })).toThrow("EMPLOYMENT_START_YEAR_REQUIRES_REVIEW:employment-1");
  });

  it("rejects duplicate annual source profiles instead of choosing one arbitrarily", () => {
    expect(() => calculateWageAssessmentTrackFromSources({
      calculationTrack: "EMPLOYER_HANDBOOK",
      servicePeriods: [service],
      annualProfiles: [annualProfile(1403), annualProfile(1403), annualProfile(1404)],
    })).toThrow("DUPLICATE_ANNUAL_WAGE_PROFILE:employment-1:1403");
  });

  it("requires a dedicated first-quarter 1399 table when that mode is requested", () => {
    const h1Service = {
      ...service,
      id: "service-1399-h1",
      periodStart: "2020-03-20",
      periodEnd: "2020-06-20",
      jalaliYear: 1399,
      hireYear: 1399,
      firstQuarter1399: true,
    };
    expect(() => calculateWageAssessmentTrackFromSources({
      calculationTrack: "NATIONAL_SCHEME",
      servicePeriods: [h1Service],
      annualProfiles: [annualProfile(1399)],
    })).toThrow("NATIONAL_1399_H1_SOURCE_MISSING");
  });

  it("rejects an H1 flag outside Jalali year 1399", () => {
    expect(() => calculateWageAssessmentTrackFromSources({
      calculationTrack: "NATIONAL_SCHEME",
      servicePeriods: [{ ...service, firstQuarter1399: true }],
      annualProfiles: [annualProfile(1403), annualProfile(1404)],
    })).toThrow("FIRST_QUARTER_FLAG_OUTSIDE_1399");
  });
});
