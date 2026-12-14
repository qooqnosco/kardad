import { describe, expect, it } from "vitest";
import {
  getNationalBaseSeniorityRialHundredths,
  getNationalDailyJobWageRialHundredths,
  NATIONAL_WAGE_SOURCE_SCHEMA_VERSION,
  parseNationalWageSource,
  type NationalWageSourceV1,
} from "../src/data/national-wage-source";

function validSource(): NationalWageSourceV1 {
  return {
    schemaVersion: NATIONAL_WAGE_SOURCE_SCHEMA_VERSION,
    currencyCode: "IRR",
    amountUnit: "RIAL_PER_DAY",
    amountScale: 100,
    annualRules: [{
      jalaliYear: 1404,
      annualIncreaseRate: 0.32,
      fixedDailyIncreaseRialHundredths: 31_053_500,
      minimumDailyWageRialHundredths: 346_365_600,
      baseSeniorityGroup1RialHundredths: 9_400_000,
      seniorityStepGroups1To11RialHundredths: 20_000,
      seniorityStepGroups12To20RialHundredths: 40_000,
      dailyJobWagesByGroupRialHundredths: Array.from({ length: 20 }, (_, index) => 346_365_700 + index * 50_000),
    }],
  };
}

describe("national wage source v1 contract", () => {
  it("accepts a complete annual rule with all twenty group wage entries", () => {
    const result = parseNationalWageSource(validSource());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.annualRules[0].jalaliYear).toBe(1404);
  });

  it("rejects the wrong schema version, currency, unit, and scale", () => {
    const source = validSource() as unknown as Record<string, unknown>;
    const result = parseNationalWageSource({
      ...source,
      schemaVersion: "v0",
      currencyCode: "TOMAN",
      amountUnit: "MONTHLY",
      amountScale: 1,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects missing group wages and arrays that do not contain exactly twenty groups", () => {
    const source = validSource();
    source.annualRules[0].dailyJobWagesByGroupRialHundredths.pop();
    expect(parseNationalWageSource(source).ok).toBe(false);
  });

  it("allows null cells for source gaps but does not resolve a missing group's wage", () => {
    const source = validSource();
    source.annualRules[0].dailyJobWagesByGroupRialHundredths[6] = null;
    const result = parseNationalWageSource(source);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(getNationalDailyJobWageRialHundredths(result.data, 1404, 7)).toBeNull();
    }
  });

  it("rejects zero/negative wages, invalid growth rates, duplicate years, and unknown properties", () => {
    const source = validSource();
    source.annualRules[0].dailyJobWagesByGroupRialHundredths[0] = 0;
    source.annualRules[0].annualIncreaseRate = -0.1;
    source.annualRules.push({ ...source.annualRules[0] });
    (source.annualRules[0] as unknown as Record<string, unknown>).employerMultiplier = 1.25;
    expect(parseNationalWageSource(source).ok).toBe(false);
  });

  it("computes base seniority independently for groups below and above group eleven", () => {
    const parsed = parseNationalWageSource(validSource());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(getNationalBaseSeniorityRialHundredths(parsed.data, 1404, 7)).toBe(9_520_000);
    expect(getNationalBaseSeniorityRialHundredths(parsed.data, 1404, 12)).toBe(9_640_000);
  });

  it("rejects a 1399 first-quarter rule outside year 1399", () => {
    const source = validSource();
    source.annualRules[0].firstQuarter1399 = {
      fixedDailyIncreaseRialHundredths: 1,
      minimumDailyWageRialHundredths: 1,
      baseSeniorityGroup1RialHundredths: 1,
      dailyJobWagesByGroupRialHundredths: Array(20).fill(1),
    };
    expect(parseNationalWageSource(source).ok).toBe(false);
  });

  it("requires separate first-quarter 1399 wage and seniority values for that period", () => {
    const source = validSource();
    source.annualRules[0] = { ...source.annualRules[0], jalaliYear: 1399 };
    const parsed = parseNationalWageSource(source);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(getNationalDailyJobWageRialHundredths(parsed.data, 1399, 1, true)).toBeNull();
      expect(getNationalBaseSeniorityRialHundredths(parsed.data, 1399, 1, true)).toBeNull();
    }
  });

  it("resolves 1399 H1 group wages and seniority separately from later 1399 values", () => {
    const source = validSource();
    const annualRule = source.annualRules[0];
    annualRule.jalaliYear = 1399;
    annualRule.firstQuarter1399 = {
      fixedDailyIncreaseRialHundredths: 3_033_800,
      minimumDailyWageRialHundredths: 61_180_900,
      baseSeniorityGroup1RialHundredths: 5_833_300,
      dailyJobWagesByGroupRialHundredths: Array.from({ length: 20 }, (_, index) => 50_000_000 + index * 10_000),
    };
    const parsed = parseNationalWageSource(source);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(getNationalDailyJobWageRialHundredths(parsed.data, 1399, 1, true)).toBe(50_000_000);
      expect(getNationalBaseSeniorityRialHundredths(parsed.data, 1399, 1, true)).toBe(5_833_300);
      expect(getNationalDailyJobWageRialHundredths(parsed.data, 1399, 1)).toBeGreaterThan(0);
    }
  });
});
