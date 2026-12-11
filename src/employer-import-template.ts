import { sanitizeExcelCell, sanitizeSheetName } from "./export-utils";

export interface EmployerImportWorkbookRow {
  jobGroup: number;
  baseSeniorityRate: string | null;
  jobWageRial: string;
  seniorityPoints: number | null;
  rowMultiplier: string | null;
  rowBaseSalaryRial: string | null;
}

export interface EmployerImportWorkbookSheet {
  versionLabel: string;
  effectiveFromJalali: string;
  multiplier: string | null;
  baseSalaryRial: string | null;
  rows: EmployerImportWorkbookRow[];
}

export interface EmployerImportWorkbookPayload {
  employerName: string;
  sheets: EmployerImportWorkbookSheet[];
}

/**
 * Build a workbook that can be selected directly in the employer handbook importer.
 * The parser relies on the exact relative positions of group, points, multiplier,
 * base salary, seniority rate, and job wage columns.
 */
export async function createEmployerImportWorkbookBuffer(
  payload: EmployerImportWorkbookPayload,
): Promise<Uint8Array> {
  const employerName = String(payload.employerName || "").trim();
  if (!employerName) throw new Error("نام کارفرما برای ساخت فایل نمونه مشخص نیست.");
  if (!payload.sheets.length) throw new Error("برای این کارفرما نسخه‌ای از جدول مزد ثبت نشده است.");
  if (payload.sheets.length > 20) {
    throw new Error("ورود فایل در کارداد حداکثر ۲۰ شیت را پشتیبانی می‌کند؛ تعداد نسخه‌های این کارفرما بیشتر از این حد است.");
  }

  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "سامانه کارداد";
  workbook.subject = "نمونه قابل ورود دفترچه مزد";
  workbook.title = "نمونه دفترچه مزد — " + employerName;
  workbook.created = new Date();
  workbook.modified = new Date();

  const seenSheetNames = new Set<string>();
  const columnHeaders = [
    "گروه",
    "امتیاز سنوات",
    "ضریب مزد",
    "مزد مبنای روزانه (ریال)",
    "نرخ پایه سنوات",
    "مزد شغل روزانه (ریال)",
  ];
  const columnWidths = [12, 17, 16, 24, 20, 24];
  const whiteFill = {
    type: "pattern" as const,
    pattern: "solid" as const,
    fgColor: { argb: "FFFFFFFF" },
  };
  const border = {
    top: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    bottom: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    left: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    right: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
  };

  for (const source of payload.sheets) {
    const versionLabel = String(source.versionLabel || "").trim();
    const effectiveDate = String(source.effectiveFromJalali || "").trim();
    if (!/^\d{4}$/.test(versionLabel) || !effectiveDate) {
      throw new Error("سال یا تاریخ اجرای یکی از نسخه‌های جدول مزد معتبر نیست.");
    }
    if (!source.rows.length) {
      throw new Error("جدول مزد سال " + versionLabel + " ردیف ندارد و نمی‌تواند به‌عنوان نمونه قابل ورود ساخته شود.");
    }
    const sheetName = sanitizeSheetName(versionLabel);
    if (seenSheetNames.has(sheetName)) {
      throw new Error("برای سال " + versionLabel + " بیش از یک شیت وجود دارد؛ نسخه‌ها باید جداگانه بررسی شوند.");
    }
    seenSheetNames.add(sheetName);

    const worksheet = workbook.addWorksheet(sheetName, {
      views: [{ rightToLeft: true, showGridLines: false }],
      pageSetup: {
        paperSize: 9,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        horizontalCentered: true,
        margins: { left: 0.25, right: 0.25, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
      },
    });
    worksheet.columns = columnWidths.map((width, index) => ({
      key: "column_" + (index + 1),
      width,
    }));

    const titleRow = worksheet.addRow([
      sanitizeExcelCell("جدول مزد گروه‌های شغلی مشمول قانون کار: " + employerName),
    ]);
    worksheet.mergeCells(1, 1, 1, columnHeaders.length);
    titleRow.height = 34;
    titleRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: "Vazirmatn", size: 13, bold: true, color: { argb: "FF0F172A" } };
      cell.fill = whiteFill;
      cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
      cell.border = border;
    });

    const dateRow = worksheet.addRow([sanitizeExcelCell("قابل اجرا از: " + effectiveDate)]);
    worksheet.mergeCells(2, 1, 2, columnHeaders.length);
    dateRow.height = 24;
    dateRow.getCell(1).font = { name: "Vazirmatn", size: 10, bold: true, color: { argb: "FF334155" } };
    dateRow.getCell(1).alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl" };

    const multiplierRow = worksheet.addRow([
      "ضریب مزد:",
      source.multiplier ? sanitizeExcelCell(source.multiplier) : null,
    ]);
    worksheet.mergeCells(3, 2, 3, columnHeaders.length);
    multiplierRow.height = 23;
    multiplierRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: "Vazirmatn", size: 10, color: { argb: "FF475569" } };
      cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl" };
    });

    const baseSalaryRow = worksheet.addRow([
      "مزد مبنای روزانه (ریال):",
      source.baseSalaryRial ? sanitizeExcelCell(source.baseSalaryRial) : null,
    ]);
    baseSalaryRow.height = 23;
    baseSalaryRow.getCell(1).font = { name: "Vazirmatn", size: 10, color: { argb: "FF475569" } };
    baseSalaryRow.getCell(1).alignment = { vertical: "middle", horizontal: "right", readingOrder: "rtl" };
    baseSalaryRow.getCell(2).font = { name: "Vazirmatn", size: 10, color: { argb: "FF475569" } };
    baseSalaryRow.getCell(2).alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl" };

    const headerRow = worksheet.addRow(columnHeaders.map((value) => sanitizeExcelCell(value)));
    headerRow.height = 31;
    headerRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: "Vazirmatn", size: 10.5, bold: true, color: { argb: "FF0F172A" } };
      cell.fill = whiteFill;
      cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
      cell.border = {
        top: { style: "medium", color: { argb: "FF0F172A" } },
        bottom: { style: "medium", color: { argb: "FF0F172A" } },
        left: { style: "thin", color: { argb: "FF94A3B8" } },
        right: { style: "thin", color: { argb: "FF94A3B8" } },
      };
    });

    const groups = new Set<number>();
    source.rows.forEach((sourceRow) => {
      if (!Number.isInteger(sourceRow.jobGroup) || sourceRow.jobGroup <= 0) {
        throw new Error("شماره گروه در جدول مزد سال " + versionLabel + " معتبر نیست.");
      }
      if (groups.has(sourceRow.jobGroup)) {
        throw new Error("گروه " + sourceRow.jobGroup + " در جدول مزد سال " + versionLabel + " تکراری است.");
      }
      groups.add(sourceRow.jobGroup);
      const wage = String(sourceRow.jobWageRial || "").trim();
      if (!wage || !/^\d+(?:\.\d{1,2})?$/.test(wage) || Number(wage) <= 0) {
        throw new Error("مزد شغل گروه " + sourceRow.jobGroup + " در سال " + versionLabel + " معتبر نیست.");
      }
      const row = worksheet.addRow([
        sourceRow.jobGroup,
        sourceRow.seniorityPoints,
        sourceRow.rowMultiplier ? sanitizeExcelCell(sourceRow.rowMultiplier) : (source.multiplier ? sanitizeExcelCell(source.multiplier) : null),
        sourceRow.rowBaseSalaryRial ? sanitizeExcelCell(sourceRow.rowBaseSalaryRial) : (source.baseSalaryRial ? sanitizeExcelCell(source.baseSalaryRial) : null),
        sourceRow.baseSeniorityRate ? sanitizeExcelCell(sourceRow.baseSeniorityRate) : null,
        sanitizeExcelCell(wage),
      ]);
      row.height = 25;
      row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
        cell.font = { name: "Vazirmatn", size: 10, color: { argb: "FF0F172A" } };
        cell.fill = whiteFill;
        cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
        cell.border = border;
        if (columnNumber === 1) cell.font = { name: "Vazirmatn", size: 10, bold: true, color: { argb: "FF0F172A" } };
      });
    });

    const lastRow = worksheet.rowCount;
    worksheet.autoFilter = {
      from: { row: 5, column: 1 },
      to: { row: lastRow, column: columnHeaders.length },
    };
    worksheet.views = [{ rightToLeft: true, showGridLines: false, state: "frozen", ySplit: 5, topLeftCell: "A6" }];
    worksheet.pageSetup.printTitlesRow = "5:5";
    worksheet.pageSetup.printArea = "A1:F" + lastRow;
  }

  const output = await workbook.xlsx.writeBuffer();
  return output instanceof Uint8Array ? new Uint8Array(output) : new Uint8Array(output);
}
