import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  ArrowUpLeft,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Grid3X3,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  Trash2,
  Upload,
} from "lucide-react";
import { ExportReportButton, type ExportColumn } from "./ExportReportModal";
import {
  JOB_GROUPS,
  OFFICIAL_CIRCULAR_YEARS,
  POINT_UNIT_VECTOR,
  calculateWageAndSeniority,
  formatFaInt,
  formatMoney,
  formatPercentFa,
  getBaseSeniority,
  getCurrencyLabel,
  getJobWage,
  mergeCirculars,
  runVerificationBenchmarks,
  type CircularYear,
  type CurrencyUnit,
  type CustomEmployerWageTable,
} from "./data/wageClassificationEngine";
import { toEnglishDigits } from "./utils/validation";

type SubTab = "groups20" | "matrix" | "circulars";
type TableSourceMode = "OFFICIAL" | "EMPLOYER" | "MANUAL_COEFFICIENT";

interface EmployerListItem {
  id: string;
  legal_name: string;
  latest_version_label?: string | null;
}

interface EmployerVersionOption {
  id: string;
  version_label: string;
  effective_from: string;
  row_count?: number;
}

interface EmployerWageRowDto {
  job_group: number;
  job_wage_rial_hundredths: number;
  base_seniority_rate_hundredths: number | null;
}

export interface WageSourcesPanelProps {
  canManage: boolean;
  customCirculars: readonly CircularYear[];
  onCircularsChanged: (nextCustomCirculars: CircularYear[]) => void;
  onSendGroupToCalculator?: (payload: {
    group: number;
    calcYear: number;
    hireYear: number;
    is1399H1: boolean;
    roundEachYear: boolean;
  }) => void;
}

interface GroupTableRow {
  group: number;
  points: number;
  baseSeniority: number;
  jobWage: number;
  officialJobWage: number;
  cumulativeSeniority: number;
  dailyBaseWage: number;
  monthly30: number;
  monthly31: number;
  monthly29: number;
}

function parseNumericInput(raw: string): number {
  const cleaned = toEnglishDigits(raw).replace(/[,\s٬،]/g, "").trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function WageSourcesPanel({
  canManage,
  customCirculars,
  onCircularsChanged,
  onSendGroupToCalculator,
}: WageSourcesPanelProps) {
  const [activeTab, setActiveTab] = useState<SubTab>("groups20");
  const [currencyUnit, setCurrencyUnit] = useState<CurrencyUnit>("RIAL");
  const [roundEachYear, setRoundEachYear] = useState(false);

  const mergedCirculars = useMemo(() => mergeCirculars(customCirculars), [customCirculars]);
  const latestYear = mergedCirculars[mergedCirculars.length - 1]?.year ?? 1404;
  const minCircularYear = mergedCirculars[0]?.year ?? 1375;

  // Tab 1: 20-Group Table state
  const [calcYear, setCalcYear] = useState<number>(Math.max(1404, latestYear));
  const [hireYear, setHireYear] = useState<number>(1403);
  const [is1399H1, setIs1399H1] = useState(false);
  const [sourceMode, setSourceMode] = useState<TableSourceMode>("OFFICIAL");
  const [manualGroup1Wage, setManualGroup1Wage] = useState<string>("3463657");
  const [manualRialPerUnit, setManualRialPerUnit] = useState<string>("2106.68");

  // Live Employers integration (Article 10)
  const [employers, setEmployers] = useState<EmployerListItem[]>([]);
  const [selectedEmployerId, setSelectedEmployerId] = useState<string>("");
  const [employerVersions, setEmployerVersions] = useState<EmployerVersionOption[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>("");
  const [employerGroupWages, setEmployerGroupWages] = useState<Record<number, number> | null>(null);
  const [isLoadingEmployerTable, setIsLoadingEmployerTable] = useState(false);

  // Tab 2: Triangular Matrix state
  const [matrixGroup, setMatrixGroup] = useState<number>(1);
  const [matrixStartYear, setMatrixStartYear] = useState<number>(1390);
  const [matrix1399H1, setMatrix1399H1] = useState(false);
  const [hoveredCell, setHoveredCell] = useState<{ rowYear: number; colHireYear: number } | null>(null);
  const [pinnedCell, setPinnedCell] = useState<{ rowYear: number; colHireYear: number } | null>(null);

  // Tab 3: Circulars Manager state
  const [isCircularFormOpen, setIsCircularFormOpen] = useState(false);
  const [editingYear, setEditingYear] = useState<number | null>(null);
  const [formYear, setFormYear] = useState<string>(String(latestYear + 1));
  const [formPctPercent, setFormPctPercent] = useState<string>("30");
  const [formFixed, setFormFixed] = useState<string>("350000");
  const [formMinWage, setFormMinWage] = useState<string>("");
  const [formBaseSenG1, setFormBaseSenG1] = useState<string>("120000");
  const [formStep1_11, setFormStep1_11] = useState<string>("200");
  const [formStep12_20, setFormStep12_20] = useState<string>("400");
  const [formNotes, setFormNotes] = useState<string>("");
  const [isSavingCircular, setIsSavingCircular] = useState(false);
  const [deletingYear, setDeletingYear] = useState<number | null>(null);
  const [circularFeedback, setCircularFeedback] = useState("");
  const [circularError, setCircularError] = useState("");
  const [benchmarksOpen, setBenchmarksOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Keep calcYear within valid circular range if a year was deleted
  useEffect(() => {
    if (calcYear > latestYear) setCalcYear(latestYear);
  }, [calcYear, latestYear]);

  useEffect(() => {
    if (hireYear > calcYear) setHireYear(calcYear);
  }, [hireYear, calcYear]);

  // Load employers when user activates Article 10 Employer mode
  useEffect(() => {
    if (sourceMode !== "EMPLOYER" || employers.length > 0) return;
    let active = true;
    void fetch("/api/employers", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { employers?: EmployerListItem[] };
        if (active && Array.isArray(data.employers)) {
          setEmployers(data.employers);
          if (data.employers.length > 0 && !selectedEmployerId) {
            setSelectedEmployerId(data.employers[0].id);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sourceMode, employers.length, selectedEmployerId]);

  // Load versions when employer changes
  useEffect(() => {
    if (sourceMode !== "EMPLOYER" || !selectedEmployerId) {
      setEmployerVersions([]);
      setSelectedVersionId("");
      setEmployerGroupWages(null);
      return;
    }
    let active = true;
    setIsLoadingEmployerTable(true);
    void fetch(`/api/employers/${encodeURIComponent(selectedEmployerId)}`, { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { versions?: EmployerVersionOption[] };
        if (active && Array.isArray(data.versions)) {
          setEmployerVersions(data.versions);
          const matchingYear = data.versions.find((v) => v.version_label === String(calcYear));
          setSelectedVersionId(matchingYear?.id ?? data.versions[0]?.id ?? "");
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingEmployerTable(false);
      });
    return () => {
      active = false;
    };
  }, [sourceMode, selectedEmployerId, calcYear]);

  // Load rows of selected employer wage table version
  useEffect(() => {
    if (sourceMode !== "EMPLOYER" || !selectedEmployerId || !selectedVersionId) {
      setEmployerGroupWages(null);
      return;
    }
    let active = true;
    setIsLoadingEmployerTable(true);
    void fetch(
      `/api/employers/${encodeURIComponent(selectedEmployerId)}/versions/${encodeURIComponent(selectedVersionId)}`,
      { credentials: "same-origin" },
    )
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          version?: { amount_scale?: number | null };
          rows?: EmployerWageRowDto[];
        };
        if (active && Array.isArray(data.rows)) {
          const scale = data.version?.amount_scale || 100;
          const map: Record<number, number> = {};
          for (const row of data.rows) {
            if (row.job_group >= 1 && row.job_group <= 20 && row.job_wage_rial_hundredths > 0) {
              map[row.job_group] = row.job_wage_rial_hundredths / scale;
            }
          }
          setEmployerGroupWages(Object.keys(map).length > 0 ? map : null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingEmployerTable(false);
      });
    return () => {
      active = false;
    };
  }, [sourceMode, selectedEmployerId, selectedVersionId]);

  const activeCustomTable = useMemo<CustomEmployerWageTable | null>(() => {
    if (sourceMode === "MANUAL_COEFFICIENT") {
      return {
        sourceName: "ضریب ریالی اختصاصی کارگاه (ماده ۱۰)",
        mode: "MANUAL_COEFFICIENT",
        group1Wage: Math.max(0, parseNumericInput(manualGroup1Wage)),
        rialPerUnit: Math.max(0, parseNumericInput(manualRialPerUnit)),
      };
    }
    if (sourceMode === "EMPLOYER" && employerGroupWages) {
      const empName = employers.find((e) => e.id === selectedEmployerId)?.legal_name ?? "کارفرمای منتخب";
      const verLabel = employerVersions.find((v) => v.id === selectedVersionId)?.version_label ?? "";
      return {
        sourceName: `جدول مزد ${empName}${verLabel ? ` (نسخه ${verLabel})` : ""}`,
        mode: "EMPLOYER_TABLE",
        groupWages: employerGroupWages,
      };
    }
    return null;
  }, [
    sourceMode,
    manualGroup1Wage,
    manualRialPerUnit,
    employerGroupWages,
    employers,
    selectedEmployerId,
    employerVersions,
    selectedVersionId,
  ]);

  // Tab 1 computed 20-group table
  const groupRows = useMemo<GroupTableRow[]>(() => {
    return JOB_GROUPS.map((group) => {
      const calc = calculateWageAndSeniority({
        group,
        calcYear,
        hireYear,
        circulars: mergedCirculars,
        is1399H1: calcYear === 1399 && is1399H1,
        roundEachYear,
        customTable: activeCustomTable,
      });
      return {
        group,
        points: POINT_UNIT_VECTOR[group - 1],
        baseSeniority: calc.currentYearBaseSeniority,
        jobWage: calc.jobWage,
        officialJobWage: calc.officialJobWage,
        cumulativeSeniority: calc.cumulativeSeniority,
        dailyBaseWage: calc.dailyBaseWage,
        monthly30: calc.monthlyBaseWage30,
        monthly31: calc.monthlyBaseWage31,
        monthly29: calc.monthlyBaseWage29,
      };
    });
  }, [calcYear, hireYear, mergedCirculars, is1399H1, roundEachYear, activeCustomTable]);

  // Tab 2 Triangular Matrix years & computed values
  const matrixYears = useMemo(() => {
    const start = Math.max(minCircularYear, Math.min(matrixStartYear, latestYear));
    return mergedCirculars.filter((c) => c.year >= start && c.year <= latestYear).map((c) => c.year);
  }, [mergedCirculars, matrixStartYear, latestYear, minCircularYear]);

  const matrixValues = useMemo(() => {
    const map = new Map<string, number>();
    for (const rowYear of matrixYears) {
      for (const colHireYear of matrixYears) {
        if (colHireYear > rowYear) continue;
        const calc = calculateWageAndSeniority({
          group: matrixGroup,
          calcYear: rowYear,
          hireYear: colHireYear,
          circulars: mergedCirculars,
          is1399H1: rowYear === 1399 && matrix1399H1,
          roundEachYear,
        });
        map.set(`${rowYear}-${colHireYear}`, calc.cumulativeSeniority);
      }
    }
    return map;
  }, [matrixYears, matrixGroup, mergedCirculars, matrix1399H1, roundEachYear]);

  const activeMatrixCell = pinnedCell ?? hoveredCell;
  const activeMatrixDetail = useMemo(() => {
    if (!activeMatrixCell) return null;
    if (activeMatrixCell.colHireYear > activeMatrixCell.rowYear) return null;
    return calculateWageAndSeniority({
      group: matrixGroup,
      calcYear: activeMatrixCell.rowYear,
      hireYear: activeMatrixCell.colHireYear,
      circulars: mergedCirculars,
      is1399H1: activeMatrixCell.rowYear === 1399 && matrix1399H1,
      roundEachYear,
    });
  }, [activeMatrixCell, matrixGroup, mergedCirculars, matrix1399H1, roundEachYear]);

  // Automated 4-benchmark check
  const benchmarks = useMemo(() => runVerificationBenchmarks(mergedCirculars), [mergedCirculars]);
  const allBenchmarksPass = benchmarks.every((b) => b.passed);

  // Export columns for Tab 1 (20 groups)
  const groupExportColumns = useMemo<ExportColumn<GroupTableRow>[]>(() => {
    const unitLabel = getCurrencyLabel(currencyUnit);
    return [
      { key: "group", label: "گروه", width: 8, value: (r) => r.group },
      { key: "points", label: "امتیاز", width: 10, value: (r) => r.points },
      { key: "baseSen", label: `پایه سنوات (${unitLabel})`, width: 18, value: (r) => formatMoney(r.baseSeniority, currencyUnit) },
      { key: "jobWage", label: `مزد شغل روزانه (${unitLabel})`, width: 22, value: (r) => formatMoney(r.jobWage, currencyUnit) },
      { key: "cumSen", label: `سنوات تجمیعی (${unitLabel})`, width: 22, value: (r) => formatMoney(r.cumulativeSeniority, currencyUnit) },
      { key: "baseWage", label: `مزد مبنا روزانه (${unitLabel})`, width: 22, value: (r) => formatMoney(r.dailyBaseWage, currencyUnit) },
      { key: "monthly30", label: `مزد مبنا ۳۰ روزه (${unitLabel})`, width: 24, value: (r) => formatMoney(r.monthly30, currencyUnit) },
    ];
  }, [currencyUnit]);

  // Export columns for Tab 2 (Triangular Matrix)
  const matrixExportRows = useMemo(() => {
    return matrixYears.map((rowYear) => {
      const cells: Record<number, number | null> = {};
      for (const colHireYear of matrixYears) {
        cells[colHireYear] = colHireYear <= rowYear ? (matrixValues.get(`${rowYear}-${colHireYear}`) ?? 0) : null;
      }
      return { rowYear, cells };
    });
  }, [matrixYears, matrixValues]);

  const matrixExportColumns = useMemo<ExportColumn<{ rowYear: number; cells: Record<number, number | null> }>[]>(() => {
    return [
      { key: "rowYear", label: "سال محاسبه", width: 12, value: (r) => formatFaInt(r.rowYear) },
      ...matrixYears.map((hireY) => ({
        key: `h_${hireY}`,
        label: `استخدام ${formatFaInt(hireY)}`,
        width: 15,
        value: (r: { rowYear: number; cells: Record<number, number | null> }) => {
          const v = r.cells[hireY];
          if (v === null || v === undefined) return "—";
          return formatMoney(v, currencyUnit);
        },
      })),
    ];
  }, [matrixYears, currencyUnit]);

  // Export columns for Tab 3 (Circulars)
  const circularsExportColumns = useMemo<ExportColumn<CircularYear>[]>(() => {
    const unitLabel = getCurrencyLabel(currencyUnit);
    return [
      { key: "year", label: "سال", width: 10, value: (r) => r.year },
      { key: "pct", label: "درصد افزایش", width: 14, value: (r) => formatPercentFa(r.pct) },
      { key: "fixed", label: `مبلغ ثابت روزانه (${unitLabel})`, width: 20, value: (r) => formatMoney(r.fixed, currencyUnit) },
      { key: "minWage", label: `حداقل مزد روزانه (${unitLabel})`, width: 20, value: (r) => formatMoney(r.minWage, currencyUnit) },
      { key: "baseSenG1", label: `پایه سنوات گ۱ (${unitLabel})`, width: 18, value: (r) => formatMoney(r.baseSenG1, currencyUnit) },
      { key: "step1_11", label: "گام گ۱ تا ۱۱", width: 14, value: (r) => formatMoney(r.step1_11, currencyUnit) },
      { key: "step12_20", label: "گام گ۱۲ تا ۲۰", width: 14, value: (r) => formatMoney(r.step12_20, currencyUnit) },
    ];
  }, [currencyUnit]);

  // Circular form handlers
  function openNewCircularForm() {
    const nextYear = latestYear + 1;
    const prev = mergedCirculars[mergedCirculars.length - 1];
    const suggestedPct = 0.25;
    const suggestedFixed = prev ? Math.round(prev.minWage * 0.1) : 350000;
    const suggestedMin = prev ? Math.round(prev.minWage * (1 + suggestedPct) + suggestedFixed) : 4500000;
    setEditingYear(null);
    setFormYear(String(nextYear));
    setFormPctPercent(String(suggestedPct * 100));
    setFormFixed(String(suggestedFixed));
    setFormMinWage(String(suggestedMin));
    setFormBaseSenG1(String(prev ? Math.round(prev.baseSenG1 * 1.25) : 110000));
    setFormStep1_11(String(prev?.step1_11 ?? 200));
    setFormStep12_20(String(prev?.step12_20 ?? 400));
    setFormNotes("");
    setCircularError("");
    setCircularFeedback("");
    setIsCircularFormOpen(true);
  }

  function startEditCircular(row: CircularYear) {
    setEditingYear(row.year);
    setFormYear(String(row.year));
    setFormPctPercent(String(Number((row.pct * 100).toFixed(2))));
    setFormFixed(String(row.fixed));
    setFormMinWage(String(row.minWage));
    setFormBaseSenG1(String(row.baseSenG1));
    setFormStep1_11(String(row.step1_11));
    setFormStep12_20(String(row.step12_20));
    setFormNotes(row.notes ?? "");
    setCircularError("");
    setCircularFeedback("");
    setIsCircularFormOpen(true);
  }

  async function handleSaveCircular(event: FormEvent) {
    event.preventDefault();
    if (!canManage || isSavingCircular) return;
    setCircularError("");
    setCircularFeedback("");

    const year = Math.round(parseNumericInput(formYear));
    const pctPercent = parseNumericInput(formPctPercent);
    const fixed = parseNumericInput(formFixed);
    const minWage = parseNumericInput(formMinWage);
    const baseSenG1 = parseNumericInput(formBaseSenG1);
    const step1_11 = parseNumericInput(formStep1_11);
    const step12_20 = parseNumericInput(formStep12_20);

    if (year < 1350 || year > 1500) {
      setCircularError("سال شمسی باید بین ۱۳۵۰ تا ۱۵۰۰ باشد.");
      return;
    }
    if (pctPercent < 0 || pctPercent > 500) {
      setCircularError("درصد افزایش باید عددی معتبر بین ۰ تا ۵۰۰ باشد.");
      return;
    }
    if (minWage <= 0) {
      setCircularError("حداقل مزد روزانه باید بزرگ‌تر از صفر باشد.");
      return;
    }

    setIsSavingCircular(true);
    try {
      const response = await fetch(`/api/wage-circulars/${year}`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pct: Number((pctPercent / 100).toFixed(6)),
          fixed,
          minWage,
          baseSenG1,
          step1_11,
          step12_20,
          notes: formNotes.trim() || null,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { circular?: CircularYear; error?: string };
      if (!response.ok || !data.circular) {
        setCircularError(
          response.status === 403
            ? "حساب شما مجوز ثبت یا ویرایش بخشنامه سالانه را ندارد."
            : "ذخیره بخشنامه در سرور ناموفق بود. مقادیر ورودی را بررسی کنید.",
        );
        return;
      }

      const saved = data.circular;
      const nextCustom = [...customCirculars.filter((c) => c.year !== saved.year), saved].sort(
        (a, b) => a.year - b.year,
      );
      onCircularsChanged(nextCustom);
      setIsCircularFormOpen(false);
      setEditingYear(null);
      setCircularFeedback(
        `بخشنامه سال ${formatFaInt(saved.year)} در سرور ذخیره شد و تمام جداول و محاسبه‌گرها بلافاصله به‌روز شدند.`,
      );
    } catch {
      setCircularError("خطا در ارتباط با سرور هنگام ذخیره بخشنامه.");
    } finally {
      setIsSavingCircular(false);
    }
  }

  async function handleDeleteCircular(year: number) {
    if (!canManage || deletingYear !== null) return;
    setDeletingYear(year);
    setCircularError("");
    setCircularFeedback("");
    try {
      const response = await fetch(`/api/wage-circulars/${year}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!response.ok) {
        setCircularError("حذف یا بازگردانی بخشنامه ناموفق بود.");
        return;
      }
      const nextCustom = customCirculars.filter((c) => c.year !== year);
      onCircularsChanged(nextCustom);
      setCircularFeedback(
        OFFICIAL_CIRCULAR_YEARS.has(year)
          ? `بخشنامه سال ${formatFaInt(year)} به مقادیر رسمی اولیه بازگردانده شد.`
          : `بخشنامه سفارشی سال ${formatFaInt(year)} حذف شد.`,
      );
    } catch {
      setCircularError("خطا در ارتباط با سرور هنگام حذف بخشنامه.");
    } finally {
      setDeletingYear(null);
    }
  }

  function handleExportCircularsJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      source: "کارداد — بخشنامه‌های سالانه مزد شورای عالی کار",
      customCirculars,
      allCirculars: mergedCirculars,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kardad-wage-circulars-${latestYear}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportCircularsJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canManage) return;
    setCircularError("");
    setCircularFeedback("");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { customCirculars?: CircularYear[] } | CircularYear[];
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.customCirculars)
          ? parsed.customCirculars
          : [];
      if (items.length === 0) {
        setCircularError("فایل انتخاب‌شده شامل سال بخشنامه سفارشی معتبری نیست.");
        return;
      }
      let importedCount = 0;
      const updatedList = [...customCirculars];
      for (const item of items) {
        if (!item || typeof item.year !== "number" || item.year < 1350 || item.year > 1500) continue;
        const res = await fetch(`/api/wage-circulars/${item.year}`, {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pct: Number(item.pct) || 0,
            fixed: Number(item.fixed) || 0,
            minWage: Number(item.minWage) || 0,
            baseSenG1: Number(item.baseSenG1) || 0,
            step1_11: Number(item.step1_11) || 0,
            step12_20: Number(item.step12_20) || 0,
            notes: typeof item.notes === "string" ? item.notes : null,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { circular: CircularYear };
          const idx = updatedList.findIndex((c) => c.year === data.circular.year);
          if (idx >= 0) updatedList[idx] = data.circular;
          else updatedList.push(data.circular);
          importedCount += 1;
        }
      }
      updatedList.sort((a, b) => a.year - b.year);
      onCircularsChanged(updatedList);
      setCircularFeedback(`${formatFaInt(importedCount)} سال بخشنامه با موفقیت بازیابی و در سرور ذخیره شد.`);
    } catch {
      setCircularError("خواندن فایل پشتیبان ناموفق بود؛ از معتبر بودن قالب JSON اطمینان حاصل کنید.");
    }
  }

  // Projected preview when adding a new year in Circulars Manager
  const newYearPreview = useMemo(() => {
    const year = Math.round(parseNumericInput(formYear));
    const pct = parseNumericInput(formPctPercent) / 100;
    const fixed = parseNumericInput(formFixed);
    const baseSenG1 = parseNumericInput(formBaseSenG1);
    const step1_11 = parseNumericInput(formStep1_11);
    const step12_20 = parseNumericInput(formStep12_20);
    if (year < 1350 || year > 1500) return null;
    const previewList = mergeCirculars([
      ...customCirculars.filter((c) => c.year !== year),
      {
        year,
        pct,
        fixed,
        minWage: parseNumericInput(formMinWage),
        baseSenG1,
        step1_11,
        step12_20,
      },
    ]);
    const g1Wage = getJobWage(1, year, previewList);
    const g20Wage = getJobWage(20, year, previewList);
    const g20Sen = getBaseSeniority(20, {
      year,
      pct,
      fixed,
      minWage: 0,
      baseSenG1,
      step1_11,
      step12_20,
    });
    return { g1Wage, g20Wage, g20Sen };
  }, [formYear, formPctPercent, formFixed, formMinWage, formBaseSenG1, formStep1_11, formStep12_20, customCirculars]);

  const selectableCalcYears = useMemo(
    () => mergedCirculars.filter((c) => c.year >= 1390).map((c) => c.year).reverse(),
    [mergedCirculars],
  );
  const selectableHireYears = useMemo(
    () => mergedCirculars.filter((c) => c.year <= calcYear).map((c) => c.year).reverse(),
    [mergedCirculars, calcYear],
  );

  const unitLabel = getCurrencyLabel(currencyUnit);

  return (
    <section className="content-card space-y-6" aria-label="منابع و جداول مزد">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            منابع رسمی مزد، جدول ۲۰ گروه و ماتریس سنوات
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            جداول اصلاح‌شده بخشنامه‌های شورای عالی کار ({formatFaInt(minCircularYear)} تا {formatFaInt(latestYear)})، بردار امتیازی ۱۲۰ واحدی و ماتریس تجمیعی پایه سنوات برای گروه‌های ۱ تا ۲۰
          </p>
        </div>

        {/* Global Display Controls */}
        <div className="flex flex-wrap shrink-0 items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setCurrencyUnit("RIAL")}
              className={`rounded-md px-3 py-1.5 transition-colors cursor-pointer ${
                currencyUnit === "RIAL" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              ریال
            </button>
            <button
              type="button"
              onClick={() => setCurrencyUnit("TOMAN")}
              className={`rounded-md px-3 py-1.5 transition-colors cursor-pointer ${
                currencyUnit === "TOMAN" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              تومان
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRoundEachYear((prev) => !prev)}
            title="تغییر بین محاسبه دقیق اعشاری مانند اکسل و گرد کردن سالانه به ریال"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              roundEachYear
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{roundEachYear ? "حالت: رند سالانه" : "حالت: دقیق اعشاری"}</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="زیربخش‌های منابع مزد">
          {(
            [
              { id: "groups20", label: "جدول جامع ۲۰ گروه", icon: Table2 },
              { id: "matrix", label: "ماتریس مثلثی پایه سنوات", icon: Grid3X3 },
              { id: "circulars", label: `بخشنامه‌های سالانه (${formatFaInt(mergedCirculars.length)} سال)`, icon: FileSpreadsheet },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Contextual Export Button */}
        <div>
          {activeTab === "groups20" && (
            <ExportReportButton
              title={`جدول جامع مزد ۲۰ گروه — سال ${formatFaInt(calcYear)}`}
              columns={groupExportColumns}
              rows={groupRows}
              filenameBase={`kardad-20-groups-${calcYear}`}
              headerSubtitle={
                activeCustomTable
                  ? activeCustomTable.sourceName
                  : "جدول رسمی طرح طبقه‌بندی مشاغل (بر مبنای بخشنامه‌های شورای عالی کار)"
              }
              headerMetrics={[
                { label: "سال محاسبه", value: formatFaInt(calcYear) },
                { label: "سال استخدام", value: formatFaInt(hireYear) },
                { label: "واحد مبالغ", value: unitLabel },
                { label: "روش محاسبه", value: roundEachYear ? "رند سالانه به ریال" : "دقیق اعشاری" },
              ]}
              headerFirstPageOnly
              buttonLabel="خروجی و چاپ جدول"
            />
          )}
          {activeTab === "matrix" && (
            <ExportReportButton
              title={`ماتریس مثلثی پایه سنوات تجمیعی — گروه ${formatFaInt(matrixGroup)}`}
              columns={matrixExportColumns}
              rows={matrixExportRows}
              filenameBase={`kardad-seniority-matrix-g${matrixGroup}`}
              headerSubtitle={`مبالغ روزانه پایه سنوات تجمیعی به ${unitLabel} · بازه ${formatFaInt(matrixStartYear)} تا ${formatFaInt(latestYear)}`}
              headerMetrics={[
                { label: "گروه شغلی", value: `گروه ${formatFaInt(matrixGroup)}` },
                { label: "واحد مبالغ", value: unitLabel },
                { label: "روش محاسبه", value: roundEachYear ? "رند سالانه" : "دقیق اعشاری" },
              ]}
              headerFirstPageOnly
              buttonLabel="خروجی و چاپ ماتریس"
            />
          )}
          {activeTab === "circulars" && (
            <ExportReportButton
              title={`بخشنامه‌های مزد شورای عالی کار (${formatFaInt(minCircularYear)} تا ${formatFaInt(latestYear)})`}
              columns={circularsExportColumns}
              rows={mergedCirculars}
              filenameBase={`kardad-circulars-${minCircularYear}-${latestYear}`}
              headerSubtitle="پارامترهای رسمی و اصلاح‌شده افزایش مزد و پایه سنوات سالانه"
              headerMetrics={[
                { label: "تعداد سال‌ها", value: `${formatFaInt(mergedCirculars.length)} سال` },
                { label: "واحد مبالغ", value: unitLabel },
              ]}
              headerFirstPageOnly
              buttonLabel="خروجی و چاپ بخشنامه‌ها"
            />
          )}
        </div>
      </div>

      {/* ═══════════════ TAB 1: 20-GROUP COMPREHENSIVE TABLE ═══════════════ */}
      {activeTab === "groups20" && (
        <div className="space-y-5">
          {/* Filters & Source Bar */}
          <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
              <div className="lg:col-span-3">
                <label htmlFor="ws-calc-year" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  سال محاسبه
                </label>
                <select
                  id="ws-calc-year"
                  value={calcYear}
                  onChange={(e) => setCalcYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                >
                  {selectableCalcYears.map((y) => (
                    <option key={y} value={y}>
                      سال {formatFaInt(y)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="ws-hire-year" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  سال استخدام (برای سنوات تجمیعی)
                </label>
                <select
                  id="ws-hire-year"
                  value={hireYear}
                  onChange={(e) => setHireYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                >
                  {selectableHireYears.map((y) => (
                    <option key={y} value={y}>
                      استخدام {formatFaInt(y)}{y === calcYear ? " (بدون سنوات)" : ` (${formatFaInt(calcYear - y)} سال سابقه)`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
                <label htmlFor="ws-source-mode" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  منبع مزد شغل (ماده ۱۰)
                </label>
                <select
                  id="ws-source-mode"
                  value={sourceMode}
                  onChange={(e) => setSourceMode(e.target.value as TableSourceMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="OFFICIAL">جدول رسمی طرح طبقه‌بندی هماهنگ</option>
                  <option value="EMPLOYER">جدول مزد کارفرمایان ثبت‌شده در سامانه (ماده ۱۰)</option>
                  <option value="MANUAL_COEFFICIENT">ضریب ریالی دستی کارگاه (ماده ۱۰)</option>
                </select>
              </div>

              <div className="lg:col-span-2 flex items-end">
                {calcYear === 1399 ? (
                  <button
                    type="button"
                    onClick={() => setIs1399H1((v) => !v)}
                    className={`w-full rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      is1399H1
                        ? "border-amber-400 bg-amber-50 text-amber-900"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {is1399H1 ? "سه‌ماهه اول ۹۹" : "نه‌ماهه دوم ۹۹"}
                  </button>
                ) : (
                  <div className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-xs text-slate-600 tabular-nums">
                    سابقه: <strong className="text-slate-900">{formatFaInt(Math.max(0, calcYear - hireYear))}</strong> سال
                  </div>
                )}
              </div>
            </div>

            {/* Article 10 Employer Table Picker */}
            {sourceMode === "EMPLOYER" && (
              <div className="grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ws-employer-select" className="mb-1 block text-xs font-semibold text-slate-700">
                    انتخاب کارفرما
                  </label>
                  <select
                    id="ws-employer-select"
                    value={selectedEmployerId}
                    onChange={(e) => setSelectedEmployerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {employers.length === 0 ? (
                      <option value="">کارفرمایی با جدول مزد ثبت نشده است</option>
                    ) : (
                      employers.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.legal_name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label htmlFor="ws-employer-ver" className="mb-1 block text-xs font-semibold text-slate-700">
                    نسخه جدول مزد کارفرما
                  </label>
                  <select
                    id="ws-employer-ver"
                    value={selectedVersionId}
                    disabled={employerVersions.length === 0 || isLoadingEmployerTable}
                    onChange={(e) => setSelectedVersionId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  >
                    {employerVersions.length === 0 ? (
                      <option value="">نسخه جدول مزدی برای این کارفرما یافت نشد</option>
                    ) : (
                      employerVersions.map((ver) => (
                        <option key={ver.id} value={ver.id}>
                          نسخه سال {ver.version_label}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            )}

            {/* Article 10 Manual Coefficient */}
            {sourceMode === "MANUAL_COEFFICIENT" && (
              <div className="grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ws-manual-g1" className="mb-1 block text-xs font-semibold text-slate-700">
                    مزد شغل روزانه گروه ۱ کارگاه (ریال)
                  </label>
                  <input
                    id="ws-manual-g1"
                    type="text"
                    inputMode="decimal"
                    value={manualGroup1Wage}
                    onChange={(e) => setManualGroup1Wage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ws-manual-unit" className="mb-1 block text-xs font-semibold text-slate-700">
                    ضریب ریالی هر واحد امتیاز (از بردار ۱۲۰ واحدی — ریال)
                  </label>
                  <input
                    id="ws-manual-unit"
                    type="text"
                    inputMode="decimal"
                    value={manualRialPerUnit}
                    onChange={(e) => setManualRialPerUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 20-Group Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-4 border-b border-slate-200/80 pb-4 sm:grid-cols-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500">مزد شغل گروه ۱</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">
                {formatMoney(groupRows[0]?.jobWage ?? 0, currencyUnit)}{" "}
                <span className="text-xs font-normal text-slate-500">{unitLabel}</span>
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500">مزد شغل گروه ۲۰</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">
                {formatMoney(groupRows[19]?.jobWage ?? 0, currencyUnit)}{" "}
                <span className="text-xs font-normal text-slate-500">{unitLabel}</span>
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500">شکاف ریالی گ۱ تا گ۲۰</div>
              <div className="text-base font-bold text-blue-700 tabular-nums">
                {formatMoney((groupRows[19]?.jobWage ?? 0) - (groupRows[0]?.jobWage ?? 0), currencyUnit)}{" "}
                <span className="text-xs font-normal text-slate-500">{unitLabel}</span>
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500">پایه سنوات سال جاری (گ۱ / گ۲۰)</div>
              <div className="text-base font-bold text-emerald-700 tabular-nums">
                {formatMoney(groupRows[0]?.baseSeniority ?? 0, currencyUnit)} /{" "}
                {formatMoney(groupRows[19]?.baseSeniority ?? 0, currencyUnit)}
              </div>
            </div>
          </div>

          {/* 20-Group Data Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                  <th className="px-3 py-3 text-center">گروه</th>
                  <th className="px-3 py-3 text-center">امتیاز</th>
                  <th className="px-3 py-3">پایه سنوات سال ({unitLabel})</th>
                  <th className="px-3 py-3">مزد شغل روزانه ({unitLabel})</th>
                  <th className="px-3 py-3">سنوات تجمیعی ({unitLabel})</th>
                  <th className="px-3 py-3">مزد مبنا روزانه ({unitLabel})</th>
                  <th className="px-3 py-3">مزد مبنا ماهانه ۳۰ روزه ({unitLabel})</th>
                  {onSendGroupToCalculator && <th className="px-3 py-3 text-center">محاسبه‌گر</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {groupRows.map((row) => {
                  const isBreakPoint = row.group === 11 || row.group === 12;
                  return (
                    <tr
                      key={row.group}
                      className={`transition-colors hover:bg-blue-50/40 ${
                        isBreakPoint ? "bg-slate-50/40" : ""
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center font-bold text-slate-900 tabular-nums">
                        {formatFaInt(row.group)}
                      </td>
                      <td className="px-3 py-2.5 text-center text-xs font-medium text-slate-500 tabular-nums">
                        {formatFaInt(row.points)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 tabular-nums">
                        {formatMoney(row.baseSeniority, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 tabular-nums">
                        {formatMoney(row.jobWage, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-emerald-700 font-medium tabular-nums">
                        {formatMoney(row.cumulativeSeniority, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-slate-900 tabular-nums">
                        {formatMoney(row.dailyBaseWage, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-blue-700 tabular-nums">
                        <div>{formatMoney(row.monthly30, currencyUnit)}</div>
                        <div className="text-[11px] font-normal text-slate-400">
                          ۳۱ روزه: {formatMoney(row.monthly31, currencyUnit)}
                        </div>
                      </td>
                      {onSendGroupToCalculator && (
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              onSendGroupToCalculator({
                                group: row.group,
                                calcYear,
                                hireYear,
                                is1399H1: calcYear === 1399 && is1399H1,
                                roundEachYear,
                              })
                            }
                            title={`محاسبه حقوق و معوقات گروه ${formatFaInt(row.group)}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100/80 transition-colors cursor-pointer"
                          >
                            <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>محاسبه</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ═══════════════ TAB 2: TRIANGULAR SENIORITY MATRIX ═══════════════ */}
      {activeTab === "matrix" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="mx-group" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  گروه شغلی (۱ تا ۲۰)
                </label>
                <select
                  id="mx-group"
                  value={matrixGroup}
                  onChange={(e) => setMatrixGroup(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                >
                  {JOB_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      گروه {formatFaInt(g)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="mx-start" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  شروع بازه ماتریس
                </label>
                <select
                  id="mx-start"
                  value={matrixStartYear}
                  onChange={(e) => setMatrixStartYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                >
                  {[1375, 1380, 1385, 1390, 1395].map((y) => (
                    <option key={y} value={y}>
                      از سال {formatFaInt(y)} تا {formatFaInt(latestYear)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <label className="inline-flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={matrix1399H1}
                    onChange={(e) => setMatrix1399H1(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>نمایش سه‌ماهه اول ۱۳۹۹ در ردیف ۹۹</span>
                </label>
              </div>

              <div className="flex items-end justify-end">
                {pinnedCell && (
                  <button
                    type="button"
                    onClick={() => setPinnedCell(null)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>آزادسازی انتخاب سلول</span>
                  </button>
                )}
              </div>
            </div>

            {/* Active Cell Inspector */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-3 text-xs">
              {activeMatrixDetail ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                    <span>
                      گروه: <strong className="text-slate-900 tabular-nums">{formatFaInt(activeMatrixDetail.group)}</strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      سال محاسبه: <strong className="text-slate-900 tabular-nums">{formatFaInt(activeMatrixDetail.calcYear)}</strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      سال استخدام: <strong className="text-slate-900 tabular-nums">{formatFaInt(activeMatrixDetail.hireYear)}</strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      سنوات تجمیعی روزانه:{" "}
                      <strong className="text-emerald-700 tabular-nums">
                        {formatMoney(activeMatrixDetail.cumulativeSeniority, currencyUnit)} {unitLabel}
                      </strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      مزد مبنا روزانه:{" "}
                      <strong className="text-blue-700 tabular-nums">
                        {formatMoney(activeMatrixDetail.dailyBaseWage, currencyUnit)} {unitLabel}
                      </strong>
                    </span>
                  </div>
                  {onSendGroupToCalculator && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendGroupToCalculator({
                          group: activeMatrixDetail.group,
                          calcYear: activeMatrixDetail.calcYear,
                          hireYear: activeMatrixDetail.hireYear,
                          is1399H1: activeMatrixDetail.is1399H1,
                          roundEachYear,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>انتقال به محاسبه‌گر</span>
                    </button>
                  )}
                </>
              ) : (
                <span className="text-slate-500">
                  برای مشاهده جزئیات دقیق و انتقال به محاسبه‌گر، روی هر خانه از ماتریس زیر حرکت کنید یا کلیک نمایید.
                </span>
              )}
            </div>
          </div>

          {/* Scrollable Sticky Triangular Matrix */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-center text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/90 font-semibold text-slate-700">
                  <th className="sticky right-0 z-10 border-l border-slate-200 bg-slate-100 px-3 py-2.5 text-right whitespace-nowrap">
                    محاسبه \ استخدام
                  </th>
                  {matrixYears.map((hireY) => {
                    const colHighlighted = activeMatrixCell?.colHireYear === hireY;
                    return (
                      <th
                        key={hireY}
                        className={`px-2.5 py-2.5 whitespace-nowrap transition-colors ${
                          colHighlighted ? "bg-blue-100/90 text-blue-900" : ""
                        }`}
                      >
                        {formatFaInt(hireY)}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {matrixYears.map((rowYear) => {
                  const rowHighlighted = activeMatrixCell?.rowYear === rowYear;
                  return (
                    <tr key={rowYear}>
                      <th
                        className={`sticky right-0 z-10 border-l border-slate-200 px-3 py-2 text-right font-bold whitespace-nowrap transition-colors ${
                          rowHighlighted ? "bg-blue-100/90 text-blue-900" : "bg-slate-50 text-slate-800"
                        }`}
                      >
                        {formatFaInt(rowYear)}
                      </th>
                      {matrixYears.map((colHireYear) => {
                        if (colHireYear > rowYear) {
                          return (
                            <td
                              key={`${rowYear}-${colHireYear}`}
                              className="bg-slate-50/50 px-2.5 py-2 text-slate-300"
                            >
                              —
                            </td>
                          );
                        }
                        const val = matrixValues.get(`${rowYear}-${colHireYear}`) ?? 0;
                        const isExact =
                          activeMatrixCell?.rowYear === rowYear && activeMatrixCell?.colHireYear === colHireYear;
                        const isPinned =
                          pinnedCell?.rowYear === rowYear && pinnedCell?.colHireYear === colHireYear;
                        const isCross =
                          rowHighlighted || activeMatrixCell?.colHireYear === colHireYear;
                        return (
                          <td
                            key={`${rowYear}-${colHireYear}`}
                            onMouseEnter={() => setHoveredCell({ rowYear, colHireYear })}
                            onMouseLeave={() => setHoveredCell(null)}
                            onClick={() =>
                              setPinnedCell(
                                isPinned ? null : { rowYear, colHireYear },
                              )
                            }
                            className={`px-2.5 py-2 whitespace-nowrap cursor-pointer transition-colors ${
                              isExact
                                ? "bg-blue-600 font-bold text-white"
                                : isCross
                                  ? "bg-blue-50/70 text-slate-900"
                                  : val === 0
                                    ? "text-slate-400 hover:bg-slate-50"
                                    : "text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            {val === 0 ? "۰" : formatMoney(val, currencyUnit)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ═══════════════ TAB 3: CIRCULARS MANAGER (1375 - 1404+) ═══════════════ */}
      {activeTab === "circulars" && (
        <div className="space-y-5">
          {circularFeedback && (
            <div className="form-success" role="status">
              {circularFeedback}
            </div>
          )}
          {circularError && (
            <div className="form-error inline-error" role="alert">
              {circularError}
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <button
                  type="button"
                  onClick={openNewCircularForm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>افزودن سال جدید (مثلاً {formatFaInt(latestYear + 1)})</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportCircularsJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>پشتیبان‌گیری JSON</span>
              </button>
              {canManage && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    onChange={(e) => void handleImportCircularsJson(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>بازیابی از JSON</span>
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setBenchmarksOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                allBenchmarksPass
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70"
                  : "border-amber-300 bg-amber-50 text-amber-800"
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                راستی‌آزمایی ۴ معیار رسمی ({allBenchmarksPass ? "تایید کامل" : "نیاز به بررسی"})
              </span>
              {benchmarksOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Collapsible 4-Benchmark Verification Panel */}
          {benchmarksOpen && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-800">
                آزمون خودکار دقت ریالی موتور محاسباتی (۴ معیار مرجع)
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {benchmarks.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{b.title}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          b.passed ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{b.passed ? "مطابق معیار" : "دارای اختلاف"}</span>
                      </span>
                    </div>
                    <div className="text-slate-500 tabular-nums">معیار: {b.expectedSummary}</div>
                    <div className="font-medium text-slate-800 tabular-nums">خروجی: {b.actualSummary}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Add / Edit Circular Year Form */}
          {isCircularFormOpen && canManage && (
            <form
              onSubmit={(e) => void handleSaveCircular(e)}
              className="rounded-xl border border-blue-200 bg-blue-50/35 p-4 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingYear !== null
                    ? `ویرایش پارامترهای بخشنامه سال ${formatFaInt(editingYear)}`
                    : "ثبت بخشنامه سال جدید (ذخیره در دیتابیس سرور)"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsCircularFormOpen(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  بستن
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="cf-year" className="mb-1 block text-xs font-semibold text-slate-700">
                    سال شمسی *
                  </label>
                  <input
                    id="cf-year"
                    type="text"
                    inputMode="numeric"
                    disabled={editingYear !== null}
                    value={formYear}
                    onChange={(e) => setFormYear(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="cf-pct" className="mb-1 block text-xs font-semibold text-slate-700">
                    درصد افزایش مزد (%) *
                  </label>
                  <input
                    id="cf-pct"
                    type="text"
                    inputMode="decimal"
                    value={formPctPercent}
                    onChange={(e) => setFormPctPercent(e.target.value)}
                    placeholder="مثلاً 32"
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cf-fixed" className="mb-1 block text-xs font-semibold text-slate-700">
                    مبلغ ثابت روزانه (ریال) *
                  </label>
                  <input
                    id="cf-fixed"
                    type="text"
                    inputMode="decimal"
                    value={formFixed}
                    onChange={(e) => setFormFixed(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cf-minwage" className="mb-1 block text-xs font-semibold text-slate-700">
                    حداقل مزد روزانه (ریال) *
                  </label>
                  <input
                    id="cf-minwage"
                    type="text"
                    inputMode="decimal"
                    value={formMinWage}
                    onChange={(e) => setFormMinWage(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cf-basesen" className="mb-1 block text-xs font-semibold text-slate-700">
                    پایه سنوات روزانه گروه ۱ (ریال) *
                  </label>
                  <input
                    id="cf-basesen"
                    type="text"
                    inputMode="decimal"
                    value={formBaseSenG1}
                    onChange={(e) => setFormBaseSenG1(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cf-step1" className="mb-1 block text-xs font-semibold text-slate-700">
                    گام پایه سنوات گروه‌های ۱ تا ۱۱ (ریال)
                  </label>
                  <input
                    id="cf-step1"
                    type="text"
                    inputMode="decimal"
                    value={formStep1_11}
                    onChange={(e) => setFormStep1_11(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cf-step12" className="mb-1 block text-xs font-semibold text-slate-700">
                    گام پایه سنوات گروه‌های ۱۲ تا ۲۰ (ریال)
                  </label>
                  <input
                    id="cf-step12"
                    type="text"
                    inputMode="decimal"
                    value={formStep12_20}
                    onChange={(e) => setFormStep12_20(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cf-notes" className="mb-1 block text-xs font-semibold text-slate-700">
                    شماره بخشنامه / یادداشت (اختیاری)
                  </label>
                  <input
                    id="cf-notes"
                    type="text"
                    maxLength={500}
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="مثلاً مصوبه شورای عالی کار"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {newYearPreview && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-blue-200/80 bg-white px-3.5 py-2.5 text-xs text-slate-700 tabular-nums">
                  <span className="font-semibold text-blue-800">پیش‌نمایش خودکار فرافکنی:</span>
                  <span>مزد شغل گ۱: <strong>{formatMoney(newYearPreview.g1Wage, currencyUnit)} {unitLabel}</strong></span>
                  <span>مزد شغل گ۲۰: <strong>{formatMoney(newYearPreview.g20Wage, currencyUnit)} {unitLabel}</strong></span>
                  <span>پایه سنوات گ۲۰: <strong>{formatMoney(newYearPreview.g20Sen, currencyUnit)} {unitLabel}</strong></span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCircularFormOpen(false)}
                  className="secondary-button"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSavingCircular}
                  className="primary-button inline-flex items-center gap-1.5"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>{isSavingCircular ? "در حال ذخیره..." : "ذخیره بخشنامه در سرور"}</span>
                </button>
              </div>
            </form>
          )}

          {/* Circulars Full Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                  <th className="px-3 py-3 text-center">سال</th>
                  <th className="px-3 py-3 text-center">درصد افزایش</th>
                  <th className="px-3 py-3">مبلغ ثابت ({unitLabel})</th>
                  <th className="px-3 py-3">حداقل مزد ({unitLabel})</th>
                  <th className="px-3 py-3">پایه سنوات گ۱ ({unitLabel})</th>
                  <th className="px-3 py-3 text-center">گام ۱–۱۱ / ۱۲–۲۰</th>
                  <th className="px-3 py-3">توضیح</th>
                  {canManage && <th className="px-3 py-3 text-center">عملیات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...mergedCirculars].reverse().map((row) => {
                  const isOfficial = OFFICIAL_CIRCULAR_YEARS.has(row.year);
                  return (
                    <tr
                      key={row.year}
                      className={`transition-colors hover:bg-slate-50/80 ${
                        row.isCustom ? "bg-indigo-50/35" : ""
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center font-bold text-slate-900 tabular-nums">
                        {formatFaInt(row.year)}
                        {row.isCustom && (
                          <div className="text-[10px] font-semibold text-indigo-700">
                            {isOfficial ? "ویرایش‌شده" : "سال جدید"}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-blue-700 tabular-nums">
                        {formatPercentFa(row.pct)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-800 tabular-nums">
                        {formatMoney(row.fixed, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 tabular-nums">
                        {formatMoney(row.minWage, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-emerald-700 tabular-nums">
                        {formatMoney(row.baseSenG1, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-center text-xs text-slate-600 tabular-nums">
                        {formatMoney(row.step1_11, currencyUnit)} / {formatMoney(row.step12_20, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500 max-w-[240px]">
                        {row.notes || (row.year === 1399 ? "اصلاحیه تیر ۱۳۹۹" : "—")}
                      </td>
                      {canManage && (
                        <td className="px-3 py-2.5 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEditCircular(row)}
                              title={`ویرایش سال ${formatFaInt(row.year)}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            {row.isCustom && (
                              <button
                                type="button"
                                disabled={deletingYear === row.year}
                                onClick={() => void handleDeleteCircular(row.year)}
                                title={isOfficial ? "بازگردانی به مقدار رسمی" : "حذف سال سفارشی"}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                              >
                                {isOfficial ? (
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtle Footer Legal Reference */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-4 text-xs text-slate-500">
        <div className="inline-flex items-center gap-1.5">
          <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <span>
            ماده ۱۰ دستورالعمل: در صورت وجود جدول مزد مصوب بالاتر در کارگاه، جدول مزد کارگاه ملاک عمل است.
          </span>
        </div>
        <span className="tabular-nums">
          پایه سال ۱۴۰۴ · مجموع {formatFaInt(mergedCirculars.length)} سال بخشنامه فعال
        </span>
      </div>
    </section>
  );
}
