import { describe, expect, it } from "vitest";
import { paginateRows, sanitizeExcelCell, sanitizeFilenameBase, sanitizeSheetName } from "../src/exportDocuments";

describe("export document helpers", () => {
  it("escapes formula-like spreadsheet text but preserves numeric values", () => {
    expect(sanitizeExcelCell("=HYPERLINK(\"https://example.test\")")).toBe("'=HYPERLINK(\"https://example.test\")");
    expect(sanitizeExcelCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(sanitizeExcelCell(1200)).toBe(1200);
    expect(sanitizeExcelCell(null)).toBeNull();
  });
  it("normalizes invalid worksheet and file names", () => {
    expect(sanitizeSheetName("گزارش/سال:۱۴۰۵")).toBe("گزارش سال ۱۴۰۵");
    expect(sanitizeSheetName("")).toBe("گزارش");
    expect(sanitizeFilenameBase("پرونده: شماره/۱۲")).toBe("پرونده_شماره_۱۲");
  });
  it("paginates without dropping or duplicating records", () => {
    expect(paginateRows([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(paginateRows([1, 2], 0)).toEqual([[1], [2]]);
    expect(paginateRows([], 10)).toEqual([[]]);
  });
});
