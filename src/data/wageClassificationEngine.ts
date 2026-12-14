/**
 * هسته محاسباتی طرح طبقه‌بندی مشاغل، پایه سنوات تجمیعی و معوقات مزدی (۱۳۷۵ تا ۱۴۰۴+)
 * تمام جداول پایه و فرمول‌ها بر اساس بخشنامه‌های اصلاح‌شده شورای عالی کار و دستورالعمل ۷۵۰۴۲ تنظیم شده‌اند.
 */

export interface CircularYear {
  year: number;
  pct: number; // e.g., 0.32 for 32%
  fixed: number; // Daily fixed increase in Rials
  minWage: number; // Daily statutory minimum wage in Rials
  baseSenG1: number; // Daily base seniority for Group 1 in Rials
  step1_11: number; // Daily seniority step per group for groups 1..11
  step12_20: number; // Daily seniority step per group for groups 12..20
  h1_fixed?: number | null; // 1399 First-quarter (Farvardin-Khordad) fixed increase
  h1_baseSenG1?: number | null; // 1399 First-quarter Group 1 base seniority
  h1_minWage?: number | null; // 1399 First-quarter minimum wage
  notes?: string | null;
  isCustom?: boolean;
  isOfficialOverride?: boolean;
}

export type CurrencyUnit = "RIAL" | "TOMAN";

export interface CustomEmployerWageTable {
  sourceName: string;
  mode: "EMPLOYER_TABLE" | "MANUAL_COEFFICIENT" | "MANUAL_GROUPS";
  group1Wage?: number;
  rialPerUnit?: number;
  /** Group (1..20) -> Daily Job Wage in Rials */
  groupWages?: Record<number, number>;
  /** Group (1..20) -> annual base-seniority addition in Rials, from this table version. */
  baseSeniorityByGroup?: Record<number, number>;
}

export const JOB_GROUPS: readonly number[] = Array.from({ length: 20 }, (_, i) => i + 1);

/**
 * بردار امتیازی پنهان ۱۲۰ واحدی بین گروه‌های ۱ تا ۲۰
 * گام‌ها: ۱–۵ (+۳)، ۵–۸ (+۴)، ۸–۱۰ (+۵)، ۱۰–۱۳ (+۶)، ۱۳–۱۶ (+۸)، ۱۶–۱۸ (+۱۰)، ۱۸–۲۰ (+۱۲)
 */
export const POINT_UNIT_VECTOR: readonly number[] = [
  0, 3, 6, 9, 12, 16, 20, 24, 29, 34,
  40, 46, 52, 60, 68, 76, 86, 96, 108, 120,
];

/**
 * Snapshot of the entered daily job wages in the supplied 20-group workbook,
 * Sheet1 columns C/E/G/I/K (years 1382–1386).
 *
 * null means the source cell was blank or a dash. It is intentionally not
 * converted to zero and falls back to the existing reconstruction path.
 * These are source-reference values, not a claim of independent legal
 * verification. When a user has supplied custom circular overrides, this
 * snapshot is bypassed so custom calculations remain effective.
 */
export const REFERENCE_HISTORICAL_JOB_WAGES_1382_1386: Readonly<
  Record<number, readonly (number | null)[]>
> = {
  1382: [
    29610, 30045, 30480, 30915, 31350, 31930, 32510, 33090, 33815, 34540,
    35410, 36280, 37150, 38310, 39470, 40630, 42080, null, null, null,
  ],
  1383: [
    36698, 37133, 37568, 38003, 38438, 39018, 39598, 40178, 40903, 41628,
    42498, 43368, 44238, 45398, 46558, 47718, 49168, null, null, null,
  ],
  1384: [
    42028, 42463, 42898, 43333, 44768, 44348, 44928, 45508, 46233, 46958,
    47828, 48698, 49568, 50728, 51888, 53048, 54498, 55948, 57688, 59428,
  ],
  1385: [
    61231, 61711, 62191, 62671, 63151, 63791, 64431, 65071, 65871, 66671,
    67631, 68591, 69551, 70831, 72111, 73391, 74991, 76591, 78511, 80431,
  ],
  1386: [
    67354, 67882, 68410, 68938, 69466, 70170, 70874, 71578, 72458, 73338,
    74391, 75450, 76506, 77914, 79322, 80730, 82490, 84250, 86362, 88474,
  ],
};

/**
 * ارقام رسمی و اصلاح‌شده بخشنامه‌های سالانه شورای عالی کار (۱۳۷۵ تا ۱۴۰۴)
 */
export const OFFICIAL_CIRCULARS_1375_1404: readonly CircularYear[] = [
  { year: 1375, pct: 0.07,  fixed: 1200,   minWage: 6907,    baseSenG1: 125,   step1_11: 0,   step12_20: 0 },
  { year: 1376, pct: 0.228, fixed: 0,      minWage: 8481,    baseSenG1: 125,   step1_11: 0,   step12_20: 0 },
  { year: 1377, pct: 0.185, fixed: 0,      minWage: 10051,   baseSenG1: 150,   step1_11: 0,   step12_20: 0 },
  { year: 1378, pct: 0.20,  fixed: 0,      minWage: 12061,   baseSenG1: 210,   step1_11: 0,   step12_20: 0 },
  { year: 1379, pct: 0.10,  fixed: 2000,   minWage: 15267,   baseSenG1: 380,   step1_11: 0,   step12_20: 0 },
  { year: 1380, pct: 0.05,  fixed: 2900,   minWage: 18930,   baseSenG1: 470,   step1_11: 0,   step12_20: 0 },
  { year: 1381, pct: 0.054, fixed: 3500,   minWage: 23282,   baseSenG1: 580,   step1_11: 0,   step12_20: 0 },
  { year: 1382, pct: 0.05,  fixed: 4000,   minWage: 28446,   baseSenG1: 710,   step1_11: 5,   step12_20: 10 },
  { year: 1383, pct: 0.00,  fixed: 7088,   minWage: 35534,   baseSenG1: 900,   step1_11: 5,   step12_20: 10 },
  { year: 1384, pct: 0.00,  fixed: 5330,   minWage: 40864,   baseSenG1: 1020,  step1_11: 5,   step12_20: 10 },
  { year: 1385, pct: 0.10,  fixed: 5000,   minWage: 50000,   baseSenG1: 1250,  step1_11: 50,  step12_20: 100 },
  { year: 1386, pct: 0.10,  fixed: 0,      minWage: 61000,   baseSenG1: 1250,  step1_11: 50,  step12_20: 100 },
  { year: 1387, pct: 0.05,  fixed: 9150,   minWage: 73200,   baseSenG1: 1250,  step1_11: 50,  step12_20: 100 },
  { year: 1388, pct: 0.05,  fixed: 10980,  minWage: 87840,   baseSenG1: 1250,  step1_11: 50,  step12_20: 100 },
  { year: 1389, pct: 0.07,  fixed: 7011,   minWage: 101000,  baseSenG1: 2000,  step1_11: 100, step12_20: 200 },
  { year: 1390, pct: 0.06,  fixed: 3040,   minWage: 110100,  baseSenG1: 2000,  step1_11: 100, step12_20: 200 },
  { year: 1391, pct: 0.07,  fixed: 12093,  minWage: 129900,  baseSenG1: 2500,  step1_11: 100, step12_20: 200 },
  { year: 1392, pct: 0.10,  fixed: 19485,  minWage: 162375,  baseSenG1: 3000,  step1_11: 100, step12_20: 200 },
  { year: 1393, pct: 0.12,  fixed: 21110,  minWage: 202970,  baseSenG1: 5000,  step1_11: 100, step12_20: 200 },
  { year: 1394, pct: 0.17,  fixed: 0,      minWage: 237475,  baseSenG1: 10000, step1_11: 100, step12_20: 200 },
  { year: 1395, pct: 0.14,  fixed: 0,      minWage: 270722,  baseSenG1: 10000, step1_11: 100, step12_20: 200 },
  { year: 1396, pct: 0.12,  fixed: 6768,   minWage: 309977,  baseSenG1: 17000, step1_11: 200, step12_20: 400 },
  { year: 1397, pct: 0.104, fixed: 28108,  minWage: 370423,  baseSenG1: 17000, step1_11: 200, step12_20: 400 },
  { year: 1398, pct: 0.13,  fixed: 87049,  minWage: 505627,  baseSenG1: 23333, step1_11: 200, step12_20: 400 },
  {
    year: 1399,
    pct: 0.15,
    fixed: 55338,
    minWage: 636809,
    baseSenG1: 33333,
    step1_11: 200,
    step12_20: 400,
    h1_fixed: 30338,
    h1_baseSenG1: 58333,
    h1_minWage: 611809,
    notes: "دارای اصلاحیه تیرماه: سه‌ماهه اول (ثابت ۳۰٬۳۳۸ و سنوات ۵۸٬۳۳۳) و نه‌ماهه دوم (ثابت ۵۵٬۳۳۸ و سنوات ۳۳٬۳۳۳)",
  },
  { year: 1400, pct: 0.26,  fixed: 82785,  minWage: 885165,  baseSenG1: 46667, step1_11: 200, step12_20: 400 },
  { year: 1401, pct: 0.38,  fixed: 171722, minWage: 1393250, baseSenG1: 70000, step1_11: 200, step12_20: 400 },
  { year: 1402, pct: 0.21,  fixed: 83596,  minWage: 1769428, baseSenG1: 70000, step1_11: 200, step12_20: 400 },
  { year: 1403, pct: 0.22,  fixed: 230026, minWage: 2388728, baseSenG1: 70000, step1_11: 200, step12_20: 400 },
  { year: 1404, pct: 0.32,  fixed: 310535, minWage: 3463656, baseSenG1: 94000, step1_11: 200, step12_20: 400 },
];

export const OFFICIAL_CIRCULAR_YEARS = new Set(OFFICIAL_CIRCULARS_1375_1404.map((item) => item.year));

/**
 * مزد شغل روزانه تاییدشده سال ۱۴۰۴ (گروه‌های ۱ تا ۲۰ به ریال)
 * مبنای دقیق پیش‌بینی ۱۴۰۵ به بعد و بازسازی تاریخی سال‌های پیش از ۱۴۰۴
 */
export const VERIFIED_1404_JOB_WAGES: readonly number[] = [
  3463657, // G1
  3469524, // G2
  3475840, // G3
  3482164, // G4
  3488498, // G5
  3496908, // G6
  3505335, // G7
  3513771, // G8
  3524301, // G9
  3534839, // G10
  3547471, // G11
  3560121, // G12
  3572762, // G13
  3589598, // G14
  3606444, // G15
  3623343, // G16
  3644384, // G17
  3665452, // G18
  3690725, // G19
  3716015, // G20
];

/**
 * کف‌های دقیق قانونی گروه ۱ در سال‌های خاص که به‌صورت دستی گرد شده‌اند
 */
export const G1_STATUTORY_FLOORS: Record<number, number> = {
  1395: 270722,
  1397: 370423,
  1401: 1393250,
};

/**
 * Historical Group 1 job-wage value that cannot be recovered by reverse
 * calculation from 1404 because the 1397 statutory minimum-wage floor resets
 * the value during the backward pass. The 1396 amount is copied from the
 * supplied workbook's 1396 Job Wage column and is consistent with the forward
 * calculation from its 1395 value: 270722 * 1.12 + 6768 = 309976.64.
 */
export const REFERENCE_G1_HISTORICAL_JOB_WAGES: Readonly<Record<number, number>> = {
  1396: 309976.64,
};

/**
 * تشخیص دقیق سال کبیسه شمسی (تقویم جلالی)
 * برای سال‌های ۱۳۷۵، ۱۳۷۹، ۱۳۸۳، ۱۳۸۷، ۱۳۹۱، ۱۳۹۵، ۱۳۹۹، ۱۴۰۳، ۱۴۰۸ مقدار true برمی‌گرداند.
 */
export function isJalaliLeapYear(year: number): boolean {
  const epBase = year - (year >= 0 ? 474 : 473);
  const epYear = 474 + (((epBase % 2820) + 2820) % 2820);
  return (((epYear + 38) * 682) % 2816) < 682;
}

export function getDefaultYearDays(year: number): number {
  return isJalaliLeapYear(year) ? 366 : 365;
}

/**
 * ادغام بخشنامه‌های رسمی ۱۳۷۵–۱۴۰۴ با سال‌های سفارشی یا ویرایش‌شده توسط کاربر
 */
export function mergeCirculars(customCirculars: readonly CircularYear[] = []): CircularYear[] {
  const byYear = new Map<number, CircularYear>();
  for (const item of OFFICIAL_CIRCULARS_1375_1404) {
    byYear.set(item.year, { ...item, isCustom: false, isOfficialOverride: false });
  }
  for (const custom of customCirculars) {
    const isOfficial = OFFICIAL_CIRCULAR_YEARS.has(custom.year);
    byYear.set(custom.year, {
      ...custom,
      isCustom: true,
      isOfficialOverride: isOfficial,
    });
  }
  return Array.from(byYear.values()).sort((a, b) => a.year - b.year);
}

export function buildCircularMap(circulars: readonly CircularYear[]): Map<number, CircularYear> {
  const map = new Map<number, CircularYear>();
  for (const item of circulars) {
    map.set(item.year, item);
  }
  return map;
}

/**
 * فرمول ۱: پایه سنوات سالانه هر گروه g در سال y
 * تابع خطی دوتکه با نقطه شکست در گروه ۱۱ (شیب از گروه ۱۲ به بعد ۲ برابر می‌شود)
 */
export function getBaseSeniority(
  group: number,
  yearData: CircularYear,
  is1399H1 = false,
): number {
  const clampedGroup = Math.max(1, Math.min(20, Math.round(group)));
  const g1 =
    yearData.year === 1399 && is1399H1 && yearData.h1_baseSenG1 != null
      ? yearData.h1_baseSenG1
      : yearData.baseSenG1;
  if (clampedGroup <= 11) {
    return g1 + (clampedGroup - 1) * yearData.step1_11;
  }
  return g1 + 10 * yearData.step1_11 + (clampedGroup - 11) * yearData.step12_20;
}

/**
 * محاسبه مزد شغل روزانه گروه g در سال y (به ریال)
 * - برای ۱۴۰۴: مقدار دقیق تاییدشده جدول رسمی
 * - برای سال‌های بعد از ۱۴۰۴: فرافکنی مستقیم JobWage(g,y) = JobWage(g,y-1)*(1+pct_y) + fixed_y
 * - سال‌های ۱۳۸۲ تا ۱۳۸۶: داده مرجع ثبت‌شده در جدول مزد ۲۰گانه (برای سلول‌های دارای مقدار)
 * - سایر سال‌های پیش از ۱۴۰۴: بازسازی معکوس از ۱۴۰۴ همراه با اعمال کف‌های قانونی گروه ۱
 * - پشتیبانی کامل از جدول مزد اختصاصی کارگاه (ماده ۱۰)
 */
export function getJobWage(
  group: number,
  year: number,
  circulars: readonly CircularYear[],
  options?: {
    is1399H1?: boolean;
    roundEachYear?: boolean;
    customTable?: CustomEmployerWageTable | null;
  },
): number {
  const clampedGroup = Math.max(1, Math.min(20, Math.round(group)));
  const is1399H1 = options?.is1399H1 ?? false;
  const roundEachYear = options?.roundEachYear ?? false;
  const customTable = options?.customTable ?? null;

  // Article 10 Custom Employer Wage Table / Custom Rial Coefficient
  if (customTable) {
    if (customTable.mode === "MANUAL_COEFFICIENT") {
      const g1 = customTable.group1Wage ?? getJobWage(1, year, circulars, { is1399H1, roundEachYear });
      const perUnit = customTable.rialPerUnit ?? 0;
      const computed = g1 + POINT_UNIT_VECTOR[clampedGroup - 1] * perUnit;
      return roundEachYear ? Math.round(computed) : computed;
    }
    if (customTable.groupWages && typeof customTable.groupWages[clampedGroup] === "number" && customTable.groupWages[clampedGroup] > 0) {
      return customTable.groupWages[clampedGroup];
    }
  }

  // Prefer entered historical reference values where the source workbook has them.
  // Any custom circular override disables this snapshot for predictable recalculation.
  const hasCircularOverrides = circulars.some(
    (item) => item.isCustom === true || item.isOfficialOverride === true,
  );
  const referenceRow = REFERENCE_HISTORICAL_JOB_WAGES_1382_1386[year];
  const referenceWage = referenceRow?.[clampedGroup - 1];
  if (!hasCircularOverrides && typeof referenceWage === "number") {
    return roundEachYear ? Math.round(referenceWage) : referenceWage;
  }

  const referenceG1Wage = clampedGroup === 1
    ? REFERENCE_G1_HISTORICAL_JOB_WAGES[year]
    : undefined;
  if (!hasCircularOverrides && typeof referenceG1Wage === "number") {
    return roundEachYear ? Math.round(referenceG1Wage) : referenceG1Wage;
  }

  const byYear = buildCircularMap(circulars);
  const anchorYear = 1404;
  let wage = VERIFIED_1404_JOB_WAGES[clampedGroup - 1];

  if (year === anchorYear) {
    return wage;
  }

  if (year > anchorYear) {
    for (let y = anchorYear + 1; y <= year; y += 1) {
      const c = byYear.get(y);
      if (!c) break;
      wage = wage * (1 + c.pct) + c.fixed;
      if (roundEachYear) wage = Math.round(wage);
    }
    return wage;
  }

  // Historical reconstruction backwards from 1404
  for (let y = anchorYear; y > year; y -= 1) {
    const c = byYear.get(y);
    if (!c) break;
    wage = (wage - c.fixed) / (1 + c.pct);
    const prevYear = y - 1;
    if (clampedGroup === 1 && G1_STATUTORY_FLOORS[prevYear] !== undefined) {
      wage = G1_STATUTORY_FLOORS[prevYear];
    } else if (roundEachYear) {
      wage = Math.round(wage);
    }
  }

  // Ensure Group 1 never drops below statutory minimum wage in historical years
  const targetCircular = byYear.get(year);
  if (clampedGroup === 1 && targetCircular) {
    if (G1_STATUTORY_FLOORS[year] !== undefined) {
      wage = G1_STATUTORY_FLOORS[year];
    } else if (year < 1391) {
      wage = Math.max(wage, targetCircular.minWage);
    }
  }

  // Handle 1399 H1 (Farvardin - Khordad): fixed was 30,338 instead of 55,338 (-25,000),
  // while base seniority was +25,000 higher so total Base Wage remained identical.
  if (year === 1399 && is1399H1 && targetCircular && targetCircular.h1_fixed != null) {
    const fixedDelta = targetCircular.fixed - targetCircular.h1_fixed;
    wage = Math.max(targetCircular.h1_minWage ?? targetCircular.minWage, wage - fixedDelta);
  }

  return roundEachYear ? Math.round(wage) : wage;
}

export interface YearlyWageProgressionRow {
  year: number;
  group: number;
  pct: number;
  fixed: number;
  minWage: number;
  jobWage: number;
  baseSeniority: number;
  cumulativeSeniority: number;
  dailyBaseWage: number;
  monthlyBaseWage30: number;
  pre1386FloorApplied: boolean;
  note?: string;
}

export interface WageCalculationInput {
  hireYear: number;
  calcYear: number;
  group: number;
  circulars: readonly CircularYear[];
  is1399H1?: boolean;
  roundEachYear?: boolean;
  customTable?: CustomEmployerWageTable | null;
  currentContractDailyWage?: number | null;
  /**
   * Optional per-Jalali-year group history. When supplied, every year from
   * hireYear through calcYear must have an explicit group (1..20).
   */
  groupByYear?: Readonly<Record<number, number>>;
  /**
   * Optional exact employer/manual wage-table version for every year in the
   * calculation interval. These are daily Rials; each version is applied only
   * to its own year and is never reused for another year.
   */
  customTablesByYear?: Readonly<Record<number, CustomEmployerWageTable>>;
  /**
   * Explicit annual factor for growing previously accrued seniority. If omitted,
   * the existing circular pct (1 + pct) is retained. The per-point wage-table
   * coefficient is not interpreted as this factor.
   */
  seniorityGrowthFactorByYear?: Readonly<Record<number, number>>;
}

export interface WageCalculationResult {
  hireYear: number;
  calcYear: number;
  group: number;
  pointUnits: number;
  serviceYears: number;
  is1399H1: boolean;
  roundEachYear: boolean;
  jobWage: number;
  officialJobWage: number;
  currentYearBaseSeniority: number;
  cumulativeSeniority: number;
  dailyBaseWage: number;
  monthlyBaseWage30: number;
  monthlyBaseWage31: number;
  monthlyBaseWage29: number;
  pre1386FloorApplied: boolean;
  /** هشدار تبصره ۱ ماده ۹ (عدم کاهش مزد فعلی قرارداد) */
  article9NoReductionWarning: boolean;
  contractSurplusDaily: number;
  /** هشدار ماده ۱۰ اگر جدول کارفرما از جدول رسمی کمتر باشد */
  article10BelowOfficialWarning: boolean;
  progression: YearlyWageProgressionRow[];
}

/**
 * فرمول ۲: محاسبه کامل مزد شغل، مزد سنوات تجمیعی، مزد مبنا و روند رشد سال‌به‌سال
 * شامل:
 * - صفر بودن سنوات تجمیعی در سال اول استخدام (Y <= y0)
 * - تفکیک دقیق سه‌ماهه اول ۱۳۹۹ (۵۸٬۳۳۳) و نه‌ماهه دوم / انتقال به ۱۴۰۰+ (۳۳٬۳۳۳)
 * - اعمال شرط کف حداقل مزد برای استخدامی‌های پیش از ۱۳۸۶
 * - کنترل هشدار تبصره ۱ ماده ۹ و ماده ۱۰
 */
export function calculateWageAndSeniority(input: WageCalculationInput): WageCalculationResult {
  const {
    hireYear,
    calcYear,
    circulars,
    is1399H1 = false,
    roundEachYear = false,
    customTable = null,
    currentContractDailyWage = null,
  } = input;
  const group = Math.max(1, Math.min(20, Math.round(input.group)));
  const byYear = buildCircularMap(circulars);
  const hasGroupTimeline = input.groupByYear !== undefined;
  const hasYearlyTables = input.customTablesByYear !== undefined;

  if ((hasGroupTimeline || hasYearlyTables) && calcYear < hireYear) {
    throw new Error("INVALID_HIRE_CALCULATION_YEAR_RANGE");
  }

  const groupForYear = (year: number): number => {
    const candidate = hasGroupTimeline ? input.groupByYear?.[year] : group;
    if (!Number.isInteger(candidate) || candidate! < 1 || candidate! > 20) {
      throw new Error(`MISSING_OR_INVALID_GROUP_FOR_YEAR:${year}`);
    }
    return candidate!;
  };

  const customTableForYear = (year: number): CustomEmployerWageTable | null => {
    if (hasYearlyTables) {
      const table = input.customTablesByYear?.[year];
      if (!table) throw new Error(`MISSING_WAGE_TABLE_VERSION_FOR_YEAR:${year}`);
      return table;
    }
    return year === calcYear ? customTable : null;
  };

  if (hireYear < 1386 && hasYearlyTables) {
    throw new Error("PRE_1386_EMPLOYER_TABLE_TIMELINE_REQUIRES_LEGAL_REVIEW");
  }

  if (hasGroupTimeline) {
    for (let year = hireYear; year <= calcYear; year += 1) groupForYear(year);
    if (hireYear < 1386) {
      const firstGroup = groupForYear(hireYear);
      for (let year = hireYear + 1; year <= calcYear; year += 1) {
        if (groupForYear(year) !== firstGroup) {
          throw new Error("PRE_1386_GROUP_CHANGE_REQUIRES_LEGAL_REVIEW");
        }
      }
    }
  }

  const progression: YearlyWageProgressionRow[] = [];
  let cumSen = 0;
  let pre1386FloorApplied = false;

  // Simulate fixed wage floor check for pre-1386 hires (1375..1385 -> 1386+)
  let simulatedFixedWage = 0;
  const startSimYear = Math.min(hireYear, calcYear);

  for (let y = startSimYear; y <= calcYear; y += 1) {
    const yearData = byYear.get(y);
    if (!yearData) {
      if (hasGroupTimeline || hasYearlyTables) {
        throw new Error(`MISSING_CIRCULAR_RULES_FOR_YEAR:${y}`);
      }
      continue;
    }

    const yearGroup = groupForYear(y);
    const yearCustomTable = customTableForYear(y);
    if (yearCustomTable && yearCustomTable.mode !== "MANUAL_COEFFICIENT") {
      const groupWage = yearCustomTable.groupWages?.[yearGroup];
      if (typeof groupWage !== "number" || !Number.isFinite(groupWage) || groupWage <= 0) {
        throw new Error(`MISSING_EMPLOYER_GROUP_WAGE:${y}:${yearGroup}`);
      }
    }
    const customBaseSeniority = yearCustomTable?.baseSeniorityByGroup?.[yearGroup];
    if (yearCustomTable?.mode === "EMPLOYER_TABLE" &&
        (typeof customBaseSeniority !== "number" || !Number.isFinite(customBaseSeniority) || customBaseSeniority < 0)) {
      throw new Error(`MISSING_EMPLOYER_BASE_SENIORITY:${y}:${yearGroup}`);
    }

    const useH1ForThisRow = y === 1399 && calcYear === 1399 &&
      (input.is1399H1 ?? is1399H1);
    const rowJobWage = getJobWage(yearGroup, y, circulars, {
      is1399H1: useH1ForThisRow,
      roundEachYear,
      customTable: yearCustomTable,
    });
    const yearBaseSen = customBaseSeniority ?? getBaseSeniority(yearGroup, yearData, useH1ForThisRow);
    const configuredGrowthFactor = input.seniorityGrowthFactorByYear?.[y];
    if (hasYearlyTables && y > hireYear && configuredGrowthFactor === undefined) {
      throw new Error(`MISSING_SENIORITY_GROWTH_FACTOR_FOR_YEAR:${y}`);
    }
    const seniorityGrowthFactor = configuredGrowthFactor ?? (1 + yearData.pct);
    if (!Number.isFinite(seniorityGrowthFactor) || seniorityGrowthFactor <= 0) {
      throw new Error(`INVALID_SENIORITY_GROWTH_FACTOR:${y}`);
    }
    let floorHitThisYear = false;

    if (y <= hireYear) {
      cumSen = 0;
      simulatedFixedWage = rowJobWage;
    } else {
      // Important legal rule: when compounding 1399 into 1400+, always use revised 33,333 (not H1 58,333)
      const senToAdd = yearBaseSen;
      if (roundEachYear) {
        cumSen = Math.round(cumSen * seniorityGrowthFactor) + senToAdd;
      } else {
        cumSen = cumSen * seniorityGrowthFactor + senToAdd;
      }

      // Pre-1386 statutory minimum floor check
      if (hireYear < 1386) {
        const grownFixed = simulatedFixedWage * (1 + yearData.pct) + yearData.fixed;
        if (grownFixed < yearData.minWage) {
          floorHitThisYear = true;
          pre1386FloorApplied = true;
          const liftedBase = yearData.minWage;
          simulatedFixedWage = liftedBase + senToAdd;
          // Reflect statutory minimum floor uplift in cumulative seniority if below floor
          const floorDerivedCumSen = Math.max(cumSen, liftedBase - rowJobWage + senToAdd);
          cumSen = roundEachYear ? Math.round(floorDerivedCumSen) : floorDerivedCumSen;
        } else {
          simulatedFixedWage = grownFixed + senToAdd;
        }
      }
    }

    const dailyBase = rowJobWage + cumSen;
    progression.push({
      year: y,
      group: yearGroup,
      pct: yearData.pct,
      fixed: useH1ForThisRow && yearData.h1_fixed != null ? yearData.h1_fixed : yearData.fixed,
      minWage: useH1ForThisRow && yearData.h1_minWage != null ? yearData.h1_minWage : yearData.minWage,
      jobWage: rowJobWage,
      baseSeniority: y <= hireYear ? 0 : yearBaseSen,
      cumulativeSeniority: cumSen,
      dailyBaseWage: dailyBase,
      monthlyBaseWage30: dailyBase * 30,
      pre1386FloorApplied: floorHitThisYear,
      note:
        y === hireYear
          ? "سال استخدام (سنوات صفر)"
          : useH1ForThisRow
            ? "سه‌ماهه اول ۱۳۹۹"
            : floorHitThisYear
              ? "ارتقا به کف حداقل مزد"
              : undefined,
    });
  }

  const finalGroup = groupForYear(calcYear);
  const finalIs1399H1 = calcYear === 1399 && (input.is1399H1 ?? is1399H1);
  const finalCustomTable = customTableForYear(calcYear);
  const targetCircular = byYear.get(calcYear) ?? circulars[circulars.length - 1];
  const officialJobWage = getJobWage(finalGroup, calcYear, circulars, {
    is1399H1: finalIs1399H1,
    roundEachYear,
    customTable: null,
  });
  const finalJobWage = getJobWage(finalGroup, calcYear, circulars, {
    is1399H1: finalIs1399H1,
    roundEachYear,
    customTable: finalCustomTable,
  });
  const currentYearBaseSeniority = targetCircular
    ? finalCustomTable?.baseSeniorityByGroup?.[finalGroup] ??
      getBaseSeniority(finalGroup, targetCircular, finalIs1399H1)
    : 0;

  const dailyBaseWage = finalJobWage + cumSen;
  const serviceYears = Math.max(0, calcYear - hireYear);
  const contractSurplusDaily =
    typeof currentContractDailyWage === "number" && currentContractDailyWage > dailyBaseWage
      ? currentContractDailyWage - dailyBaseWage
      : 0;

  return {
    hireYear,
    calcYear,
    group: finalGroup,
    pointUnits: POINT_UNIT_VECTOR[finalGroup - 1],
    serviceYears,
    is1399H1: finalIs1399H1,
    roundEachYear,
    jobWage: finalJobWage,
    officialJobWage,
    currentYearBaseSeniority,
    cumulativeSeniority: cumSen,
    dailyBaseWage,
    monthlyBaseWage30: dailyBaseWage * 30,
    monthlyBaseWage31: dailyBaseWage * 31,
    monthlyBaseWage29: dailyBaseWage * 29,
    pre1386FloorApplied,
    article9NoReductionWarning: contractSurplusDaily > 0,
    contractSurplusDaily,
    article10BelowOfficialWarning: Boolean(finalCustomTable && finalJobWage < officialJobWage - 0.5),
    progression,
  };
}

export interface RetroactiveDiffRow {
  year: number;
  pct: number;
  multiplier: number; // 1 + pct
  dailyDiff: number;
  daysWorked: number;
  defaultDays: number;
  isLeapYear: boolean;
  annualWageDiff: number;
  eidiDiff: number;
  eidiCapped: boolean;
}

export interface RetroactiveDiffInput {
  startYear: number;
  endYear: number;
  endYearDailyDiff: number;
  circulars: readonly CircularYear[];
  /** Optional per-year override for working days */
  customDaysByYear?: Record<number, number>;
  /** Include Severance Pay differential (سنوات پایان کار) */
  includeSeverance: boolean;
  /** Optional manual override for months worked (<1 year or exact period); null = derive from totalDays */
  severanceMonthsOverride?: number | null;
  /** Overtime hours (اضافه‌کاری) */
  includeOvertime: boolean;
  overtimeHours: number;
  /** Holiday / Friday hours (تعطیل‌کاری / جمعه‌کاری) */
  includeHoliday: boolean;
  holidayHours: number;
  /** Holiday/Friday rate multiplier (0.4 for Friday allowance, 1.4 for holiday work, 1.96 combined) */
  holidayMultiplier: number;
  /** Eidi & Bonus (عیدی و پاداش) */
  includeEidi: boolean;
  /** Multiplier between 2 and 3 (default 2) */
  eidiMultiplier: number;
  /** Apply statutory 3x minimum wage ceiling awareness */
  applyEidiCap: boolean;
}

export interface RetroactiveDiffResult {
  startYear: number;
  endYear: number;
  endYearDailyDiff: number;
  rows: RetroactiveDiffRow[];
  totalDaysWorked: number;
  totalYearsEquivalent: number;
  totalWageDiff: number;
  severanceDiff: number;
  severanceFormulaNote: string;
  overtimeDiff: number;
  holidayDiff: number;
  eidiDiff: number;
  secondaryTotal: number;
  grandTotal: number;
}

/**
 * فرمول ۳: محاسبه‌گر معوقات و مابه‌التفاوت طرح از ۱۳۷۵ به روش تنزیل معکوس (Backward Deflation)
 * D_{y-1} = D_y / (1 + r_y)
 * به همراه محاسبه دقیق اقلام تبعی: سنوات پایان کار، اضافه‌کاری (۱.۴)، تعطیل‌کاری/جمعه‌کاری و عیدی (۲ تا ۳ برابر)
 */
export function calculateRetroactiveDifferential(
  input: RetroactiveDiffInput,
): RetroactiveDiffResult {
  const byYear = buildCircularMap(input.circulars);
  const startYear = Math.min(input.startYear, input.endYear);
  const endYear = Math.max(input.startYear, input.endYear);
  const endDiff = Math.max(0, input.endYearDailyDiff);

  // Step 1: Compute backward-deflated daily differentials from endYear down to startYear
  const dailyDiffByYear = new Map<number, number>();
  let currentDailyDiff = endDiff;
  for (let y = endYear; y >= startYear; y -= 1) {
    dailyDiffByYear.set(y, currentDailyDiff);
    const currentYearCircular = byYear.get(y);
    const pct = currentYearCircular?.pct ?? 0;
    currentDailyDiff = currentDailyDiff / (1 + pct);
  }

  // Step 2: Build chronological rows (startYear -> endYear)
  const rows: RetroactiveDiffRow[] = [];
  let totalDaysWorked = 0;
  let totalWageDiff = 0;
  let totalEidiDiff = 0;

  const clampedEidiMult = Math.max(2, Math.min(3, input.eidiMultiplier || 2));

  for (let y = startYear; y <= endYear; y += 1) {
    const circular = byYear.get(y);
    const pct = circular?.pct ?? 0;
    const isLeap = isJalaliLeapYear(y);
    const defaultDays = isLeap ? 366 : 365;
    const customDays = input.customDaysByYear?.[y];
    const daysWorked =
      typeof customDays === "number" && Number.isFinite(customDays) && customDays >= 0
        ? Math.min(defaultDays, Math.round(customDays))
        : defaultDays;
    const dailyDiff = dailyDiffByYear.get(y) ?? 0;
    const annualWageDiff = dailyDiff * daysWorked;

    // Eidi differential per year: proportional to days worked (daysWorked / defaultDays) * 30 * eidiMultiplier * dailyDiff
    let yearEidiDiff = 0;
    let eidiCapped = false;
    if (input.includeEidi && daysWorked > 0) {
      const rawEidiDiff = (daysWorked / defaultDays) * 30 * clampedEidiMult * dailyDiff;
      if (input.applyEidiCap && circular) {
        // Statutory annual Eidi max ceiling = 90 * minWage (3 months min wage)
        const statutoryCeiling = (daysWorked / defaultDays) * 90 * circular.minWage;
        if (rawEidiDiff > statutoryCeiling) {
          yearEidiDiff = statutoryCeiling;
          eidiCapped = true;
        } else {
          yearEidiDiff = rawEidiDiff;
        }
      } else {
        yearEidiDiff = rawEidiDiff;
      }
    }

    totalDaysWorked += daysWorked;
    totalWageDiff += annualWageDiff;
    totalEidiDiff += yearEidiDiff;

    rows.push({
      year: y,
      pct,
      multiplier: 1 + pct,
      dailyDiff,
      daysWorked,
      defaultDays,
      isLeapYear: isLeap,
      annualWageDiff,
      eidiDiff: yearEidiDiff,
      eidiCapped,
    });
  }

  const totalYearsEquivalent = totalDaysWorked / 365;

  // Severance pay (سنوات پایان کار): 1 month last wage per year, or (1/12) * LastMonthlyWage * MonthsWorked for <1 year
  let severanceDiff = 0;
  let severanceFormulaNote = "";
  if (input.includeSeverance) {
    const lastMonthlyDiff = endDiff * 30;
    if (
      typeof input.severanceMonthsOverride === "number" &&
      Number.isFinite(input.severanceMonthsOverride) &&
      input.severanceMonthsOverride > 0
    ) {
      const months = input.severanceMonthsOverride;
      severanceDiff = (months / 12) * lastMonthlyDiff;
      severanceFormulaNote =
        months < 12
          ? `نسبت کمتر از یک سال: (${months} ÷ ۱۲) × ۳۰ روز × مابه‌التفاوت آخرین روز`
          : `بر اساس ${months} ماه سابقه × (۱ ÷ ۱۲) × ۳۰ روز × مابه‌التفاوت آخرین روز`;
    } else {
      severanceDiff = (totalDaysWorked / 365) * lastMonthlyDiff;
      severanceFormulaNote =
        totalDaysWorked < 365
          ? `نسبت کمتر از یک سال: (${totalDaysWorked} ÷ ۳۶۵) × ۳۰ روز × مابه‌التفاوت آخرین روز`
          : `مجموع ${totalDaysWorked} روز کارکرد ÷ ۳۶۵ × ۳۰ روز × مابه‌التفاوت آخرین روز`;
    }
  }

  // Average weighted daily differential for multi-year hourly claims (fallback to endDiff if 0 days)
  const weightedDailyDiff = totalDaysWorked > 0 ? totalWageDiff / totalDaysWorked : endDiff;
  const hourlyDiff = weightedDailyDiff / 7.33;

  const overtimeHours = Math.max(0, input.overtimeHours || 0);
  const overtimeDiff = input.includeOvertime ? hourlyDiff * 1.4 * overtimeHours : 0;

  const holidayHours = Math.max(0, input.holidayHours || 0);
  const holidayMultiplier = Math.max(0, input.holidayMultiplier || 1.4);
  const holidayDiff = input.includeHoliday ? hourlyDiff * holidayMultiplier * holidayHours : 0;

  const eidiDiff = input.includeEidi ? totalEidiDiff : 0;
  const secondaryTotal = severanceDiff + overtimeDiff + holidayDiff + eidiDiff;
  const grandTotal = totalWageDiff + secondaryTotal;

  return {
    startYear,
    endYear,
    endYearDailyDiff: endDiff,
    rows,
    totalDaysWorked,
    totalYearsEquivalent,
    totalWageDiff,
    severanceDiff,
    severanceFormulaNote,
    overtimeDiff,
    holidayDiff,
    eidiDiff,
    secondaryTotal,
    grandTotal,
  };
}

export interface BenchmarkCheckResult {
  id: string;
  title: string;
  expectedSummary: string;
  actualSummary: string;
  passed: boolean;
}

/**
 * اجرای خودکار ۴ تست مرجع عددی برای اطمینان از دقت ۱۰۰ درصدی موتور ریاضی
 */
export function runVerificationBenchmarks(
  circulars: readonly CircularYear[] = OFFICIAL_CIRCULARS_1375_1404,
): BenchmarkCheckResult[] {
  // 1. Group 1, Year 1404, Hired 1403
  const t1 = calculateWageAndSeniority({
    group: 1,
    calcYear: 1404,
    hireYear: 1403,
    circulars,
    roundEachYear: false,
  });
  const t1Pass =
    Math.round(t1.currentYearBaseSeniority) === 94000 &&
    Math.round(t1.jobWage) === 3463657 &&
    Math.round(t1.dailyBaseWage) === 3557657;

  // 2. Group 1, Year 1404, Hired 1391 (Decimal mode)
  const t2 = calculateWageAndSeniority({
    group: 1,
    calcYear: 1404,
    hireYear: 1391,
    circulars,
    roundEachYear: false,
  });
  const t2Pass = t2.cumulativeSeniority >= 1099565 && t2.cumulativeSeniority <= 1099570;

  // 3. Group 20, Year 1404
  const t3 = calculateWageAndSeniority({
    group: 20,
    calcYear: 1404,
    hireYear: 1403,
    circulars,
    roundEachYear: false,
  });
  const t3Pass =
    Math.round(t3.currentYearBaseSeniority) === 99600 &&
    Math.round(t3.jobWage) === 3716015;

  // 4. Backward Differential: End 1404 = 50,000 -> 1403 = 37,878.79 -> 1402 = 31,048.19 -> 1401 = 25,659.66
  const t4 = calculateRetroactiveDifferential({
    startYear: 1401,
    endYear: 1404,
    endYearDailyDiff: 50000,
    circulars,
    includeSeverance: false,
    includeOvertime: false,
    overtimeHours: 0,
    includeHoliday: false,
    holidayHours: 0,
    holidayMultiplier: 1.4,
    includeEidi: false,
    eidiMultiplier: 2,
    applyEidiCap: false,
  });
  const d1403 = t4.rows.find((r) => r.year === 1403)?.dailyDiff ?? 0;
  const d1402 = t4.rows.find((r) => r.year === 1402)?.dailyDiff ?? 0;
  const d1401 = t4.rows.find((r) => r.year === 1401)?.dailyDiff ?? 0;
  const t4Pass =
    Math.abs(d1403 - 37878.79) < 0.02 &&
    Math.abs(d1402 - 31048.19) < 0.02 &&
    Math.abs(d1401 - 25659.66) < 0.02;

  return [
    {
      id: "bench-g1-1404-h1403",
      title: "گروه ۱، سال ۱۴۰۴، استخدام ۱۴۰۳",
      expectedSummary: "سنوات ۹۴٬۰۰۰ · مزد شغل ۳٬۴۶۳٬۶۵۷ · مزد مبنا ۳٬۵۵۷٬۶۵۷ ریال",
      actualSummary: `سنوات ${formatMoney(t1.currentYearBaseSeniority, "RIAL")} · مزد شغل ${formatMoney(t1.jobWage, "RIAL")} · مزد مبنا ${formatMoney(t1.dailyBaseWage, "RIAL")}`,
      passed: t1Pass,
    },
    {
      id: "bench-g1-1404-h1391",
      title: "گروه ۱، سال ۱۴۰۴، استخدام ۱۳۹۱ (اعشاری)",
      expectedSummary: "سنوات تجمیعی ≈ ۱٬۰۹۹٬۵۶۶ تا ۱٬۰۹۹٬۵۶۹ ریال",
      actualSummary: `سنوات تجمیعی ${formatMoney(t2.cumulativeSeniority, "RIAL", 2)} ریال`,
      passed: t2Pass,
    },
    {
      id: "bench-g20-1404",
      title: "گروه ۲۰، سال ۱۴۰۴",
      expectedSummary: "پایه سنوات ۹۹٬۶۰۰ · مزد شغل ۳٬۷۱۶٬۰۱۵ ریال",
      actualSummary: `پایه سنوات ${formatMoney(t3.currentYearBaseSeniority, "RIAL")} · مزد شغل ${formatMoney(t3.jobWage, "RIAL")}`,
      passed: t3Pass,
    },
    {
      id: "bench-backward-diff",
      title: "تنزیل معکوس ۵۰٬۰۰۰ ریال از ۱۴۰۴ تا ۱۴۰۱",
      expectedSummary: "۱۴۰۳: ۳۷٬۸۷۸.۷۹ · ۱۴۰۲: ۳۱٬۰۴۸.۱۹ · ۱۴۰۱: ۲۵٬۶۵۹.۶۶",
      actualSummary: `۱۴۰۳: ${formatMoney(d1403, "RIAL", 2)} · ۱۴۰۲: ${formatMoney(d1402, "RIAL", 2)} · ۱۴۰۱: ${formatMoney(d1401, "RIAL", 2)}`,
      passed: t4Pass,
    },
  ];
}

/**
 * قالب‌بندی اعداد پولی به ریال یا تومان با جداکننده هزارگان فارسی
 */
export function formatMoney(
  rialValue: number,
  unit: CurrencyUnit = "RIAL",
  maximumFractionDigits = 0,
): string {
  if (!Number.isFinite(rialValue)) return "۰";
  const scaled = unit === "TOMAN" ? rialValue / 10 : rialValue;
  return new Intl.NumberFormat("fa-IR", {
    maximumFractionDigits,
    minimumFractionDigits: maximumFractionDigits > 0 ? maximumFractionDigits : 0,
  }).format(maximumFractionDigits === 0 ? Math.round(scaled) : scaled);
}

export function formatMoneyWithUnit(
  rialValue: number,
  unit: CurrencyUnit = "RIAL",
  maximumFractionDigits = 0,
): string {
  return `${formatMoney(rialValue, unit, maximumFractionDigits)} ${unit === "TOMAN" ? "تومان" : "ریال"}`;
}

export function formatFaInt(value: number): string {
  if (!Number.isFinite(value)) return "۰";
  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(Math.round(value));
}

export function formatPercentFa(pct: number): string {
  if (!Number.isFinite(pct)) return "۰٪";
  const formatted = new Intl.NumberFormat("fa-IR", {
    maximumFractionDigits: 1,
  }).format(pct * 100);
  return `${formatted}٪`;
}

export function getCurrencyLabel(unit: CurrencyUnit): string {
  return unit === "TOMAN" ? "تومان" : "ریال";
}
