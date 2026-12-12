export function sanitizeExcelCell(value: string | number | null | undefined): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  const text = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return /^[=+\-@|]/.test(text) ? "'" + text : text;
}

export function sanitizeSheetName(value: string): string {
  const result = value.replace(/[\\/?*:[\]]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31);
  return result || "گزارش";
}

export function sanitizeFilenameBase(value: string): string {
  const result = value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "").slice(0, 90);
  return result || "report";
}

export function paginateRows<T>(rows: readonly T[], rowsPerPage: number): T[][] {
  const safeSize = Math.max(1, Math.floor(rowsPerPage));
  if (rows.length === 0) return [[]];
  const pages: T[][] = [];
  for (let index = 0; index < rows.length; index += safeSize) pages.push(rows.slice(index, index + safeSize));
  return pages;
}


export interface ReportValueColumn<Row> {
  width?: number;
  value: (row: Row) => string | number | null | undefined;
}

export interface ReportPaginationOptions {
  maxRowsPerPage?: number;
  fontSize?: number;
}

/** Estimates wrapped row heights, obeys optional row caps, and keeps complete rows together. */
export function paginateReportRows<Row>(
  rows: readonly Row[],
  columns: readonly ReportValueColumn<Row>[],
  orientation: "portrait" | "landscape",
  paperSize: "A4" | "A5" = "A4",
  options: ReportPaginationOptions = {},
): Row[][] {
  if (rows.length === 0) return [[]];
  const isA5 = paperSize === "A5";
  const maxRowsPerPage = options.maxRowsPerPage && Number.isFinite(options.maxRowsPerPage)
    ? Math.max(1, Math.floor(options.maxRowsPerPage))
    : Number.POSITIVE_INFINITY;
  const fontSize = Number.isFinite(options.fontSize)
    ? Math.max(8, Math.min(24, options.fontSize as number))
    : 10;
  if (columns.length === 0) {
    const defaultRowsPerPage = isA5
      ? (orientation === "portrait" ? 10 : 8)
      : (orientation === "portrait" ? 18 : 14);
    return paginateRows(rows, Math.min(defaultRowsPerPage, maxRowsPerPage));
  }

  const pageTableHeight = isA5
    ? (orientation === "portrait" ? 510 : 300)
    : (orientation === "portrait" ? 790 : 520);
  const totalColumnWidth = columns.reduce((sum, column) => sum + Math.max(8, column.width || 18), 0);
  const contentWidth = isA5
    ? (orientation === "portrait" ? 455 : 690)
    : (orientation === "portrait" ? 690 : 1018);
  const currentPages: Row[][] = [];
  let currentPage: Row[] = [];
  let usedHeight = 0;

  for (const row of rows) {
    let lineCount = 1;
    for (const column of columns) {
      const widthWeight = Math.max(8, column.width || 18);
      const columnPixelWidth = contentWidth * widthWeight / totalColumnWidth;
      const charactersPerLine = Math.max(6, Math.floor(columnPixelWidth / (fontSize * 0.52)));
      const value = column.value(row);
      const text = value === null || value === undefined ? "" : String(value);
      lineCount = Math.max(lineCount, Math.ceil(Math.max(1, text.length) / charactersPerLine));
    }
    const rowHeight = 14 + lineCount * fontSize * 1.45;
    if (currentPage.length > 0 && (
      currentPage.length >= maxRowsPerPage || usedHeight + rowHeight > pageTableHeight
    )) {
      currentPages.push(currentPage);
      currentPage = [];
      usedHeight = 0;
    }
    currentPage.push(row);
    usedHeight += Math.min(rowHeight, pageTableHeight);
  }

  if (currentPage.length > 0) currentPages.push(currentPage);
  return currentPages;
}

export function formatMultiplierHeader(value: string | number | null | undefined): string {
  const multiplier = value === null || value === undefined ? "" : String(value).trim();
  return "ضریب: " + (multiplier || "—");
}

export interface ManualRowBreak {
  id: number;
  max: number;
  min: number;
  man: number;
}

/** Creates Excel manual row breaks after each full batch of data rows. */
export function createManualRowBreaks(
  dataRowCount: number,
  maxRowsPerPage: number,
  headerRowCount = 3,
): ManualRowBreak[] {
  const safeRowCount = Math.max(0, Math.floor(dataRowCount));
  const safePageSize = Math.floor(maxRowsPerPage);
  if (safePageSize < 1 || safeRowCount <= safePageSize) return [];
  const breaks: ManualRowBreak[] = [];
  for (let completedRows = safePageSize; completedRows < safeRowCount; completedRows += safePageSize) {
    breaks.push({
      id: headerRowCount + completedRows,
      max: 16383,
      min: 0,
      man: 1,
    });
  }
  return breaks;
}

export interface HeaderColumnRange {
  start: number;
  end: number;
}

/** Splits adjacent spreadsheet columns into visually balanced merged header cells. */
export function partitionHeaderColumns(
  columnWidths: readonly number[],
  groupCount: number,
): HeaderColumnRange[] {
  const columnCount = columnWidths.length;
  if (columnCount === 0) return [];
  const safeGroupCount = Math.max(1, Math.min(columnCount, Math.floor(groupCount) || 1));
  const widths = columnWidths.map((width) => Number.isFinite(width) ? Math.max(1, width) : 18);
  const prefix = [0];
  widths.forEach((width) => prefix.push(prefix[prefix.length - 1] + width));
  const target = prefix[columnCount] / safeGroupCount;
  const costs = Array.from({ length: safeGroupCount + 1 }, () => new Array<number>(columnCount + 1).fill(Number.POSITIVE_INFINITY));
  const previous = Array.from({ length: safeGroupCount + 1 }, () => new Array<number>(columnCount + 1).fill(-1));
  costs[0][0] = 0;

  for (let groups = 1; groups <= safeGroupCount; groups += 1) {
    for (let end = groups; end <= columnCount - (safeGroupCount - groups); end += 1) {
      for (let start = groups - 1; start < end; start += 1) {
        const priorCost = costs[groups - 1][start];
        if (!Number.isFinite(priorCost)) continue;
        const groupWidth = prefix[end] - prefix[start];
        const candidate = priorCost + (groupWidth - target) ** 2;
        if (candidate < costs[groups][end]) {
          costs[groups][end] = candidate;
          previous[groups][end] = start;
        }
      }
    }
  }

  const ranges: HeaderColumnRange[] = [];
  let end = columnCount;
  for (let groups = safeGroupCount; groups > 0; groups -= 1) {
    const start = previous[groups][end];
    if (start < 0) return [];
    ranges.push({ start: start + 1, end });
    end = start;
  }
  return ranges.reverse();
}
