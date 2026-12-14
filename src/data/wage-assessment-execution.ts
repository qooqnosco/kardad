import {
  calculateWageAndSeniority,
  type CircularYear,
  type CustomEmployerWageTable,
} from "./wageClassificationEngine";
import {
  calculateWageAssessmentTrack,
  type WageAssessmentServicePeriodInput,
  type WageAssessmentTrackInput,
  type WageAssessmentTrackPeriodInput,
  type WageAssessmentTrackResult,
} from "./wage-assessment-timeline";

export const WAGE_ASSESSMENT_EXECUTION_VERSION = "1.0.0";

export interface WageAssessmentExecutionServicePeriod extends WageAssessmentServicePeriodInput {
  /** Jalali year containing the whole service interval. Cross-year intervals are not supported. */
  jalaliYear: number;
  /** Jalali year in which the linked employment interval began. */
  hireYear: number;
  /** True only for a national-scheme service interval wholly within 1399 H1. */
  firstQuarter1399?: boolean;
}

export interface WageAssessmentAnnualProfile {
  employmentPeriodId: string;
  jalaliYear: number;
  sourceVersionId: string;
  recordedGroup: number;
  expertAssessedGroup: number;
  circular: CircularYear;
  /** Approved group wage and seniority values, in Rials per day. */
  wageTable: CustomEmployerWageTable;
  /** Separate approved 1399 H1 values, when the source provides them. */
  firstQuarter1399WageTable?: CustomEmployerWageTable;
}

export interface WageAssessmentTrackExecutionInput {
  calculationTrack: "EMPLOYER_HANDBOOK" | "NATIONAL_SCHEME";
  servicePeriods: readonly WageAssessmentExecutionServicePeriod[];
  annualProfiles: readonly WageAssessmentAnnualProfile[];
  roundEachYear?: boolean;
}

function amountToRialHundredths(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`INVALID_RESOLVED_WAGE_AMOUNT:${field}`);
  }
  const scaled = Math.round(value * 100);
  if (!Number.isSafeInteger(scaled)) {
    throw new Error(`WAGE_AMOUNT_OUT_OF_RANGE:${field}`);
  }
  return scaled;
}

function profileKey(employmentPeriodId: string, jalaliYear: number): string {
  return `${employmentPeriodId}:${jalaliYear}`;
}

function validateGroup(group: number, field: string): void {
  if (!Number.isInteger(group) || group < 1 || group > 20) {
    throw new Error(`INVALID_GROUP:${field}`);
  }
}

function validateAnnualProfile(profile: WageAssessmentAnnualProfile): void {
  if (!profile.employmentPeriodId.trim() || !profile.sourceVersionId.trim()) {
    throw new Error("EXECUTION_SOURCE_REFERENCE_REQUIRED");
  }
  validateGroup(profile.recordedGroup, `recorded:${profile.jalaliYear}`);
  validateGroup(profile.expertAssessedGroup, `expert:${profile.jalaliYear}`);
  if (profile.circular.year !== profile.jalaliYear ||
      !Number.isFinite(profile.circular.pct) ||
      profile.circular.pct < 0 || profile.circular.pct > 5) {
    throw new Error(`INVALID_ANNUAL_CIRCULAR:${profile.jalaliYear}`);
  }
  for (const [label, table] of [
    ["regular", profile.wageTable],
    ...(profile.firstQuarter1399WageTable ? [["1399-H1", profile.firstQuarter1399WageTable] as const] : []),
  ] as const) {
    if (!table || !table.mode || !table.sourceName) {
      throw new Error(`INVALID_WAGE_TABLE:${profile.jalaliYear}:${label}`);
    }
  }
}

function buildServiceTrackRow(
  service: WageAssessmentExecutionServicePeriod,
  profilesByYear: Map<number, WageAssessmentAnnualProfile>,
  roundEachYear: boolean,
): WageAssessmentTrackPeriodInput {
  if (!Number.isInteger(service.hireYear) || !Number.isInteger(service.jalaliYear) ||
      service.hireYear < 1386 || service.jalaliYear < service.hireYear) {
    throw new Error(`EMPLOYMENT_START_YEAR_REQUIRES_REVIEW:${service.employmentPeriodId}`);
  }

  const recordedGroups: Record<number, number> = {};
  const expertGroups: Record<number, number> = {};
  const customTablesByYear: Record<number, CustomEmployerWageTable> = {};
  const circularsByYear = new Map<number, CircularYear>();
  const seniorityGrowthFactorByYear: Record<number, number> = {};
  const sourceVersionIds: string[] = [];

  for (let year = service.hireYear; year <= service.jalaliYear; year += 1) {
    const profile = profilesByYear.get(year);
    if (!profile) {
      throw new Error(`MISSING_ANNUAL_WAGE_PROFILE:${service.employmentPeriodId}:${year}`);
    }
    recordedGroups[year] = profile.recordedGroup;
    expertGroups[year] = profile.expertAssessedGroup;
    customTablesByYear[year] = profile.wageTable;
    circularsByYear.set(year, profile.circular);
    sourceVersionIds.push(profile.sourceVersionId);

    if (year > service.hireYear) {
      seniorityGrowthFactorByYear[year] = 1 + profile.circular.pct;
    }
  }

  if (service.firstQuarter1399) {
    if (service.jalaliYear !== 1399) {
      throw new Error("FIRST_QUARTER_FLAG_OUTSIDE_1399");
    }
    const currentProfile = profilesByYear.get(1399);
    if (!currentProfile?.firstQuarter1399WageTable) {
      throw new Error("NATIONAL_1399_H1_SOURCE_MISSING");
    }
    customTablesByYear[1399] = currentProfile.firstQuarter1399WageTable;
  }

  const circulars = [...circularsByYear.values()].sort((a, b) => a.year - b.year);
  const currentProfile = profilesByYear.get(service.jalaliYear)!;
  const recorded = calculateWageAndSeniority({
    hireYear: service.hireYear,
    calcYear: service.jalaliYear,
    group: currentProfile.recordedGroup,
    groupByYear: recordedGroups,
    customTablesByYear,
    seniorityGrowthFactorByYear,
    circulars,
    roundEachYear,
    is1399H1: Boolean(service.firstQuarter1399),
  });
  const expert = calculateWageAndSeniority({
    hireYear: service.hireYear,
    calcYear: service.jalaliYear,
    group: currentProfile.expertAssessedGroup,
    groupByYear: expertGroups,
    customTablesByYear,
    seniorityGrowthFactorByYear,
    circulars,
    roundEachYear,
    is1399H1: Boolean(service.firstQuarter1399),
  });

  return {
    servicePeriodId: service.id,
    sourceVersionId: currentProfile.sourceVersionId,
    recordedGroup: currentProfile.recordedGroup,
    expertAssessedGroup: currentProfile.expertAssessedGroup,
    recordedJobWageRialHundredths: amountToRialHundredths(
      recorded.jobWage, `recorded-job-wage:${service.id}`,
    ),
    recordedCumulativeSeniorityRialHundredths: amountToRialHundredths(
      recorded.cumulativeSeniority, `recorded-seniority:${service.id}`,
    ),
    expertJobWageRialHundredths: amountToRialHundredths(
      expert.jobWage, `expert-job-wage:${service.id}`,
    ),
    expertCumulativeSeniorityRialHundredths: amountToRialHundredths(
      expert.cumulativeSeniority, `expert-seniority:${service.id}`,
    ),
  };
}

/**
 * Resolves approved annual source tables into per-day recorded/expert wages,
 * then runs the existing auditable aggregation layer. Each employment interval
 * must have one explicit annual source/group profile for every year since hire.
 * This intentionally rejects incomplete history instead of borrowing another
 * year's group, source, or wage table.
 */
export function calculateWageAssessmentTrackFromSources(
  input: WageAssessmentTrackExecutionInput,
): WageAssessmentTrackResult {
  const profilesByEmployment = new Map<string, Map<number, WageAssessmentAnnualProfile>>();
  for (const profile of input.annualProfiles) {
    validateAnnualProfile(profile);
    let years = profilesByEmployment.get(profile.employmentPeriodId);
    if (!years) {
      years = new Map<number, WageAssessmentAnnualProfile>();
      profilesByEmployment.set(profile.employmentPeriodId, years);
    }
    if (years.has(profile.jalaliYear)) {
      throw new Error(`DUPLICATE_ANNUAL_WAGE_PROFILE:${profile.employmentPeriodId}:${profile.jalaliYear}`);
    }
    years.set(profile.jalaliYear, profile);
  }

  const servicePeriods: WageAssessmentServicePeriodInput[] = input.servicePeriods.map((service) => ({
    id: service.id,
    employmentPeriodId: service.employmentPeriodId,
    periodStart: service.periodStart,
    periodEnd: service.periodEnd,
    insuredDays: service.insuredDays,
    actualPaidDailyBaseWageRialHundredths: service.actualPaidDailyBaseWageRialHundredths,
  }));

  const trackPeriods: WageAssessmentTrackPeriodInput[] = input.servicePeriods.map((service) => {
    const profiles = profilesByEmployment.get(service.employmentPeriodId);
    if (!profiles) throw new Error(`MISSING_EMPLOYMENT_WAGE_PROFILES:${service.employmentPeriodId}`);
    return buildServiceTrackRow(service, profiles, input.roundEachYear ?? true);
  });

  return calculateWageAssessmentTrack({
    calculationTrack: input.calculationTrack,
    servicePeriods,
    trackPeriods,
  });
}
