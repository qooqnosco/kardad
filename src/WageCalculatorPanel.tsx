import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Briefcase,
  Building2,
  Calculator,
  Check,
  Download,
  FileSpreadsheet,
  FolderKanban,
  History,
  Info,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { ExportReportButton, type ExportColumn } from "./ExportReportModal";
import { nationalJobs75042, normalizePersianSearch } from "./data/nationalJobs75042";
import {
  JOB_GROUPS,
  calculateRetroactiveDifferential,
  calculateWageAndSeniority,
  formatFaInt,
  formatMoney,
  formatPercentFa,
  getCurrencyLabel,
  mergeCirculars,
  type CircularYear,
  type CurrencyUnit,
  type CustomEmployerWageTable,
  type RetroactiveDiffRow,
  type YearlyWageProgressionRow,
} from "./data/wageClassificationEngine";
import { toEnglishDigits } from "./utils/validation";

type CalcSubTab = "baseWage" | "retroactive" | "saved";
type TableSourceMode = "OFFICIAL" | "EMPLOYER" | "MANUAL_COEFFICIENT" | "MANUAL_DIRECT";
type DiffSourceMode = "MANUAL_DAILY" | "AUTO_GROUP";
type PaidBaselineMode = "GROUP" | "CUSTOM_WAGE";

export interface TransferredCalculatorContext {
  jobTitle?: string;
  sector?: string;
  group: number;
  isCustomJob?: boolean;
  calcYear?: number;
  hireYear?: number;
  is1399H1?: boolean;
  roundEachYear?: boolean;
  sourceLabel?: string;
}

interface EmployerOption {
  id: string;
  legal_name: string;
}

interface EmployerVersionOption {
  id: string;
  version_label: string;
}

interface EmployerWageRowDto {
  job_group: number;
  job_wage_rial_hundredths: number;
}

interface CaseOption {
  id: string;
  case_number: string;
  authority_name: string;
  case_subject: string | null;
  status: string;
}

interface SavedWageCalcRecord {
  id: string;
  calcType: "BASE_WAGE" | "RETROACTIVE_DIFF";
  title: string;
  workerName: string | null;
  caseId: string | null;
  caseNumber: string | null;
  employerName: string | null;
  jobTitle: string | null;
  jobGroup: number | null;
  calcYear: number | null;
  startYear: number | null;
  endYear: number | null;
  summaryDailyRial: number | null;
  summaryTotalRial: number | null;
  payload: Record<string, unknown>;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
}

export interface WageCalculatorPanelProps {
  canManage: boolean;
  customCirculars: readonly CircularYear[];
  transferredContext: TransferredCalculatorContext | null;
  onClearTransferredContext: () => void;
  onOpenJobsBank: () => void;
  onOpenWageSources: () => void;
}

function parseNumericInput(raw: string): number {
  const cleaned = toEnglishDigits(raw).replace(/[,\s٬،]/g, "").trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

const persianDateFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium",
});

function formatIsoDateFa(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return persianDateFormatter.format(d);
}

/**
 * نمودار تعاملی SVG برای نمایش روند رشد مزد شغل و سنوات تجمیعی از سال استخدام تا سال محاسبه
 */
function WageGrowthChart({
  rows,
  currencyUnit,
}: {
  rows: readonly YearlyWageProgressionRow[];
  currencyUnit: CurrencyUnit;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  if (rows.length === 0) return null;

  const maxTotal = Math.max(...rows.map((r) => r.dailyBaseWage), 1);
  const width = 760;
  const height = 240;
  const padTop = 18;
  const padBottom = 34;
  const padLeft = 18;
  const padRight = 18;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / Math.max(rows.length, 1);
  const barW = Math.max(8, Math.min(34, slotW * 0.62));

  const activeRow = hoveredIdx !== null ? rows[hoveredIdx] : rows[rows.length - 1];
  const unitLabel = getCurrencyLabel(currencyUnit);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-900">نمودار روند رشد مزد مبنا (مزد شغل + سنوات تجمیعی)</h3>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
            <span>مزد شغل روزانه</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
            <span>سنوات تجمیعی روزانه</span>
          </span>
        </div>
      </div>

      {/* Live readout bar */}
      {activeRow && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs tabular-nums">
          <span className="font-bold text-slate-900">سال {formatFaInt(activeRow.year)}</span>
          <span className="text-slate-600">
            مزد شغل: <strong className="text-blue-700">{formatMoney(activeRow.jobWage, currencyUnit)} {unitLabel}</strong>
          </span>
          <span className="text-slate-600">
            سنوات تجمیعی: <strong className="text-emerald-700">{formatMoney(activeRow.cumulativeSeniority, currencyUnit)} {unitLabel}</strong>
          </span>
          <span className="text-slate-600">
            مزد مبنا روزانه: <strong className="text-slate-900">{formatMoney(activeRow.dailyBaseWage, currencyUnit)} {unitLabel}</strong>
          </span>
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-56 w-full min-w-[460px]"
          role="img"
          aria-label="نمودار روند رشد مزد شغل و سنوات تجمیعی"
        >
          {/* Horizontal gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#E2E8F0"
                strokeWidth="1"
                strokeDasharray={ratio === 0 ? undefined : "3 3"}
              />
            );
          })}

          {rows.map((row, idx) => {
            const xCenter = padLeft + idx * slotW + slotW / 2;
            const xBar = xCenter - barW / 2;
            const jobH = (row.jobWage / maxTotal) * plotH;
            const senH = (row.cumulativeSeniority / maxTotal) * plotH;
            const yJob = padTop + plotH - jobH;
            const ySen = yJob - senH;
            const isHovered = hoveredIdx === idx;
            const showLabel = rows.length <= 16 || idx === 0 || idx === rows.length - 1 || idx % 2 === 0;

            return (
              <g
                key={row.year}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={padLeft + idx * slotW}
                  y={padTop}
                  width={slotW}
                  height={plotH}
                  fill={isHovered ? "rgba(37, 99, 235, 0.06)" : "transparent"}
                />
                {/* Job Wage segment */}
                <rect
                  x={xBar}
                  y={yJob}
                  width={barW}
                  height={Math.max(jobH, 1)}
                  rx={senH > 1 ? 0 : 3}
                  fill={isHovered ? "#1D4ED8" : "#2563EB"}
                />
                {/* Cumulative Seniority segment */}
                {senH > 0.5 && (
                  <rect
                    x={xBar}
                    y={ySen}
                    width={barW}
                    height={senH}
                    rx={3}
                    fill={isHovered ? "#059669" : "#10B981"}
                  />
                )}
                {showLabel && (
                  <text
                    x={xCenter}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fill={isHovered ? "#0F172A" : "#64748B"}
                    fontWeight={isHovered ? "700" : "500"}
                  >
                    {formatFaInt(row.year)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function WageCalculatorPanel({
  canManage,
  customCirculars,
  transferredContext,
  onClearTransferredContext,
  onOpenJobsBank,
  onOpenWageSources,
}: WageCalculatorPanelProps) {
  const [activeTab, setActiveTab] = useState<CalcSubTab>("baseWage");
  const [currencyUnit, setCurrencyUnit] = useState<CurrencyUnit>("RIAL");
  const [roundEachYear, setRoundEachYear] = useState(false);

  const mergedCirculars = useMemo(() => mergeCirculars(customCirculars), [customCirculars]);
  const latestYear = mergedCirculars[mergedCirculars.length - 1]?.year ?? 1404;

  // Shared context metadata (Worker + Case + Employer Article 10)
  const [workerName, setWorkerName] = useState("");
  const [selectedCaseId, setSelectedCaseId] = useState("");
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [employers, setEmployers] = useState<EmployerOption[]>([]);

  // ── Tab 1: Base Wage & Seniority Calculator state ──
  const [calcYear, setCalcYear] = useState<number>(Math.max(1404, latestYear));
  const [hireYear, setHireYear] = useState<number>(1403);
  const [jobGroup, setJobGroup] = useState<number>(1);
  const [selectedJobTitle, setSelectedJobTitle] = useState<string>("");
  const [selectedJobSector, setSelectedJobSector] = useState<string>("");
  const [is1399H1, setIs1399H1] = useState(false);
  const [currentContractWageInput, setCurrentContractWageInput] = useState("");
  const [jobSearchOpen, setJobSearchOpen] = useState(false);
  const [jobSearchQuery, setJobSearchQuery] = useState("");

  // Article 10 Custom Employer Wage Table state
  const [tableSource, setTableSource] = useState<TableSourceMode>("OFFICIAL");
  const [selectedEmployerId, setSelectedEmployerId] = useState("");
  const [employerVersions, setEmployerVersions] = useState<EmployerVersionOption[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [employerGroupWages, setEmployerGroupWages] = useState<Record<number, number> | null>(null);
  const [manualG1Wage, setManualG1Wage] = useState("3463657");
  const [manualRialPerUnit, setManualRialPerUnit] = useState("2106.68");
  const [manualDirectJobWage, setManualDirectJobWage] = useState("3463657");

  // ── Tab 2: Retroactive Differential Calculator state ──
  const [diffStartYear, setDiffStartYear] = useState<number>(1401);
  const [diffEndYear, setDiffEndYear] = useState<number>(Math.max(1404, latestYear));
  const [diffSourceMode, setDiffSourceMode] = useState<DiffSourceMode>("MANUAL_DAILY");
  const [manualEndDailyDiff, setManualEndDailyDiff] = useState<string>("50000");
  const [paidBaselineMode, setPaidBaselineMode] = useState<PaidBaselineMode>("GROUP");
  const [paidGroup, setPaidGroup] = useState<number>(1);
  const [paidDailyWageInput, setPaidDailyWageInput] = useState<string>("3463657");
  const [entitledGroup, setEntitledGroup] = useState<number>(8);
  const [diffHireYearForSen, setDiffHireYearForSen] = useState<number>(1400);
  const [includeSeniorityDiffInAuto, setIncludeSeniorityDiffInAuto] = useState(true);
  const [customDaysByYear, setCustomDaysByYear] = useState<Record<number, number>>({});

  // Secondary entitlements (Severance, Overtime 1.4x, Holiday/Friday, Eidi 2x-3x)
  const [includeSeverance, setIncludeSeverance] = useState(true);
  const [severanceMonthsInput, setSeveranceMonthsInput] = useState("");
  const [includeOvertime, setIncludeOvertime] = useState(false);
  const [overtimeHoursInput, setOvertimeHoursInput] = useState("100");
  const [includeHoliday, setIncludeHoliday] = useState(false);
  const [holidayHoursInput, setHolidayHoursInput] = useState("40");
  const [holidayMultiplier, setHolidayMultiplier] = useState<number>(1.4);
  const [includeEidi, setIncludeEidi] = useState(true);
  const [eidiMultiplier, setEidiMultiplier] = useState<number>(2);
  const [applyEidiCap, setApplyEidiCap] = useState(true);

  // ── Tab 3: Saved Server Calculations state ──
  const [savedCalculations, setSavedCalculations] = useState<SavedWageCalcRecord[]>([]);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [isSavingCalc, setIsSavingCalc] = useState(false);
  const [saveTitleInput, setSaveTitleInput] = useState("");
  const [feedback, setFeedback] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [savedSearch, setSavedSearch] = useState("");
  const [savedTypeFilter, setSavedTypeFilter] = useState<"ALL" | "BASE_WAGE" | "RETROACTIVE_DIFF">("ALL");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingCalcId, setDeletingCalcId] = useState<string | null>(null);

  // Apply transferred job / group context from Jobs Bank or Wage Sources
  useEffect(() => {
    if (!transferredContext) return;
    setJobGroup(transferredContext.group);
    setEntitledGroup(transferredContext.group);
    if (transferredContext.jobTitle) {
      setSelectedJobTitle(transferredContext.jobTitle);
      setSelectedJobSector(transferredContext.sector ?? "");
    }
    if (transferredContext.calcYear) setCalcYear(transferredContext.calcYear);
    if (transferredContext.hireYear) setHireYear(transferredContext.hireYear);
    if (typeof transferredContext.is1399H1 === "boolean") setIs1399H1(transferredContext.is1399H1);
    if (typeof transferredContext.roundEachYear === "boolean") setRoundEachYear(transferredContext.roundEachYear);
    setActiveTab("baseWage");
  }, [transferredContext]);

  // Keep year ranges valid
  useEffect(() => {
    if (calcYear > latestYear) setCalcYear(latestYear);
    if (diffEndYear > latestYear) setDiffEndYear(latestYear);
  }, [calcYear, diffEndYear, latestYear]);

  useEffect(() => {
    if (hireYear > calcYear) setHireYear(calcYear);
  }, [hireYear, calcYear]);

  useEffect(() => {
    if (diffStartYear > diffEndYear) setDiffStartYear(diffEndYear);
  }, [diffStartYear, diffEndYear]);

  // Fetch cases, employers, and saved calculations
  useEffect(() => {
    let active = true;
    setIsLoadingSaved(true);
    void Promise.all([
      fetch("/api/cases", { credentials: "same-origin" })
        .then(async (r) => (r.ok ? ((await r.json()) as { cases?: CaseOption[] }).cases ?? [] : []))
        .catch(() => []),
      fetch("/api/employers", { credentials: "same-origin" })
        .then(async (r) => (r.ok ? ((await r.json()) as { employers?: EmployerOption[] }).employers ?? [] : []))
        .catch(() => []),
      fetch("/api/wage-calculations", { credentials: "same-origin" })
        .then(async (r) =>
          r.ok ? ((await r.json()) as { calculations?: SavedWageCalcRecord[] }).calculations ?? [] : [],
        )
        .catch(() => []),
    ]).then(([casesData, employersData, calcsData]) => {
      if (!active) return;
      setCases(casesData);
      setEmployers(employersData);
      if (employersData.length > 0 && !selectedEmployerId) {
        setSelectedEmployerId(employersData[0].id);
      }
      setSavedCalculations(calcsData);
      setIsLoadingSaved(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // Load versions of selected employer when Article 10 Employer Table mode is active
  useEffect(() => {
    if (tableSource !== "EMPLOYER" || !selectedEmployerId) {
      setEmployerVersions([]);
      setSelectedVersionId("");
      setEmployerGroupWages(null);
      return;
    }
    let active = true;
    void fetch(`/api/employers/${encodeURIComponent(selectedEmployerId)}`, { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { versions?: EmployerVersionOption[] };
        if (active && Array.isArray(data.versions)) {
          setEmployerVersions(data.versions);
          const match = data.versions.find((v) => v.version_label === String(calcYear));
          setSelectedVersionId(match?.id ?? data.versions[0]?.id ?? "");
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tableSource, selectedEmployerId, calcYear]);

  // Load selected employer version rows
  useEffect(() => {
    if (tableSource !== "EMPLOYER" || !selectedEmployerId || !selectedVersionId) {
      setEmployerGroupWages(null);
      return;
    }
    let active = true;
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
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tableSource, selectedEmployerId, selectedVersionId]);

  const activeCustomTable = useMemo<CustomEmployerWageTable | null>(() => {
    if (tableSource === "EMPLOYER" && employerGroupWages) {
      const empName = employers.find((e) => e.id === selectedEmployerId)?.legal_name ?? "کارفرما";
      const ver = employerVersions.find((v) => v.id === selectedVersionId)?.version_label ?? "";
      return {
        sourceName: `جدول مزد ${empName}${ver ? ` (${ver})` : ""}`,
        mode: "EMPLOYER_TABLE",
        groupWages: employerGroupWages,
      };
    }
    if (tableSource === "MANUAL_COEFFICIENT") {
      return {
        sourceName: "ضریب ریالی اختصاصی کارگاه (ماده ۱۰)",
        mode: "MANUAL_COEFFICIENT",
        group1Wage: Math.max(0, parseNumericInput(manualG1Wage)),
        rialPerUnit: Math.max(0, parseNumericInput(manualRialPerUnit)),
      };
    }
    if (tableSource === "MANUAL_DIRECT") {
      const val = Math.max(0, parseNumericInput(manualDirectJobWage));
      if (val <= 0) return null;
      return {
        sourceName: "مزد شغل دستی کارگاه (ماده ۱۰)",
        mode: "MANUAL_GROUPS",
        groupWages: { [jobGroup]: val },
      };
    }
    return null;
  }, [
    tableSource,
    employerGroupWages,
    employers,
    selectedEmployerId,
    employerVersions,
    selectedVersionId,
    manualG1Wage,
    manualRialPerUnit,
    manualDirectJobWage,
    jobGroup,
  ]);

  // ── Tab 1 Calculation ──
  const contractDailyRial = useMemo(() => {
    const val = parseNumericInput(currentContractWageInput);
    if (val <= 0) return null;
    return currencyUnit === "TOMAN" ? val * 10 : val;
  }, [currentContractWageInput, currencyUnit]);

  const wageResult = useMemo(() => {
    return calculateWageAndSeniority({
      group: jobGroup,
      calcYear,
      hireYear,
      circulars: mergedCirculars,
      is1399H1: calcYear === 1399 && is1399H1,
      roundEachYear,
      customTable: activeCustomTable,
      currentContractDailyWage: contractDailyRial,
    });
  }, [jobGroup, calcYear, hireYear, mergedCirculars, is1399H1, roundEachYear, activeCustomTable, contractDailyRial]);

  // Inline searchable jobs for quick picker
  const matchingCatalogJobs = useMemo(() => {
    const q = normalizePersianSearch(jobSearchQuery);
    if (!q) return nationalJobs75042.jobs.slice(0, 12);
    return nationalJobs75042.jobs
      .filter((job) => normalizePersianSearch(`${job.title} ${job.sector} گروه ${job.group}`).includes(q))
      .slice(0, 14);
  }, [jobSearchQuery]);

  // ── Tab 2 Auto-Derived End-Year Daily Differential ──
  const autoDerivedEndDiff = useMemo(() => {
    const entitledCalc = calculateWageAndSeniority({
      group: entitledGroup,
      calcYear: diffEndYear,
      hireYear: includeSeniorityDiffInAuto ? Math.min(diffHireYearForSen, diffEndYear) : diffEndYear,
      circulars: mergedCirculars,
      roundEachYear,
      customTable: activeCustomTable,
    });
    const entitledDaily = includeSeniorityDiffInAuto ? entitledCalc.dailyBaseWage : entitledCalc.jobWage;

    let paidDaily = 0;
    if (paidBaselineMode === "GROUP") {
      const paidCalc = calculateWageAndSeniority({
        group: paidGroup,
        calcYear: diffEndYear,
        hireYear: includeSeniorityDiffInAuto ? Math.min(diffHireYearForSen, diffEndYear) : diffEndYear,
        circulars: mergedCirculars,
        roundEachYear,
      });
      paidDaily = includeSeniorityDiffInAuto ? paidCalc.dailyBaseWage : paidCalc.jobWage;
    } else {
      const parsed = parseNumericInput(paidDailyWageInput);
      paidDaily = currencyUnit === "TOMAN" ? parsed * 10 : parsed;
    }

    return {
      entitledDaily,
      paidDaily,
      diff: Math.max(0, entitledDaily - paidDaily),
    };
  }, [
    entitledGroup,
    diffEndYear,
    diffHireYearForSen,
    includeSeniorityDiffInAuto,
    mergedCirculars,
    roundEachYear,
    activeCustomTable,
    paidBaselineMode,
    paidGroup,
    paidDailyWageInput,
    currencyUnit,
  ]);

  const effectiveEndYearDailyDiffRial = useMemo(() => {
    if (diffSourceMode === "AUTO_GROUP") {
      return autoDerivedEndDiff.diff;
    }
    const raw = Math.max(0, parseNumericInput(manualEndDailyDiff));
    return currencyUnit === "TOMAN" ? raw * 10 : raw;
  }, [diffSourceMode, autoDerivedEndDiff.diff, manualEndDailyDiff, currencyUnit]);

  const retroResult = useMemo(() => {
    const sevMonths = parseNumericInput(severanceMonthsInput);
    return calculateRetroactiveDifferential({
      startYear: diffStartYear,
      endYear: diffEndYear,
      endYearDailyDiff: effectiveEndYearDailyDiffRial,
      circulars: mergedCirculars,
      customDaysByYear,
      includeSeverance,
      severanceMonthsOverride: sevMonths > 0 ? sevMonths : null,
      includeOvertime,
      overtimeHours: Math.max(0, parseNumericInput(overtimeHoursInput)),
      includeHoliday,
      holidayHours: Math.max(0, parseNumericInput(holidayHoursInput)),
      holidayMultiplier,
      includeEidi,
      eidiMultiplier,
      applyEidiCap,
    });
  }, [
    diffStartYear,
    diffEndYear,
    effectiveEndYearDailyDiffRial,
    mergedCirculars,
    customDaysByYear,
    includeSeverance,
    severanceMonthsInput,
    includeOvertime,
    overtimeHoursInput,
    includeHoliday,
    holidayHoursInput,
    holidayMultiplier,
    includeEidi,
    eidiMultiplier,
    applyEidiCap,
  ]);

  // Save current calculation to server (D1)
  async function handleSaveCalculation(type: "BASE_WAGE" | "RETROACTIVE_DIFF") {
    if (!canManage || isSavingCalc) return;
    setErrorMsg("");
    setFeedback("");
    setIsSavingCalc(true);

    const activeEmployerName =
      tableSource === "EMPLOYER"
        ? employers.find((e) => e.id === selectedEmployerId)?.legal_name ?? null
        : activeCustomTable?.sourceName ?? null;

    const defaultTitle =
      type === "BASE_WAGE"
        ? `محاسبه مزد مبنا گروه ${formatFaInt(jobGroup)} — سال ${formatFaInt(calcYear)}${workerName.trim() ? ` (${workerName.trim()})` : ""}`
        : `معوقات مابه‌التفاوت ${formatFaInt(diffStartYear)} تا ${formatFaInt(diffEndYear)}${workerName.trim() ? ` (${workerName.trim()})` : ""}`;

    const finalTitle = saveTitleInput.trim() || defaultTitle;

    const payload =
      type === "BASE_WAGE"
        ? {
            calcYear,
            hireYear,
            jobGroup,
            selectedJobTitle,
            selectedJobSector,
            is1399H1,
            roundEachYear,
            tableSource,
            currentContractWageInput,
            resultSummary: {
              jobWage: wageResult.jobWage,
              cumulativeSeniority: wageResult.cumulativeSeniority,
              dailyBaseWage: wageResult.dailyBaseWage,
              monthlyBaseWage30: wageResult.monthlyBaseWage30,
            },
          }
        : {
            diffStartYear,
            diffEndYear,
            diffSourceMode,
            manualEndDailyDiff,
            paidBaselineMode,
            paidGroup,
            paidDailyWageInput,
            entitledGroup,
            diffHireYearForSen,
            includeSeniorityDiffInAuto,
            customDaysByYear,
            includeSeverance,
            severanceMonthsInput,
            includeOvertime,
            overtimeHoursInput,
            includeHoliday,
            holidayHoursInput,
            holidayMultiplier,
            includeEidi,
            eidiMultiplier,
            applyEidiCap,
            roundEachYear,
            resultSummary: {
              endYearDailyDiff: retroResult.endYearDailyDiff,
              totalWageDiff: retroResult.totalWageDiff,
              severanceDiff: retroResult.severanceDiff,
              overtimeDiff: retroResult.overtimeDiff,
              holidayDiff: retroResult.holidayDiff,
              eidiDiff: retroResult.eidiDiff,
              grandTotal: retroResult.grandTotal,
            },
          };

    try {
      const response = await fetch("/api/wage-calculations", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          calcType: type,
          title: finalTitle,
          workerName: workerName.trim() || null,
          caseId: selectedCaseId || null,
          employerName: activeEmployerName,
          jobTitle: selectedJobTitle || null,
          jobGroup: type === "BASE_WAGE" ? jobGroup : entitledGroup,
          calcYear: type === "BASE_WAGE" ? calcYear : diffEndYear,
          startYear: type === "BASE_WAGE" ? hireYear : diffStartYear,
          endYear: type === "BASE_WAGE" ? calcYear : diffEndYear,
          summaryDailyRial:
            type === "BASE_WAGE" ? wageResult.dailyBaseWage : retroResult.endYearDailyDiff,
          summaryTotalRial:
            type === "BASE_WAGE" ? wageResult.monthlyBaseWage30 : retroResult.grandTotal,
          payload,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        calculation?: SavedWageCalcRecord;
        error?: string;
      };
      if (!response.ok || !data.calculation) {
        setErrorMsg(
          data.error === "CASE_READ_ONLY"
            ? "پرونده انتخابی نهایی یا مختومه است و امکان ثبت محاسبه جدید روی آن وجود ندارد."
            : "ذخیره محاسبه در سرور ناموفق بود. دوباره تلاش کنید.",
        );
        return;
      }

      setSavedCalculations((prev) => [data.calculation!, ...prev]);
      setSaveTitleInput("");
      setFeedback(
        `محاسبه «${data.calculation.title}» با موفقیت در سرور ذخیره شد${data.calculation.caseNumber ? ` و به پرونده ${data.calculation.caseNumber} متصل گردید` : ""}.`,
      );
    } catch {
      setErrorMsg("خطا در ارتباط با سرور هنگام ذخیره محاسبه.");
    } finally {
      setIsSavingCalc(false);
    }
  }

  function loadSavedCalculation(record: SavedWageCalcRecord) {
    const p = record.payload;
    setWorkerName(record.workerName ?? "");
    setSelectedCaseId(record.caseId ?? "");
    if (typeof p.roundEachYear === "boolean") setRoundEachYear(p.roundEachYear);

    if (record.calcType === "BASE_WAGE") {
      if (typeof p.calcYear === "number") setCalcYear(p.calcYear);
      if (typeof p.hireYear === "number") setHireYear(p.hireYear);
      if (typeof p.jobGroup === "number") setJobGroup(p.jobGroup);
      if (typeof p.selectedJobTitle === "string") setSelectedJobTitle(p.selectedJobTitle);
      if (typeof p.selectedJobSector === "string") setSelectedJobSector(p.selectedJobSector);
      if (typeof p.is1399H1 === "boolean") setIs1399H1(p.is1399H1);
      if (typeof p.currentContractWageInput === "string") setCurrentContractWageInput(p.currentContractWageInput);
      setActiveTab("baseWage");
    } else {
      if (typeof p.diffStartYear === "number") setDiffStartYear(p.diffStartYear);
      if (typeof p.diffEndYear === "number") setDiffEndYear(p.diffEndYear);
      if (p.diffSourceMode === "MANUAL_DAILY" || p.diffSourceMode === "AUTO_GROUP") {
        setDiffSourceMode(p.diffSourceMode);
      }
      if (typeof p.manualEndDailyDiff === "string") setManualEndDailyDiff(p.manualEndDailyDiff);
      if (p.paidBaselineMode === "GROUP" || p.paidBaselineMode === "CUSTOM_WAGE") {
        setPaidBaselineMode(p.paidBaselineMode);
      }
      if (typeof p.paidGroup === "number") setPaidGroup(p.paidGroup);
      if (typeof p.paidDailyWageInput === "string") setPaidDailyWageInput(p.paidDailyWageInput);
      if (typeof p.entitledGroup === "number") setEntitledGroup(p.entitledGroup);
      if (typeof p.diffHireYearForSen === "number") setDiffHireYearForSen(p.diffHireYearForSen);
      if (typeof p.includeSeniorityDiffInAuto === "boolean") {
        setIncludeSeniorityDiffInAuto(p.includeSeniorityDiffInAuto);
      }
      if (p.customDaysByYear && typeof p.customDaysByYear === "object") {
        setCustomDaysByYear(p.customDaysByYear as Record<number, number>);
      }
      if (typeof p.includeSeverance === "boolean") setIncludeSeverance(p.includeSeverance);
      if (typeof p.severanceMonthsInput === "string") setSeveranceMonthsInput(p.severanceMonthsInput);
      if (typeof p.includeOvertime === "boolean") setIncludeOvertime(p.includeOvertime);
      if (typeof p.overtimeHoursInput === "string") setOvertimeHoursInput(p.overtimeHoursInput);
      if (typeof p.includeHoliday === "boolean") setIncludeHoliday(p.includeHoliday);
      if (typeof p.holidayHoursInput === "string") setHolidayHoursInput(p.holidayHoursInput);
      if (typeof p.holidayMultiplier === "number") setHolidayMultiplier(p.holidayMultiplier);
      if (typeof p.includeEidi === "boolean") setIncludeEidi(p.includeEidi);
      if (typeof p.eidiMultiplier === "number") setEidiMultiplier(p.eidiMultiplier);
      if (typeof p.applyEidiCap === "boolean") setApplyEidiCap(p.applyEidiCap);
      setActiveTab("retroactive");
    }
    setFeedback(`محاسبه «${record.title}» در فرم بازخوانی شد.`);
  }

  async function handleDeleteSavedCalculation(id: string) {
    if (!canManage || deletingCalcId) return;
    setDeletingCalcId(id);
    setErrorMsg("");
    try {
      const response = await fetch(`/api/wage-calculations/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!response.ok) {
        setErrorMsg("حذف محاسبه انجام نشد.");
        return;
      }
      setSavedCalculations((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
      setFeedback("محاسبه ذخیره‌شده با موفقیت حذف شد.");
    } catch {
      setErrorMsg("خطا در ارتباط با سرور هنگام حذف محاسبه.");
    } finally {
      setDeletingCalcId(null);
    }
  }

  function handleExportRetroCsv() {
    const unitLabel = getCurrencyLabel(currencyUnit);
    const scale = currencyUnit === "TOMAN" ? 0.1 : 1;
    const headers = [
      "سال",
      "درصد افزایش",
      "ضریب افزایش",
      `مابه‌التفاوت روزانه (${unitLabel})`,
      "روز کارکرد",
      `مابه‌التفاوت مزد سالانه (${unitLabel})`,
      ...(includeEidi ? [`مابه‌التفاوت عیدی (${unitLabel})`] : []),
    ];
    const lines = [
      headers.join(","),
      ...retroResult.rows.map((r) =>
        [
          r.year,
          (r.pct * 100).toFixed(1) + "%",
          r.multiplier.toFixed(3),
          (r.dailyDiff * scale).toFixed(2),
          r.daysWorked,
          Math.round(r.annualWageDiff * scale),
          ...(includeEidi ? [Math.round(r.eidiDiff * scale)] : []),
        ].join(","),
      ),
      "",
      `جمع کل مابه‌التفاوت مزد,,,,,${Math.round(retroResult.totalWageDiff * scale)}`,
      ...(includeSeverance ? [`مابه‌التفاوت سنوات پایان کار,,,,,${Math.round(retroResult.severanceDiff * scale)}`] : []),
      ...(includeOvertime ? [`مابه‌التفاوت اضافه‌کاری (۱.۴),,,,,${Math.round(retroResult.overtimeDiff * scale)}`] : []),
      ...(includeHoliday ? [`مابه‌التفاوت تعطیل‌کاری / جمعه‌کاری,,,,,${Math.round(retroResult.holidayDiff * scale)}`] : []),
      ...(includeEidi ? [`مابه‌التفاوت عیدی و پاداش,,,,,${Math.round(retroResult.eidiDiff * scale)}`] : []),
      `جمع کل مطالبات کارشناسی,,,,,${Math.round(retroResult.grandTotal * scale)}`,
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kardad-retroactive-diff-${diffStartYear}-${diffEndYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportSavedJson() {
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), calculations: savedCalculations }, null, 2)],
      { type: "application/json;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kardad-saved-calculations.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredSavedCalculations = useMemo(() => {
    const q = normalizePersianSearch(savedSearch);
    return savedCalculations.filter((item) => {
      if (savedTypeFilter !== "ALL" && item.calcType !== savedTypeFilter) return false;
      if (!q) return true;
      const haystack = normalizePersianSearch(
        `${item.title} ${item.workerName ?? ""} ${item.caseNumber ?? ""} ${item.jobTitle ?? ""} ${item.employerName ?? ""}`,
      );
      return haystack.includes(q);
    });
  }, [savedCalculations, savedSearch, savedTypeFilter]);

  const unitLabel = getCurrencyLabel(currencyUnit);
  const selectableYears1390 = useMemo(
    () => mergedCirculars.filter((c) => c.year >= 1390).map((c) => c.year).reverse(),
    [mergedCirculars],
  );
  const allYearsDesc = useMemo(
    () => mergedCirculars.map((c) => c.year).reverse(),
    [mergedCirculars],
  );

  // Export columns for Tab 1 progression table
  const baseWageExportColumns = useMemo<ExportColumn<YearlyWageProgressionRow>[]>(() => {
    return [
      { key: "year", label: "سال", width: 9, value: (r) => formatFaInt(r.year) },
      { key: "pct", label: "درصد بخشنامه", width: 13, value: (r) => formatPercentFa(r.pct) },
      { key: "jobWage", label: `مزد شغل (${unitLabel})`, width: 20, value: (r) => formatMoney(r.jobWage, currencyUnit) },
      { key: "baseSen", label: `پایه سنوات سال (${unitLabel})`, width: 18, value: (r) => formatMoney(r.baseSeniority, currencyUnit) },
      { key: "cumSen", label: `سنوات تجمیعی (${unitLabel})`, width: 20, value: (r) => formatMoney(r.cumulativeSeniority, currencyUnit) },
      { key: "dailyBase", label: `مزد مبنا روزانه (${unitLabel})`, width: 20, value: (r) => formatMoney(r.dailyBaseWage, currencyUnit) },
      { key: "monthly30", label: `مزد مبنا ۳۰ روزه (${unitLabel})`, width: 22, value: (r) => formatMoney(r.monthlyBaseWage30, currencyUnit) },
    ];
  }, [currencyUnit, unitLabel]);

  // Export columns for Tab 2 retroactive table
  const retroExportColumns = useMemo<ExportColumn<RetroactiveDiffRow>[]>(() => {
    const cols: ExportColumn<RetroactiveDiffRow>[] = [
      { key: "year", label: "سال", width: 10, value: (r) => `${formatFaInt(r.year)}${r.isLeapYear ? " (کبیسه)" : ""}` },
      { key: "mult", label: "ضریب افزایش", width: 14, value: (r) => `${formatPercentFa(r.pct)} (×${r.multiplier.toFixed(3)})` },
      { key: "dailyDiff", label: `مابه‌التفاوت روزانه (${unitLabel})`, width: 22, value: (r) => formatMoney(r.dailyDiff, currencyUnit, 2) },
      { key: "days", label: "روز کارکرد", width: 12, value: (r) => formatFaInt(r.daysWorked) },
      { key: "annualDiff", label: `مابه‌التفاوت مزد سالانه (${unitLabel})`, width: 24, value: (r) => formatMoney(r.annualWageDiff, currencyUnit) },
    ];
    if (includeEidi) {
      cols.push({
        key: "eidi",
        label: `مابه‌التفاوت عیدی (${unitLabel})`,
        width: 22,
        value: (r) => formatMoney(r.eidiDiff, currencyUnit),
      });
    }
    return cols;
  }, [currencyUnit, unitLabel, includeEidi]);

  const linkedCaseLabel = useMemo(() => {
    if (!selectedCaseId) return null;
    const found = cases.find((c) => c.id === selectedCaseId);
    return found ? `پرونده ${found.case_number} (${found.authority_name})` : null;
  }, [selectedCaseId, cases]);

  return (
    <section className="content-card space-y-6" aria-label="محاسبه‌گر هوشمند طرح طبقه‌بندی مشاغل و معوقات مزدی">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            محاسبه‌گر هوشمند طرح طبقه‌بندی مشاغل و معوقات مزدی
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            محاسبه دقیق مزد شغل، سنوات تجمیعی، مزد مبنا (گروه‌های ۱ تا ۲۰) و تنزیل معکوس معوقات از سال ۱۳۷۵ با اقلام تبعی و اتصال به پرونده‌ها
          </p>
        </div>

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
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              roundEachYear
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{roundEachYear ? "رند سالانه" : "دقیق اعشاری"}</span>
          </button>

          <button
            type="button"
            onClick={onOpenJobsBank}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
            <span>بانک مشاغل</span>
          </button>

          <button
            type="button"
            onClick={onOpenWageSources}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>منابع مزد</span>
          </button>
        </div>
      </div>

      {/* Transferred Job Context Banner + Article 12 Legal Note */}
      {(transferredContext || selectedJobTitle) && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-blue-950">
              <Briefcase className="h-4 w-4 text-blue-600" aria-hidden="true" />
              <span>
                شغل انتخابی: {selectedJobTitle || `گروه ${formatFaInt(jobGroup)}`}
              </span>
              {selectedJobSector && (
                <span className="text-xs font-medium text-blue-800">({selectedJobSector})</span>
              )}
              <span className="rounded-md bg-blue-600 px-2 py-0.5 text-xs font-bold text-white tabular-nums">
                گروه {formatFaInt(jobGroup)}
              </span>
            </div>
            <p className="text-xs leading-5 text-blue-900/85">
              <strong>نکته حقوقی ماده ۱۲:</strong> عدم وجود شرایط احراز (تحصیلات یا سابقه) مانع از تطبیق کارگر در شغل واقعی مورد تصدی نیست و تجربه مفید جایگزین کمبود مدرک تحصیلی می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedJobTitle("");
              setSelectedJobSector("");
              onClearTransferredContext();
            }}
            className="inline-flex items-center gap-1 self-start rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>حذف انتخاب شغل</span>
          </button>
        </div>
      )}

      {feedback && (
        <div className="form-success" role="status">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="form-error inline-error" role="alert">
          {errorMsg}
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="بخش‌های محاسبه‌گر">
          {(
            [
              { id: "baseWage", label: "محاسبه‌گر حقوق و مزد مبنا", icon: Calculator },
              { id: "retroactive", label: "معوقات و مابه‌التفاوت از ۱۳۷۵", icon: History },
              { id: "saved", label: `محاسبات ذخیره‌شده (${formatFaInt(savedCalculations.length)})`, icon: Archive },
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

        {/* Contextual Export / Report Button */}
        <div className="flex items-center gap-2">
          {activeTab === "baseWage" && (
            <ExportReportButton
              title={`گزارش کارشناسی مزد مبنا و سنوات تجمیعی — گروه ${formatFaInt(jobGroup)}`}
              columns={baseWageExportColumns}
              rows={wageResult.progression}
              filenameBase={`kardad-base-wage-g${jobGroup}-${calcYear}`}
              headerSubtitle={
                [
                  workerName.trim() ? `کارگر: ${workerName.trim()}` : null,
                  selectedJobTitle ? `شغل: ${selectedJobTitle}` : null,
                  linkedCaseLabel,
                  activeCustomTable ? activeCustomTable.sourceName : "جدول رسمی طرح طبقه‌بندی مشاغل",
                ]
                  .filter(Boolean)
                  .join(" · ")
              }
              headerMetrics={[
                { label: "گروه / سال محاسبه", value: `گروه ${formatFaInt(jobGroup)} · سال ${formatFaInt(calcYear)}` },
                { label: "مزد شغل روزانه", value: `${formatMoney(wageResult.jobWage, currencyUnit)} ${unitLabel}` },
                { label: "سنوات تجمیعی روزانه", value: `${formatMoney(wageResult.cumulativeSeniority, currencyUnit)} ${unitLabel}` },
                { label: "مزد مبنا (۳۰ روزه)", value: `${formatMoney(wageResult.monthlyBaseWage30, currencyUnit)} ${unitLabel}` },
              ]}
              headerFirstPageOnly
              buttonLabel="خروجی و چاپ گزارش"
            />
          )}
          {activeTab === "retroactive" && (
            <>
              <button
                type="button"
                onClick={handleExportRetroCsv}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[11px] border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                <span>CSV</span>
              </button>
              <ExportReportButton
                title={`گزارش کارشناسی معوقات مابه‌التفاوت طرح (${formatFaInt(diffStartYear)} تا ${formatFaInt(diffEndYear)})`}
                columns={retroExportColumns}
                rows={retroResult.rows}
                filenameBase={`kardad-retro-diff-${diffStartYear}-${diffEndYear}`}
                headerSubtitle={
                  [
                    workerName.trim() ? `نام کارگر: ${workerName.trim()}` : null,
                    linkedCaseLabel,
                    `روش تنزیل معکوس از سال ${formatFaInt(diffEndYear)} با مابه‌التفاوت روزانه ${formatMoney(retroResult.endYearDailyDiff, currencyUnit, 2)} ${unitLabel}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                }
                headerMetrics={[
                  { label: "مابه‌التفاوت مزد", value: `${formatMoney(retroResult.totalWageDiff, currencyUnit)} ${unitLabel}` },
                  { label: "سنوات پایان کار", value: includeSeverance ? `${formatMoney(retroResult.severanceDiff, currencyUnit)} ${unitLabel}` : "—" },
                  { label: "اضافه‌کاری / تعطیل‌کاری / عیدی", value: `${formatMoney(retroResult.overtimeDiff + retroResult.holidayDiff + retroResult.eidiDiff, currencyUnit)} ${unitLabel}` },
                  { label: "جمع کل مطالبات", value: `${formatMoney(retroResult.grandTotal, currencyUnit)} ${unitLabel}` },
                ]}
                headerFirstPageOnly
                buttonLabel="چاپ و PDF گزارش رسمی"
              />
            </>
          )}
        </div>
      </div>

      {/* Shared Case & Worker Identification Bar (for Tab 1 & Tab 2) */}
      {activeTab !== "saved" && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="calc-worker-name" className="mb-1 block text-xs font-semibold text-slate-700">
              نام و نام خانوادگی کارگر (برای گزارش رسمی)
            </label>
            <input
              id="calc-worker-name"
              type="text"
              maxLength={160}
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              placeholder="مثلاً: علی محمدی"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="calc-case-link" className="mb-1 block text-xs font-semibold text-slate-700">
              اتصال به پرونده کارشناسی (اختیاری)
            </label>
            <select
              id="calc-case-link"
              value={selectedCaseId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">بدون اتصال به پرونده (محاسبه مستقل)</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  پرونده {c.case_number} — {c.authority_name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="calc-save-title" className="mb-1 block text-xs font-semibold text-slate-700">
              عنوان ذخیره در سوابق سرور (اختیاری)
            </label>
            <div className="flex gap-2">
              <input
                id="calc-save-title"
                type="text"
                maxLength={200}
                value={saveTitleInput}
                onChange={(e) => setSaveTitleInput(e.target.value)}
                placeholder="عنوان خودکار در صورت خالی بودن"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              {canManage && (
                <button
                  type="button"
                  disabled={isSavingCalc}
                  onClick={() =>
                    void handleSaveCalculation(activeTab === "baseWage" ? "BASE_WAGE" : "RETROACTIVE_DIFF")
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSavingCalc ? "..." : "ذخیره"}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════ TAB 1: BASE WAGE & CUMULATIVE SENIORITY CALCULATOR ═══════════════ */}
      {activeTab === "baseWage" && (
        <div className="space-y-6">
          {/* Core Parameters */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-12">
              <div className="lg:col-span-2">
                <label htmlFor="bw-calc-year" className="mb-1 block text-xs font-semibold text-slate-700">
                  سال محاسبه
                </label>
                <select
                  id="bw-calc-year"
                  value={calcYear}
                  onChange={(e) => setCalcYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums"
                >
                  {selectableYears1390.map((y) => (
                    <option key={y} value={y}>
                      {formatFaInt(y)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="bw-hire-year" className="mb-1 block text-xs font-semibold text-slate-700">
                  سال استخدام
                </label>
                <select
                  id="bw-hire-year"
                  value={hireYear}
                  onChange={(e) => setHireYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums"
                >
                  {allYearsDesc
                    .filter((y) => y <= calcYear)
                    .map((y) => (
                      <option key={y} value={y}>
                        {formatFaInt(y)}
                      </option>
                    ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="bw-group" className="text-xs font-semibold text-slate-700">
                    گروه شغلی (۱ تا ۲۰)
                  </label>
                  <button
                    type="button"
                    onClick={() => setJobSearchOpen((v) => !v)}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                  >
                    {jobSearchOpen ? "بستن انتخاب شغل" : "انتخاب از بانک مشاغل"}
                  </button>
                </div>
                <select
                  id="bw-group"
                  value={jobGroup}
                  onChange={(e) => setJobGroup(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums"
                >
                  {JOB_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      گروه {formatFaInt(g)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="bw-source" className="mb-1 block text-xs font-semibold text-slate-700">
                  مبنای مزد شغل (ماده ۱۰)
                </label>
                <select
                  id="bw-source"
                  value={tableSource}
                  onChange={(e) => setTableSource(e.target.value as TableSourceMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="OFFICIAL">جدول رسمی طرح هماهنگ</option>
                  <option value="EMPLOYER">جدول مزد کارفرمایان سامانه (ماده ۱۰)</option>
                  <option value="MANUAL_COEFFICIENT">ضریب ریالی دستی (ماده ۱۰)</option>
                  <option value="MANUAL_DIRECT">ورود مستقیم مزد شغل روزانه</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="bw-contract" className="mb-1 block text-xs font-semibold text-slate-700">
                  مزد فعلی قرارداد ({unitLabel}/روز)
                </label>
                <input
                  id="bw-contract"
                  type="text"
                  inputMode="decimal"
                  value={currentContractWageInput}
                  onChange={(e) => setCurrentContractWageInput(e.target.value)}
                  placeholder="اختیاری (تبصره ۱ م۹)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums placeholder:text-xs"
                />
              </div>
            </div>

            {/* 1399 Period Selector */}
            {calcYear === 1399 && (
              <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
                <span className="font-semibold text-slate-700">دوره محاسبه سال ۱۳۹۹ (اصلاحیه تیرماه):</span>
                <button
                  type="button"
                  onClick={() => setIs1399H1(true)}
                  className={`rounded-lg border px-3 py-1.5 font-semibold cursor-pointer ${
                    is1399H1 ? "border-amber-400 bg-amber-50 text-amber-900" : "border-slate-200 text-slate-600"
                  }`}
                >
                  سه‌ماهه اول (فروردین تا خرداد · پایه سنوات ۵۸٬۳۳۳)
                </button>
                <button
                  type="button"
                  onClick={() => setIs1399H1(false)}
                  className={`rounded-lg border px-3 py-1.5 font-semibold cursor-pointer ${
                    !is1399H1 ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-600"
                  }`}
                >
                  نه‌ماهه دوم (تیر تا اسفند · پایه سنوات ۳۳٬۳۳۳)
                </button>
              </div>
            )}

            {/* Inline Quick Job Picker */}
            {jobSearchOpen && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={jobSearchQuery}
                    onChange={(e) => setJobSearchQuery(e.target.value)}
                    placeholder="جستجوی عنوان شغل از بانک مشاغل (مثلاً: راننده، انباردار، نگهبان)..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-9 pl-3 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3 max-h-48 overflow-y-auto">
                  {matchingCatalogJobs.map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => {
                        setJobGroup(job.group);
                        setEntitledGroup(job.group);
                        setSelectedJobTitle(job.title);
                        setSelectedJobSector(job.sector);
                        setJobSearchOpen(false);
                      }}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-right text-xs hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer"
                    >
                      <span className="truncate font-semibold text-slate-800">{job.title}</span>
                      <span className="shrink-0 font-bold text-blue-700 tabular-nums">گروه {formatFaInt(job.group)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Article 10 Extra Controls */}
            {tableSource === "EMPLOYER" && (
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="bw-emp" className="mb-1 block text-xs font-semibold text-slate-700">
                    کارفرمای ثبت‌شده
                  </label>
                  <select
                    id="bw-emp"
                    value={selectedEmployerId}
                    onChange={(e) => setSelectedEmployerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {employers.length === 0 ? (
                      <option value="">کارفرمایی ثبت نشده است</option>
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
                  <label htmlFor="bw-emp-ver" className="mb-1 block text-xs font-semibold text-slate-700">
                    نسخه جدول مزد
                  </label>
                  <select
                    id="bw-emp-ver"
                    value={selectedVersionId}
                    onChange={(e) => setSelectedVersionId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {employerVersions.length === 0 ? (
                      <option value="">جدول مزدی برای این کارفرما یافت نشد</option>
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

            {tableSource === "MANUAL_COEFFICIENT" && (
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="bw-mg1" className="mb-1 block text-xs font-semibold text-slate-700">
                    مزد شغل گروه ۱ کارگاه (ریال)
                  </label>
                  <input
                    id="bw-mg1"
                    type="text"
                    inputMode="decimal"
                    value={manualG1Wage}
                    onChange={(e) => setManualG1Wage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="bw-munit" className="mb-1 block text-xs font-semibold text-slate-700">
                    ضریب ریالی هر واحد امتیاز (ریال)
                  </label>
                  <input
                    id="bw-munit"
                    type="text"
                    inputMode="decimal"
                    value={manualRialPerUnit}
                    onChange={(e) => setManualRialPerUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
            )}

            {tableSource === "MANUAL_DIRECT" && (
              <div className="border-t border-slate-100 pt-3 max-w-sm">
                <label htmlFor="bw-mdirect" className="mb-1 block text-xs font-semibold text-slate-700">
                  مزد شغل روزانه اختصاصی گروه {formatFaInt(jobGroup)} (ریال)
                </label>
                <input
                  id="bw-mdirect"
                  type="text"
                  inputMode="decimal"
                  value={manualDirectJobWage}
                  onChange={(e) => setManualDirectJobWage(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                />
              </div>
            )}
          </div>

          {/* Legal Warnings */}
          {wageResult.article9NoReductionWarning && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3" role="alert">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 text-xs leading-6 text-amber-950">
                <div className="font-bold text-sm">هشدار حقوقی تبصره ۱ ماده ۹ دستورالعمل (ممنوعیت کاهش مزد)</div>
                <p>
                  مزد فعلی قرارداد به میزان{" "}
                  <strong className="tabular-nums">
                    {formatMoney(wageResult.contractSurplusDaily, currencyUnit)} {unitLabel} در روز
                  </strong>{" "}
                  ({formatMoney(wageResult.contractSurplusDaily * 30, currencyUnit)} {unitLabel} در ماه) از مزد مبنای محاسبه‌شده طرح بالاتر است. اجرای طرح طبقه‌بندی مشاغل نباید موجب کاهش مزد یا مزایای مستمر فعلی کارگر شود و مابه‌التفاوت باید به‌صورت «تفاوت تطبیق» حفظ گردد.
                </p>
              </div>
            </div>
          )}

          {wageResult.article10BelowOfficialWarning && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
              <Building2 className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
              <span>
                <strong>توجه (ماده ۱۰):</strong> مزد شغل انتخاب‌شده از جدول کارگاه ({formatMoney(wageResult.jobWage, currencyUnit)} {unitLabel}) کمتر از جدول رسمی طرح هماهنگ ({formatMoney(wageResult.officialJobWage, currencyUnit)} {unitLabel}) است. مطابق ماده ۱۰، جدول بالاتر ملاک عمل خواهد بود.
              </span>
            </div>
          )}

          {wageResult.pre1386FloorApplied && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 flex items-start gap-2.5 text-xs text-blue-900">
              <Info className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" aria-hidden="true" />
              <span>
                <strong>اعمال شرط کف حداقل مزد پیش از ۱۳۸۶:</strong> با توجه به استخدام پیش از سال ۱۳۸۶، در سال‌هایی که مزد ثابت تجمیعی از حداقل مزد قانونی کمتر بوده، ارتقا به کف حداقل مزد سال جدید در شبیه‌سازی اعمال شده است.
              </span>
            </div>
          )}

          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5">
              <div className="text-xs font-semibold text-slate-500">مزد شغل روزانه (گروه {formatFaInt(jobGroup)})</div>
              <div className="text-xl font-bold text-slate-900 tabular-nums">
                {formatMoney(wageResult.jobWage, currencyUnit)}{" "}
                <span className="text-xs font-medium text-slate-500">{unitLabel}</span>
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                ماهانه ۳۰ روزه: <strong className="text-slate-700">{formatMoney(wageResult.jobWage * 30, currencyUnit)}</strong>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5">
              <div className="text-xs font-semibold text-slate-500">
                مزد سنوات تجمیعی ({formatFaInt(wageResult.serviceYears)} سال سابقه)
              </div>
              <div className="text-xl font-bold text-emerald-700 tabular-nums">
                {formatMoney(wageResult.cumulativeSeniority, currencyUnit)}{" "}
                <span className="text-xs font-medium text-emerald-600/80">{unitLabel}</span>
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                ماهانه ۳۰ روزه: <strong className="text-emerald-700">{formatMoney(wageResult.cumulativeSeniority * 30, currencyUnit)}</strong>
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-1.5">
              <div className="text-xs font-semibold text-blue-800">مزد مبنا روزانه (جمع شغل + سنوات)</div>
              <div className="text-xl font-bold text-blue-900 tabular-nums">
                {formatMoney(wageResult.dailyBaseWage, currencyUnit)}{" "}
                <span className="text-xs font-medium text-blue-700">{unitLabel}</span>
              </div>
              <div className="text-[11px] text-blue-900/80 tabular-nums space-y-0.5">
                <div>۳۰ روزه: <strong>{formatMoney(wageResult.monthlyBaseWage30, currencyUnit)}</strong></div>
                <div>۳۱ روزه: {formatMoney(wageResult.monthlyBaseWage31, currencyUnit)} · ۲۹ روزه: {formatMoney(wageResult.monthlyBaseWage29, currencyUnit)}</div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5">
              <div className="text-xs font-semibold text-slate-500">پایه سنوات سال {formatFaInt(calcYear)}</div>
              <div className="text-xl font-bold text-slate-900 tabular-nums">
                {formatMoney(wageResult.currentYearBaseSeniority, currencyUnit)}{" "}
                <span className="text-xs font-medium text-slate-500">{unitLabel}</span>
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                امتیاز گروه: <strong className="text-slate-700">{formatFaInt(wageResult.pointUnits)} از ۱۲۰</strong>
              </div>
            </div>
          </div>

          {/* Interactive SVG Wage Growth Chart */}
          <WageGrowthChart rows={wageResult.progression} currencyUnit={currencyUnit} />

          {/* Year-by-Year Progression Table */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                جدول روند سال‌به‌سال حقوق و سنوات ({formatFaInt(hireYear)} تا {formatFaInt(calcYear)})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEntitledGroup(jobGroup);
                  setDiffStartYear(Math.max(1375, hireYear));
                  setDiffEndYear(calcYear);
                  setDiffHireYearForSen(hireYear);
                  setDiffSourceMode("AUTO_GROUP");
                  setActiveTab("retroactive");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100/70 cursor-pointer"
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span>محاسبه معوقات این شغل</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full border-collapse text-right text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                    <th className="px-3 py-3 text-center">سال</th>
                    <th className="px-3 py-3 text-center">درصد</th>
                    <th className="px-3 py-3">مزد شغل ({unitLabel})</th>
                    <th className="px-3 py-3">پایه سنوات سال ({unitLabel})</th>
                    <th className="px-3 py-3">سنوات تجمیعی ({unitLabel})</th>
                    <th className="px-3 py-3">مزد مبنا روزانه ({unitLabel})</th>
                    <th className="px-3 py-3">مزد مبنا ۳۰ روزه ({unitLabel})</th>
                    <th className="px-3 py-3">یادداشت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {wageResult.progression.map((row) => (
                    <tr
                      key={row.year}
                      className={`hover:bg-slate-50/80 ${row.year === calcYear ? "bg-blue-50/40 font-semibold" : ""}`}
                    >
                      <td className="px-3 py-2.5 text-center font-bold text-slate-900 tabular-nums">
                        {formatFaInt(row.year)}
                      </td>
                      <td className="px-3 py-2.5 text-center text-xs font-semibold text-blue-700 tabular-nums">
                        {formatPercentFa(row.pct)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-800 tabular-nums">
                        {formatMoney(row.jobWage, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 tabular-nums">
                        {formatMoney(row.baseSeniority, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-emerald-700 font-medium tabular-nums">
                        {formatMoney(row.cumulativeSeniority, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-slate-900 tabular-nums">
                        {formatMoney(row.dailyBaseWage, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-blue-700 tabular-nums">
                        {formatMoney(row.monthlyBaseWage30, currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500">
                        {row.note ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════ TAB 2: RETROACTIVE DIFFERENTIAL CALCULATOR (1375+) ═══════════════ */}
      {activeTab === "retroactive" && (
        <div className="space-y-6">
          {/* Differential Parameters */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-12">
              <div className="lg:col-span-2">
                <label htmlFor="rd-start" className="mb-1 block text-xs font-semibold text-slate-700">
                  از سال (شروع معوقات)
                </label>
                <select
                  id="rd-start"
                  value={diffStartYear}
                  onChange={(e) => setDiffStartYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums"
                >
                  {mergedCirculars
                    .filter((c) => c.year <= diffEndYear)
                    .map((c) => (
                      <option key={c.year} value={c.year}>
                        {formatFaInt(c.year)}
                      </option>
                    ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="rd-end" className="mb-1 block text-xs font-semibold text-slate-700">
                  تا سال (پایان معوقات)
                </label>
                <select
                  id="rd-end"
                  value={diffEndYear}
                  onChange={(e) => setDiffEndYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums"
                >
                  {allYearsDesc.map((y) => (
                    <option key={y} value={y}>
                      {formatFaInt(y)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
                <label htmlFor="rd-mode" className="mb-1 block text-xs font-semibold text-slate-700">
                  روش تعیین مابه‌التفاوت روزانه سال پایان ({formatFaInt(diffEndYear)})
                </label>
                <select
                  id="rd-mode"
                  value={diffSourceMode}
                  onChange={(e) => setDiffSourceMode(e.target.value as DiffSourceMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
                >
                  <option value="MANUAL_DAILY">ورود مستقیم مابه‌التفاوت روزانه سال پایان</option>
                  <option value="AUTO_GROUP">محاسبه خودکار از اختلاف گروه پرداختی و استحقاقی</option>
                </select>
              </div>

              {diffSourceMode === "MANUAL_DAILY" ? (
                <div className="lg:col-span-4">
                  <label htmlFor="rd-manual-diff" className="mb-1 block text-xs font-semibold text-slate-700">
                    مابه‌التفاوت روزانه سال {formatFaInt(diffEndYear)} ({unitLabel})
                  </label>
                  <input
                    id="rd-manual-diff"
                    type="text"
                    inputMode="decimal"
                    value={manualEndDailyDiff}
                    onChange={(e) => setManualEndDailyDiff(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 tabular-nums"
                  />
                </div>
              ) : (
                <div className="lg:col-span-4 flex items-end">
                  <div className="w-full rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950 tabular-nums">
                    مابه‌التفاوت روزانه مستخرج ({formatFaInt(diffEndYear)}):{" "}
                    <strong className="text-sm text-emerald-800">
                      {formatMoney(autoDerivedEndDiff.diff, currencyUnit, 2)} {unitLabel}
                    </strong>
                  </div>
                </div>
              )}
            </div>

            {/* Auto-group derivation panel */}
            {diffSourceMode === "AUTO_GROUP" && (
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3.5 sm:grid-cols-2 lg:grid-cols-12">
                <div className="lg:col-span-3">
                  <label htmlFor="rd-paid-mode" className="mb-1 block text-xs font-semibold text-slate-700">
                    مبنای مزد پرداخت‌شده فعلی
                  </label>
                  <select
                    id="rd-paid-mode"
                    value={paidBaselineMode}
                    onChange={(e) => setPaidBaselineMode(e.target.value as PaidBaselineMode)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="GROUP">انتخاب گروه پرداختی فعلی</option>
                    <option value="CUSTOM_WAGE">ورود دستی مزد روزانه پرداختی</option>
                  </select>
                </div>

                {paidBaselineMode === "GROUP" ? (
                  <div className="lg:col-span-2">
                    <label htmlFor="rd-paid-group" className="mb-1 block text-xs font-semibold text-slate-700">
                      گروه پرداختی فعلی
                    </label>
                    <select
                      id="rd-paid-group"
                      value={paidGroup}
                      onChange={(e) => setPaidGroup(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums"
                    >
                      {JOB_GROUPS.map((g) => (
                        <option key={g} value={g}>
                          گروه {formatFaInt(g)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="lg:col-span-2">
                    <label htmlFor="rd-paid-wage" className="mb-1 block text-xs font-semibold text-slate-700">
                      مزد روزانه پرداختی ({unitLabel})
                    </label>
                    <input
                      id="rd-paid-wage"
                      type="text"
                      inputMode="decimal"
                      value={paidDailyWageInput}
                      onChange={(e) => setPaidDailyWageInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                )}

                <div className="lg:col-span-2">
                  <label htmlFor="rd-entitled-group" className="mb-1 block text-xs font-semibold text-slate-700">
                    گروه استحقاقی طرح
                  </label>
                  <select
                    id="rd-entitled-group"
                    value={entitledGroup}
                    onChange={(e) => setEntitledGroup(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums"
                  >
                    {JOB_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        گروه {formatFaInt(g)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="lg:col-span-2">
                  <label htmlFor="rd-hire-sen" className="mb-1 block text-xs font-semibold text-slate-700">
                    سال استخدام (برای سنوات)
                  </label>
                  <select
                    id="rd-hire-sen"
                    value={diffHireYearForSen}
                    disabled={!includeSeniorityDiffInAuto}
                    onChange={(e) => setDiffHireYearForSen(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums disabled:bg-slate-100"
                  >
                    {allYearsDesc
                      .filter((y) => y <= diffEndYear)
                      .map((y) => (
                        <option key={y} value={y}>
                          {formatFaInt(y)}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="lg:col-span-3 flex items-end">
                  <label className="inline-flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSeniorityDiffInAuto}
                      onChange={(e) => setIncludeSeniorityDiffInAuto(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <span>لحاظ مابه‌التفاوت پایه سنوات</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Secondary Entitlements Configuration Panel */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="text-xs font-bold text-slate-800">
              اقلام تبعی قابل محاسبه همراه با مابه‌التفاوت مزد
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              {/* Severance Pay */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSeverance}
                    onChange={(e) => setIncludeSeverance(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>سنوات پایان کار</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!includeSeverance}
                  value={severanceMonthsInput}
                  onChange={(e) => setSeveranceMonthsInput(e.target.value)}
                  placeholder="خودکار از مجموع روزها (یا ماه دستی)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums disabled:bg-slate-100"
                />
                <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                  {includeSeverance ? `${formatMoney(retroResult.severanceDiff, currencyUnit)} ${unitLabel}` : "غیرفعال"}
                </div>
              </div>

              {/* Overtime 1.4x */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeOvertime}
                    onChange={(e) => setIncludeOvertime(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>اضافه‌کاری (ضریب ۱.۴)</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!includeOvertime}
                  value={overtimeHoursInput}
                  onChange={(e) => setOvertimeHoursInput(e.target.value)}
                  placeholder="مجموع ساعات اضافه‌کاری"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums disabled:bg-slate-100"
                />
                <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                  {includeOvertime ? `${formatMoney(retroResult.overtimeDiff, currencyUnit)} ${unitLabel}` : "غیرفعال"}
                </div>
              </div>

              {/* Holiday / Friday */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeHoliday}
                    onChange={(e) => setIncludeHoliday(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>تعطیل‌کاری / جمعه‌کاری</span>
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={!includeHoliday}
                    value={holidayHoursInput}
                    onChange={(e) => setHolidayHoursInput(e.target.value)}
                    placeholder="ساعت"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums disabled:bg-slate-100"
                  />
                  <select
                    disabled={!includeHoliday}
                    value={holidayMultiplier}
                    onChange={(e) => setHolidayMultiplier(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-[11px] disabled:bg-slate-100"
                  >
                    <option value={0.4}>فوق‌العاده ۰.۴</option>
                    <option value={1.4}>تعطیل ۱.۴</option>
                    <option value={1.96}>جمعه+اضافه ۱.۹۶</option>
                  </select>
                </div>
                <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                  {includeHoliday ? `${formatMoney(retroResult.holidayDiff, currencyUnit)} ${unitLabel}` : "غیرفعال"}
                </div>
              </div>

              {/* Eidi 2x - 3x */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeEidi}
                    onChange={(e) => setIncludeEidi(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>عیدی و پاداش (۲ تا ۳ برابر)</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    disabled={!includeEidi}
                    value={eidiMultiplier}
                    onChange={(e) => setEidiMultiplier(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                  >
                    <option value={2}>۲ برابر مزد (۶۰ روز)</option>
                    <option value={2.5}>۲.۵ برابر مزد (۷۵ روز)</option>
                    <option value={3}>۳ برابر مزد (۹۰ روز)</option>
                  </select>
                  <label className="inline-flex shrink-0 items-center gap-1 text-[10px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!includeEidi}
                      checked={applyEidiCap}
                      onChange={(e) => setApplyEidiCap(e.target.checked)}
                      className="h-3.5 w-3.5"
                    />
                    <span>سقف</span>
                  </label>
                </div>
                <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                  {includeEidi ? `${formatMoney(retroResult.eidiDiff, currencyUnit)} ${unitLabel}` : "غیرفعال"}
                </div>
              </div>
            </div>
          </div>

          {/* Grand Total Summary Strip */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1">
              <div className="text-xs font-semibold text-slate-500">جمع کل مابه‌التفاوت مزد</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">
                {formatMoney(retroResult.totalWageDiff, currencyUnit)}{" "}
                <span className="text-xs font-normal text-slate-500">{unitLabel}</span>
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                مجموع کارکرد: {formatFaInt(retroResult.totalDaysWorked)} روز ({retroResult.totalYearsEquivalent.toFixed(2)} سال)
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1">
              <div className="text-xs font-semibold text-slate-500">مابه‌التفاوت سنوات پایان کار</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">
                {formatMoney(retroResult.severanceDiff, currencyUnit)}{" "}
                <span className="text-xs font-normal text-slate-500">{unitLabel}</span>
              </div>
              <div className="text-[11px] text-slate-500 truncate" title={retroResult.severanceFormulaNote}>
                {retroResult.severanceFormulaNote || "محاسبه غیرفعال است"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1">
              <div className="text-xs font-semibold text-slate-500">سایر اقلام تبعی (اضافه‌کاری، تعطیل، عیدی)</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">
                {formatMoney(retroResult.overtimeDiff + retroResult.holidayDiff + retroResult.eidiDiff, currencyUnit)}{" "}
                <span className="text-xs font-normal text-slate-500">{unitLabel}</span>
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                عیدی: {formatMoney(retroResult.eidiDiff, currencyUnit)} · اضافه‌کاری: {formatMoney(retroResult.overtimeDiff, currencyUnit)}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-300 bg-emerald-50/60 p-4 space-y-1">
              <div className="text-xs font-bold text-emerald-900">جمع کل مطالبات کارشناسی</div>
              <div className="text-xl font-extrabold text-emerald-800 tabular-nums">
                {formatMoney(retroResult.grandTotal, currencyUnit)}{" "}
                <span className="text-xs font-semibold text-emerald-700">{unitLabel}</span>
              </div>
              <div className="text-[11px] text-emerald-800/80 tabular-nums">
                بازه {formatFaInt(diffStartYear)} تا {formatFaInt(diffEndYear)} ({formatFaInt(retroResult.rows.length)} سال)
              </div>
            </div>
          </div>

          {/* Backward Deflation Table with Editable Days */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">
                  جدول تنزیل معکوس سال‌به‌سال (Dᵧ₋₁ = Dᵧ ÷ (۱ + rᵧ))
                </h3>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">
                  پیش‌فرض، ۳۶۵ یا ۳۶۶ روز بر اساس سال شمسی است؛ برای تطبیق با فایل مرجع می‌توانید همه سال‌ها را یکجا ۳۶۵ روزه کنید.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCustomDaysByYear(Object.fromEntries(
                    retroResult.rows.map((row) => [row.year, Math.min(row.defaultDays, 365)]),
                  ))}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>۳۶۵ روز برای همه سال‌ها</span>
                </button>
                {Object.keys(customDaysByYear).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCustomDaysByYear({})}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>بازنشانی روزهای پیش‌فرض (۳۶۵/۳۶۶)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full border-collapse text-right text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                    <th className="px-3 py-3 text-center">سال</th>
                    <th className="px-3 py-3 text-center">ضریب افزایش (۱ + r)</th>
                    <th className="px-3 py-3">مابه‌التفاوت روزانه ({unitLabel})</th>
                    <th className="px-3 py-3 text-center w-36">مدت کارکرد (روز)</th>
                    <th className="px-3 py-3">مابه‌التفاوت مزد سالانه ({unitLabel})</th>
                    {includeEidi && <th className="px-3 py-3">مابه‌التفاوت عیدی ({unitLabel})</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {retroResult.rows.map((row) => {
                    const isModified = customDaysByYear[row.year] !== undefined;
                    return (
                      <tr key={row.year} className="hover:bg-slate-50/80">
                        <td className="px-3 py-2.5 text-center font-bold text-slate-900 tabular-nums">
                          {formatFaInt(row.year)}
                          {row.isLeapYear && (
                            <span className="mr-1.5 text-[10px] font-semibold text-amber-700">· کبیسه</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center text-xs font-semibold text-blue-700 tabular-nums">
                          ×{row.multiplier.toFixed(3)} ({formatPercentFa(row.pct)})
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900 tabular-nums">
                          {formatMoney(row.dailyDiff, currencyUnit, 2)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`روز کارکرد سال ${row.year}`}
                            value={String(row.daysWorked)}
                            onChange={(e) => {
                              const cleaned = toEnglishDigits(e.target.value).replace(/[^0-9]/g, "");
                              const parsed = cleaned === "" ? 0 : Math.min(row.defaultDays, Number(cleaned));
                              setCustomDaysByYear((prev) => ({ ...prev, [row.year]: parsed }));
                            }}
                            className={`w-20 rounded-lg border px-2 py-1 text-center text-xs font-semibold tabular-nums focus:border-blue-600 focus:outline-none ${
                              isModified
                                ? "border-blue-400 bg-blue-50/60 text-blue-900"
                                : "border-slate-300 bg-white text-slate-800"
                            }`}
                          />
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-900 tabular-nums">
                          {formatMoney(row.annualWageDiff, currencyUnit)}
                        </td>
                        {includeEidi && (
                          <td className="px-3 py-2.5 font-medium text-emerald-700 tabular-nums">
                            {formatMoney(row.eidiDiff, currencyUnit)}
                            {row.eidiCapped && (
                              <span className="mr-1 text-[10px] text-amber-700">(سقف)</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                    <td colSpan={3} className="px-3 py-3">
                      جمع کل جدول معوقات
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums">
                      {formatFaInt(retroResult.totalDaysWorked)} روز
                    </td>
                    <td className="px-3 py-3 tabular-nums text-blue-800">
                      {formatMoney(retroResult.totalWageDiff, currencyUnit)} {unitLabel}
                    </td>
                    {includeEidi && (
                      <td className="px-3 py-3 tabular-nums text-emerald-800">
                        {formatMoney(retroResult.eidiDiff, currencyUnit)} {unitLabel}
                      </td>
                    )}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════ TAB 3: SAVED SERVER CALCULATIONS ═══════════════ */}
      {activeTab === "saved" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 max-w-sm">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={savedSearch}
                  onChange={(e) => setSavedSearch(e.target.value)}
                  placeholder="جستجو در نام کارگر، شماره پرونده یا عنوان..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-9 pl-3 text-xs"
                />
              </div>
              <select
                value={savedTypeFilter}
                onChange={(e) =>
                  setSavedTypeFilter(e.target.value as "ALL" | "BASE_WAGE" | "RETROACTIVE_DIFF")
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="ALL">همه محاسبات</option>
                <option value="BASE_WAGE">محاسبه حقوق و مزد مبنا</option>
                <option value="RETROACTIVE_DIFF">معوقات و مابه‌التفاوت</option>
              </select>
            </div>

            {savedCalculations.length > 0 && (
              <button
                type="button"
                onClick={handleExportSavedJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>خروجی پشتیبان JSON</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            {isLoadingSaved ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                در حال دریافت فهرست محاسبات ذخیره‌شده از سرور...
              </div>
            ) : filteredSavedCalculations.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-800">
                  {savedCalculations.length === 0
                    ? "هنوز محاسبه‌ای در سرور ذخیره نشده است."
                    : "محاسبه‌ای مطابق با جستجوی شما یافت نشد."}
                </p>
                <p className="text-xs text-slate-500">
                  پس از انجام محاسبه در تب «حقوق و مزد مبنا» یا «معوقات از ۱۳۷۵»، دکمه «ذخیره» را بزنید تا سوابق به‌صورت دائمی و قابل اتصال به پرونده ثبت شوند.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("retroactive")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>شروع اولین محاسبه</span>
                </button>
              </div>
            ) : (
              <table className="w-full border-collapse text-right text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">عنوان و مشخصات</th>
                    <th className="px-3 py-3">نوع محاسبه</th>
                    <th className="px-3 py-3">پرونده متصل</th>
                    <th className="px-3 py-3">بازه / گروه</th>
                    <th className="px-3 py-3">مبلغ کل / مبنا ({unitLabel})</th>
                    <th className="px-3 py-3">ثبت‌کننده و تاریخ</th>
                    <th className="px-3 py-3 text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSavedCalculations.map((item) => {
                    const isConfirming = confirmDeleteId === item.id;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {[item.workerName, item.jobTitle, item.employerName].filter(Boolean).join(" · ") || "—"}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-xs font-semibold">
                          <span
                            className={
                              item.calcType === "RETROACTIVE_DIFF" ? "text-emerald-700" : "text-blue-700"
                            }
                          >
                            {item.calcType === "RETROACTIVE_DIFF" ? "معوقات و مابه‌التفاوت" : "حقوق و مزد مبنا"}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-700">
                          {item.caseNumber ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                              <FolderKanban className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                              <span>{item.caseNumber}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400">مستقل</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600 tabular-nums">
                          {item.startYear && item.endYear
                            ? `${formatFaInt(item.startYear)} تا ${formatFaInt(item.endYear)}`
                            : item.calcYear
                              ? `سال ${formatFaInt(item.calcYear)}`
                              : "—"}
                          {item.jobGroup ? ` · گروه ${formatFaInt(item.jobGroup)}` : ""}
                        </td>
                        <td className="px-3 py-3 font-bold text-slate-900 tabular-nums">
                          {item.summaryTotalRial !== null
                            ? formatMoney(item.summaryTotalRial, currencyUnit)
                            : "—"}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-500">
                          <div>{item.createdByName || "کارشناس"}</div>
                          <div className="tabular-nums">{formatIsoDateFa(item.createdAt)}</div>
                        </td>
                        <td className="px-3 py-3 text-center">
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingCalcId === item.id}
                                onClick={() => void handleDeleteSavedCalculation(item.id)}
                                className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                              >
                                حذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 cursor-pointer"
                              >
                                لغو
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => loadSavedCalculation(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100/80 cursor-pointer"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>بازخوانی</span>
                              </button>
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  title="حذف محاسبه"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
