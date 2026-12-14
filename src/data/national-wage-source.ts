/**
 * Strict, versioned contract for national wage-scheme source data.
 *
 * Money values are integer hundredths of IRR. The annual increase rate is the
 * national circular's wage-growth rate; it is not the employer table multiplier.
 */
export const NATIONAL_WAGE_SOURCE_SCHEMA_VERSION = "kardad.national-wage-source.v1" as const;

export interface NationalWageAnnualRule {
  jalaliYear: number;
  annualIncreaseRate: number;
  fixedDailyIncreaseRialHundredths: number;
  minimumDailyWageRialHundredths: number;
  baseSeniorityGroup1RialHundredths: number;
  seniorityStepGroups1To11RialHundredths: number;
  seniorityStepGroups12To20RialHundredths: number;
  firstQuarter1399?: {
    fixedDailyIncreaseRialHundredths: number;
    minimumDailyWageRialHundredths: number;
    baseSeniorityGroup1RialHundredths: number;
    dailyJobWagesByGroupRialHundredths: Array<number | null>;
  };
  dailyJobWagesByGroupRialHundredths: Array<number | null>;
}

export interface NationalWageSourceV1 {
  schemaVersion: typeof NATIONAL_WAGE_SOURCE_SCHEMA_VERSION;
  currencyCode: "IRR";
  amountUnit: "RIAL_PER_DAY";
  amountScale: 100;
  annualRules: NationalWageAnnualRule[];
}

export type NationalWageSourceParseResult =
  | { ok: true; data: NationalWageSourceV1 }
  | { ok: false; issues: string[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));

const isSafeNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const isSafePositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function parseGroupWages(value: unknown, path: string, issues: string[]): Array<number | null> | null {
  if (!Array.isArray(value) || value.length !== 20) {
    issues.push(`${path}: expected exactly 20 entries (groups 1 through 20)`);
    return null;
  }
  const result: Array<number | null> = [];
  value.forEach((entry, index) => {
    if (entry === null) {
      result.push(null);
    } else if (isSafePositiveInteger(entry)) {
      result.push(entry);
    } else {
      issues.push(`${path}[${index}]: expected a positive safe integer or null`);
      result.push(null);
    }
  });
  return result;
}

/**
 * Parse and validate the stored structured_data_json for a NATIONAL_SCHEME
 * version. Unknown keys are rejected so typoed fields cannot be silently lost.
 */
export function parseNationalWageSource(value: unknown): NationalWageSourceParseResult {
  const issues: string[] = [];
  if (!isRecord(value)) {
    return { ok: false, issues: ["root: expected an object"] };
  }

  if (!hasOnlyKeys(value, ["schemaVersion", "currencyCode", "amountUnit", "amountScale", "annualRules"])) {
    issues.push("root: contains unsupported fields");
  }
  if (value.schemaVersion !== NATIONAL_WAGE_SOURCE_SCHEMA_VERSION) {
    issues.push("schemaVersion: unsupported or missing schema version");
  }
  if (value.currencyCode !== "IRR") issues.push("currencyCode: expected IRR");
  if (value.amountUnit !== "RIAL_PER_DAY") issues.push("amountUnit: expected RIAL_PER_DAY");
  if (value.amountScale !== 100) issues.push("amountScale: expected 100 (hundredths of Rial)");
  if (!Array.isArray(value.annualRules) || value.annualRules.length === 0) {
    issues.push("annualRules: expected at least one annual rule");
    return { ok: false, issues };
  }

  const years = new Set<number>();
  const annualRules: NationalWageAnnualRule[] = [];
  const ruleKeys = [
    "jalaliYear",
    "annualIncreaseRate",
    "fixedDailyIncreaseRialHundredths",
    "minimumDailyWageRialHundredths",
    "baseSeniorityGroup1RialHundredths",
    "seniorityStepGroups1To11RialHundredths",
    "seniorityStepGroups12To20RialHundredths",
    "firstQuarter1399",
    "dailyJobWagesByGroupRialHundredths",
  ] as const;
  const firstQuarterKeys = [
    "fixedDailyIncreaseRialHundredths",
    "minimumDailyWageRialHundredths",
    "baseSeniorityGroup1RialHundredths",
    "dailyJobWagesByGroupRialHundredths",
  ] as const;

  value.annualRules.forEach((raw, index) => {
    const path = `annualRules[${index}]`;
    if (!isRecord(raw)) {
      issues.push(`${path}: expected an object`);
      return;
    }
    if (!hasOnlyKeys(raw, ruleKeys)) issues.push(`${path}: contains unsupported fields`);
    const year = raw.jalaliYear;
    if (!Number.isInteger(year) || (year as number) < 1300 || (year as number) > 1600) {
      issues.push(`${path}.jalaliYear: expected a Jalali year between 1300 and 1600`);
    } else if (years.has(year as number)) {
      issues.push(`${path}.jalaliYear: duplicate year ${year}`);
    } else {
      years.add(year as number);
    }
    if (typeof raw.annualIncreaseRate !== "number" ||
        !Number.isFinite(raw.annualIncreaseRate) ||
        raw.annualIncreaseRate < 0 || raw.annualIncreaseRate > 5) {
      issues.push(`${path}.annualIncreaseRate: expected a rate from 0 through 5 (for example 0.32 for 32%)`);
    }
    for (const key of [
      "fixedDailyIncreaseRialHundredths",
      "minimumDailyWageRialHundredths",
      "baseSeniorityGroup1RialHundredths",
      "seniorityStepGroups1To11RialHundredths",
      "seniorityStepGroups12To20RialHundredths",
    ] as const) {
      if (!isSafeNonNegativeInteger(raw[key])) issues.push(`${path}.${key}: expected a non-negative safe integer`);
    }
    if (!isSafePositiveInteger(raw.minimumDailyWageRialHundredths)) {
      issues.push(`${path}.minimumDailyWageRialHundredths: must be greater than zero`);
    }
    const wages = parseGroupWages(raw.dailyJobWagesByGroupRialHundredths,
      `${path}.dailyJobWagesByGroupRialHundredths`, issues);

    let firstQuarter1399: NationalWageAnnualRule["firstQuarter1399"];
    if (raw.firstQuarter1399 !== undefined) {
      if (raw.jalaliYear !== 1399 || !isRecord(raw.firstQuarter1399)) {
        issues.push(`${path}.firstQuarter1399: allowed only as an object in Jalali year 1399`);
      } else {
        if (!hasOnlyKeys(raw.firstQuarter1399, firstQuarterKeys)) {
          issues.push(`${path}.firstQuarter1399: contains unsupported fields`);
        }
        for (const key of firstQuarterKeys.slice(0, 3)) {
          if (!isSafeNonNegativeInteger(raw.firstQuarter1399[key])) {
            issues.push(`${path}.firstQuarter1399.${key}: expected a non-negative safe integer`);
          }
        }
        if (!isSafePositiveInteger(raw.firstQuarter1399.minimumDailyWageRialHundredths)) {
          issues.push(`${path}.firstQuarter1399.minimumDailyWageRialHundredths: must be greater than zero`);
        }
        const h1Wages = parseGroupWages(
          raw.firstQuarter1399.dailyJobWagesByGroupRialHundredths,
          `${path}.firstQuarter1399.dailyJobWagesByGroupRialHundredths`,
          issues,
        );
        if (h1Wages) {
          firstQuarter1399 = {
            fixedDailyIncreaseRialHundredths: raw.firstQuarter1399.fixedDailyIncreaseRialHundredths as number,
            minimumDailyWageRialHundredths: raw.firstQuarter1399.minimumDailyWageRialHundredths as number,
            baseSeniorityGroup1RialHundredths: raw.firstQuarter1399.baseSeniorityGroup1RialHundredths as number,
            dailyJobWagesByGroupRialHundredths: h1Wages,
          };
        }
      }
    }

    if (wages && Number.isInteger(year) && typeof raw.annualIncreaseRate === "number" &&
        Number.isFinite(raw.annualIncreaseRate) &&
        isSafeNonNegativeInteger(raw.fixedDailyIncreaseRialHundredths) &&
        isSafePositiveInteger(raw.minimumDailyWageRialHundredths) &&
        isSafeNonNegativeInteger(raw.baseSeniorityGroup1RialHundredths) &&
        isSafeNonNegativeInteger(raw.seniorityStepGroups1To11RialHundredths) &&
        isSafeNonNegativeInteger(raw.seniorityStepGroups12To20RialHundredths)) {
      annualRules.push({
        jalaliYear: year as number,
        annualIncreaseRate: raw.annualIncreaseRate,
        fixedDailyIncreaseRialHundredths: raw.fixedDailyIncreaseRialHundredths,
        minimumDailyWageRialHundredths: raw.minimumDailyWageRialHundredths,
        baseSeniorityGroup1RialHundredths: raw.baseSeniorityGroup1RialHundredths,
        seniorityStepGroups1To11RialHundredths: raw.seniorityStepGroups1To11RialHundredths,
        seniorityStepGroups12To20RialHundredths: raw.seniorityStepGroups12To20RialHundredths,
        ...(firstQuarter1399 ? { firstQuarter1399 } : {}),
        dailyJobWagesByGroupRialHundredths: wages,
      });
    }
  });

  if (issues.length > 0) return { ok: false, issues };
  annualRules.sort((a, b) => a.jalaliYear - b.jalaliYear);
  return {
    ok: true,
    data: {
      schemaVersion: NATIONAL_WAGE_SOURCE_SCHEMA_VERSION,
      currencyCode: "IRR",
      amountUnit: "RIAL_PER_DAY",
      amountScale: 100,
      annualRules,
    },
  };
}

export function getNationalDailyJobWageRialHundredths(
  source: NationalWageSourceV1,
  jalaliYear: number,
  group: number,
  firstQuarter1399 = false,
): number | null {
  if (!Number.isInteger(group) || group < 1 || group > 20) return null;
  const rule = source.annualRules.find((item) => item.jalaliYear === jalaliYear);
  if (!rule) return null;
  const wages = firstQuarter1399 && jalaliYear === 1399
    ? rule.firstQuarter1399?.dailyJobWagesByGroupRialHundredths
    : rule.dailyJobWagesByGroupRialHundredths;
  return wages?.[group - 1] ?? null;
}

export function getNationalBaseSeniorityRialHundredths(
  source: NationalWageSourceV1,
  jalaliYear: number,
  group: number,
  firstQuarter1399 = false,
): number | null {
  if (!Number.isInteger(group) || group < 1 || group > 20) return null;
  const rule = source.annualRules.find((item) => item.jalaliYear === jalaliYear);
  if (!rule) return null;
  const firstQuarter = firstQuarter1399 && jalaliYear === 1399
    ? rule.firstQuarter1399
    : undefined;
  if (firstQuarter1399 && jalaliYear === 1399 && !firstQuarter) return null;
  const base = firstQuarter?.baseSeniorityGroup1RialHundredths ??
    rule.baseSeniorityGroup1RialHundredths;
  const step1To11 = rule.seniorityStepGroups1To11RialHundredths;
  const step12To20 = rule.seniorityStepGroups12To20RialHundredths;
  if (group <= 11) return base + (group - 1) * step1To11;
  return base + 10 * step1To11 + (group - 11) * step12To20;
}
