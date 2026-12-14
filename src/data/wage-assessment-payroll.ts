/**
 * Resolves a comparable daily base-wage baseline from reviewed payslip rows.
 *
 * Gross and net totals are intentionally ignored. A service interval is only
 * comparable when verified payslip rows cover its full calendar range without
 * overlap and imply one stable daily base-wage rate. If the rate changes, the
 * caller must split the service interval at the change date instead of averaging.
 */

export type WagePayAmountBasis = "DAILY_RATE" | "PERIOD_TOTAL";

export interface WagePayrollServiceInterval {
  periodStart: string;
  periodEnd: string;
}

export interface WagePayrollEvidenceRow {
  id: string;
  periodStart: string;
  periodEnd: string;
  baseWageRialHundredths: number | null;
  baseWageBasis: WagePayAmountBasis | null;
  paidDays: number | null;
  reviewStatus: "NEEDS_REVIEW" | "VERIFIED" | "REJECTED";
  evidenceReviewStatus: "NEEDS_REVIEW" | "VERIFIED" | "REJECTED";
}

export interface WagePayrollResolution {
  dailyBaseWageRialHundredths: number | null;
  coverageCalendarDays: number;
  missingCalendarDays: number;
  usedPayPeriodIds: string[];
  warnings: string[];
}

function parseIsoDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    return null;
  }
  return Math.floor(timestamp / 86400000);
}

function inclusiveDays(start: string, end: string): number {
  const from = parseIsoDay(start);
  const to = parseIsoDay(end);
  if (from === null || to === null || to < from) return 0;
  return to - from + 1;
}

function roundedDailyRate(
  amount: number,
  basis: WagePayAmountBasis,
  paidDays: number | null,
): number | null {
  if (!Number.isSafeInteger(amount) || amount < 0) return null;
  if (basis === "DAILY_RATE") return amount;
  if (!Number.isSafeInteger(paidDays) || paidDays === null || paidDays <= 0) return null;

  const numerator = BigInt(amount);
  const denominator = BigInt(paidDays);
  const rounded = (2n * numerator + denominator) / (2n * denominator);
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(rounded);
}

/**
 * Resolve the actual paid daily base wage for one Social Security interval.
 * Unverified evidence is excluded; gross/net values are never considered.
 */
export function resolveActualPaidDailyBaseWage(
  service: WagePayrollServiceInterval,
  payPeriods: readonly WagePayrollEvidenceRow[],
): WagePayrollResolution {
  const totalDays = inclusiveDays(service.periodStart, service.periodEnd);
  if (totalDays === 0) {
    return {
      dailyBaseWageRialHundredths: null,
      coverageCalendarDays: 0,
      missingCalendarDays: 0,
      usedPayPeriodIds: [],
      warnings: ["INVALID_SERVICE_PERIOD_DATES"],
    };
  }

  const overlapping = payPeriods.filter((row) =>
    row.reviewStatus === "VERIFIED" &&
    row.evidenceReviewStatus === "VERIFIED" &&
    row.periodStart <= service.periodEnd &&
    row.periodEnd >= service.periodStart,
  );

  const candidates = overlapping
    .map((row) => {
      const startDay = parseIsoDay(row.periodStart);
      const endDay = parseIsoDay(row.periodEnd);
      return { row, startDay, endDay };
    })
    .sort((left, right) =>
      (left.startDay ?? Number.MAX_SAFE_INTEGER) -
      (right.startDay ?? Number.MAX_SAFE_INTEGER),
    );

  const warnings: string[] = [];
  if (candidates.some((candidate) =>
    candidate.startDay === null || candidate.endDay === null ||
    candidate.endDay < candidate.startDay,
  )) {
    return {
      dailyBaseWageRialHundredths: null,
      coverageCalendarDays: 0,
      missingCalendarDays: totalDays,
      usedPayPeriodIds: [],
      warnings: ["INVALID_PAY_PERIOD_DATES"],
    };
  }

  const serviceStart = parseIsoDay(service.periodStart)!;
  const serviceEnd = parseIsoDay(service.periodEnd)!;
  const clipped = candidates.map((candidate) => ({
    id: candidate.row.id,
    start: Math.max(serviceStart, candidate.startDay!),
    end: Math.min(serviceEnd, candidate.endDay!),
    dailyRate: candidate.row.baseWageRialHundredths === null ||
        candidate.row.baseWageBasis === null
      ? null
      : roundedDailyRate(
          candidate.row.baseWageRialHundredths,
          candidate.row.baseWageBasis,
          candidate.row.paidDays,
        ),
  }));

  let coverageCalendarDays = 0;
  let cursor = serviceStart;
  const dailyRates: number[] = [];
  const usedPayPeriodIds: string[] = [];

  for (const period of clipped) {
    if (period.start < cursor) {
      warnings.push("OVERLAPPING_VERIFIED_PAY_PERIODS");
      return {
        dailyBaseWageRialHundredths: null,
        coverageCalendarDays,
        missingCalendarDays: Math.max(0, totalDays - coverageCalendarDays),
        usedPayPeriodIds,
        warnings,
      };
    }
    if (period.start > cursor) {
      // A gap means the full service interval cannot be compared with payroll.
      break;
    }
    if (period.dailyRate === null) {
      warnings.push("VERIFIED_PAY_PERIOD_WITHOUT_COMPARABLE_BASE_WAGE");
      break;
    }

    const coveredDays = period.end - period.start + 1;
    coverageCalendarDays += coveredDays;
    dailyRates.push(period.dailyRate);
    usedPayPeriodIds.push(period.id);
    cursor = period.end + 1;
  }

  const missingCalendarDays = Math.max(0, totalDays - coverageCalendarDays);
  if (missingCalendarDays > 0) warnings.push("PAYSLIP_COVERAGE_INCOMPLETE");

  if (missingCalendarDays === 0 && dailyRates.length > 0) {
    const firstRate = dailyRates[0];
    if (dailyRates.some((rate) => rate !== firstRate)) {
      warnings.push("BASE_WAGE_CHANGED_SPLIT_SERVICE_INTERVAL");
    } else {
      return {
        dailyBaseWageRialHundredths: firstRate,
        coverageCalendarDays,
        missingCalendarDays: 0,
        usedPayPeriodIds,
        warnings: [],
      };
    }
  }

  return {
    dailyBaseWageRialHundredths: null,
    coverageCalendarDays,
    missingCalendarDays,
    usedPayPeriodIds,
    warnings: [...new Set(warnings.length ? warnings : ["NO_VERIFIED_COMPARABLE_PAYSLIP"])],
  };
}
