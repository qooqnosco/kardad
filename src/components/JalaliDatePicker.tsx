import { useState, useEffect, useRef, type FC } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  getCurrentJalaliParts,
  toEnglishDigits,
  toPersianDigits,
} from '../utils/validation';

const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

const WEEKDAY_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

function jalaliToJdn(jy: number, jm: number, jd: number): number {
  const epBase = jy - (jy >= 0 ? 474 : 473);
  const epYear = 474 + (((epBase % 2820) + 2820) % 2820);
  return (
    jd +
    (jm <= 7 ? (jm - 1) * 31 : (jm - 1) * 30 + 6) +
    Math.floor((epYear * 682 - 110) / 2816) +
    (epYear - 1) * 365 +
    Math.floor(epBase / 2820) * 1029983 +
    1948320
  );
}

function isJalaliLeapYear(jy: number): boolean {
  return jalaliToJdn(jy + 1, 1, 1) - jalaliToJdn(jy, 1, 1) === 366;
}

function daysInJalaliMonth(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

/** Returns 0 = Saturday (شنبه) ... 6 = Friday (جمعه) */
function getJalaliMonthFirstWeekday(jy: number, jm: number): number {
  const jdn = jalaliToJdn(jy, jm, 1);
  return (((jdn + 2) % 7) + 7) % 7;
}

function parseJalaliParts(
  value: string
): { year: number; month: number; day: number } | null {
  const normalized = toEnglishDigits(value || '').trim().replace(/-/g, '/');
  const match = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1300 || year > 1450 || month < 1 || month > 12) return null;
  const maxDay = daysInJalaliMonth(year, month);
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

function formatJalaliDate(year: number, month: number, day: number): string {
  return `${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
}

interface JalaliDatePickerProps {
  value: string;
  onChange: (nextValue: string) => void;
  minYear?: number;
  maxYear?: number;
  placeholder?: string;
  hasError?: boolean;
  showTodayButton?: boolean;
  allowClear?: boolean;
  emptyHint?: string;
}

export const JalaliDatePicker: FC<JalaliDatePickerProps> = ({
  value,
  onChange,
  minYear = 1330,
  maxYear,
  placeholder,
  hasError = false,
  showTodayButton = false,
  allowClear = false,
  emptyHint = 'تاریخ مورد نظر را انتخاب کنید',
}) => {
  const today = getCurrentJalaliParts();
  const effectiveMaxYear = maxYear ?? today.year - 15;
  const parsed = parseJalaliParts(value);
  const defaultYear =
    today.year >= minYear && today.year <= effectiveMaxYear
      ? today.year
      : Math.min(effectiveMaxYear, Math.max(minYear, 1378));
  const defaultMonth =
    today.year >= minYear && today.year <= effectiveMaxYear ? today.month : 4;
  const defaultDay =
    today.year >= minYear && today.year <= effectiveMaxYear ? today.day : 15;

  const [isOpen, setIsOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(parsed?.year ?? defaultYear);
  const [viewMonth, setViewMonth] = useState<number>(parsed?.month ?? defaultMonth);
  const [selectedDay, setSelectedDay] = useState<number>(parsed?.day ?? defaultDay);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const p = parseJalaliParts(value);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month);
      setSelectedDay(p.day);
    }
  }, [value]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const years: number[] = [];
  const startY = Math.max(effectiveMaxYear, viewYear);
  const endY = Math.min(minYear, viewYear);
  for (let y = startY; y >= endY; y--) {
    years.push(y);
  }

  const totalDays = daysInJalaliMonth(viewYear, viewMonth);
  const firstWeekday = getJalaliMonthFirstWeekday(viewYear, viewMonth);
  const safeCurrentDay = Math.min(selectedDay, totalDays);

  const commitDateChange = (nextYear: number, nextMonth: number, nextDay: number) => {
    const maxD = daysInJalaliMonth(nextYear, nextMonth);
    const clampedDay = Math.max(1, Math.min(nextDay, maxD));
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    setSelectedDay(clampedDay);
    onChange(formatJalaliDate(nextYear, nextMonth, clampedDay));
  };

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      if (viewYear > minYear) {
        setViewYear(viewYear - 1);
        setViewMonth(12);
        if (parsed) commitDateChange(viewYear - 1, 12, safeCurrentDay);
      }
    } else {
      setViewMonth(viewMonth - 1);
      if (parsed) commitDateChange(viewYear, viewMonth - 1, safeCurrentDay);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      if (viewYear < effectiveMaxYear) {
        setViewYear(viewYear + 1);
        setViewMonth(1);
        if (parsed) commitDateChange(viewYear + 1, 1, safeCurrentDay);
      }
    } else {
      setViewMonth(viewMonth + 1);
      if (parsed) commitDateChange(viewYear, viewMonth + 1, safeCurrentDay);
    }
  };

  const handleSelectDay = (day: number) => {
    commitDateChange(viewYear, viewMonth, day);
    setIsOpen(false);
  };

  const handleSelectToday = () => {
    const t = getCurrentJalaliParts();
    commitDateChange(t.year, t.month, t.day);
    setIsOpen(false);
  };

  const handleClear = () => {
    onChange('');
    setIsOpen(false);
  };

  const isEmptyClearable = allowClear && !parsed;

  return (
    <div ref={containerRef} className="relative">
      {isEmptyClearable ? (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className={`w-full flex items-center justify-between gap-2 rounded-lg border ${
            hasError
              ? 'border-rose-500 bg-rose-50/20 dark:bg-rose-950/10'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800'
          } px-3 py-2 text-sm text-slate-500 dark:text-slate-400 hover:border-blue-500 transition-colors cursor-pointer`}
        >
          <span className="truncate">{placeholder || 'انتخاب تاریخ از تقویم شمسی...'}</span>
          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      ) : (
        /* Direct Inline Day / Month / Year Selectors + Calendar Popover Trigger */
        <div
          className={`flex items-center gap-1 rounded-lg border ${
            hasError
              ? 'border-rose-500 bg-rose-50/20 dark:bg-rose-950/10'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800'
          } p-1`}
        >
          {/* Day Dropdown */}
          <select
            aria-label="روز"
            value={safeCurrentDay}
            onChange={(e) => commitDateChange(viewYear, viewMonth, Number(e.target.value))}
            className="w-14 rounded-md border-0 bg-transparent px-1 py-1.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none cursor-pointer"
          >
            {Array.from({ length: totalDays }, (_, idx) => idx + 1).map((d) => (
              <option key={d} value={d} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                {toPersianDigits(d)}
              </option>
            ))}
          </select>

          <span className="text-slate-300 dark:text-slate-600 font-bold">/</span>

          {/* Month Dropdown */}
          <select
            aria-label="ماه"
            value={viewMonth}
            onChange={(e) => commitDateChange(viewYear, Number(e.target.value), safeCurrentDay)}
            className="flex-1 min-w-[84px] rounded-md border-0 bg-transparent px-1 py-1.5 text-sm font-bold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
          >
            {JALALI_MONTHS.map((mName, idx) => (
              <option key={mName} value={idx + 1} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                {toPersianDigits(idx + 1)} - {mName}
              </option>
            ))}
          </select>

          <span className="text-slate-300 dark:text-slate-600 font-bold">/</span>

          {/* Year Dropdown */}
          <select
            aria-label="سال"
            value={viewYear}
            onChange={(e) => commitDateChange(Number(e.target.value), viewMonth, safeCurrentDay)}
            className="w-20 rounded-md border-0 bg-transparent px-1 py-1.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none cursor-pointer"
          >
            {years.map((y) => (
              <option key={y} value={y} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                {toPersianDigits(y)}
              </option>
            ))}
          </select>

          {allowClear && parsed && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="پاک کردن تاریخ"
              title="پاک کردن فیلتر تاریخ"
              className="px-1.5 py-1 rounded-md text-xs font-bold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
            >
              ×
            </button>
          )}

          {/* Calendar Popover Button */}
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-label="باز کردن تقویم شمسی"
            title="انتخاب از روی تقویم شمسی"
            className="p-2 rounded-md text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-blue-400 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
          >
            <Calendar className="w-4 h-4" />
          </button>
        </div>
      )}

      {isOpen && (
        <div
          dir="rtl"
          className="absolute right-0 z-40 mt-1.5 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3.5 space-y-3"
        >
          {/* Month & Year Navigation */}
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="ماه قبل"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 flex-1">
              <select
                value={viewMonth}
                onChange={(e) => {
                  const nextM = Number(e.target.value);
                  setViewMonth(nextM);
                  if (parsed) commitDateChange(viewYear, nextM, safeCurrentDay);
                }}
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
              >
                {JALALI_MONTHS.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>

              <select
                value={viewYear}
                onChange={(e) => {
                  const nextY = Number(e.target.value);
                  setViewYear(nextY);
                  if (parsed) commitDateChange(nextY, viewMonth, safeCurrentDay);
                }}
                className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs font-bold text-slate-900 dark:text-white tabular-nums cursor-pointer"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {toPersianDigits(y)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="ماه بعد"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {WEEKDAY_SHORT.map((dayName, idx) => (
              <div key={dayName} className={`py-1 ${idx === 6 ? 'text-rose-500' : ''}`}>
                {dayName}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
            {Array.from({ length: firstWeekday }).map((_, idx) => (
              <div key={`empty-${idx}`} className="h-8" />
            ))}
            {Array.from({ length: totalDays }, (_, idx) => idx + 1).map((day) => {
              const isSelected =
                parsed?.year === viewYear &&
                parsed?.month === viewMonth &&
                parsed?.day === day;
              const isToday =
                today.year === viewYear &&
                today.month === viewMonth &&
                today.day === day;
              const weekday = (firstWeekday + day - 1) % 7;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`h-8 rounded-lg font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-600 text-white font-extrabold shadow-xs'
                      : isToday
                      ? 'ring-1 ring-blue-500 text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/40 font-extrabold'
                      : weekday === 6
                      ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                      : 'text-slate-800 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>

          {/* Footer Hint & Quick Actions */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="truncate">
              {parsed
                ? `${toPersianDigits(parsed.day)} ${JALALI_MONTHS[parsed.month - 1]} ${toPersianDigits(parsed.year)}`
                : emptyHint}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {showTodayButton && (
                <button
                  type="button"
                  onClick={handleSelectToday}
                  className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  امروز
                </button>
              )}
              {allowClear && parsed && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  حذف
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
