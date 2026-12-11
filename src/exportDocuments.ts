import { sanitizeExcelCell, sanitizeFilenameBase, sanitizeSheetName } from "./export-utils";
export { sanitizeExcelCell, sanitizeFilenameBase, sanitizeSheetName, paginateRows, paginateReportRows } from "./export-utils";

export type PageOrientation = "portrait" | "landscape";
export type PaperSize = "A4" | "A5";

export interface ExcelTableExportPayload {
  title: string;
  companyName?: string;
  headerSubtitle?: string;
  paperSize?: PaperSize;
  sheetName?: string;
  filenameBase?: string;
  orientation?: PageOrientation;
  headers: string[];
  columnWidths?: number[];
  rows: Array<Array<string | number | null | undefined>>;
  timestampText?: string;
}

function defaultPersianDateTime(): string {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-arabext", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23", timeZone: "Asia/Tehran",
  }).format(new Date());
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Right-to-left XLSX export with formula-injection protection and A4 page settings. */
export async function exportTableToExcel(payload: ExcelTableExportPayload): Promise<void> {
  if (payload.headers.length === 0) throw new Error("حداقل یک ستون برای خروجی انتخاب کنید.");
  const ExcelJS = await import("exceljs");
  const companyName = String(payload.companyName || "سامانه کارداد").trim();
  const title = String(payload.title || "گزارش").trim();
  const timestamp = payload.timestampText || defaultPersianDateTime();
  const orientation = payload.orientation || "portrait";
  const paperSize = payload.paperSize || "A4";
  const workbook = new ExcelJS.Workbook();

  workbook.creator = companyName;
  workbook.subject = title;
  workbook.title = title;
  workbook.created = new Date();
  workbook.modified = new Date();

  const worksheet = workbook.addWorksheet(sanitizeSheetName(payload.sheetName || "گزارش"), {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: {
      paperSize: paperSize === "A5" ? 11 : 9,
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
  });

  const columnCount = payload.headers.length;
  worksheet.columns = payload.headers.map((_, index) => ({
    key: "column_" + (index + 1),
    width: Math.max(8, Math.min(60, payload.columnWidths?.[index] || 18)),
  }));

  const whiteFill = {
    type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFFFFFF" },
  };
  const thinBorder = {
    top: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    bottom: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    left: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    right: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
  };

  const fullReportTitle = [companyName, title, payload.headerSubtitle].filter(Boolean).join(" — ");
  const titleRow = worksheet.addRow([fullReportTitle]);
  if (columnCount > 1) worksheet.mergeCells(1, 1, 1, columnCount);
  titleRow.height = 34;
  titleRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: "Vazirmatn", size: 13, bold: true, color: { argb: "FF0F172A" } };
    cell.fill = whiteFill;
    cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
    cell.border = {
      top: { style: "medium", color: { argb: "FF0F172A" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });

  const metaRow = worksheet.addRow([
    [payload.headerSubtitle, "زمان استخراج: " + timestamp, "تعداد رکوردها: " + new Intl.NumberFormat("fa-IR").format(payload.rows.length)]
      .filter(Boolean)
      .join(" · "),
  ]);
  if (columnCount > 1) worksheet.mergeCells(2, 1, 2, columnCount);
  metaRow.height = 25;
  metaRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: "Vazirmatn", size: 10, bold: true, color: { argb: "FF475569" } };
    cell.fill = whiteFill;
    cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });

  const headerRow = worksheet.addRow(payload.headers.map((header) => String(sanitizeExcelCell(header) ?? "")));
  headerRow.height = 30;
  headerRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: "Vazirmatn", size: 10.5, bold: true, color: { argb: "FF0F172A" } };
    cell.fill = whiteFill;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true, readingOrder: "rtl" };
    cell.border = {
      top: { style: "medium", color: { argb: "FF0F172A" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
      left: { style: "thin", color: { argb: "FF94A3B8" } },
      right: { style: "thin", color: { argb: "FF94A3B8" } },
    };
  });

  payload.rows.forEach((values) => {
    const row = worksheet.addRow(payload.headers.map((_, index) => sanitizeExcelCell(values[index])));
    row.height = 25;
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      cell.font = { name: "Vazirmatn", size: 10, bold: columnNumber === 1, color: { argb: "FF0F172A" } };
      cell.fill = whiteFill;
      cell.alignment = {
        vertical: "middle",
        horizontal: columnNumber === 1 ? "center" : "right",
        wrapText: true,
        readingOrder: "rtl",
      };
      cell.border = thinBorder;
    });
  });

  const lastRow = Math.max(3, payload.rows.length + 3);
  const lastColumnLetter = worksheet.getColumn(columnCount).letter;
  worksheet.autoFilter = {
    from: { row: 3, column: 1 },
    to: { row: lastRow, column: columnCount },
  };
  worksheet.views = [{
    rightToLeft: true, showGridLines: false, state: "frozen", ySplit: 3, topLeftCell: "A4",
  }];
  worksheet.pageSetup.printTitlesRow = "3:3";
  worksheet.pageSetup.printArea = "A1:" + lastColumnLetter + lastRow;

  const buffer = await workbook.xlsx.writeBuffer();
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const blob = new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  );
  downloadBlob(blob, sanitizeFilenameBase(payload.filenameBase || "report") + "_" + Date.now() + ".xlsx");
}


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

export async function exportEmployerImportWorkbook(
  payload: EmployerImportWorkbookPayload,
): Promise<void> {
  const bytes = await createEmployerImportWorkbookBuffer(payload);
  const blob = new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  );
  downloadBlob(
    blob,
    sanitizeFilenameBase("نمونه_دفترچه_مزد_" + payload.employerName) + "_" + Date.now() + ".xlsx",
  );
}


interface JpegPage {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
}

/** Builds an image-based PDF; each report page becomes an A4 or A5 PDF page. */
function buildPdfFromJpegPages(pages: JpegPage[], orientation: PageOrientation, paperSize: PaperSize): Blob {
  if (pages.length === 0) throw new Error("صفحه‌ای برای ساخت PDF وجود ندارد.");
  const portraitWidth = paperSize === "A5" ? 419.53 : 595.28;
  const portraitHeight = paperSize === "A5" ? 595.28 : 841.89;
  const pageWidth = orientation === "landscape" ? portraitHeight : portraitWidth;
  const pageHeight = orientation === "landscape" ? portraitWidth : portraitHeight;
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;

  const writeText = (value: string) => {
    const bytes = encoder.encode(value);
    chunks.push(bytes);
    byteLength += bytes.byteLength;
  };
  const writeBytes = (value: Uint8Array) => {
    chunks.push(value);
    byteLength += value.byteLength;
  };
  const decodeBase64 = (value: string): Uint8Array => {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  };

  writeText("%PDF-1.4\n%\n");
  offsets[1] = byteLength;
  writeText("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  const childRefs = pages.map((_, index) => (3 + index * 3) + " 0 R").join(" ");
  offsets[2] = byteLength;
  writeText("2 0 obj\n<< /Type /Pages /Kids [" + childRefs + "] /Count " + pages.length + " >>\nendobj\n");

  pages.forEach((page, index) => {
    const pageId = 3 + index * 3;
    const imageId = pageId + 1;
    const contentId = pageId + 2;
    const jpeg = decodeBase64(page.dataUrl.split(",")[1] || "");

    offsets[pageId] = byteLength;
    writeText(
      pageId + " 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
      pageWidth.toFixed(2) + " " + pageHeight.toFixed(2) +
      "] /Resources << /XObject << /Im" + index + " " + imageId +
      " 0 R >> >> /Contents " + contentId + " 0 R >>\nendobj\n",
    );

    offsets[imageId] = byteLength;
    writeText(
      imageId + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + page.widthPx +
      " /Height " + page.heightPx +
      " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
      jpeg.byteLength + " >>\nstream\n",
    );
    writeBytes(jpeg);
    writeText("\nendstream\nendobj\n");

    const content = "q\n" + pageWidth.toFixed(2) + " 0 0 " + pageHeight.toFixed(2) +
      " 0 0 cm\n/Im" + index + " Do\nQ\n";
    const contentBytes = encoder.encode(content);
    offsets[contentId] = byteLength;
    writeText(contentId + " 0 obj\n<< /Length " + contentBytes.byteLength + " >>\nstream\n");
    writeBytes(contentBytes);
    writeText("endstream\nendobj\n");
  });

  const objectCount = 2 + pages.length * 3;
  const xrefOffset = byteLength;
  writeText("xref\n0 " + (objectCount + 1) + "\n0000000000 65535 f \n");
  for (let id = 1; id <= objectCount; id += 1) {
    writeText(String(offsets[id] || 0).padStart(10, "0") + " 00000 n \n");
  }
  writeText(
    "trailer\n<< /Size " + (objectCount + 1) + " /Root 1 0 R >>\nstartxref\n" +
    xrefOffset + "\n%%EOF",
  );

  const output = new Uint8Array(byteLength);
  let position = 0;
  chunks.forEach((chunk) => {
    output.set(chunk, position);
    position += chunk.byteLength;
  });
  return new Blob([output.buffer as ArrayBuffer], { type: "application/pdf" });
}

/** Renders each complete report page separately using the local Vazirmatn web font. */
export async function downloadPagesAsPdf(
  elements: readonly HTMLElement[],
  filenameBase = "report",
  orientation: PageOrientation = "portrait",
  paperSize: PaperSize = "A4",
): Promise<void> {
  if (elements.length === 0) throw new Error("صفحه‌ای برای ساخت PDF پیدا نشد.");
  await document.fonts.ready;
  const html2canvasModule = await import("html2canvas");
  const renderCanvas = html2canvasModule.default;
  const pages: JpegPage[] = [];

  for (const element of elements) {
    const canvas = await renderCanvas(element, {
      backgroundColor: "#ffffff",
      scale: 2,
      useCORS: false,
      allowTaint: false,
      logging: false,
      width: element.scrollWidth,
      height: element.scrollHeight,
      windowWidth: element.scrollWidth,
      windowHeight: element.scrollHeight,
    });
    pages.push({
      dataUrl: canvas.toDataURL("image/jpeg", 0.94),
      widthPx: canvas.width,
      heightPx: canvas.height,
    });
    canvas.width = 1;
    canvas.height = 1;
  }

  downloadBlob(
    buildPdfFromJpegPages(pages, orientation, paperSize),
    sanitizeFilenameBase(filenameBase) + "_" + Date.now() + ".pdf",
  );
}
