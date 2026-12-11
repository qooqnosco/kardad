import { describe, expect, it } from "vitest";
import { createEmployerImportWorkbookBuffer } from "../src/employer-import-template";
import { parseEmployerWorkbook } from "../src/employer-workbook";

describe("employer import workbook export", () => {
  it("creates a sample workbook that the existing importer can read", async () => {
    const bytes = await createEmployerImportWorkbookBuffer({
      employerName: "شرکت نمونه صنعتی",
      sheets: [{
        versionLabel: "1404",
        effectiveFromJalali: "۱۴۰۴/۰۱/۰۱",
        multiplier: "1.25",
        baseSalaryRial: "250000",
        rows: [{
          jobGroup: 5,
          baseSeniorityRate: "1200",
          jobWageRial: "350000",
          seniorityPoints: 48,
          rowMultiplier: null,
          rowBaseSalaryRial: null,
        }],
      }],
    });
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

    const parsed = await parseEmployerWorkbook(arrayBuffer, "نمونه.xlsx");
    expect(parsed.sheets).toHaveLength(1);
    expect(parsed.sheets[0].versionLabel).toBe("1404");
    expect(parsed.sheets[0].effectiveFromJalali).toBe("1404/01/01");
    expect(parsed.sheets[0].employerNameInSheet).toBe("شرکت نمونه صنعتی");
    expect(parsed.sheets[0].rows).toEqual([{
      sourceRowNumber: 6,
      jobGroup: 5,
      baseSeniorityRate: "1200",
      jobWageRial: "350000",
      seniorityPoints: 48,
      rowMultiplier: "1.25",
      rowBaseSalaryRial: "250000",
    }]);
    expect(parsed.sheets[0].warnings).toEqual([]);
  });
});
