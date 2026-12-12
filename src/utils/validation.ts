export function toEnglishDigits(value: string): string {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function toPersianDigits(value: string | number): string {
  return String(value ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

const tehranJalaliPartsFormatter = new Intl.DateTimeFormat('en-US-u-ca-persian', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

function isJalaliLeapYear(year: number): boolean {
  const epBase = year - (year >= 0 ? 474 : 473);
  const epYear = 474 + (((epBase % 2820) + 2820) % 2820);
  return (((epYear + 38) * 682) % 2816) < 682;
}

export function getCurrentJalaliParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  try {
    const parts = tehranJalaliPartsFormatter.formatToParts(date);
    const year = Number(toEnglishDigits(parts.find((p) => p.type === 'year')?.value ?? '1404'));
    const month = Number(toEnglishDigits(parts.find((p) => p.type === 'month')?.value ?? '1'));
    const day = Number(toEnglishDigits(parts.find((p) => p.type === 'day')?.value ?? '1'));
    if (year >= 1300 && year <= 1500 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  } catch {
    // Fallback below if Intl Persian calendar is unavailable
  }
  return { year: 1404, month: 1, day: 1 };
}

export function jalaliToGregorianIso(value: string): string | null {
  const normalized = toEnglishDigits(value || '').trim().replace(/[-.]/g, '/');
  const match = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxDay = month <= 6 ? 31 : month <= 11 ? 30 : (isJalaliLeapYear(year) ? 30 : 29);
  if (
    year < 1200 ||
    year > 1600 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > maxDay
  ) {
    return null;
  }

  const jy = year + 1595;
  let days =
    -355668 +
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) +
    day;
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
  return gm > 12
    ? null
    : `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}
