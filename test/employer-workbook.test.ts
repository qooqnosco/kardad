import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  jalaliDateToIso,
  normalizeEmployerName,
  normalizeEmployerNameForDuplicateDetection,
  parseEmployerWorkbook,
} from "../src/employer-workbook";

describe("employer wage workbook import", () => {
  it("normalizes Arabic/Persian spelling variants and invisible formatting", () => {
    expect(normalizeEmployerName("قرارگاه خاتم الانبياء")).toBe(
      normalizeEmployerName("قرارگاه خاتم الانبیاء"),
    );
    expect(normalizeEmployerName("مُؤَسَّسهٔ كيان")).toBe(
      normalizeEmployerName("موسسه کیان"),
    );
    expect(normalizeEmployerName("شرکت\u200cهای نمونه")).toBe(
      normalizeEmployerName("شرکت های نمونه"),
    );
  });

  it("treats a numbered duplicate filename suffix as a copy marker for matching", () => {
    expect(normalizeEmployerNameForDuplicateDetection("قرارگاه خاتم الانبياء (1)")).toBe(
      normalizeEmployerNameForDuplicateDetection("قرارگاه خاتم الانبیاء"),
    );
  });

  it("removes an operating-system copy suffix from the filename fallback", async () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["جدول مزد کارکنان"],
      ["قابل اجرا از 1404/01/01"],
      ["ضریب ریالی جدول مزد : 123"],
      [null, "نرخ پایه (سنوات)", "مزد شغل", "گروه"],
      [null, 100, 1000, 1],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "1404");
    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parsed = await parseEmployerWorkbook(buffer, "قرارگاه_خاتم_الانبياء (1).xlsx");

    expect(parsed.suggestedEmployerName).toBe("قرارگاه خاتم الانبياء");
    expect(parsed.warnings.some((warning) => warning.includes("پسوند شماره‌دار"))).toBe(true);
  });

  it("converts Jalali effective dates to Gregorian ISO dates", () => {
    expect(jalaliDateToIso("1402/01/01")).toBe("2023-03-21");
    expect(jalaliDateToIso("1404/01/01")).toBe("2025-03-21");
    expect(jalaliDateToIso("۱۴۰۴/۰۱/۰۱")).toBe("2025-03-21");
    expect(jalaliDateToIso("1404/13/01")).toBeNull();
  });

  it("extracts employer, effective year, multiplier and group rows from an xlsx file", async () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["جدول مزد طرح طبقه بندی مشاغل کارکنان مشمول قانون کار اداره نمونه"],
      ["قابل اجرا از 1404/01/01"],
      ["ارقام ریال در روز", null, "ضریب ریالی جدول مزد :", 711.48],
      [null, "نرخ پایه (سنوات)", "مزد شغل", "گروه", null, null, null],
      [null, 94000, 3463656, 1, 0, 711.48, 3463656],
      [null, 94200, 3474328.2, 2, 15, 711.48, 3463656],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "1404");
    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parsed = await parseEmployerWorkbook(buffer, "اداره_نمونه.xlsx");
    expect(parsed.suggestedEmployerName).toBe("اداره نمونه");
    expect(parsed.sheets).toHaveLength(1);
    expect(parsed.sheets[0].versionLabel).toBe("1404");
    expect(parsed.sheets[0].effectiveFrom).toBe("2025-03-21");
    expect(parsed.sheets[0].multiplier).toBe("711.48");
    expect(parsed.sheets[0].rows).toHaveLength(2);
    expect(parsed.sheets[0].rows[1].seniorityPoints).toBe(15);
    expect(parsed.sheets[0].contentSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(parsed.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
  });
  it("uses only Sheet1 when the workbook also contains the incorrect 1401 tab", async () => {
    const workbook = XLSX.utils.book_new();
    const incorrectLegacySheet = XLSX.utils.aoa_to_sheet([
      ["جدول مزد طرح طبقه بندی مشاغل کارکنان شرکتهای خدماتی مشمول قانون کار طرف قرارداد اداره غله"],
      ["قابل اجرا از 1402/01/01"],
      ["ارقام ریال در روز", null, "ضریب ریالی جدول مزد :", 1920.27],
      [null, "نرخ پایه (سنوات)", "مزد شغل", "گروه"],
      [null, 70000, 1769428, 1, 0],
      [null, 70200, 1798232.05, 2, 15],
    ]);
    const calculationSheet = XLSX.utils.aoa_to_sheet([
      ["جدول مزد طرح طبقه بندی مشاغل کارکنان شرکتهای خدماتی مشمول قانون کار طرف قرارداد اداره غله"],
      ["قابل اجرا از 1404/01/01"],
      ["ارقام ریال در روز", null, "ضریب ریالی جدول مزد :", 3092.4],
      [null, "نرخ پایه (سنوات)", "مزد شغل", "گروه"],
      [null, 94000, 3463656, 1, 0, 3092.4, 3463656],
      [null, 94200, 3510042, 2, 15, 3092.4, 3463656],
    ]);
    XLSX.utils.book_append_sheet(workbook, incorrectLegacySheet, "1401");
    XLSX.utils.book_append_sheet(workbook, calculationSheet, "Sheet1");

    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parsed = await parseEmployerWorkbook(buffer, "اداره_غله.xlsx");

    expect(parsed.sheets).toHaveLength(1);
    expect(parsed.sheets[0].sheetName).toBe("Sheet1");
    expect(parsed.sheets[0].versionLabel).toBe("1404");
    expect(parsed.sheets[0].effectiveFrom).toBe("2025-03-21");
    expect(parsed.sheets[0].rows).toHaveLength(2);
    expect(parsed.sheets[0].rows[0].jobWageRial).toBe("3463656");
    expect(parsed.warnings.some((warning) => warning.includes("شیت «1401»"))).toBe(true);
  });

  it("uses the effective date year instead of the worksheet tab name", async () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["جدول مزد طرح طبقه بندی مشاغل کارکنان مشمول قانون کار اداره غله"],
      ["قابل اجرا از 1402/01/01"],
      ["ضریب ریالی جدول مزد : 1920.27 ریال"],
      [null, "نرخ پایه (سنوات)", "مزد شغل", "گروه"],
      [null, 70000, 1769428, 1],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "1401");
    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parsed = await parseEmployerWorkbook(buffer, "اداره_غله.xlsx");
    expect(parsed.sheets[0].sheetName).toBe("1401");
    expect(parsed.sheets[0].versionLabel).toBe("1402");
    expect(parsed.sheets[0].effectiveFrom).toBe("2023-03-21");
  });
});
