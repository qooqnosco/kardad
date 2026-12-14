/**
 * Safe aggregation layer for one expert wage assessment.
 *
 * This module does NOT infer a wage from gross/net payslip totals and does NOT
 * derive source wages or seniority from a group number. The source resolver must
 * provide verified daily job-wage and cumulative-seniority amounts, in hundredths
 * of a Rial, for each service row and each calculation track.
 */
export const WAGE_ASSESSMENT_AGGREGATION_VERSION = "1.0.0";

export type WageCalculationTrack = "EMPLOYER_HANDBOOK" | "NATIONAL_SCHEME";

export interface WageAssessmentServicePeriodInput {
  id: string;
  employmentPeriodId: string;
  periodStart: string;
  periodEnd: string;
  insuredDays: number;
  /**
   * Only a comparable base-wage amount verified from payslip components.
   * It must be null when the payslip exposes only gross/net totals or otherwise
   * cannot support a defensible daily base-wage figure.
   */
  actualPaidDailyBaseWageRialHundredths: number | null;
}

export interface WageAssessmentTrackPeriodInput {
  servicePeriodId: string;
  sourceVersionId: string;
  recordedGroup: number;
  expertAssessedGroup: number;
  recordedJobWageRialHundredths: number;
  recordedCumulativeSeniorityRialHundredths: number;
  expertJobWageRialHundredths: number;
  expertCumulativeSeniorityRialHundredths: number;
}

export interface WageAssessmentTrackInput {
  calculationTrack: WageCalculationTrack;
  servicePeriods: readonly WageAssessmentServicePeriodInput[];
  trackPeriods: readonly WageAssessmentTrackPeriodInput[];
}

export interface WageAssessmentPeriodCalculation {
  servicePeriodId: string;
  employmentPeriodId: string;
  periodStart: string;
  periodEnd: string;
  insuredDays: number;
  sourceVersionId: string;
  recordedGroup: number;
  expertAssessedGroup: number;
  recordedJobWageRialHundredths: number;
  recordedCumulativeSeniorityRialHundredths: number;
  recordedDailyBaseWageRialHundredths: number;
  expertJobWageRialHundredths: number;
  expertCumulativeSeniorityRialHundredths: number;
  expertDailyBaseWageRialHundredths: number;
  actualPaidDailyBaseWageRialHundredths: number | null;
  recordedEntitlementTotalRialHundredths: number;
  expertEntitlementTotalRialHundredths: number;
  actualPaidTotalRialHundredths: number | null;
  expertVsRecordedDifferenceRialHundredths: number;
  expertVsActualPaidDifferenceRialHundredths: number | null;
}

export interface WageAssessmentTrackResult {
  calculationTrack: WageCalculationTrack;
  currencyCode: "IRR";
  amountUnit: "RIAL";
  amountScale: 100;
  eligibleInsuredDays: number;
  recordedEntitlementTotalRialHundredths: number;
  expertEntitlementTotalRialHundredths: number;
  actualPaidPartialTotalRialHundredths: number;
  actualPaidTotalRialHundredths: number | null;
  expertVsRecordedDifferenceRialHundredths: number;
  expertVsActualPaidDifferenceRialHundredths: number | null;
  actualPaidCoverageDays: number;
  actualPaidMissingDays: number;
  sourceVersionIds: string[];
  periods: WageAssessmentPeriodCalculation[];
  warnings: string[];
}

export interface DualWageAssessmentCalculation {
  algorithmVersion: string;
  currencyCode: "IRR";
  amountUnit: "RIAL";
  amountScale: 100;
  eligibleInsuredDays: number;
  tracks: {
    EMPLOYER_HANDBOOK: WageAssessmentTrackResult;
    NATIONAL_SCHEME: WageAssessmentTrackResult;
  };
}

function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function inclusiveCalendarDays(start: string, end: string): number {
  const from = Date.parse(`${start}T00:00:00.000Z`);
  const to = Date.parse(`${end}T00:00:00.000Z`);
  return Math.floor((to - from) / 86400000) + 1;
}

function assertAmount(value: number | null, field: string): void {
  if (value === null) return;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`INVALID_AMOUNT:${field}`);
  }
}

function multiplySafe(amount: number, days: number, field: string): number {
  const result = amount * days;
  if (!Number.isSafeInteger(result)) throw new Error(`AMOUNT_OVERFLOW:${field}`);
  return result;
}

function addSafe(left: number, right: number, field: string): number {
  const result = left + right;
  if (!Number.isSafeInteger(result)) throw new Error(`AMOUNT_OVERFLOW:${field}`);
  return result;
}

function validateServicePeriods(
  periods: readonly WageAssessmentServicePeriodInput[],
): Map<string, WageAssessmentServicePeriodInput> {
  if (periods.length === 0) throw new Error("NO_SERVICE_PERIODS");
  const byId = new Map<string, WageAssessmentServicePeriodInput>();
  const sorted = [...periods].sort((a, b) =>
    a.employmentPeriodId.localeCompare(b.employmentPeriodId) ||
    a.periodStart.localeCompare(b.periodStart) ||
    a.periodEnd.localeCompare(b.periodEnd),
  );

  for (const period of sorted) {
    if (!period.id.trim() || !period.employmentPeriodId.trim()) {
      throw new Error("SERVICE_PERIOD_ID_REQUIRED");
    }
    if (byId.has(period.id)) throw new Error(`DUPLICATE_SERVICE_PERIOD:${period.id}`);
    if (!isIsoDate(period.periodStart) || !isIsoDate(period.periodEnd) ||
        period.periodEnd < period.periodStart) {
      throw new Error(`INVALID_SERVICE_PERIOD_DATES:${period.id}`);
    }
    if (!Number.isSafeInteger(period.insuredDays) || period.insuredDays < 0 ||
        period.insuredDays > inclusiveCalendarDays(period.periodStart, period.periodEnd)) {
      throw new Error(`INVALID_INSURED_DAYS:${period.id}`);
    }
    assertAmount(period.actualPaidDailyBaseWageRialHundredths, `actualPaidDaily:${period.id}`);
    byId.set(period.id, period);
  }

  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (previous.employmentPeriodId === current.employmentPeriodId &&
        previous.periodEnd >= current.periodStart) {
      throw new Error(`OVERLAPPING_SERVICE_PERIODS:${previous.id}:${current.id}`);
    }
  }
  return byId;
}

export function calculateWageAssessmentTrack(
  input: WageAssessmentTrackInput,
): WageAssessmentTrackResult {
  const serviceById = validateServicePeriods(input.servicePeriods);
  const mapping = new Map<string, WageAssessmentTrackPeriodInput>();
  for (const period of input.trackPeriods) {
    const service = serviceById.get(period.servicePeriodId);
    if (!service) throw new Error(`UNKNOWN_SERVICE_PERIOD:${period.servicePeriodId}`);
    if (mapping.has(period.servicePeriodId)) {
      throw new Error(`DUPLICATE_TRACK_PERIOD:${period.servicePeriodId}`);
    }
    if (!period.sourceVersionId.trim()) {
      throw new Error(`SOURCE_VERSION_REQUIRED:${period.servicePeriodId}`);
    }
    if (period.recordedGroup < 1 || period.recordedGroup > 20 ||
        !Number.isInteger(period.recordedGroup)) {
      throw new Error(`INVALID_RECORDED_GROUP:${period.servicePeriodId}`);
    }
    if (period.expertAssessedGroup < 1 || period.expertAssessedGroup > 20 ||
        !Number.isInteger(period.expertAssessedGroup)) {
      throw new Error(`INVALID_EXPERT_GROUP:${period.servicePeriodId}`);
    }
    assertAmount(period.recordedJobWageRialHundredths, `recordedJobWage:${period.servicePeriodId}`);
    assertAmount(period.recordedCumulativeSeniorityRialHundredths, `recordedSeniority:${period.servicePeriodId}`);
    assertAmount(period.expertJobWageRialHundredths, `expertJobWage:${period.servicePeriodId}`);
    assertAmount(period.expertCumulativeSeniorityRialHundredths, `expertSeniority:${period.servicePeriodId}`);
    mapping.set(period.servicePeriodId, period);
  }

  const missing = [...serviceById.keys()].filter((id) => !mapping.has(id));
  if (missing.length) throw new Error(`TRACK_PERIODS_MISSING_SERVICE_ROWS:${missing.join(",")}`);

  const rows: WageAssessmentPeriodCalculation[] = [];
  let eligibleInsuredDays = 0;
  let recordedTotal = 0;
  let expertTotal = 0;
  let actualPaidPartialTotal = 0;
  let actualPaidCoverageDays = 0;

  for (const service of input.servicePeriods) {
    const track = mapping.get(service.id)!;
    const recordedDaily = addSafe(
      track.recordedJobWageRialHundredths,
      track.recordedCumulativeSeniorityRialHundredths,
      `recordedDaily:${service.id}`,
    );
    const expertDaily = addSafe(
      track.expertJobWageRialHundredths,
      track.expertCumulativeSeniorityRialHundredths,
      `expertDaily:${service.id}`,
    );
    const recordedAmount = multiplySafe(recordedDaily, service.insuredDays, `recordedTotal:${service.id}`);
    const expertAmount = multiplySafe(expertDaily, service.insuredDays, `expertTotal:${service.id}`);
    const actualAmount = service.actualPaidDailyBaseWageRialHundredths === null
      ? null
      : multiplySafe(
          service.actualPaidDailyBaseWageRialHundredths,
          service.insuredDays,
          `actualPaidTotal:${service.id}`,
        );

    eligibleInsuredDays = addSafe(eligibleInsuredDays, service.insuredDays, "eligibleInsuredDays");
    recordedTotal = addSafe(recordedTotal, recordedAmount, "recordedEntitlementTotal");
    expertTotal = addSafe(expertTotal, expertAmount, "expertEntitlementTotal");
    if (actualAmount !== null) {
      actualPaidPartialTotal = addSafe(actualPaidPartialTotal, actualAmount, "actualPaidPartialTotal");
      actualPaidCoverageDays = addSafe(actualPaidCoverageDays, service.insuredDays, "actualPaidCoverageDays");
    }

    rows.push({
      servicePeriodId: service.id,
      employmentPeriodId: service.employmentPeriodId,
      periodStart: service.periodStart,
      periodEnd: service.periodEnd,
      insuredDays: service.insuredDays,
      sourceVersionId: track.sourceVersionId,
      recordedGroup: track.recordedGroup,
      expertAssessedGroup: track.expertAssessedGroup,
      recordedJobWageRialHundredths: track.recordedJobWageRialHundredths,
      recordedCumulativeSeniorityRialHundredths: track.recordedCumulativeSeniorityRialHundredths,
      recordedDailyBaseWageRialHundredths: recordedDaily,
      expertJobWageRialHundredths: track.expertJobWageRialHundredths,
      expertCumulativeSeniorityRialHundredths: track.expertCumulativeSeniorityRialHundredths,
      expertDailyBaseWageRialHundredths: expertDaily,
      actualPaidDailyBaseWageRialHundredths: service.actualPaidDailyBaseWageRialHundredths,
      recordedEntitlementTotalRialHundredths: recordedAmount,
      expertEntitlementTotalRialHundredths: expertAmount,
      actualPaidTotalRialHundredths: actualAmount,
      expertVsRecordedDifferenceRialHundredths: expertAmount - recordedAmount,
      expertVsActualPaidDifferenceRialHundredths: actualAmount === null ? null : expertAmount - actualAmount,
    });
  }

  const actualPaidComplete = actualPaidCoverageDays === eligibleInsuredDays;
  const warnings = actualPaidComplete ? [] : ["ACTUAL_PAID_BASELINE_INCOMPLETE"];
  const sourceVersionIds = [...new Set(input.trackPeriods.map((period) => period.sourceVersionId))].sort();

  return {
    calculationTrack: input.calculationTrack,
    currencyCode: "IRR",
    amountUnit: "RIAL",
    amountScale: 100,
    eligibleInsuredDays,
    recordedEntitlementTotalRialHundredths: recordedTotal,
    expertEntitlementTotalRialHundredths: expertTotal,
    actualPaidPartialTotalRialHundredths: actualPaidPartialTotal,
    actualPaidTotalRialHundredths: actualPaidComplete ? actualPaidPartialTotal : null,
    expertVsRecordedDifferenceRialHundredths: expertTotal - recordedTotal,
    expertVsActualPaidDifferenceRialHundredths: actualPaidComplete
      ? expertTotal - actualPaidPartialTotal
      : null,
    actualPaidCoverageDays,
    actualPaidMissingDays: eligibleInsuredDays - actualPaidCoverageDays,
    sourceVersionIds,
    periods: rows,
    warnings,
  };
}

/**
 * Run both calculations from the same Social Security service-period rows while
 * keeping group numbers, sources and wage values independent by calculation track.
 * Daily wage components must already be resolved from their approved source versions.
 */
export function calculateDualWageAssessmentTotals(input: {
  servicePeriods: readonly WageAssessmentServicePeriodInput[];
  employerTrackPeriods: readonly WageAssessmentTrackPeriodInput[];
  nationalTrackPeriods: readonly WageAssessmentTrackPeriodInput[];
}): DualWageAssessmentCalculation {
  const employer = calculateWageAssessmentTrack({
    calculationTrack: "EMPLOYER_HANDBOOK",
    servicePeriods: input.servicePeriods,
    trackPeriods: input.employerTrackPeriods,
  });
  const national = calculateWageAssessmentTrack({
    calculationTrack: "NATIONAL_SCHEME",
    servicePeriods: input.servicePeriods,
    trackPeriods: input.nationalTrackPeriods,
  });
  if (employer.eligibleInsuredDays !== national.eligibleInsuredDays) {
    throw new Error("TRACK_INSURED_DAYS_MISMATCH");
  }
  return {
    algorithmVersion: WAGE_ASSESSMENT_AGGREGATION_VERSION,
    currencyCode: "IRR",
    amountUnit: "RIAL",
    amountScale: 100,
    eligibleInsuredDays: employer.eligibleInsuredDays,
    tracks: {
      EMPLOYER_HANDBOOK: employer,
      NATIONAL_SCHEME: national,
    },
  };
}
