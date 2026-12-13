import { createManualRowBreaks, formatMultiplierHeader, partitionHeaderColumns, sanitizeExcelCell, sanitizeFilenameBase, sanitizeSheetName } from "./export-utils";
export { sanitizeExcelCell, sanitizeFilenameBase, sanitizeSheetName, paginateRows, paginateReportRows } from "./export-utils";

export type PageOrientation = "portrait" | "landscape";
export type PaperSize = "A4" | "A5";

export interface ReportHeaderMetric {
  label: string;
  value: string | number;
}

export interface ExcelTableExportPayload {
  title: string;
  companyName?: string;
  headerSubtitle?: string;
  headerDate?: string | null;
  headerMetrics?: readonly ReportHeaderMetric[];
  multiplier?: string | null;
  maxRowsPerPage?: number;
  largeCenteredTable?: boolean;
  paperSize?: PaperSize;
  sheetName?: string;
  filenameBase?: string;
  orientation?: PageOrientation;
  headers: string[];
  columnWidths?: number[];
  rows: Array<Array<string | number | null | undefined>>;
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
  const excelModule = await import("exceljs");
  const resolvedExcel = excelModule as unknown as {
    Workbook?: typeof excelModule.Workbook;
    default?: { Workbook?: typeof excelModule.Workbook };
  };
  const WorkbookCtor =
    resolvedExcel.Workbook ??
    resolvedExcel.default?.Workbook ??
    (globalThis as unknown as { ExcelJS?: { Workbook?: typeof excelModule.Workbook } }).ExcelJS?.Workbook;
  if (!WorkbookCtor) {
    throw new Error("کتابخانه ساخت فایل اکسل بارگذاری نشد.");
  }
  const companyName = String(payload.companyName || "سامانه کارداد").trim();
  const title = String(payload.title || "گزارش").trim();
  const orientation = payload.orientation || "portrait";
  const paperSize = payload.paperSize || "A4";
  const workbook = new WorkbookCtor();
  const largeCenteredTable = payload.largeCenteredTable === true;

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
      fitToPage: !largeCenteredTable,
      fitToWidth: 1,
      fitToHeight: 0,
      ...(largeCenteredTable ? { scale: 95 } : {}),
      horizontalCentered: true,
      margins: largeCenteredTable
        ? { left: 0.35, right: 0.35, top: 0.45, bottom: 0.65, header: 0.2, footer: 0.3 }
        : { left: 0.4, right: 0.4, top: 0.55, bottom: 0.75, header: 0.25, footer: 0.35 },
    },
    headerFooter: {
      oddFooter: `&R${companyName} - ${title}&Lصفحه &P از &N`,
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

  const titleRow = worksheet.addRow([""]);
  if (columnCount > 1) worksheet.mergeCells(1, 1, 1, columnCount);
  const headerDetail = payload.headerDate || payload.headerSubtitle;
  const headerRichText = [
    { text: companyName + "\n", font: { name: "Vazirmatn", size: 24, bold: true, color: { argb: "FF173A56" } } },
    { text: title + (headerDetail ? "\n" : ""), font: { name: "Vazirmatn", size: 15, bold: true, color: { argb: "FF243F56" } } },
    ...(headerDetail ? [{ text: String(headerDetail), font: { name: "Vazirmatn", size: 10, bold: true, color: { argb: "FF60758A" } } }] : []),
  ];
  worksheet.getCell(1, 1).value = { richText: headerRichText };
  titleRow.height = headerDetail ? 86 : 70;
  titleRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: "Vazirmatn", size: 14, bold: true, color: { argb: "FF243F56" } };
    cell.fill = whiteFill;
    cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
    cell.border = {
      top: { style: "medium", color: { argb: "FF0F172A" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });

  if (payload.headerMetrics && payload.headerMetrics.length > 0) {
    const metaRow = worksheet.addRow(new Array(columnCount).fill(null));
    const widths = payload.columnWidths?.map((width) => Math.max(8, Math.min(60, width || 18)))
      || new Array(columnCount).fill(18);
    const ranges = partitionHeaderColumns(widths, payload.headerMetrics.length);
    const metricGroups = ranges.map(() => [] as ReportHeaderMetric[]);
    payload.headerMetrics.forEach((metric, index) => {
      metricGroups[Math.min(index, metricGroups.length - 1)]?.push(metric);
    });
    metaRow.height = largeCenteredTable ? 58 : 46;
    ranges.forEach((range, index) => {
      if (range.start < range.end) worksheet.mergeCells(2, range.start, 2, range.end);
      const metrics = metricGroups[index] || [];
      const richText = metrics.flatMap((metric, metricIndex) => {
        const safeValue = String(sanitizeExcelCell(metric.value) ?? "—");
        const lines = [
          { text: metric.label + "\n", font: { name: "Vazirmatn", size: largeCenteredTable ? 10 : 9, bold: true, color: { argb: "FF60758A" } } },
          { text: safeValue, font: { name: "Vazirmatn", size: largeCenteredTable ? 14 : 12, bold: true, color: { argb: "FF173A56" } } },
        ];
        return metricIndex === 0 ? lines : [{ text: "\n", font: { name: "Vazirmatn", size: 8 } }, ...lines];
      });
      for (let column = range.start; column <= range.end; column += 1) {
        const cell = worksheet.getCell(2, column);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 === 0 ? "FFF0F6FA" : "FFF6F9FC" } };
        cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
        cell.border = {
          top: { style: "thin", color: { argb: "FFB7C9D7" } },
          bottom: { style: "medium", color: { argb: "FF365B78" } },
          left: { style: "thin", color: { argb: "FFCBD7E1" } },
          right: { style: "thin", color: { argb: "FFCBD7E1" } },
        };
      }
      const cell = worksheet.getCell(2, range.start);
      cell.value = { richText };
      cell.font = { name: "Vazirmatn", size: 10, bold: true, color: { argb: "FF173A56" } };
      cell.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl", wrapText: true };
    });
  } else {
    const metaRow = worksheet.addRow([formatMultiplierHeader(payload.multiplier)]);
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
  }

  const headerRow = worksheet.addRow(payload.headers.map((header) => String(sanitizeExcelCell(header) ?? "")));
  headerRow.height = largeCenteredTable ? 36 : 30;
  headerRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: "Vazirmatn", size: largeCenteredTable ? 13 : 10.5, bold: true, color: { argb: "FF0F172A" } };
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
    const rowValues = payload.headers.map((_, index) => sanitizeExcelCell(values[index]));
    const row = worksheet.addRow(rowValues);
    let maxWrappedLines = 1;
    rowValues.forEach((cellVal, index) => {
      const colWidth = Math.max(8, Math.min(60, payload.columnWidths?.[index] || 18));
      const text = cellVal === null || cellVal === undefined ? "" : String(cellVal);
      const charsPerLine = Math.max(6, Math.floor(colWidth * 0.85));
      const lines = text
        .split(/\r?\n/)
        .reduce((sum, part) => sum + Math.max(1, Math.ceil(Math.max(1, part.length) / charsPerLine)), 0);
      if (lines > maxWrappedLines) maxWrappedLines = lines;
    });
    row.height = largeCenteredTable
      ? Math.max(30, 12 + maxWrappedLines * 20)
      : Math.max(25, 10 + maxWrappedLines * 16);
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      cell.font = {
        name: "Vazirmatn",
        size: largeCenteredTable ? 14 : 10,
        bold: largeCenteredTable || columnNumber === 1,
        color: { argb: "FF0F172A" },
      };
      cell.fill = whiteFill;
      cell.alignment = {
        vertical: "middle",
        horizontal: largeCenteredTable || columnNumber === 1 ? "center" : "right",
        wrapText: true,
        readingOrder: "rtl",
      };
      cell.border = thinBorder;
    });
  });

  if (payload.maxRowsPerPage && payload.maxRowsPerPage > 0) {
    (worksheet as unknown as { rowBreaks: Array<{ id: number; max: number; min: number; man: number }> }).rowBreaks =
      createManualRowBreaks(payload.rows.length, payload.maxRowsPerPage, 3);
  }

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

const PDF_RENDER_STYLES = `
@font-face {
  font-family: "Vazirmatn";
  src: url("/fonts/Vazirmatn%5Bwght%5D.woff2") format("woff2");
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0; background: #ffffff; color: #0f172a; direction: rtl;
  font-family: "Vazirmatn", Tahoma, sans-serif;
}
.report-print-page {
  display: flex; flex-direction: column; flex: 0 0 auto; gap: 12px; overflow: hidden; box-sizing: border-box;
  margin: 0; padding: 42px 40px 38px; background: #ffffff; color: #0f172a; direction: rtl;
  font-family: "Vazirmatn", Tahoma, sans-serif; font-size: 12px;
  box-shadow: none; border-radius: 0;
}
.report-print-page-large-centered { gap: 10px; padding: 38px 40px 36px; }
.report-page-header { flex: 0 0 auto; padding-bottom: 12px; border-bottom: 2px solid #24384c; }
.report-page-header > strong {
  display: block; margin-bottom: 5px; color: #173a56; font-size: 24px; font-weight: 900;
  line-height: 1.55; text-align: center;
}
.report-print-page-large-centered .report-page-header > strong { font-size: 21px; line-height: 1.45; margin-bottom: 4px; }
.report-page-header h1 { margin: 0 0 8px; color: #152b40; font-size: 16px; font-weight: 900; text-align: center; }
.report-print-page-large-centered .report-page-header h1 { font-size: 15px; margin-bottom: 5px; }
.report-page-subtitle { margin: -2px 0 8px; color: #405b72; font-size: 11px; font-weight: 700; text-align: center; line-height: 1.6; }
.report-page-subtitle-centered { text-align: center; }
.report-page-metrics {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 9px; margin-top: 8px;
  direction: rtl; text-align: center;
}
.report-page-metric {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; min-width: 0;
  padding: 8px 10px; border: 1px solid #d8e3eb; border-radius: 8px;
  background: linear-gradient(180deg, #f7fafc, #eef4f8);
  direction: rtl; text-align: center;
}
.report-page-metric span,
.report-page-metric strong {
  display: block; width: 100%; text-align: center; unicode-bidi: plaintext;
}
.report-page-metric span { color: #62798d; font-size: 9.5px; font-weight: 800; }
.report-page-metric strong { color: #1b3d59; font-size: 13px; font-weight: 900; overflow-wrap: anywhere; }
.report-page-meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px 20px; color: #627387; font-size: 10px; }
.report-page-body {
  flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column; padding-bottom: 6px;
}
.report-page-table { width: 100%; border-collapse: collapse; table-layout: fixed; color: #172638; font-size: 10px; }
.report-page-table th, .report-page-table td {
  padding: 7px 8px; border: 1px solid #cbd5df; text-align: right; vertical-align: middle;
  line-height: 1.65; overflow-wrap: anywhere; word-break: normal;
}
.report-page-table th { background: #edf2f6; color: #1c354d; font-weight: 900; text-align: center; }
.report-page-table tbody tr:nth-child(even) { background: #f8fafc; }
.report-page-table-large-centered { font-size: 13px; }
.report-page-table-large-centered th {
  padding: 7px 5px; font-size: 12.5px; font-weight: 900; text-align: center; line-height: 1.45;
}
.report-page-table-large-centered td {
  padding: 6px 5px; font-size: 13px; font-weight: 900; text-align: center; line-height: 1.45;
}
.report-page-footer {
  flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  margin-top: auto; padding-top: 10px; border-top: 1px solid #cbd5e1;
  color: #64748b; font-size: 9.5px; font-weight: 600;
}
.report-no-columns { color: #8493a2; text-align: center; }
`;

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
  const renderCanvas =
    (html2canvasModule as unknown as { default?: typeof html2canvasModule.default }).default ??
    (html2canvasModule as unknown as typeof html2canvasModule.default);
  const pages: JpegPage[] = [];

  for (const element of elements) {
    const targetWidth = Math.max(element.offsetWidth, element.scrollWidth, 794);
    const targetHeight = Math.max(element.offsetHeight, element.scrollHeight, 1123);
    const canvas = await renderCanvas(element, {
      backgroundColor: "#ffffff",
      scale: 2,
      useCORS: false,
      allowTaint: false,
      logging: false,
      scrollX: 0,
      scrollY: 0,
      width: targetWidth,
      height: targetHeight,
      windowWidth: targetWidth,
      windowHeight: targetHeight,
      onclone: (clonedDoc, clonedElement) => {
        // Strip Tailwind v4 stylesheets (oklch/oklab/color-mix) that html2canvas 1.4 cannot parse.
        clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => node.remove());
        const style = clonedDoc.createElement("style");
        style.textContent = PDF_RENDER_STYLES;
        clonedDoc.head.appendChild(style);
        clonedDoc.body.replaceChildren(clonedElement);
        clonedElement.style.margin = "0";
        clonedElement.style.boxShadow = "none";
        clonedElement.style.borderRadius = "0";
      },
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
