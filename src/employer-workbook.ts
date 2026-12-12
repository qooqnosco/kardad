import type * as XLSX from "xlsx";

export type EmployerWageRow = {
  sourceRowNumber: number;
  jobGroup: number;
  baseSeniorityRate: string | null;
  jobWageRial: string;
  seniorityPoints: number | null;
  rowMultiplier: string | null;
  rowBaseSalaryRial: string | null;
};

export type ParsedEmployerSheet = {
  sheetName: string;
  title: string;
  employerNameInSheet: string | null;
  versionLabel: string;
  effectiveFromJalali: string;
  effectiveFrom: string;
  contentSha256: string;
  multiplier: string | null;
  baseSalaryRial: string | null;
  rows: EmployerWageRow[];
  warnings: string[];
};

export type ParsedEmployerWorkbook = {
  originalFilename: string;
  checksumSha256: string;
  suggestedEmployerName: string;
  sheets: ParsedEmployerSheet[];
  warnings: string[];
};

const persianDigits = "۰۱۲۳۴۵۶۷۸۹";
const arabicDigits = "٠١٢٣٤٥٦٧٨٩";

export function normalizeDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String(persianDigits.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(arabicDigits.indexOf(digit)));
}

export function normalizeEmployerName(value: string): string {
  return value.normalize("NFKC")
    .replace(/[\u064b-\u065f\u0670]/g, "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/[\u0640\u200b\u200d\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("fa");
}

/**
 * A trailing "(n)" is commonly added by the operating system when a file is
 * downloaded more than once. Ignore that marker only for duplicate matching;
 * keep the original display/legal name unchanged.
 */
export function normalizeEmployerNameForDuplicateDetection(value: string): string {
  return normalizeEmployerName(value)
    .replace(/\s*\(\s*\d+\s*\)$/u, "")
    .trim();
}

function employerNameFromFilename(filename: string): { name: string; hadCopySuffix: boolean } {
  const stem = normalizeDigits(filename.replace(/\.xlsx$/i, "").replace(/[_-]+/g, " ").trim());
  const name = stem.replace(/\s*\(\s*\d+\s*\)$/u, "").trim();
  return { name: name || stem, hadCopySuffix: name !== stem };
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object" && value && "text" in value) {
    return String((value as { text?: unknown }).text ?? "").trim();
  }
  return String(value).trim();
}

function decimalString(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const normalized = normalizeDigits(cellText(value)).replace(/[٬,\s]/g, "").replace(/٫/g, ".");
  const match = normalized.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  if ((match[0].split(".")[1]?.length ?? 0) > 2) {
    throw new Error("دقت ارقام پولی در این فایل بیش از دو رقم اعشار است؛ داده را پیش از ورود بررسی کنید.");
  }
  const parsed = Number(match[0]);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return match[0].replace(/^0+(?=\d)/, "");
}

function extractEffectiveDate(rows: unknown[][]): string | null {
  for (const row of rows) {
    for (const cell of row) {
      const text = normalizeDigits(cellText(cell));
      if (!text.includes("قابل اجرا از")) continue;
      const match = text.match(/(\d{4})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{1,2})/);
      if (match) {
        return `${match[1]}/${match[2].padStart(2, "0")}/${match[3].padStart(2, "0")}`;
      }
    }
  }
  return null;
}

function extractEmployerName(title: string): string | null {
  const markers = ["طرف قرارداد", "مشمول قانون کار", "قانون کار"];
  let markerIndex = -1;
  let markerLength = 0;
  for (const marker of markers) {
    const index = title.lastIndexOf(marker);
    if (index > markerIndex) {
      markerIndex = index;
      markerLength = marker.length;
    }
  }
  if (markerIndex < 0) return null;
  const name = title.slice(markerIndex + markerLength)
    .replace(/^[\s:：،-]+/, "")
    .replace(/[\s،؛]+$/, "")
    .trim();
  return name.length >= 2 ? name : null;
}

function extractMultiplier(rows: unknown[][]): string | null {
  for (const row of rows) {
    for (let index = 0; index < row.length; index += 1) {
      const text = normalizeDigits(cellText(row[index]));
      if (!text.includes("ضریب") || !text.includes("مزد")) continue;
      const inCell = decimalString(text);
      if (inCell) return inCell;
      for (let next = index + 1; next < row.length; next += 1) {
        const value = decimalString(row[next]);
        if (value) return value;
      }
    }
  }
  return null;
}

function findColumn(header: unknown[], predicate: (text: string) => boolean): number {
  return header.findIndex((cell) => predicate(cellText(cell)));
}

function isJalaliLeapYear(year: number): boolean {
  const epBase = year - (year >= 0 ? 474 : 473);
  const epYear = 474 + (((epBase % 2820) + 2820) % 2820);
  return (((epYear + 38) * 682) % 2816) < 682;
}

function parseJalaliDate(value: string): { year: number; month: number; day: number } | null {
  const match = normalizeDigits(value).match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxDay = month <= 6 ? 31 : month <= 11 ? 30 : (isJalaliLeapYear(year) ? 30 : 29);
  if (year < 1200 || year > 1600 || month < 1 || month > 12 ||
      day < 1 || day > maxDay) return null;
  return { year, month, day };
}

/** Convert a Jalali date to Gregorian ISO without relying on the browser locale. */
export function jalaliDateToIso(value: string): string | null {
  const parsed = parseJalaliDate(value);
  if (!parsed) return null;
  const { year, month, day } = parsed;
  const jy = year + 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) + day;
  days += month < 7 ? (month - 1) * 31 : (month - 7) * 30 + 186;

  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor((days - 1) / 36524);
    days %= 36524;
    if (days >= 365) days += 1;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = gy % 4 === 0 && (gy % 100 !== 0 || gy % 400 === 0);
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  while (gm <= 12 && gd > monthLengths[gm - 1]) {
    gd -= monthLengths[gm - 1];
    gm += 1;
  }
  if (gm > 12) return null;
  return `${String(gy).padStart(4, "0")}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}`;
}

function parseSheet(XLSXRuntime: typeof import("xlsx"), sheet: XLSX.WorkSheet, sheetName: string): Omit<ParsedEmployerSheet, "contentSha256"> {
  const matrix = XLSXRuntime.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: true,
  });
  const warnings: string[] = [];
  const title = cellText(matrix[0]?.[0]) ||
    matrix.flat().map(cellText).find((value) => value.includes("جدول مزد")) || "";
  const employerNameInSheet = extractEmployerName(title);
  const effectiveFromJalali = extractEffectiveDate(matrix);
  if (!title) throw new Error(`عنوان جدول در شیت «${sheetName}» پیدا نشد.`);
  if (!employerNameInSheet) warnings.push("نام کارفرما از عنوان شیت قابل استخراج نبود.");
  if (!effectiveFromJalali) throw new Error(`تاریخ «قابل اجرا از» در شیت «${sheetName}» پیدا نشد.`);
  const effectiveFrom = jalaliDateToIso(effectiveFromJalali);
  if (!effectiveFrom) throw new Error(`تاریخ اجرای شیت «${sheetName}» معتبر نیست.`);

  const headerIndex = matrix.findIndex((row) =>
    row.some((cell) => cellText(cell).includes("گروه")) &&
    row.some((cell) => cellText(cell).includes("مزد شغل")),
  );
  if (headerIndex < 0) throw new Error(`سرستون‌های گروه و مزد شغل در شیت «${sheetName}» پیدا نشد.`);

  const header = matrix[headerIndex] ?? [];
  const groupIndex = findColumn(header, (text) => text.includes("گروه"));
  const wageIndex = findColumn(header, (text) => text.includes("مزد شغل"));
  const seniorityRateIndex = findColumn(header, (text) =>
    text.includes("نرخ پایه") || text.includes("پایه سنوات"),
  );
  if (groupIndex < 0 || wageIndex < 0) {
    throw new Error(`ستون‌های اصلی جدول مزد در شیت «${sheetName}» کامل نیست.`);
  }

  // These three adjacent columns are part of the expert workbook layout even when
  // their header cells are blank: points, multiplier, and base wage.
  const pointsIndex = groupIndex + 1;
  const multiplierIndex = groupIndex + 2;
  const baseSalaryIndex = groupIndex + 3;
  const rows: EmployerWageRow[] = [];
  const seenGroups = new Set<number>();

  for (let index = headerIndex + 1; index < matrix.length; index += 1) {
    const row = matrix[index] ?? [];
    const groupText = decimalString(row[groupIndex]);
    const wage = decimalString(row[wageIndex]);
    if (!groupText && !wage) continue;
    const group = groupText ? Number(groupText) : NaN;
    if (!Number.isInteger(group) || group <= 0 || !wage) {
      warnings.push(`ردیف ${index + 1}: شماره گروه یا مزد شغل معتبر نیست؛ ردیف وارد پیش‌نمایش نشد.`);
      continue;
    }
    if (seenGroups.has(group)) {
      throw new Error(`گروه ${group} در شیت «${sheetName}» تکراری است.`);
    }
    seenGroups.add(group);
    const pointsText = decimalString(row[pointsIndex]);
    const points = pointsText === null ? null : Number(pointsText);
    if (points !== null && !Number.isInteger(points)) {
      warnings.push(`ردیف ${index + 1}: امتیاز سنوات عدد صحیح نیست.`);
    }
    rows.push({
      sourceRowNumber: index + 1,
      jobGroup: group,
      baseSeniorityRate: seniorityRateIndex >= 0 ? decimalString(row[seniorityRateIndex]) : decimalString(row[1]),
      jobWageRial: wage,
      seniorityPoints: points !== null && Number.isInteger(points) ? points : null,
      rowMultiplier: decimalString(row[multiplierIndex]),
      rowBaseSalaryRial: decimalString(row[baseSalaryIndex]),
    });
  }

  if (rows.length === 0) throw new Error(`هیچ ردیف معتبر مزد در شیت «${sheetName}» پیدا نشد.`);
  rows.sort((left, right) => left.jobGroup - right.jobGroup);
  const multiplier = extractMultiplier(matrix) ?? rows.find((row) => row.rowMultiplier)?.rowMultiplier ?? null;
  const baseSalaryRial = rows.find((row) => row.rowBaseSalaryRial)?.rowBaseSalaryRial ?? null;
  const versionLabel = effectiveFromJalali.slice(0, 4);
  if (sheetName !== versionLabel) {
    warnings.push(`نام شیت «${sheetName}» با سال تاریخ اجرا «${versionLabel}» یکسان نیست؛ تاریخ اجرا مبنای نسخه قرار می‌گیرد.`);
  }

  return {
    sheetName,
    title,
    employerNameInSheet,
    versionLabel,
    effectiveFromJalali,
    effectiveFrom,
    multiplier,
    baseSalaryRial,
    rows,
    warnings,
  };
}

export async function parseEmployerWorkbook(
  buffer: ArrayBuffer,
  originalFilename: string,
): Promise<ParsedEmployerWorkbook> {
  if (buffer.byteLength === 0 || buffer.byteLength > 10 * 1024 * 1024) {
    throw new Error("حجم فایل باید بیشتر از صفر و حداکثر ۱۰ مگابایت باشد.");
  }
  if (!/\.xlsx$/i.test(originalFilename)) {
    throw new Error("فقط فایل‌های Excel با پسوند .xlsx پشتیبانی می‌شوند.");
  }

  const XLSXRuntime = await import("xlsx");
  const workbook = XLSXRuntime.read(buffer, { type: "array", cellFormula: true, cellNF: true });
  if (!workbook.SheetNames.length || workbook.SheetNames.length > 20) {
    throw new Error("فایل باید دست‌کم یک و حداکثر ۲۰ شیت داشته باشد.");
  }
  const hiddenNames = new Set(
    (workbook.Workbook?.Sheets ?? [])
      .filter((sheet) => Boolean(sheet.Hidden))
      .map((sheet) => sheet.name),
  );
  const warnings: string[] = [];
  const sheets: ParsedEmployerSheet[] = [];

  // In the supplied employer workbooks, the legacy tab named "1401" is
  // misleading. The user explicitly selected "Sheet1" as the calculation source.
  // When both tabs are present, only Sheet1 is parsed and can be imported.
  const useOnlySheet1 = workbook.SheetNames.includes("1401") &&
    workbook.SheetNames.includes("Sheet1");
  const sheetNamesToParse = useOnlySheet1 ? ["Sheet1"] : workbook.SheetNames;
  if (useOnlySheet1) {
    warnings.push("شیت «1401» در این فایل مرجع محاسبه نیست؛ مطابق تعیین کارشناس، فقط شیت «Sheet1» پردازش و قابل ورود است.");
  }

  for (const sheetName of workbook.SheetNames) {
    if (hiddenNames.has(sheetName)) {
      warnings.push(`شیت پنهان «${sheetName}» برای جلوگیری از ورود ناخواسته نادیده گرفته شد.`);
      continue;
    }
    if (!sheetNamesToParse.includes(sheetName)) continue;
    const sheet = workbook.Sheets[sheetName];
    const parsed = parseSheet(XLSXRuntime, sheet, sheetName);
    const contentToHash = JSON.stringify({
      title: parsed.title,
      employerNameInSheet: parsed.employerNameInSheet,
      effectiveFromJalali: parsed.effectiveFromJalali,
      multiplier: parsed.multiplier,
      baseSalaryRial: parsed.baseSalaryRial,
      rows: parsed.rows.map((row) => ({
        jobGroup: row.jobGroup,
        baseSeniorityRate: row.baseSeniorityRate,
        jobWageRial: row.jobWageRial,
        seniorityPoints: row.seniorityPoints,
        rowMultiplier: row.rowMultiplier,
        rowBaseSalaryRial: row.rowBaseSalaryRial,
      })),
    });
    const sheetDigest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(contentToHash),
    );
    const contentSha256 = Array.from(new Uint8Array(sheetDigest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    sheets.push({ ...parsed, contentSha256 });
  }
  if (sheets.length === 0) throw new Error("هیچ شیت آشکار و قابل ورود در فایل وجود ندارد.");

  const seenVersions = new Set<string>();
  for (const sheet of sheets) {
    if (seenVersions.has(sheet.versionLabel)) {
      throw new Error(`در فایل بیش از یک شیت برای سال ${sheet.versionLabel} وجود دارد.`);
    }
    seenVersions.add(sheet.versionLabel);
  }
  const latest = [...sheets].sort((left, right) =>
    right.effectiveFromJalali.localeCompare(left.effectiveFromJalali),
  )[0];
  const companyNames = [...new Set(
    sheets.map((sheet) => sheet.employerNameInSheet).filter((name): name is string => Boolean(name)),
  )];
  if (companyNames.length > 1) {
    warnings.push("عنوان کارفرما بین شیت‌های این فایل یکسان نیست؛ نام کارفرما باید در مرحله پیش‌نمایش تأیید شود.");
  }

  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const checksumSha256 = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const filenameName = employerNameFromFilename(originalFilename);

  if (!latest.employerNameInSheet && filenameName.hadCopySuffix) {
    warnings.push("پسوند شماره‌دار فایل (مانند «(1)») به‌عنوان نام کارفرما در نظر گرفته نشد؛ برای جلوگیری از ثبت کارفرمای تکراری، نام پایه فایل پیشنهاد شده است.");
  }

  return {
    originalFilename,
    checksumSha256,
    suggestedEmployerName: latest.employerNameInSheet ?? filenameName.name,
    sheets,
    warnings,
  };
}
