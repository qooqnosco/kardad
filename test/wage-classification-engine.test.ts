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

  it("preserves the engine's 1400 seniority progression that is supported by Sheet3's two-year matrix", () => {
    const year1400 = OFFICIAL_CIRCULARS_1375_1404.find((item) => item.year === 1400);
    expect(year1400).toBeDefined();

    // Sheet1 records 47,667 / 47,867 / 48,067 for groups 5–7.
    // The 2-year cells in Sheet3 instead align with the engine's
    // continuous 200-Rial progression: 47,467 / 47,667 / 47,867.
    expect([5, 6, 7, 8].map((group) => getBaseSeniority(group, year1400!))).toEqual([
      47467, 47667, 47867, 48067,
    ]);
  });

  it("matches the first three service-year columns of the 1401 matrix for all 20 groups", () => {
    const expected = [
      [70000, 134400, 192360],
      [70200, 134876, 193184],
      [70400, 135352, 194007],
      [70600, 135828, 194831],
      [70800, 136304, 195655],
      [71000, 136780, 196479],
      [71200, 137256, 197302],
      [71400, 137732, 198126],
      [71600, 138208, 198950],
      [71800, 138684, 199774],
      [72000, 139160, 200597],
      [72400, 140112, 202245],
      [72800, 141064, 203893],
      [73200, 142016, 205540],
      [73600, 142968, 207188],
      [74000, 143920, 208835],
      [74400, 144872, 210483],
      [74800, 145824, 212130],
      [75200, 146776, 213778],
      [75600, 147728, 215425],
    ];

    expected.forEach((tenureValues, groupIndex) => {
      tenureValues.forEach((value, tenureIndex) => {
        expect(Math.round(calculateWageAndSeniority({
          group: groupIndex + 1,
          hireYear: 1400 - tenureIndex,
          calcYear: 1401,
          circulars: OFFICIAL_CIRCULARS_1375_1404,
        }).cumulativeSeniority)).toBe(value);
      });
    });
  });

  it("reproduces the 1401 general 20-group seniority matrix under its 1394–1395 rate profile", () => {
    // Sheet1 and external circular sources contain more than one 1394/1395
    // seniority table. Sheet3 follows the 200/400-Rial profile for both years.
    const generalMatrixCirculars = OFFICIAL_CIRCULARS_1375_1404.map((item) =>
      item.year === 1394 || item.year === 1395
        ? { ...item, step1_11: 200, step12_20: 400 }
        : item,
    );

    const expected = [
      [70000, 134400, 192360, 239017, 277430, 319837, 347776, 379627, 398260, 410781],
      [70200, 134876, 193184, 240241, 279105, 322012, 350510, 382997, 402003, 414941],
      [70400, 135352, 194007, 241464, 280781, 324186, 353243, 386368, 405746, 419101],
      [70600, 135828, 194831, 242688, 282457, 326361, 355976, 389738, 409489, 423262],
      [70800, 136304, 195655, 243912, 284132, 328535, 358710, 393108, 413232, 427422],
      [71000, 136780, 196479, 245135, 285808, 330710, 361443, 396479, 416974, 431582],
      [71200, 137256, 197302, 246359, 287483, 332884, 364176, 399849, 420717, 435743],
      [71400, 137732, 198126, 247583, 289159, 335059, 366910, 403219, 424460, 439903],
      [71600, 138208, 198950, 248806, 290834, 337233, 369643, 406590, 428203, 444063],
      [71800, 138684, 199774, 250030, 292510, 339408, 372376, 409960, 431946, 448224],
      [72000, 139160, 200597, 251254, 294186, 341582, 375109, 413330, 435689, 452384],
      [72400, 140112, 202245, 253701, 297537, 345931, 380576, 420071, 443175, 460705],
      [72800, 141064, 203893, 256149, 300888, 350280, 386043, 426811, 450661, 469025],
      [73200, 142016, 205540, 258596, 304239, 354630, 391509, 433552, 458147, 477346],
      [73600, 142968, 207188, 261043, 307590, 358979, 396976, 440293, 465633, 485667],
      [74000, 143920, 208835, 263491, 310942, 363328, 402442, 447033, 473119, 493987],
      [74400, 144872, 210483, 265938, 314293, 367677, 407909, 453774, 480605, 502308],
      [74800, 145824, 212130, 268385, 317644, 372026, 413376, 460514, 488091, 510629],
      [75200, 146776, 213778, 270833, 320995, 376375, 418842, 467255, 495577, 518949],
      [75600, 147728, 215425, 273280, 324346, 380724, 424309, 473996, 503063, 527270],
    ];

    expected.forEach((tenureValues, groupIndex) => {
      tenureValues.forEach((value, tenureIndex) => {
        expect(Math.round(calculateWageAndSeniority({
          group: groupIndex + 1,
          hireYear: 1400 - tenureIndex,
          calcYear: 1401,
          circulars: generalMatrixCirculars,
        }).cumulativeSeniority)).toBe(value);
      });
    });
  });

  it("uses the supplied workbook's historical job-wage values for every populated 1382–1386 cell", () => {
    const expectedByYear: Record<number, readonly (number | null)[]> = {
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

    for (const [yearText, wages] of Object.entries(expectedByYear)) {
      const year = Number(yearText);
      wages.forEach((expected, index) => {
        if (expected === null) return;
        expect(getJobWage(index + 1, year, OFFICIAL_CIRCULARS_1375_1404)).toBe(expected);
      });
    }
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

  it("uses the workbook's Group 1 wage anchor in 1396, which is hidden by the 1397 minimum-wage reset", () => {
    expect(getJobWage(1, 1396, OFFICIAL_CIRCULARS_1375_1404)).toBeCloseTo(309976.64, 8);
    expect(getJobWage(1, 1396, OFFICIAL_CIRCULARS_1375_1404, {
      roundEachYear: true,
    })).toBe(309977);
  });

  it("keeps the 1399 H1 and H2 base-wage totals equal for all 20 groups", () => {
    const year1399 = OFFICIAL_CIRCULARS_1375_1404.find((item) => item.year === 1399);
    expect(year1399).toBeDefined();

    for (let group = 1; group <= 20; group += 1) {
      const wageH1 = getJobWage(group, 1399, OFFICIAL_CIRCULARS_1375_1404, {
        is1399H1: true,
      });
      const wageH2 = getJobWage(group, 1399, OFFICIAL_CIRCULARS_1375_1404);
      const senH1 = getBaseSeniority(group, year1399!, true);
      const senH2 = getBaseSeniority(group, year1399!, false);

      expect(wageH1 + senH1).toBeCloseTo(wageH2 + senH2, 6);
    }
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


describe("year-by-year wage group and employer table progression", () => {
  it("uses each year's recorded group when the group changes over the employment history", () => {
    const result = calculateWageAndSeniority({
      group: 1,
      groupByYear: { 1402: 7, 1403: 8, 1404: 12 },
      hireYear: 1402,
      calcYear: 1404,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
    });

    expect(result.group).toBe(12);
    expect(result.progression.map((row) => row.group)).toEqual([7, 8, 12]);
    expect(result.progression[0].jobWage).toBeCloseTo(getJobWage(7, 1402, OFFICIAL_CIRCULARS_1375_1404), 8);
    expect(result.progression[1].jobWage).toBeCloseTo(getJobWage(8, 1403, OFFICIAL_CIRCULARS_1375_1404), 8);
    expect(result.progression[2].jobWage).toBeCloseTo(getJobWage(12, 1404, OFFICIAL_CIRCULARS_1375_1404), 8);

    const year1403 = OFFICIAL_CIRCULARS_1375_1404.find((row) => row.year === 1403)!;
    const year1404 = OFFICIAL_CIRCULARS_1375_1404.find((row) => row.year === 1404)!;
    const expectedSeniority = getBaseSeniority(8, year1403) * (1 + year1404.pct) +
      getBaseSeniority(12, year1404);
    expect(result.cumulativeSeniority).toBeCloseTo(expectedSeniority, 8);
  });

  it("uses the correct employer wage-table version and base-seniority row for each year", () => {
    const result = calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1402: 7, 1403: 8, 1404: 9 },
      hireYear: 1402,
      calcYear: 1404,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
      customTablesByYear: {
        1402: {
          sourceName: "employer-table-1402",
          mode: "EMPLOYER_TABLE",
          groupWages: { 7: 100000 },
          baseSeniorityByGroup: { 7: 1000 },
        },
        1403: {
          sourceName: "employer-table-1403",
          mode: "EMPLOYER_TABLE",
          groupWages: { 8: 130000 },
          baseSeniorityByGroup: { 8: 2000 },
        },
        1404: {
          sourceName: "employer-table-1404",
          mode: "EMPLOYER_TABLE",
          groupWages: { 9: 160000 },
          baseSeniorityByGroup: { 9: 3000 },
        },
      },
      seniorityGrowthFactorByYear: { 1402: 1, 1403: 1.1, 1404: 1.2 },
    });

    expect(result.progression.map((row) => row.jobWage)).toEqual([100000, 130000, 160000]);
    expect(result.progression.map((row) => row.baseSeniority)).toEqual([0, 2000, 3000]);
    expect(result.cumulativeSeniority).toBeCloseTo(5400, 8);
    expect(result.jobWage).toBe(160000);
    expect(result.dailyBaseWage).toBeCloseTo(165400, 8);
  });

  it("does not reuse the final employer table for a missing prior-year version", () => {
    expect(() => calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1402: 7, 1403: 8 },
      hireYear: 1402,
      calcYear: 1403,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
      customTablesByYear: {
        1402: {
          sourceName: "employer-table-1402",
          mode: "EMPLOYER_TABLE",
          groupWages: { 7: 100000 },
          baseSeniorityByGroup: { 7: 1000 },
        },
      },
    })).toThrow("MISSING_WAGE_TABLE_VERSION_FOR_YEAR:1403");
  });

  it("rejects an employer table that does not contain the required recorded or expert group wage", () => {
    expect(() => calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1402: 7 },
      hireYear: 1402,
      calcYear: 1402,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
      customTablesByYear: {
        1402: {
          sourceName: "employer-table-1402",
          mode: "EMPLOYER_TABLE",
          groupWages: { 8: 100000 },
          baseSeniorityByGroup: { 8: 1000 },
        },
      },
    })).toThrow("MISSING_EMPLOYER_GROUP_WAGE:1402:7");
  });

  it("rejects an employer table without a base-seniority rate for the selected group", () => {
    expect(() => calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1402: 7 },
      hireYear: 1402,
      calcYear: 1402,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
      customTablesByYear: {
        1402: {
          sourceName: "employer-table-1402",
          mode: "EMPLOYER_TABLE",
          groupWages: { 7: 100000 },
          baseSeniorityByGroup: {},
        },
      },
    })).toThrow("MISSING_EMPLOYER_BASE_SENIORITY:1402:7");
  });

  it("requires an explicit seniority growth factor for every employer table year after hire", () => {
    expect(() => calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1402: 7, 1403: 7 },
      hireYear: 1402,
      calcYear: 1403,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
      customTablesByYear: {
        1402: {
          sourceName: "employer-table-1402",
          mode: "EMPLOYER_TABLE",
          groupWages: { 7: 100000 },
          baseSeniorityByGroup: { 7: 1000 },
        },
        1403: {
          sourceName: "employer-table-1403",
          mode: "EMPLOYER_TABLE",
          groupWages: { 7: 110000 },
          baseSeniorityByGroup: { 7: 1100 },
        },
      },
      seniorityGrowthFactorByYear: { 1402: 1 },
    })).toThrow("MISSING_SENIORITY_GROWTH_FACTOR_FOR_YEAR:1403");
  });

  it("does not apply the legacy pre-1386 floor simulation to yearly employer tables without a separate legal rule", () => {
    expect(() => calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1384: 7, 1385: 7, 1386: 7 },
      hireYear: 1384,
      calcYear: 1386,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
      customTablesByYear: {
        1384: { sourceName: "t1384", mode: "EMPLOYER_TABLE", groupWages: { 7: 100000 }, baseSeniorityByGroup: { 7: 1000 } },
        1385: { sourceName: "t1385", mode: "EMPLOYER_TABLE", groupWages: { 7: 110000 }, baseSeniorityByGroup: { 7: 1100 } },
        1386: { sourceName: "t1386", mode: "EMPLOYER_TABLE", groupWages: { 7: 120000 }, baseSeniorityByGroup: { 7: 1200 } },
      },
      seniorityGrowthFactorByYear: { 1384: 1.1, 1385: 1.1, 1386: 1.1 },
    })).toThrow("PRE_1386_EMPLOYER_TABLE_TIMELINE_REQUIRES_LEGAL_REVIEW");
  });

  it("requires a group value for every year and rejects unreviewed legacy-floor group changes", () => {
    expect(() => calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1402: 7 },
      hireYear: 1402,
      calcYear: 1403,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
    })).toThrow("MISSING_OR_INVALID_GROUP_FOR_YEAR:1403");

    expect(() => calculateWageAndSeniority({
      group: 7,
      groupByYear: { 1384: 7, 1385: 8, 1386: 8 },
      hireYear: 1384,
      calcYear: 1386,
      circulars: OFFICIAL_CIRCULARS_1375_1404,
    })).toThrow("PRE_1386_GROUP_CHANGE_REQUIRES_LEGAL_REVIEW");
  });
});
