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
  const ExcelJS = await import("exceljs");
  const companyName = String(payload.companyName || "سامانه کارداد").trim();
  const title = String(payload.title || "گزارش").trim();
  const orientation = payload.orientation || "portrait";
  const paperSize = payload.paperSize || "A4";
  const workbook = new ExcelJS.Workbook();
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
        ? { left: 0.22, right: 0.22, top: 0.3, bottom: 0.3, header: 0.12, footer: 0.12 }
        : { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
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
    const row = worksheet.addRow(payload.headers.map((_, index) => sanitizeExcelCell(values[index])));
    row.height = largeCenteredTable ? 30 : 25;
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      cell.font = {
        name: "Vazirmatn",
        size: largeCenteredTable ? 15 : 10,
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
