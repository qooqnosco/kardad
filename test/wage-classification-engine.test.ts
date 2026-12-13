import { describe, expect, it } from "vitest";
import {
  calculateRetroactiveDifferential,
  calculateWageAndSeniority,
  getBaseSeniority,
  getJobWage,
  OFFICIAL_CIRCULARS_1375_1404,
} from "../src/data/wageClassificationEngine";

/**
 * Regression snapshot extracted from the two reference workbooks currently
 * available in the review:
 * - تغییرات مزد گروههای بیست گانه.xlsx (Sheet1, 1404 wage columns)
 * - جدول مابه التفاوت مزد طرح از سال 1375.xlsx (Sheet1)
 *
 * The 365-day override is intentional: the retroactive workbook records
 * 365 worked days for every year, including Jalali leap years.
 */

describe("wage classification engine — uploaded Excel reference snapshots", () => {
  it("matches the 1404 daily job-wage table for all 20 groups", () => {
    const expectedWages = [
      3463657, 3469524, 3475840, 3482164, 3488498,
      3496908, 3505335, 3513771, 3524301, 3534839,
      3547471, 3560121, 3572762, 3589598, 3606444,
      3623343, 3644384, 3665452, 3690725, 3716015,
    ];

    const actualWages = Array.from({ length: 20 }, (_, index) =>
      Math.round(getJobWage(index + 1, 1404, OFFICIAL_CIRCULARS_1375_1404)),
    );

    expect(actualWages).toEqual(expectedWages);
  });

  it("matches the 1404 base-seniority breakpoint values in the 20-group table", () => {
    const year1404 = OFFICIAL_CIRCULARS_1375_1404.find((item) => item.year === 1404);
    expect(year1404).toBeDefined();

    expect([1, 11, 12, 20].map((group) => getBaseSeniority(group, year1404!))).toEqual([
      94000, 96000, 96400, 99600,
    ]);
  });

  it("matches the Group 1 cumulative-seniority row across all ten service years in Sheet3", () => {
    const expected = [
      70000, 134400, 192360, 239017, 277430,
      319837, 347776, 379627, 398260, 410781,
    ];

    const actual = expected.map((_, index) =>
      Math.round(calculateWageAndSeniority({
        group: 1,
        hireYear: 1400 - index,
        calcYear: 1401,
        circulars: OFFICIAL_CIRCULARS_1375_1404,
      }).cumulativeSeniority),
    );

    expect(actual).toEqual(expected);
  });

  it("matches the first three Group 2 service-year values in Sheet3", () => {
    const expected = [70200, 134876, 193184];
    const actual = expected.map((_, index) =>
      Math.round(calculateWageAndSeniority({
        group: 2,
        hireYear: 1400 - index,
        calcYear: 1401,
        circulars: OFFICIAL_CIRCULARS_1375_1404,
      }).cumulativeSeniority),
    );

    expect(actual).toEqual(expected);
  });

  it("uses the 1.054 multiplier recorded for 1381 in the retroactive-difference workbook", () => {
    const year1381 = OFFICIAL_CIRCULARS_1375_1404.find((item) => item.year === 1381);
    expect(year1381?.pct).toBe(0.054);
    expect(1 + (year1381?.pct ?? 0)).toBe(1.054);
  });

  it("reproduces the workbook's daily differences and total from 1375 through 1404", () => {
    const expectedDailyDifferences = [
      1546.63984120, 1899.27372499, 2250.63936412, 2700.76723694, 2970.84396063,
      3119.38615866, 3287.83301123, 3452.22466179, 3452.22466179, 3452.22466179,
      3797.44712797, 4177.19184077, 4386.05143281, 4605.35400445, 4927.72878476,
      5223.39251185, 5589.02998768, 6147.93298644, 6885.68494482, 8056.25138544,
      9184.12657940, 10286.22176893, 11355.98883289, 12832.26738117, 14757.10748835,
      18593.95543532, 25659.65850074, 31048.18678589, 37878.78787879, 50000,
    ];

    const customDaysByYear = Object.fromEntries(
      Array.from({ length: 30 }, (_, index) => [1375 + index, 365]),
    );

    const result = calculateRetroactiveDifferential({
      startYear: 1375,
      endYear: 1404,
      endYearDailyDiff: 50000,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
      customDaysByYear,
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

    expect(result.rows).toHaveLength(30);
    expect(result.rows.every((row) => row.daysWorked === 365)).toBe(true);
    result.rows.forEach((row, index) => {
      expect(row.dailyDiff).toBeCloseTo(expectedDailyDifferences[index], 8);
    });
    expect(result.totalWageDiff).toBeCloseTo(110786414.37, 2);
  });
});
