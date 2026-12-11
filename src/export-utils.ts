export function sanitizeExcelCell(value: string | number | null | undefined): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  const text = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

export function sanitizeSheetName(value: string): string {
  const result = value.replace(/[\\/?*:[\]]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31);
  return result || "گزارش";
}

export function sanitizeFilenameBase(value: string): string {
  const result = value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").replace(/\s+/g, "_").replace(/^_+|_+$/g, "").slice(0, 90);
  return result || "report";
}

export function paginateRows<T>(rows: readonly T[], rowsPerPage: number): T[][] {
  const safeSize = Math.max(1, Math.floor(rowsPerPage));
  if (rows.length === 0) return [[]];
  const pages: T[][] = [];
  for (let index = 0; index < rows.length; index += safeSize) pages.push(rows.slice(index, index + safeSize));
  return pages;
}
