import { useEffect, useState, type FormEvent } from "react";
import { WageAssessmentTimelineEditor } from "./WageAssessmentTimelineEditor";
import type { WageAssessmentTrackResult } from "./data/wage-assessment-timeline";

type CasePartyLink = {
  id: string;
  party_role: string;
  display_name: string;
  worker_id: string | null;
  employer_id: string | null;
};

type WageAssessment = {
  id: string;
  worker_id: string;
  worker_name: string;
  employer_id: string;
  employer_name: string;
  revision_number: number;
  assessment_date: string;
  status: string;
  current_wage_amount_rial_hundredths: number | null;
  current_wage_unit: "RIAL_PER_DAY" | "RIAL_PER_MONTH";
  current_wage_period_start: string | null;
  current_wage_period_end: string | null;
};

type Readiness = {
  assessmentId: string;
  dataReady: boolean;
  blockers: string[];
  calculationExecutionAvailable: boolean;
  message: string;
  actualPaidBaseline?: {
    complete: boolean;
    eligibleInsuredDays: number;
    coveredInsuredDays: number;
    missingInsuredDays: number;
  };
};

type ReadinessState = { loading: boolean; result?: Readiness; error?: string };

type CalculationTrack = "EMPLOYER_HANDBOOK" | "NATIONAL_SCHEME";
type CalculationState = {
  loading: boolean;
  error?: string;
  results?: Partial<Record<CalculationTrack, WageAssessmentTrackResult>>;
  runIds?: Partial<Record<CalculationTrack, string>>;
  algorithmVersion?: string;
  actualPaidBaselineComplete?: boolean;
  status?: string;
};
type SavedCalculationRun = {
  id: string;
  calculation_track: CalculationTrack;
  algorithm_version: string;
  status: string;
  result_snapshot_json: string | null;
  created_at: string;
};

type EmploymentPeriod = {
  id: string;
  start_date: string;
  end_date: string | null;
  position_title: string | null;
  recorded_job_group: number | null;
  contract_reference: string | null;
  evidence_status: "NEEDS_REVIEW" | "VERIFIED" | "REJECTED";
  evidence_reviewed_at: string | null;
};

type EmploymentState = {
  loading: boolean;
  loaded: boolean;
  periods: EmploymentPeriod[];
  error?: string;
};

type EmploymentDraft = {
  startDate: string;
  endDate: string;
  positionTitle: string;
  recordedJobGroup: string;
  contractReference: string;
  notes: string;
};

function emptyEmploymentDraft(): EmploymentDraft {
  return {
    startDate: "",
    endDate: "",
    positionTitle: "",
    recordedJobGroup: "",
    contractReference: "",
    notes: "",
  };
}

function employmentStatusLabel(status: EmploymentPeriod["evidence_status"]): string {
  if (status === "VERIFIED") return "تأییدشده";
  if (status === "REJECTED") return "ردشده";
  return "نیازمند بازبینی";
}

type Props = {
  caseId: string;
  parties: CasePartyLink[];
  canWrite: boolean;
  readOnly: boolean;
};

const statusLabels: Record<string, string> = {
  DRAFT: "پیش‌نویس",
  NEEDS_REVIEW: "نیازمند بازبینی",
  PARTIALLY_CALCULATED: "محاسبه ناقص",
  COMPLETED: "محاسبه‌شده",
  FINALIZED: "نهایی‌شده",
  CANCELLED: "لغوشده",
};

const trackLabels: Record<string, string> = {
  EMPLOYER_HANDBOOK: "طرح طبقه‌بندی کارفرما",
  NATIONAL_SCHEME: "طرح طبقه‌بندی کشوری",
};

function translateBlocker(code: string): string {
  const [key, track, detail, group] = code.split(":");
  switch (key) {
    case "MISSING_TRACK": return `بازه‌های ${trackLabels[track] ?? "یکی از مسیرهای محاسبه"} ثبت نشده است.`;
    case "MISSING_GROUP": return `گروه ثبت‌شده یا گروه تشخیصی در ${trackLabels[track] ?? "مسیر مربوط"} ناقص است.`;
    case "PERIOD_NOT_LINKED_TO_EMPLOYMENT": return "یکی از بازه‌های گروه‌بندی به دوره اشتغال کارگر متصل نیست.";
    case "PERIOD_NOT_SUPPORTED": return "یک یا چند بازه شغلی هنوز از نظر کارشناس تأیید نشده است.";
    case "OVERLAPPING_PERIODS": return `بازه‌های زمانی در ${trackLabels[track] ?? "مسیر مربوط"} با یکدیگر هم‌پوشانی دارند.`;
    case "MISSING_VERIFIED_EVIDENCE":
      return `مدرک تأییدشده از نوع «${({ PAYSLIP: "فیش حقوقی", EMPLOYMENT_ORDER: "حکم کارگزینی یا انتصاب", SOCIAL_SECURITY_HISTORY: "ریز سوابق بیمه" } as Record<string, string>)[track] ?? track}» وجود ندارد.`;
    case "NO_VERIFIED_PAYSLIP_PERIODS": return "هیچ ردیف فیش حقوقیِ تأییدشده‌ای ثبت نشده است.";
    case "NO_VERIFIED_COMPARABLE_BASE_WAGE": return "مزد پایه قابل‌مقایسه با مبنای روشن در فیش‌ها ثبت نشده است.";
    case "EMPLOYMENT_PERIOD_NOT_VERIFIED": return "دوره اشتغال مورد استفاده هنوز توسط کارشناس تأیید نشده است.";
    case "EMPLOYMENT_PERIOD_ORDER_EVIDENCE_MISSING": return "برای دوره اشتغال، پیوند فعال به حکم کارگزینی یا قرارداد تأییدشده ثبت نشده است.";
    case "NO_VERIFIED_SOCIAL_SECURITY_PERIODS": return "هیچ ردیف تأییدشده‌ای از سوابق بیمه وجود ندارد.";
    case "UNREVIEWED_SOCIAL_SECURITY_ROWS": return "برخی ردیف‌های سوابق بیمه هنوز بازبینی نشده‌اند.";
    case "SERVICE_EVIDENCE_NOT_VERIFIED": return `سند مادر ردیف بیمه ${track ?? ""} تأییدشده نیست.`;
    case "SERVICE_PERIOD_NOT_LINKED_TO_EMPLOYMENT": return "یکی از ردیف‌های سوابق بیمه به دوره اشتغال مربوط متصل نشده است.";
    case "SERVICE_PERIOD_JALALI_YEAR_UNRESOLVED": return "سال شمسی یکی از ردیف‌های سابقه بیمه قابل تشخیص نیست.";
    case "SERVICE_PERIOD_CROSSES_JALALI_YEAR": return "ردیف سابقه بیمه از مرز سال شمسی عبور می‌کند؛ آن را به دو ردیف تقسیم و روزهای بیمه‌شده هر سال را جدا ثبت کنید.";
    case "GROUP_TIMELINE_GAP":
    case "GROUP_TIMELINE_DOES_NOT_COVER_YEAR": return `تاریخچه گروه و نسخه منبع در سال ${detail ?? ""} تمام دوره اشتغال را پوشش نمی‌دهد.`;
    case "GROUP_TIMELINE_OVERLAP": return "بازه‌های گروه‌بندی در تاریخچه اشتغال هم‌پوشانی دارند.";
    case "MULTIPLE_OR_MISSING_EMPLOYMENT_PERIODS_REQUIRE_REVIEW": return "این نسخه برای اجرای خودکار به یک دوره اشتغال پیوسته و تأییدشده نیاز دارد.";
    case "PRE_1386_EMPLOYER_TABLE_TIMELINE_REQUIRES_LEGAL_REVIEW": return "استخدام پیش از سال ۱۳۸۶ به بررسی جداگانه قواعد کف مزد نیاز دارد.";
    case "EMPLOYER_CIRCULAR_MISSING": return `بخشنامه افزایش مزد سال ${track ?? ""} در منابع معتبر سامانه ثبت نشده است.`;
    case "EMPLOYER_SOURCE_DOCUMENT_NOT_VERIFIED": return "سند مبنای نسخه دفترچه کارفرما تأیید نشده است.";
    case "EMPLOYER_WAGE_TABLE_UNIT_INVALID": return "واحد یا مقیاس جدول مزد کارفرما با ریال روزانه سازگار نیست.";
    case "NATIONAL_SOURCE_YEAR_MISSING": return `قاعده سال ${track ?? ""} در نسخه منبع کشوری وجود ندارد.`;
    case "NATIONAL_1399_H1_SOURCE_MISSING": return "جدول مزد ویژه سه‌ماهه اول ۱۳۹۹ در منبع کشوری کامل نیست.";
    case "ASSESSMENT_HAS_CALCULATION_RUNS_CREATE_REVISION": return "برای جلوگیری از تغییر نتیجه قبلی، محاسبه جدید باید در نسخه بازنگری‌شده ارزیابی انجام شود.";
    case "SERVICE_PERIOD_NOT_COVERED_BY_TRACK": return `یکی از ردیف‌های بیمه در ${trackLabels[track] ?? "مسیر مربوط"} بازه گروه‌بندی معتبر ندارد.`;
    case "INTRA_YEAR_TRACK_CHANGE": return `تغییر گروه یا نسخه منبع در میانه سال ${detail ?? ""} رخ داده است؛ این وضعیت هنوز به محاسبه روزشمار نیاز دارد.`;
    case "EMPLOYER_SOURCE_NOT_VERIFIED": return "نسخه دفترچه یا جدول مزد کارفرما تأیید نهایی نشده است.";
    case "EMPLOYER_ANNUAL_COEFFICIENT_OR_BASE_MISSING": return "ضریب سالانه یا مبلغ پایه جدول مزد کارفرما ناقص است.";
    case "EMPLOYER_GROUP_WAGE_ROW_MISSING": return `ردیف مزد گروه ${detail ?? ""} در جدول کارفرما موجود نیست.`;
    case "EMPLOYER_GROUP_SENIORITY_RATE_MISSING": return `نرخ پایه سنوات گروه ${detail ?? ""} در جدول کارفرما موجود نیست.`;
    case "EMPLOYER_SOURCE_OUTSIDE_PERIOD": return "تاریخ اعتبار دفترچه کارفرما تمام بازه انتخاب‌شده را پوشش نمی‌دهد.";
    case "NATIONAL_SOURCE_NOT_VERIFIED": return "نسخه منبع طرح کشوری تأیید یا تصویب نشده است.";
    case "NATIONAL_SOURCE_DOCUMENT_NOT_VERIFIED": return "سند رسمیِ مرجع نسخه کشوری به‌طور مستقل تأیید نشده است.";
    case "NATIONAL_SOURCE_OUTSIDE_PERIOD": return "تاریخ اعتبار منبع کشوری تمام بازه انتخاب‌شده را پوشش نمی‌دهد.";
    case "NATIONAL_SOURCE_DATA_MISSING": return "داده ساختاریافته برای نسخه منبع کشوری ثبت نشده است.";
    case "NATIONAL_SOURCE_DATA_INVALID": return "ساختار داده منبع کشوری با قرارداد معتبر سامانه سازگار نیست.";
    case "NATIONAL_SOURCE_YEAR_MISSING": return `برای سال ${detail ?? ""} داده مزد در منبع کشوری وجود ندارد.`;
    case "NATIONAL_GROUP_WAGE_MISSING": return `مزد شغل گروه ${group ?? "موردنیاز"} در سال ${detail ?? ""} در منبع کشوری ثبت نشده است.`;
    case "NATIONAL_GROUP_SENIORITY_MISSING": return `پایه سنوات گروه ${group ?? "موردنیاز"} در سال ${detail ?? ""} در منبع کشوری ثبت نشده است.`;
    case "NATIONAL_1399_H1_SPLIT_REQUIRED": return "بازه بیمه از مرز پایان سه‌ماهه اول سال ۱۳۹۹ عبور می‌کند و باید به دو بازه جدا شکسته شود.";
    case "NATIONAL_1399_H1_RULE_MISSING": return "اصلاحیه سه‌ماهه اول سال ۱۳۹۹ در نسخه منبع کشوری ثبت نشده است.";
    case "NATIONAL_1399_H1_GROUP_DATA_MISSING": return `داده مزد یا پایه سنوات گروه ${detail ?? "موردنیاز"} برای سه‌ماهه اول سال ۱۳۹۹ ناقص است.`;
    default: return "یک مانع داده‌ای وجود دارد که باید توسط کارشناس بررسی شود.";
  }
}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json() as { error?: string };
    const errors: Record<string, string> = {
      UNAUTHENTICATED: "نشست کاربری معتبر نیست.",
      FORBIDDEN: "دسترسی لازم برای این عملیات وجود ندارد.",
      CASE_NOT_FOUND: "پرونده پیدا نشد یا دسترسی به آن مجاز نیست.",
      WORKER_NOT_IN_CASE: "کارگر به این پرونده متصل نشده است.",
      EMPLOYER_NOT_LINKED_TO_CASE_OR_WORKER: "کارفرما به پرونده یا سابقه اشتغال کارگر متصل نیست.",
      CASE_READ_ONLY: "پرونده بسته یا نهایی شده و امکان تغییر ندارد.",
      EMPLOYMENT_PERIOD_OVERLAP: "بازه با یکی از سوابق اشتغال همین کارگر و کارفرما هم‌پوشانی دارد.",
      EMPLOYMENT_PERIOD_NOT_FOUND: "دوره اشتغال پیدا نشد.",
      VERIFIED_EMPLOYMENT_ORDER_REQUIRED: "برای تأیید این دوره، حکم یا قراردادِ تأییدشده‌ای که تمام بازه را پوشش دهد لازم است.",
    };
    return body.error ? errors[body.error] ?? fallback : fallback;
  } catch {
    return fallback;
  }
}

export function CaseWageAssessmentsPanel({ caseId, parties, canWrite, readOnly }: Props) {
  const [assessments, setAssessments] = useState<WageAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [employerId, setEmployerId] = useState("");
  const [assessmentDate, setAssessmentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [currentWageAmount, setCurrentWageAmount] = useState("");
  const [currentWageUnit, setCurrentWageUnit] = useState<"RIAL_PER_DAY" | "RIAL_PER_MONTH">("RIAL_PER_MONTH");
  const [currentWagePeriodStart, setCurrentWagePeriodStart] = useState("");
  const [currentWagePeriodEnd, setCurrentWagePeriodEnd] = useState("");
  const [readinessByAssessment, setReadinessByAssessment] = useState<Record<string, ReadinessState>>({});
  const [employmentByAssessment, setEmploymentByAssessment] = useState<Record<string, EmploymentState>>({});
  const [employmentDrafts, setEmploymentDrafts] = useState<Record<string, EmploymentDraft>>({});
  const [savingEmploymentByAssessment, setSavingEmploymentByAssessment] = useState<Record<string, boolean>>({});
  const [employmentFeedbackByAssessment, setEmploymentFeedbackByAssessment] = useState<Record<string, string>>({});
  const [calculationByAssessment, setCalculationByAssessment] = useState<Record<string, CalculationState>>({});

  const workerOptions = Array.from(new Map<string, CasePartyLink>(
    parties.filter((party) => party.worker_id).map((party): [string, CasePartyLink] => [party.worker_id!, party]),
  ).values());
  const employerOptions = Array.from(new Map<string, CasePartyLink>(
    parties.filter((party) => party.employer_id && ["RESPONDENT", "THIRD_PARTY"].includes(party.party_role))
      .map((party): [string, CasePartyLink] => [party.employer_id!, party]),
  ).values());

  function restoreCalculationRuns(assessmentId: string, runs: SavedCalculationRun[]): void {
    const restored: Partial<Record<CalculationTrack, WageAssessmentTrackResult>> = {};
    const runIds: Partial<Record<CalculationTrack, string>> = {};
    let actualPaidBaselineComplete = false;
    let savedStatus = "";
    let algorithmVersion = "";
    for (const run of runs) {
      runIds[run.calculation_track] = run.id;
      algorithmVersion = run.algorithm_version || algorithmVersion;
      if (!run.result_snapshot_json) continue;
      try {
        const snapshot = JSON.parse(run.result_snapshot_json) as {
          calculation?: WageAssessmentTrackResult;
          actualPaidBaselineComplete?: boolean;
        };
        if (snapshot.calculation) restored[run.calculation_track] = snapshot.calculation;
        actualPaidBaselineComplete ||= Boolean(snapshot.actualPaidBaselineComplete);
        savedStatus = run.status;
      } catch {
        // Ignore an invalid legacy snapshot; do not make the entire assessment unreadable.
      }
    }
    if (Object.keys(restored).length === 0 && runs.length === 0) {
      setCalculationByAssessment((current) => {
        if (!current[assessmentId]?.results) return current;
        const next = { ...current };
        delete next[assessmentId];
        return next;
      });
      return;
    }
    setCalculationByAssessment((current) => ({
      ...current,
      [assessmentId]: {
        loading: false,
        ...(Object.keys(restored).length ? { results: restored } : {}),
        ...(Object.keys(runIds).length ? { runIds } : {}),
        ...(algorithmVersion ? { algorithmVersion } : {}),
        ...(savedStatus ? { status: savedStatus } : {}),
        actualPaidBaselineComplete,
      },
    }));
  }

  async function loadSavedCalculationRuns(assessmentId: string): Promise<void> {
    try {
      const response = await fetch(`/api/wage-assessments/${encodeURIComponent(assessmentId)}`, { credentials: "same-origin" });
      if (!response.ok) return;
      const body = await response.json() as { calculationRuns?: SavedCalculationRun[] };
      restoreCalculationRuns(assessmentId, body.calculationRuns ?? []);
    } catch {
      // The summary list remains usable when historical calculation details are unavailable.
    }
  }

  async function refreshAssessments(): Promise<void> {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/wage-assessments`, { credentials: "same-origin" });
      if (!response.ok) throw new Error(await readError(response, "دریافت ارزیابی‌های مزد ناموفق بود."));
      const body = await response.json() as { assessments: WageAssessment[] };
      const nextAssessments = body.assessments ?? [];
      setAssessments(nextAssessments);
      void Promise.all(nextAssessments.map((assessment) => loadSavedCalculationRuns(assessment.id)));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "دریافت ارزیابی‌های مزد ناموفق بود.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshAssessments();
    // The case identifier is the resource boundary for this panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId]);

  useEffect(() => {
    if (!workerId && workerOptions.length) setWorkerId(workerOptions[0].worker_id ?? "");
  }, [workerId, workerOptions.length]);

  useEffect(() => {
    if (!employerId && employerOptions.length) setEmployerId(employerOptions[0].employer_id ?? "");
  }, [employerId, employerOptions.length]);

  async function createAssessment(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!workerId || !employerId) return;

    const trimmedWage = currentWageAmount.trim();
    let currentWageAmountRialHundredths: number | undefined;
    if (trimmedWage) {
      const enteredWage = Number(trimmedWage);
      const scaledWage = Math.round(enteredWage * 100);
      if (!Number.isFinite(enteredWage) || enteredWage <= 0 ||
          !Number.isSafeInteger(scaledWage) || scaledWage <= 0) {
        setError("آخرین مزد باید عددی مثبت و قابل ثبت به ریال باشد.");
        return;
      }
      if (!currentWagePeriodStart) {
        setError("برای آخرین مزد، تاریخ شروع اعتبار حکم یا فیش را وارد کنید.");
        return;
      }
      if (currentWagePeriodEnd && currentWagePeriodEnd < currentWagePeriodStart) {
        setError("تاریخ پایان اعتبار آخرین مزد نمی‌تواند قبل از تاریخ شروع باشد.");
        return;
      }
      currentWageAmountRialHundredths = scaledWage;
    } else if (currentWagePeriodStart || currentWagePeriodEnd) {
      setError("برای ثبت بازه اعتبار، مبلغ آخرین مزد را نیز وارد کنید.");
      return;
    }

    setSaving(true);
    setError("");
    setFeedback("");
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/wage-assessments`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId,
          employerId,
          assessmentDate,
          ...(currentWageAmountRialHundredths !== undefined ? {
            currentWageAmountRialHundredths,
            currentWageUnit,
            currentWagePeriodStart,
            ...(currentWagePeriodEnd ? { currentWagePeriodEnd } : {}),
          } : {}),
        }),
      });
      if (!response.ok) throw new Error(await readError(response, "ایجاد ارزیابی مزد انجام نشد."));
      setFeedback("ارزیابی مزد برای این کارگر و کارفرما ایجاد شد.");
      await refreshAssessments();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ایجاد ارزیابی مزد انجام نشد.");
    } finally {
      setSaving(false);
    }
  }

  async function loadEmploymentPeriods(assessmentId: string): Promise<void> {
    setEmploymentByAssessment((current) => ({
      ...current,
      [assessmentId]: { loading: true, loaded: current[assessmentId]?.loaded ?? false, periods: current[assessmentId]?.periods ?? [] },
    }));
    try {
      const response = await fetch(`/api/wage-assessments/${encodeURIComponent(assessmentId)}`, { credentials: "same-origin" });
      if (!response.ok) throw new Error(await readError(response, "دریافت سوابق اشتغال ناموفق بود."));
      const body = await response.json() as {
        employmentPeriods?: EmploymentPeriod[];
        calculationRuns?: SavedCalculationRun[];
      };
      setEmploymentByAssessment((current) => ({
        ...current,
        [assessmentId]: { loading: false, loaded: true, periods: body.employmentPeriods ?? [] },
      }));
      restoreCalculationRuns(assessmentId, body.calculationRuns ?? []);
    } catch (caught) {
      setEmploymentByAssessment((current) => ({
        ...current,
        [assessmentId]: {
          loading: false,
          loaded: current[assessmentId]?.loaded ?? false,
          periods: current[assessmentId]?.periods ?? [],
          error: caught instanceof Error ? caught.message : "دریافت سوابق اشتغال ناموفق بود.",
        },
      }));
    }
  }

  function updateEmploymentDraft(assessmentId: string, changes: Partial<EmploymentDraft>): void {
    setEmploymentDrafts((current) => ({
      ...current,
      [assessmentId]: { ...emptyEmploymentDraft(), ...current[assessmentId], ...changes },
    }));
  }

  async function createEmploymentPeriod(
    assessmentId: string,
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const draft = { ...emptyEmploymentDraft(), ...employmentDrafts[assessmentId] };
    const groupText = draft.recordedJobGroup.trim();
    const recordedJobGroup = groupText ? Number(groupText) : null;
    if (!draft.startDate || (groupText && (!Number.isInteger(recordedJobGroup) || recordedJobGroup! < 1 || recordedJobGroup! > 20))) {
      setEmploymentByAssessment((current) => ({
        ...current,
        [assessmentId]: {
          loading: false,
          loaded: current[assessmentId]?.loaded ?? true,
          periods: current[assessmentId]?.periods ?? [],
          error: "تاریخ شروع و گروه شغلی معتبر (در صورت ثبت) را کنترل کنید.",
        },
      }));
      return;
    }
    setSavingEmploymentByAssessment((current) => ({ ...current, [assessmentId]: true }));
    setEmploymentFeedbackByAssessment((current) => ({ ...current, [assessmentId]: "" }));
    try {
      const response = await fetch(
        `/api/wage-assessments/${encodeURIComponent(assessmentId)}/employment-periods`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            startDate: draft.startDate,
            endDate: draft.endDate || null,
            positionTitle: draft.positionTitle.trim() || null,
            recordedJobGroup,
            contractReference: draft.contractReference.trim() || null,
            notes: draft.notes.trim() || null,
          }),
        },
      );
      if (!response.ok) throw new Error(await readError(response, "ثبت دوره اشتغال انجام نشد."));
      setEmploymentFeedbackByAssessment((current) => ({
        ...current,
        [assessmentId]: "دوره اشتغال ثبت شد و تا بررسی حکم/قرارداد، نیازمند بازبینی باقی می‌ماند.",
      }));
      setEmploymentDrafts((current) => ({ ...current, [assessmentId]: emptyEmploymentDraft() }));
      await loadEmploymentPeriods(assessmentId);
    } catch (caught) {
      setEmploymentByAssessment((current) => ({
        ...current,
        [assessmentId]: {
          loading: false,
          loaded: current[assessmentId]?.loaded ?? true,
          periods: current[assessmentId]?.periods ?? [],
          error: caught instanceof Error ? caught.message : "ثبت دوره اشتغال انجام نشد.",
        },
      }));
    } finally {
      setSavingEmploymentByAssessment((current) => ({ ...current, [assessmentId]: false }));
    }
  }

  async function checkReadiness(assessmentId: string): Promise<void> {
    setReadinessByAssessment((current) => ({ ...current, [assessmentId]: { loading: true } }));
    try {
      const response = await fetch(`/api/wage-assessments/${encodeURIComponent(assessmentId)}/readiness`, { credentials: "same-origin" });
      if (!response.ok) throw new Error(await readError(response, "بررسی آمادگی ارزیابی ناموفق بود."));
      const result = await response.json() as Readiness;
      setReadinessByAssessment((current) => ({ ...current, [assessmentId]: { loading: false, result } }));
    } catch (caught) {
      setReadinessByAssessment((current) => ({
        ...current,
        [assessmentId]: { loading: false, error: caught instanceof Error ? caught.message : "بررسی آمادگی ارزیابی ناموفق بود." },
      }));
    }
  }

  async function runCalculation(assessmentId: string): Promise<void> {
    setCalculationByAssessment((current) => ({
      ...current,
      [assessmentId]: { ...current[assessmentId], loading: true, error: "" },
    }));
    setError("");
    setFeedback("");
    try {
      const response = await fetch(
        `/api/wage-assessments/${encodeURIComponent(assessmentId)}/calculate`,
        { method: "POST", credentials: "same-origin" },
      );
      if (!response.ok) {
        let message = "اجرای محاسبه انجام نشد.";
        try {
          const body = await response.json() as { error?: string; blockers?: string[] };
          if (body.error) message = translateBlocker(body.error);
          if (body.blockers?.length) {
            message += "\n" + body.blockers.map((item) =>
              item.includes(":") ? translateBlocker(item) : item,
            ).join("\n");
          }
        } catch {
          message = await readError(response, message);
        }
        throw new Error(message);
      }
      const result = await response.json() as {
        algorithmVersion: string;
        actualPaidBaselineComplete: boolean;
        runIds: Record<CalculationTrack, string>;
        results: Record<CalculationTrack, WageAssessmentTrackResult>;
        status: string;
      };
      setCalculationByAssessment((current) => ({
        ...current,
        [assessmentId]: {
          loading: false,
          results: result.results,
          runIds: result.runIds,
          algorithmVersion: result.algorithmVersion,
          actualPaidBaselineComplete: result.actualPaidBaselineComplete,
          status: result.status,
        },
      }));
      setFeedback(result.actualPaidBaselineComplete
        ? "محاسبه دو مسیر انجام و در پرونده ثبت شد."
        : "محاسبه دو مسیر ثبت شد؛ برای اختلاف قطعی با پرداخت واقعی، پوشش فیش‌های حقوقی باید کامل شود.");
      await refreshAssessments();
      await loadEmploymentPeriods(assessmentId);
    } catch (caught) {
      setCalculationByAssessment((current) => ({
        ...current,
        [assessmentId]: {
          ...current[assessmentId],
          loading: false,
          error: caught instanceof Error ? caught.message : "اجرای محاسبه انجام نشد.",
        },
      }));
    }
  }

  function formatRialHundredths(value: number | null): string {
    if (value === null || !Number.isFinite(value)) return "—";
    const formatted = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value / 100);
    return `${formatted} ریال`;
  }

  return (
    <section className="question-section case-wage-assessment-section" aria-labelledby="case-wage-assessment-title">
      <div className="card-heading question-section-heading">
        <div>
          <h2 id="case-wage-assessment-title">ارزیابی مابه‌التفاوت مزد کارگر</h2>
          <p>برای هر کارگر و کارفرما، دو مسیر محاسبه مستقل در همین پرونده نگهداری می‌شود.</p>
        </div>
        <span className="question-count">{assessments.length} ارزیابی</span>
      </div>
      {feedback && <div className="form-success" role="status">{feedback}</div>}
      {error && <div className="form-error inline-error" role="alert">{error}</div>}
      {canWrite && !readOnly && (
        workerOptions.length > 0 && employerOptions.length > 0 ? (
          <form className="party-create-form" onSubmit={createAssessment}>
            <div className="party-form-grid">
              <div className="field">
                <label htmlFor="wage-assessment-worker">کارگر</label>
                <select id="wage-assessment-worker" value={workerId} onChange={(event) => setWorkerId(event.target.value)} required>
                  {workerOptions.map((party) => <option key={party.id} value={party.worker_id!}>{party.display_name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="wage-assessment-employer">کارفرما</label>
                <select id="wage-assessment-employer" value={employerId} onChange={(event) => setEmployerId(event.target.value)} required>
                  {employerOptions.map((party) => <option key={party.id} value={party.employer_id!}>{party.display_name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="wage-assessment-date">تاریخ ارزیابی</label>
                <input id="wage-assessment-date" type="date" value={assessmentDate} onChange={(event) => setAssessmentDate(event.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="wage-assessment-current-wage">آخرین مزد مبنای حکم یا فیش (ریال)</label>
                <input
                  id="wage-assessment-current-wage"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="مبلغ آخرین مزد مبنا"
                  value={currentWageAmount}
                  onChange={(event) => setCurrentWageAmount(event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="wage-assessment-current-wage-unit">واحد آخرین مزد</label>
                <select
                  id="wage-assessment-current-wage-unit"
                  value={currentWageUnit}
                  onChange={(event) => setCurrentWageUnit(event.target.value as "RIAL_PER_DAY" | "RIAL_PER_MONTH")}
                >
                  <option value="RIAL_PER_MONTH">ماهانه</option>
                  <option value="RIAL_PER_DAY">روزانه</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="wage-assessment-current-wage-start">شروع اعتبار آخرین مزد</label>
                <input
                  id="wage-assessment-current-wage-start"
                  type="date"
                  value={currentWagePeriodStart}
                  onChange={(event) => setCurrentWagePeriodStart(event.target.value)}
                  required={Boolean(currentWageAmount.trim())}
                />
              </div>
              <div className="field">
                <label htmlFor="wage-assessment-current-wage-end">پایان اعتبار (در صورت وجود)</label>
                <input
                  id="wage-assessment-current-wage-end"
                  type="date"
                  value={currentWagePeriodEnd}
                  onChange={(event) => setCurrentWagePeriodEnd(event.target.value)}
                  min={currentWagePeriodStart || undefined}
                />
              </div>
            </div>
            <p className="privacy-note">
              آخرین مزد برای شناسایی وضعیت فعلی کارگر و اتصال به حکم یا فیش ثبت می‌شود؛
              این مبلغ جای فیش‌های تأییدشده سال‌های گذشته را نمی‌گیرد و به‌تنهایی مبنای پرداخت واقعی در کل دوره نیست.
            </p>
            <div className="form-actions">
              <button className="primary-button action-create-wage-assessment" type="submit" disabled={saving || !workerId || !employerId}>
                {saving ? "در حال ایجاد..." : "ایجاد ارزیابی مزد"}
              </button>
            </div>
          </form>
        ) : (
          <p className="privacy-note">برای ایجاد ارزیابی، ابتدا در بخش طرفین پرونده، شخص را به‌عنوان کارگر و سازمانِ خوانده یا شخص ثالث را به‌عنوان کارفرما ثبت و به پرونده متصل کنید.</p>
        )
      )}
      {!canWrite && !readOnly && <p className="permission-note">برای ایجاد ارزیابی مزد، باید به‌عنوان کارشناس مسئول یا همکار به پرونده تخصیص داشته باشید.</p>}
      {loading ? (
        <div className="inline-loading">در حال دریافت ارزیابی‌ها...</div>
      ) : assessments.length === 0 ? (
        <div className="question-empty">هنوز ارزیابی مزدی برای این پرونده ثبت نشده است.</div>
      ) : (
        <div className="question-list">
          {assessments.map((assessment) => {
            const readiness = readinessByAssessment[assessment.id];
            const calculation = calculationByAssessment[assessment.id];
            return (
              <article className="question-card" key={assessment.id}>
                <div className="question-card-heading">
                  <strong>{assessment.worker_name} · {assessment.employer_name}</strong>
                  <span className={`question-status question-${assessment.status.toLowerCase()}`}>{statusLabels[assessment.status] ?? "وضعیت نامشخص"}</span>
                </div>
                <p className="question-text">نسخه {assessment.revision_number} · تاریخ ارزیابی: {assessment.assessment_date}</p>
                {assessment.current_wage_amount_rial_hundredths !== null && (
                  <p className="privacy-note">
                    آخرین مزد ثبت‌شده: {new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(
                      assessment.current_wage_amount_rial_hundredths / 100,
                    )} ریال {assessment.current_wage_unit === "RIAL_PER_DAY" ? "روزانه" : "ماهانه"}
                    {assessment.current_wage_period_start
                      ? " · معتبر از " + assessment.current_wage_period_start
                      : ""}
                    {assessment.current_wage_period_end
                      ? " تا " + assessment.current_wage_period_end
                      : ""}
                  </p>
                )}
                <div className="form-actions assessment-actions">
                  <button className="secondary-button action-manage-employment" type="button" onClick={() => void loadEmploymentPeriods(assessment.id)} disabled={employmentByAssessment[assessment.id]?.loading}>
                    {employmentByAssessment[assessment.id]?.loading ? "در حال دریافت..." : employmentByAssessment[assessment.id]?.loaded ? "به‌روزرسانی سوابق اشتغال" : "مدیریت سوابق اشتغال"}
                  </button>
                  <button className="secondary-button action-check-readiness" type="button" onClick={() => void checkReadiness(assessment.id)} disabled={readiness?.loading}>
                    {readiness?.loading ? "در حال بررسی..." : "بررسی آمادگی ورودی‌ها"}
                  </button>
                  {canWrite && !readOnly && (
                    <button
                      className="primary-button action-run-wage-calculation"
                      type="button"
                      onClick={() => void runCalculation(assessment.id)}
                      disabled={calculation?.loading || !readiness?.result?.dataReady || !readiness.result.calculationExecutionAvailable || Boolean(calculation?.results)}
                    >
                      {calculation?.loading ? "در حال محاسبه..." : calculation?.results ? "محاسبه ثبت شده" : "اجرای محاسبه دو مسیر"}
                    </button>
                  )}
                </div>
                {employmentByAssessment[assessment.id]?.error && (
                  <div className="form-error inline-error" role="alert">{employmentByAssessment[assessment.id]?.error}</div>
                )}
                {employmentFeedbackByAssessment[assessment.id] && (
                  <div className="form-success" role="status">{employmentFeedbackByAssessment[assessment.id]}</div>
                )}
                {employmentByAssessment[assessment.id]?.loaded && (
                  <div className="employment-history-editor">
                    <div className="employment-history-heading">
                      <strong>سوابق اشتغال این کارگر نزد کارفرما</strong>
                      <span>{employmentByAssessment[assessment.id]?.periods.length.toLocaleString("fa-IR")} بازه</span>
                    </div>
                    {employmentByAssessment[assessment.id]?.periods.length ? (
                      <div className="employment-period-list">
                        {employmentByAssessment[assessment.id]!.periods.map((period) => (
                          <div className="employment-period-row" key={period.id}>
                            <div>
                              <strong>{period.position_title || "عنوان شغلی ثبت نشده"}</strong>
                              <span>گروه ثبت‌شده: {period.recorded_job_group?.toLocaleString("fa-IR") ?? "ثبت نشده"}</span>
                              <span>{period.start_date} تا {period.end_date ?? "ادامه دارد"}</span>
                              {period.contract_reference && <span>مرجع: {period.contract_reference}</span>}
                            </div>
                            <span className={`employment-review-status employment-review-${period.evidence_status.toLowerCase()}`}>
                              {employmentStatusLabel(period.evidence_status)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="privacy-note">هنوز دوره اشتغالی برای این ارزیابی ثبت نشده است.</p>
                    )}
                    {canWrite && !readOnly && (
                      <form className="employment-period-form" onSubmit={(event) => void createEmploymentPeriod(assessment.id, event)}>
                        <h3>افزودن بازه اشتغال</h3>
                        <div className="party-form-grid">
                          <div className="field">
                            <label htmlFor={`employment-start-${assessment.id}`}>تاریخ شروع</label>
                            <input id={`employment-start-${assessment.id}`} type="date" value={employmentDrafts[assessment.id]?.startDate ?? ""} onChange={(event) => updateEmploymentDraft(assessment.id, { startDate: event.target.value })} required />
                          </div>
                          <div className="field">
                            <label htmlFor={`employment-end-${assessment.id}`}>تاریخ پایان (اختیاری)</label>
                            <input id={`employment-end-${assessment.id}`} type="date" value={employmentDrafts[assessment.id]?.endDate ?? ""} onChange={(event) => updateEmploymentDraft(assessment.id, { endDate: event.target.value })} />
                          </div>
                          <div className="field">
                            <label htmlFor={`employment-title-${assessment.id}`}>عنوان شغلی</label>
                            <input id={`employment-title-${assessment.id}`} maxLength={300} value={employmentDrafts[assessment.id]?.positionTitle ?? ""} onChange={(event) => updateEmploymentDraft(assessment.id, { positionTitle: event.target.value })} />
                          </div>
                          <div className="field">
                            <label htmlFor={`employment-group-${assessment.id}`}>گروه ثبت‌شده کارفرما</label>
                            <input id={`employment-group-${assessment.id}`} type="number" min="1" max="20" step="1" value={employmentDrafts[assessment.id]?.recordedJobGroup ?? ""} onChange={(event) => updateEmploymentDraft(assessment.id, { recordedJobGroup: event.target.value })} />
                          </div>
                          <div className="field field-wide">
                            <label htmlFor={`employment-contract-${assessment.id}`}>شماره حکم یا قرارداد</label>
                            <input id={`employment-contract-${assessment.id}`} maxLength={200} value={employmentDrafts[assessment.id]?.contractReference ?? ""} onChange={(event) => updateEmploymentDraft(assessment.id, { contractReference: event.target.value })} />
                          </div>
                          <div className="field field-wide">
                            <label htmlFor={`employment-notes-${assessment.id}`}>توضیحات</label>
                            <textarea id={`employment-notes-${assessment.id}`} rows={2} maxLength={5000} value={employmentDrafts[assessment.id]?.notes ?? ""} onChange={(event) => updateEmploymentDraft(assessment.id, { notes: event.target.value })} />
                          </div>
                        </div>
                        <div className="form-actions">
                          <button className="primary-button" type="submit" disabled={savingEmploymentByAssessment[assessment.id] || !employmentDrafts[assessment.id]?.startDate}>
                            {savingEmploymentByAssessment[assessment.id] ? "در حال ثبت..." : "ثبت دوره اشتغال"}
                          </button>
                        </div>
                        <p className="privacy-note">ثبت این اطلاعات به‌تنهایی اثبات سابقه نیست. تا زمانی که حکم یا قراردادِ دارای بازه کامل به ارزیابی پیوند نخورده و تأیید نشده باشد، دوره برای محاسبه قابل اتکا نخواهد بود.</p>
                      </form>
                    )}
                  </div>
                )}
                <WageAssessmentTimelineEditor
                  assessmentId={assessment.id}
                  canWrite={canWrite}
                  readOnly={readOnly}
                />
                {readiness?.error && <div className="form-error inline-error" role="alert">{readiness.error}</div>}
                {readiness?.result && (
                  <div className="response-panel" role="status">
                    <strong>{readiness.result.dataReady ? "ورودی‌های داده‌ای کامل هستند" : "ورودی‌های ارزیابی هنوز کامل نیستند"}</strong>
                    {readiness.result.blockers.length > 0 && (
                      <ul className="assessment-blocker-list">
                        {readiness.result.blockers.map((blocker) => <li key={blocker}>{translateBlocker(blocker)}</li>)}
                      </ul>
                    )}
                    {readiness.result.actualPaidBaseline && (
                      <p>پوشش فیش برای مقایسه با مزد پرداختی: {readiness.result.actualPaidBaseline.coveredInsuredDays.toLocaleString("fa-IR")} از {readiness.result.actualPaidBaseline.eligibleInsuredDays.toLocaleString("fa-IR")} روز بیمه‌شده</p>
                    )}
                    {!readiness.result.calculationExecutionAvailable && <p className="privacy-note">اتصال موتور نهایی محاسبه و تولید دو خروجی هنوز فعال نشده است؛ این وضعیت فقط آمادگی داده‌ها را نشان می‌دهد.</p>}
                  </div>
                )}
                {calculation?.error && (
                  <div className="form-error inline-error" role="alert" style={{ whiteSpace: "pre-line" }}>
                    {calculation.error}
                  </div>
                )}
                {calculation?.results && (
                  <section className="wage-assessment-calculation-results" aria-label="نتایج محاسبه مابه‌التفاوت">
                    <div className="employment-history-heading">
                      <strong>نتایج محاسبه مابه‌التفاوت</strong>
                      <span>{calculation.algorithmVersion ?? "نسخه ثبت‌شده"}</span>
                    </div>
                    {!calculation.actualPaidBaselineComplete && (
                      <p className="privacy-note">
                        پوشش فیش‌های تأییدشده کامل نیست؛ اختلاف با پرداخت واقعی تا تکمیل مدارک قطعی محسوب نمی‌شود.
                      </p>
                    )}
                    {(["EMPLOYER_HANDBOOK", "NATIONAL_SCHEME"] as const).map((track) => {
                      const result = calculation.results?.[track];
                      if (!result) return null;
                      return (
                        <div className="wage-assessment-track-result" key={track}>
                          <h3>{track === "EMPLOYER_HANDBOOK" ? "مسیر دفترچه اختصاصی کارفرما" : "مسیر طرح کشوری"}</h3>
                          <div className="wage-assessment-result-summary">
                            <div>
                              <span>مزد استحقاقی گروه ثبت‌شده</span>
                              <strong>{formatRialHundredths(result.recordedEntitlementTotalRialHundredths)}</strong>
                            </div>
                            <div>
                              <span>مزد استحقاقی گروه تشخیصی</span>
                              <strong>{formatRialHundredths(result.expertEntitlementTotalRialHundredths)}</strong>
                            </div>
                            <div>
                              <span>اختلاف تشخیصی با گروه ثبت‌شده</span>
                              <strong>{formatRialHundredths(result.expertVsRecordedDifferenceRialHundredths)}</strong>
                            </div>
                            <div>
                              <span>اختلاف با مزد پایه پرداختی</span>
                              <strong>{formatRialHundredths(result.expertVsActualPaidDifferenceRialHundredths)}</strong>
                            </div>
                          </div>
                          <div className="table-scroll wage-assessment-period-table">
                            <table>
                              <thead>
                                <tr>
                                  <th>دوره</th>
                                  <th>گروه شرکت ← تشخیصی</th>
                                  <th>مزد مبنای روزانه شرکت</th>
                                  <th>مزد مبنای روزانه تشخیصی</th>
                                  <th>مزد پایه فیش</th>
                                  <th>اختلاف با پرداخت</th>
                                </tr>
                              </thead>
                              <tbody>
                                {result.periods.map((period) => (
                                  <tr key={period.servicePeriodId}>
                                    <td>
                                      {period.periodStart} تا {period.periodEnd}
                                      <small>{period.insuredDays.toLocaleString("fa-IR")} روز بیمه</small>
                                    </td>
                                    <td>{period.recordedGroup.toLocaleString("fa-IR")} ← {period.expertAssessedGroup.toLocaleString("fa-IR")}</td>
                                    <td>{formatRialHundredths(period.recordedDailyBaseWageRialHundredths)}</td>
                                    <td>{formatRialHundredths(period.expertDailyBaseWageRialHundredths)}</td>
                                    <td>{formatRialHundredths(period.actualPaidDailyBaseWageRialHundredths)}</td>
                                    <td>{formatRialHundredths(period.expertVsActualPaidDifferenceRialHundredths)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {result.warnings.length > 0 && (
                            <ul className="assessment-blocker-list">
                              {result.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                            </ul>
                          )}
                          <p className="privacy-note">
                            این خروجی مربوط به مزد مبنای روزانه و جمع آن در روزهای بیمه‌شده است؛ سنوات تجمیعی با قاعده سالانه موتور محاسبه شده و سایر مزایا هنوز محاسبه نشده‌اند.
                          </p>
                        </div>
                      );
                    })}
                  </section>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}