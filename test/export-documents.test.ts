import { describe, expect, it } from "vitest";
import { createManualRowBreaks, formatMultiplierHeader, paginateRows, paginateReportRows, partitionHeaderColumns, sanitizeExcelCell, sanitizeFilenameBase, sanitizeSheetName } from "../src/export-utils";

describe("export document helpers", () => {
  it("escapes formula-like spreadsheet text but preserves numeric values", () => {
    expect(sanitizeExcelCell("=HYPERLINK(\"https://example.test\")")).toBe("'=HYPERLINK(\"https://example.test\")");
    expect(sanitizeExcelCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(sanitizeExcelCell(1200)).toBe(1200);
    expect(sanitizeExcelCell(null)).toBeNull();
  });
  it("puts only the multiplier in the export header row", () => {
    expect(formatMultiplierHeader("1.25")).toBe("ضریب: 1.25");
    expect(formatMultiplierHeader(1.5)).toBe("ضریب: 1.5");
    expect(formatMultiplierHeader(null)).toBe("ضریب: —");
    expect(formatMultiplierHeader("   ")).toBe("ضریب: —");
  });
  it("balances four metadata panels across the wage table column widths", () => {
    expect(partitionHeaderColumns([12, 22, 22, 16, 24], 4)).toEqual([
      { start: 1, end: 2 },
      { start: 3, end: 3 },
      { start: 4, end: 4 },
      { start: 5, end: 5 },
    ]);
    expect(partitionHeaderColumns([10, 20], 4)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
    ]);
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
  it("caps large wage table previews at 20 centered rows per page", () => {
    const rows = Array.from({ length: 47 }, (_, id) => ({ id, wage: "۳٬۴۶۳٬۶۵۶" }));
    const columns = [
      { width: 12, value: (row: typeof rows[number]) => row.id },
      { width: 22, value: (row: typeof rows[number]) => row.wage },
    ];
    const pages = paginateReportRows(rows, columns, "portrait", "A4", {
      maxRowsPerPage: 20,
      fontSize: 14,
    });
    expect(pages.map((page) => page.length)).toEqual([20, 20, 7]);
    expect(pages.flat().map((row) => row.id)).toEqual(rows.map((row) => row.id));
    expect(pages.every((page) => page.length <= 20)).toBe(true);
  });
  it("creates Excel page breaks after each batch of 20 wage groups", () => {
    expect(createManualRowBreaks(20, 20)).toEqual([]);
    expect(createManualRowBreaks(21, 20)).toEqual([
      { id: 23, max: 16383, min: 0, man: 1 },
    ]);
    expect(createManualRowBreaks(45, 20)).toEqual([
      { id: 23, max: 16383, min: 0, man: 1 },
      { id: 43, max: 16383, min: 0, man: 1 },
    ]);
  });
  it("keeps all report rows and moves long descriptions to the next page as whole rows", () => {
    const rows = Array.from({ length: 50 }, (_, index) => ({ id: index, description: "شرح وظایف ".repeat(index % 12 + 1) }));
    const columns = [
      { width: 12, value: (row: typeof rows[number]) => row.id },
      { width: 48, value: (row: typeof rows[number]) => row.description },
    ];
    const pages = paginateReportRows(rows, columns, "portrait", "A4");
    expect(pages.flat().map((row) => row.id)).toEqual(rows.map((row) => row.id));
    expect(pages.every((page) => page.length > 0)).toBe(true);
    const a5Pages = paginateReportRows(rows, columns, "portrait", "A5");
    expect(a5Pages.flat().map((row) => row.id)).toEqual(rows.map((row) => row.id));
    expect(a5Pages.length).toBeGreaterThan(pages.length);
  });
});
