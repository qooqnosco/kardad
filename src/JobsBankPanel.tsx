import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ExportReportButton, type ExportColumn } from "./ExportReportModal";
import {
  ALL_JOB_GROUPS,
  EDUCATION_LEVELS,
  buildJobCitationText,
  evaluateJobQualification,
  extractJobFamilyBase,
  formatFaNumber,
  formatQualificationsSummary,
  formatSingleQualification,
  nationalJobs75042,
  normalizePersianSearch,
  type EducationLevel,
  type NationalJobQualification,
  type QualificationMatchResult,
} from "./data/nationalJobs75042";
import { toEnglishDigits } from "./utils/validation";

type SortMode = "official" | "group_asc" | "group_desc" | "title_asc";
type SourceFilter = "all" | "official" | "custom";

export interface JobsBankPanelProps {
  canManage: boolean;
  view?: "list" | "create";
  onOpenCreate?: () => void;
  onBackToList?: () => void;
  onSendToCalculator?: (job: {
    title: string;
    sector: string;
    group: number;
    isCustom: boolean;
  }) => void;
}

interface CustomJobApiRecord {
  id: string;
  sector_id: string;
  sector: string;
  row: number;
  title: string;
  group: number;
  qualifications: NationalJobQualification[];
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface UnifiedJobRecord {
  uid: string;
  orderIndex: number;
  displayId: number;
  customId: string | null;
  isCustom: boolean;
  sector_id: string;
  sector: string;
  row: number;
  title: string;
  group: number;
  qualifications: NationalJobQualification[];
  notes: string | null;
}

interface IndexedUnifiedJob {
  job: UnifiedJobRecord;
  searchText: string;
  familyKey: string;
}

interface QualificationDraft {
  localId: string;
  education: EducationLevel;
  experienceYears: string;
}

const OFFICIAL_SECTOR_IDS = new Set(nationalJobs75042.sectors.map((s) => s.id));

const OFFICIAL_UNIFIED_JOBS: readonly UnifiedJobRecord[] = nationalJobs75042.jobs.map((job, idx) => ({
  uid: `official-${job.id}`,
  orderIndex: idx,
  displayId: job.id,
  customId: null,
  isCustom: false,
  sector_id: job.sector_id,
  sector: job.sector,
  row: job.row,
  title: job.title,
  group: job.group,
  qualifications: job.qualifications,
  notes: null,
}));

const JOBS_EXPORT_COLUMNS: readonly ExportColumn<UnifiedJobRecord>[] = [
  { key: "displayId", label: "شناسه", width: 8, value: (item) => item.displayId },
  { key: "row", label: "ردیف بخش", width: 10, value: (item) => item.row },
  { key: "title", label: "عنوان شغل", width: 32, value: (item) => item.title },
  { key: "sector", label: "بخش فعالیت", width: 26, value: (item) => item.sector },
  { key: "group", label: "گروه شغلی", width: 11, value: (item) => item.group },
  {
    key: "qualifications",
    label: "شرایط احراز (تحصیلات و سابقه)",
    width: 44,
    value: (item) => formatQualificationsSummary(item.qualifications),
  },
];

function createEmptyQualificationDraft(education: EducationLevel = "دیپلم", years = "0"): QualificationDraft {
  return {
    localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    education,
    experienceYears: years,
  };
}

function buildSectorSlug(sectorName: string): string {
  const cleaned = normalizePersianSearch(sectorName);
  let hash = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    hash = (hash * 31 + cleaned.charCodeAt(i)) >>> 0;
  }
  return `custom_${hash.toString(36)}`;
}

export function JobsBankPanel({
  canManage,
  view = "list",
  onOpenCreate,
  onBackToList,
  onSendToCalculator,
}: JobsBankPanelProps) {
  const [customJobs, setCustomJobs] = useState<CustomJobApiRecord[]>([]);
  const [isLoadingCustom, setIsLoadingCustom] = useState(true);
  const [listFeedback, setListFeedback] = useState("");
  const [listError, setListError] = useState("");

  // List filters
  const [selectedSectorId, setSelectedSectorId] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<string>("all");
  const [sortMode, setSortMode] = useState<SortMode>("official");

  // Qualification matcher state
  const [workerEducation, setWorkerEducation] = useState<EducationLevel | "">("");
  const [workerExperienceInput, setWorkerExperienceInput] = useState<string>("0");
  const [onlyQualified, setOnlyQualified] = useState(false);

  // Interactive row states
  const [expandedJobUid, setExpandedJobUid] = useState<string | null>(null);
  const [copiedJobUid, setCopiedJobUid] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(true);

  // Create / Edit manual job form state
  const [editingJob, setEditingJob] = useState<CustomJobApiRecord | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formSectorChoice, setFormSectorChoice] = useState<string>(nationalJobs75042.sectors[0]?.id ?? "general_services");
  const [formCustomSectorName, setFormCustomSectorName] = useState("");
  const [formGroup, setFormGroup] = useState<string>("7");
  const [formRowNumber, setFormRowNumber] = useState<string>("");
  const [formQualifications, setFormQualifications] = useState<QualificationDraft[]>(() => [
    createEmptyQualificationDraft("دیپلم", "0"),
  ]);
  const [formNotes, setFormNotes] = useState("");
  const [formError, setFormError] = useState("");
  const [isSavingForm, setIsSavingForm] = useState(false);

  const isFormMode = (view === "create" && canManage) || (editingJob !== null && canManage);

  useEffect(() => {
    let active = true;
    setIsLoadingCustom(true);
    void fetch("/api/custom-jobs", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { jobs?: CustomJobApiRecord[] };
        if (active && Array.isArray(data.jobs)) {
          setCustomJobs(data.jobs);
        }
      })
      .catch(() => {
        // Keep official 221-job dataset usable even if network glitches
      })
      .finally(() => {
        if (active) setIsLoadingCustom(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Reset form cleanly when navigating via sidebar to "شغل جدید"
  useEffect(() => {
    if (view === "create") {
      setEditingJob(null);
      resetFormFields();
    }
  }, [view]);

  function resetFormFields() {
    setFormTitle("");
    setFormSectorChoice(nationalJobs75042.sectors[0]?.id ?? "general_services");
    setFormCustomSectorName("");
    setFormGroup("7");
    setFormRowNumber("");
    setFormQualifications([createEmptyQualificationDraft("دیپلم", "0")]);
    setFormNotes("");
    setFormError("");
  }

  function startEditCustomJob(job: CustomJobApiRecord) {
    setEditingJob(job);
    setFormTitle(job.title);
    if (OFFICIAL_SECTOR_IDS.has(job.sector_id)) {
      setFormSectorChoice(job.sector_id);
      setFormCustomSectorName("");
    } else {
      setFormSectorChoice("__custom__");
      setFormCustomSectorName(job.sector);
    }
    setFormGroup(String(job.group));
    setFormRowNumber(String(job.row));
    setFormQualifications(
      job.qualifications.length > 0
        ? job.qualifications.map((q) => createEmptyQualificationDraft(q.education, String(q.experience_years)))
        : [createEmptyQualificationDraft("دیپلم", "0")],
    );
    setFormNotes(job.notes || "");
    setFormError("");
    setListFeedback("");
    setListError("");
  }

  function closeFormAndReturn() {
    setEditingJob(null);
    resetFormFields();
    onBackToList?.();
  }

  function addQualificationRow() {
    if (formQualifications.length >= 10) return;
    setFormQualifications((prev) => [...prev, createEmptyQualificationDraft("فوق دیپلم", "0")]);
  }

  function removeQualificationRow(localId: string) {
    setFormQualifications((prev) => (prev.length <= 1 ? prev : prev.filter((item) => item.localId !== localId)));
  }

  function updateQualificationRow(localId: string, patch: Partial<QualificationDraft>) {
    setFormQualifications((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
    );
  }

  async function handleSubmitManualJob(event: FormEvent) {
    event.preventDefault();
    if (!canManage || isSavingForm) return;
    setFormError("");

    const trimmedTitle = formTitle.trim();
    if (trimmedTitle.length < 2) {
      setFormError("عنوان شغل باید حداقل ۲ کاراکتر باشد.");
      return;
    }

    let sectorId = formSectorChoice;
    let sectorName = "";
    if (formSectorChoice === "__custom__") {
      sectorName = formCustomSectorName.trim();
      if (sectorName.length < 2) {
        setFormError("نام بخش فعالیت اختصاصی را وارد کنید.");
        return;
      }
      sectorId = buildSectorSlug(sectorName);
    } else {
      const matchedSector = nationalJobs75042.sectors.find((s) => s.id === formSectorChoice);
      if (!matchedSector) {
        setFormError("بخش فعالیت معتبر نیست.");
        return;
      }
      sectorName = matchedSector.name;
    }

    const parsedGroup = Number.parseInt(toEnglishDigits(formGroup), 10);
    if (!Number.isInteger(parsedGroup) || parsedGroup < 1 || parsedGroup > 20) {
      setFormError("گروه شغلی باید عددی بین ۱ تا ۲۰ باشد.");
      return;
    }

    const rowCleaned = toEnglishDigits(formRowNumber).trim();
    let parsedRow: number | undefined;
    if (rowCleaned !== "") {
      const n = Number.parseInt(rowCleaned, 10);
      if (!Number.isInteger(n) || n < 1 || n > 9999) {
        setFormError("شماره ردیف باید عدد صحیح مثبت (۱ تا ۹۹۹۹) باشد.");
        return;
      }
      parsedRow = n;
    }

    const parsedQualifications: NationalJobQualification[] = [];
    for (const draft of formQualifications) {
      const expStr = toEnglishDigits(draft.experienceYears).replace(/[^0-9]/g, "");
      const expNum = expStr === "" ? 0 : Number.parseInt(expStr, 10);
      if (!Number.isInteger(expNum) || expNum < 0 || expNum > 40) {
        setFormError("سابقه کار در شرایط احراز باید عددی بین ۰ تا ۴۰ سال باشد.");
        return;
      }
      parsedQualifications.push({
        education: draft.education,
        experience_years: expNum,
      });
    }

    if (parsedQualifications.length === 0) {
      setFormError("حداقل یک ترکیب شرایط احراز (مدرک تحصیلی و سابقه) وارد کنید.");
      return;
    }

    setIsSavingForm(true);
    try {
      const payload = {
        title: trimmedTitle,
        sectorId,
        sectorName,
        ...(parsedRow !== undefined ? { rowNumber: parsedRow } : {}),
        jobGroup: parsedGroup,
        qualifications: parsedQualifications,
        ...(formNotes.trim() ? { notes: formNotes.trim() } : {}),
      };

      const isEditing = editingJob !== null;
      const url = isEditing ? `/api/custom-jobs/${encodeURIComponent(editingJob.id)}` : "/api/custom-jobs";
      const response = await fetch(url, {
        method: isEditing ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as {
        job?: CustomJobApiRecord;
        error?: string;
      };

      if (!response.ok || !data.job) {
        if (response.status === 403) {
          setFormError("شما مجوز ثبت یا ویرایش شغل در بانک مشاغل را ندارید.");
        } else if (response.status === 422) {
          setFormError("اطلاعات واردشده معتبر نیست؛ فیلدها را بررسی کنید.");
        } else {
          setFormError("ذخیره شغل انجام نشد. دوباره تلاش کنید.");
        }
        return;
      }

      const savedJob = data.job;
      if (isEditing) {
        setCustomJobs((prev) => prev.map((item) => (item.id === savedJob.id ? savedJob : item)));
        setListFeedback(`شغل «${savedJob.title}» با موفقیت ویرایش شد.`);
      } else {
        setCustomJobs((prev) => [savedJob, ...prev]);
        setListFeedback(`شغل «${savedJob.title}» در بخش «${savedJob.sector}» ثبت شد.`);
      }
      setListError("");
      setEditingJob(null);
      resetFormFields();
      onBackToList?.();
    } catch {
      setFormError("خطا در ارتباط با سرور هنگام ذخیره شغل.");
    } finally {
      setIsSavingForm(false);
    }
  }

  async function handleDeleteCustomJob(job: CustomJobApiRecord) {
    if (!canManage || deletingId) return;
    setDeletingId(job.id);
    setListError("");
    setListFeedback("");
    try {
      const response = await fetch(`/api/custom-jobs/${encodeURIComponent(job.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!response.ok) {
        setListError("حذف شغل انجام نشد. دوباره تلاش کنید.");
        return;
      }
      setCustomJobs((prev) => prev.filter((item) => item.id !== job.id));
      setConfirmDeleteId(null);
      setExpandedJobUid((current) => (current === `custom-${job.id}` ? null : current));
      setListFeedback(`شغل «${job.title}» از بانک مشاغل حذف شد.`);
    } catch {
      setListError("خطا در ارتباط با سرور هنگام حذف شغل.");
    } finally {
      setDeletingId(null);
    }
  }

  // Combine official 221 jobs + manually added jobs
  const allUnifiedJobs = useMemo<UnifiedJobRecord[]>(() => {
    const baseCount = OFFICIAL_UNIFIED_JOBS.length;
    const customUnified: UnifiedJobRecord[] = customJobs.map((job, idx) => ({
      uid: `custom-${job.id}`,
      orderIndex: baseCount + idx,
      displayId: baseCount + idx + 1,
      customId: job.id,
      isCustom: true,
      sector_id: job.sector_id,
      sector: job.sector,
      row: job.row,
      title: job.title,
      group: job.group,
      qualifications: job.qualifications,
      notes: job.notes,
    }));
    // Show newly created custom jobs at the end in official sort (or filterable via sourceFilter)
    return [...OFFICIAL_UNIFIED_JOBS, ...customUnified];
  }, [customJobs]);

  const indexedJobs = useMemo<IndexedUnifiedJob[]>(
    () =>
      allUnifiedJobs.map((job) => ({
        job,
        searchText: normalizePersianSearch(
          `${job.title} ${job.sector} ${job.row} ${job.displayId} گروه ${job.group} ${job.notes ?? ""} ${job.qualifications
            .map((q) => `${q.education} ${q.experience_years}`)
            .join(" ")}`,
        ),
        familyKey: extractJobFamilyBase(job.title),
      })),
    [allUnifiedJobs],
  );

  const jobsByFamily = useMemo(() => {
    const map = new Map<string, UnifiedJobRecord[]>();
    for (const item of indexedJobs) {
      const key = `${item.job.sector_id}::${item.familyKey}`;
      const existing = map.get(key);
      if (existing) {
        existing.push(item.job);
      } else {
        map.set(key, [item.job]);
      }
    }
    return map;
  }, [indexedJobs]);

  // Dynamic sectors list (6 official sectors with live combined counts + any custom sectors)
  const sectorsWithCounts = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const sector of nationalJobs75042.sectors) {
      counts.set(sector.id, { id: sector.id, name: sector.name, count: 0 });
    }
    for (const job of allUnifiedJobs) {
      const existing = counts.get(job.sector_id);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(job.sector_id, { id: job.sector_id, name: job.sector, count: 1 });
      }
    }
    return Array.from(counts.values());
  }, [allUnifiedJobs]);

  const availableGroups = useMemo(() => {
    const groupSet = new Set<number>();
    for (const job of allUnifiedJobs) groupSet.add(job.group);
    return Array.from(groupSet).sort((a, b) => a - b);
  }, [allUnifiedJobs]);

  const workerExperienceYears = useMemo(() => {
    const cleaned = toEnglishDigits(workerExperienceInput).replace(/[^0-9]/g, "");
    if (!cleaned) return 0;
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.min(parsed, 50);
  }, [workerExperienceInput]);

  const isMatcherActive = workerEducation !== "";
  const normalizedSearch = useMemo(() => normalizePersianSearch(searchQuery), [searchQuery]);

  const filteredEntries = useMemo(() => {
    const groupNumber = selectedGroup === "all" ? null : Number(selectedGroup);
    const results: Array<{
      job: UnifiedJobRecord;
      familyKey: string;
      match: QualificationMatchResult | null;
    }> = [];

    for (const item of indexedJobs) {
      if (sourceFilter === "official" && item.job.isCustom) continue;
      if (sourceFilter === "custom" && !item.job.isCustom) continue;
      if (selectedSectorId !== "all" && item.job.sector_id !== selectedSectorId) continue;
      if (groupNumber !== null && item.job.group !== groupNumber) continue;
      if (normalizedSearch && !item.searchText.includes(normalizedSearch)) continue;

      const match = isMatcherActive
        ? evaluateJobQualification(item.job.qualifications, workerEducation, workerExperienceYears)
        : null;

      if (isMatcherActive && onlyQualified && match && !match.qualified) continue;

      results.push({
        job: item.job,
        familyKey: item.familyKey,
        match,
      });
    }

    if (sortMode === "group_asc") {
      results.sort((a, b) => a.job.group - b.job.group || a.job.orderIndex - b.job.orderIndex);
    } else if (sortMode === "group_desc") {
      results.sort((a, b) => b.job.group - a.job.group || a.job.orderIndex - b.job.orderIndex);
    } else if (sortMode === "title_asc") {
      results.sort((a, b) => a.job.title.localeCompare(b.job.title, "fa"));
    }

    return results;
  }, [
    indexedJobs,
    sourceFilter,
    selectedSectorId,
    selectedGroup,
    normalizedSearch,
    isMatcherActive,
    workerEducation,
    workerExperienceYears,
    onlyQualified,
    sortMode,
  ]);

  const stats = useMemo(() => {
    if (filteredEntries.length === 0) {
      return {
        minGroup: null as number | null,
        maxGroup: null as number | null,
        qualifiedCount: 0,
        highestQualifiedGroup: null as number | null,
      };
    }

    let minGroup = Infinity;
    let maxGroup = -Infinity;
    let qualifiedCount = 0;
    let highestQualifiedGroup: number | null = null;

    for (const entry of filteredEntries) {
      if (entry.job.group < minGroup) minGroup = entry.job.group;
      if (entry.job.group > maxGroup) maxGroup = entry.job.group;
      if (entry.match?.qualified) {
        qualifiedCount += 1;
        if (highestQualifiedGroup === null || entry.job.group > highestQualifiedGroup) {
          highestQualifiedGroup = entry.job.group;
        }
      }
    }

    return {
      minGroup,
      maxGroup,
      qualifiedCount,
      highestQualifiedGroup,
    };
  }, [filteredEntries]);

  const activeSectorName = useMemo(() => {
    if (selectedSectorId === "all") return "همه بخش‌ها";
    return sectorsWithCounts.find((s) => s.id === selectedSectorId)?.name ?? "همه بخش‌ها";
  }, [selectedSectorId, sectorsWithCounts]);

  const hasActiveFilters =
    selectedSectorId !== "all" ||
    sourceFilter !== "all" ||
    searchQuery.trim() !== "" ||
    selectedGroup !== "all" ||
    sortMode !== "official" ||
    isMatcherActive;

  function resetAllFilters() {
    setSelectedSectorId("all");
    setSourceFilter("all");
    setSearchQuery("");
    setSelectedGroup("all");
    setSortMode("official");
    setWorkerEducation("");
    setWorkerExperienceInput("0");
    setOnlyQualified(false);
  }

  async function handleCopyCitation(job: UnifiedJobRecord) {
    const text = buildJobCitationText(job, job.isCustom);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedJobUid(job.uid);
      window.setTimeout(() => {
        setCopiedJobUid((current) => (current === job.uid ? null : current));
      }, 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  }

  const exportRows = useMemo(() => filteredEntries.map((entry) => entry.job), [filteredEntries]);

  const exportMetrics = useMemo(() => {
    const metrics: Array<{ label: string; value: string }> = [
      { label: "بخش انتخابی", value: activeSectorName },
      { label: "تعداد مشاغل", value: `${formatFaNumber(filteredEntries.length)} شغل` },
    ];
    if (selectedGroup !== "all") {
      metrics.push({ label: "فیلتر گروه", value: `گروه ${formatFaNumber(Number(selectedGroup))}` });
    }
    if (isMatcherActive) {
      metrics.push({
        label: "تطبیق شرایط احراز",
        value: `${workerEducation} · ${formatFaNumber(workerExperienceYears)} سال سابقه`,
      });
    }
    return metrics;
  }, [
    activeSectorName,
    filteredEntries.length,
    selectedGroup,
    isMatcherActive,
    workerEducation,
    workerExperienceYears,
  ]);

  // ── Manual Job Create / Edit Form View ──
  if (isFormMode) {
    const isEditing = editingJob !== null;
    return (
      <section className="content-card space-y-6" aria-label={isEditing ? "ویرایش شغل دستی" : "تعریف شغل جدید"}>
        <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              {isEditing ? "ویرایش شغل ثبت‌شده" : "تعریف دستی شغل جدید"}
            </h2>
            <p className="text-sm text-slate-600">
              شغل جدید به بانک مشاغل اضافه می‌شود و در جستجو، تطبیق شرایط احراز و خروجی‌های سامانه در دسترس خواهد بود.
            </p>
          </div>
          <button
            type="button"
            onClick={closeFormAndReturn}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            <span>بازگشت به بانک مشاغل</span>
          </button>
        </div>

        {formError && (
          <div className="form-error inline-error" role="alert">
            {formError}
          </div>
        )}

        <form onSubmit={(event) => void handleSubmitManualJob(event)} className="space-y-6">
          {/* Core Job Specs */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-6">
              <label htmlFor="manual-job-title" className="mb-1.5 block text-xs font-semibold text-slate-700">
                عنوان شغل *
              </label>
              <input
                id="manual-job-title"
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={formTitle}
                onChange={(event) => setFormTitle(event.target.value)}
                placeholder="مثلاً: تکنسین تأسیسات برودتی - ۱"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="manual-job-group" className="mb-1.5 block text-xs font-semibold text-slate-700">
                گروه شغلی *
              </label>
              <select
                id="manual-job-group"
                value={formGroup}
                onChange={(event) => setFormGroup(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              >
                {ALL_JOB_GROUPS.map((group) => (
                  <option key={group} value={String(group)}>
                    گروه {formatFaNumber(group)}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="manual-job-row" className="mb-1.5 block text-xs font-semibold text-slate-700">
                ردیف در بخش (اختیاری)
              </label>
              <input
                id="manual-job-row"
                type="text"
                inputMode="numeric"
                value={formRowNumber}
                onChange={(event) => setFormRowNumber(event.target.value)}
                placeholder="خودکار"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className={formSectorChoice === "__custom__" ? "md:col-span-6" : "md:col-span-12"}>
              <label htmlFor="manual-job-sector" className="mb-1.5 block text-xs font-semibold text-slate-700">
                بخش فعالیت *
              </label>
              <select
                id="manual-job-sector"
                value={formSectorChoice}
                onChange={(event) => setFormSectorChoice(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              >
                {nationalJobs75042.sectors.map((sector) => (
                  <option key={sector.id} value={sector.id}>
                    {sector.name}
                  </option>
                ))}
                <option value="__custom__">بخش جدید / اختصاصی...</option>
              </select>
            </div>

            {formSectorChoice === "__custom__" && (
              <div className="md:col-span-6">
                <label htmlFor="manual-job-custom-sector" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  نام بخش اختصاصی *
                </label>
                <input
                  id="manual-job-custom-sector"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={formCustomSectorName}
                  onChange={(event) => setFormCustomSectorName(event.target.value)}
                  placeholder="مثلاً: خدمات فنی و مهندسی اختصاصی"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}
          </div>

          {/* Qualification Paths */}
          <div className="space-y-3 border-t border-slate-200/80 pt-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">شرایط احراز (تحصیلات و سابقه کار) *</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  دارا بودن تنها یکی از ترکیب‌های زیر برای احراز این طبقه شغلی کافی است.
                </p>
              </div>
              <button
                type="button"
                onClick={addQualificationRow}
                disabled={formQualifications.length >= 10}
                className="inline-flex items-center gap-1.5 self-start rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100/70 disabled:opacity-45 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>افزودن ترکیب جایگزین</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {formQualifications.map((draft, index) => (
                <div
                  key={draft.localId}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-6">
                    <label
                      htmlFor={`qual-edu-${draft.localId}`}
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      ترکیب {formatFaNumber(index + 1)} — مدرک تحصیلی
                    </label>
                    <select
                      id={`qual-edu-${draft.localId}`}
                      value={draft.education}
                      onChange={(event) =>
                        updateQualificationRow(draft.localId, {
                          education: event.target.value as EducationLevel,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    >
                      {EDUCATION_LEVELS.map((level) => (
                        <option key={level} value={level}>
                          {level}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor={`qual-exp-${draft.localId}`}
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      حداقل سابقه کار مرتبط (سال)
                    </label>
                    <input
                      id={`qual-exp-${draft.localId}`}
                      type="text"
                      inputMode="numeric"
                      value={draft.experienceYears}
                      onChange={(event) =>
                        updateQualificationRow(draft.localId, { experienceYears: event.target.value })
                      }
                      placeholder="۰"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    />
                  </div>

                  <div className="sm:col-span-2 flex sm:justify-end">
                    <button
                      type="button"
                      onClick={() => removeQualificationRow(draft.localId)}
                      disabled={formQualifications.length <= 1}
                      aria-label="حذف این ترکیب"
                      className="inline-flex h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Optional Notes / Duties */}
          <div className="border-t border-slate-200/80 pt-5">
            <label htmlFor="manual-job-notes" className="mb-1.5 block text-xs font-semibold text-slate-700">
              توضیحات یا خلاصه وظایف شغل (اختیاری)
            </label>
            <textarea
              id="manual-job-notes"
              rows={3}
              maxLength={600}
              value={formNotes}
              onChange={(event) => setFormNotes(event.target.value)}
              placeholder="شرح مختصر وظایف یا مستند مرجع این عنوان شغلی..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          {/* Form Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200/80 pt-5">
            <button
              type="button"
              onClick={closeFormAndReturn}
              disabled={isSavingForm}
              className="secondary-button action-cancel"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={isSavingForm || formTitle.trim().length < 2}
              className="primary-button action-save"
            >
              {isSavingForm
                ? "در حال ذخیره..."
                : isEditing
                  ? "ذخیره تغییرات شغل"
                  : "ثبت شغل در بانک مشاغل"}
            </button>
          </div>
        </form>
      </section>
    );
  }

  // ── Main Jobs Bank List View ──
  return (
    <section className="content-card space-y-6" aria-label="بانک مشاغل دستورالعمل ۷۵۰۴۲">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            بانک مشاغل طرح طبقه‌بندی
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            {nationalJobs75042.metadata.source}
            {customJobs.length > 0 && (
              <span> · به همراه {formatFaNumber(customJobs.length)} شغل ثبت‌شده به‌صورت دستی</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          {canManage && onOpenCreate && (
            <button
              type="button"
              onClick={() => {
                setEditingJob(null);
                resetFormFields();
                onOpenCreate();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[11px] bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>تعریف شغل جدید</span>
            </button>
          )}
          <ExportReportButton
            title="فهرست بانک مشاغل (دستورالعمل ۷۵۰۴۲)"
            columns={JOBS_EXPORT_COLUMNS}
            rows={exportRows}
            filenameBase="kardad-jobs-bank-75042"
            headerSubtitle={nationalJobs75042.metadata.source}
            headerMetrics={exportMetrics}
            headerFirstPageOnly
            buttonLabel="خروجی و چاپ"
            disabled={exportRows.length === 0}
          />
        </div>
      </div>

      {listFeedback && (
        <div className="form-success" role="status">
          {listFeedback}
        </div>
      )}
      {listError && (
        <div className="form-error inline-error" role="alert">
          {listError}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-4 border-b border-slate-200/80 pb-5 sm:grid-cols-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500">مشاغل نمایش‌داده‌شده</div>
          <div className="text-lg font-bold text-slate-900 tabular-nums">
            {formatFaNumber(filteredEntries.length)}
            <span className="mr-1.5 text-xs font-normal text-slate-500">
              از {formatFaNumber(allUnifiedJobs.length)}
            </span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500">بخش‌های فعال</div>
          <div className="text-lg font-bold text-slate-900 tabular-nums">
            {selectedSectorId === "all"
              ? `${formatFaNumber(sectorsWithCounts.length)} بخش`
              : activeSectorName}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500">بازه گروه شغلی</div>
          <div className="text-lg font-bold text-slate-900 tabular-nums">
            {stats.minGroup !== null && stats.maxGroup !== null
              ? stats.minGroup === stats.maxGroup
                ? `گروه ${formatFaNumber(stats.minGroup)}`
                : `گروه ${formatFaNumber(stats.minGroup)} تا ${formatFaNumber(stats.maxGroup)}`
              : "—"}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500">
            {isMatcherActive ? "واجد شرایط احراز" : "مشاغل ثبت دستی"}
          </div>
          {isMatcherActive ? (
            <div className="text-lg font-bold text-emerald-700 tabular-nums">
              {formatFaNumber(stats.qualifiedCount)} شغل
              {stats.highestQualifiedGroup !== null && (
                <span className="mr-1.5 text-xs font-medium text-slate-600">
                  (حداکثر گروه {formatFaNumber(stats.highestQualifiedGroup)})
                </span>
              )}
            </div>
          ) : (
            <div className="text-lg font-bold text-slate-900 tabular-nums">
              {isLoadingCustom ? "..." : `${formatFaNumber(customJobs.length)} شغل`}
            </div>
          )}
        </div>
      </div>

      {/* Source Filter (shown whenever custom jobs exist) & Sector Filter Tabs */}
      <div className="space-y-3">
        {customJobs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 ml-1">منبع نمایش:</span>
            {(
              [
                { id: "all", label: `همه مشاغل (${formatFaNumber(allUnifiedJobs.length)})` },
                { id: "official", label: `دستورالعمل ۷۵۰۴۲ (${formatFaNumber(OFFICIAL_UNIFIED_JOBS.length)})` },
                { id: "custom", label: `ثبت دستی (${formatFaNumber(customJobs.length)})` },
              ] as const
            ).map((option) => {
              const active = sourceFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSourceFilter(option.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "border-slate-800 bg-slate-800 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-500">تفکیک بر اساس بخش فعالیت</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="فیلتر بخش‌های شغلی">
            <button
              type="button"
              aria-pressed={selectedSectorId === "all"}
              onClick={() => setSelectedSectorId("all")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                selectedSectorId === "all"
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <span>همه بخش‌ها</span>
              <span
                className={`tabular-nums ${
                  selectedSectorId === "all" ? "text-blue-100" : "text-slate-400"
                }`}
              >
                ({formatFaNumber(allUnifiedJobs.length)})
              </span>
            </button>

            {sectorsWithCounts.map((sector) => {
              const active = selectedSectorId === sector.id;
              return (
                <button
                  key={sector.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedSectorId(sector.id)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <span>{sector.name}</span>
                  <span className={`tabular-nums ${active ? "text-blue-100" : "text-slate-400"}`}>
                    ({formatFaNumber(sector.count)})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Search, Group, Sort & Qualification Matcher */}
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          {/* Search Input */}
          <div className="md:col-span-6">
            <label htmlFor="jobs-bank-search" className="mb-1.5 block text-xs font-semibold text-slate-700">
              جستجوی عنوان شغل یا ردیف
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="jobs-bank-search"
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="مثلاً: راننده، انباردار، مکانیک، پاکبان، گروه ۸..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="پاک کردن جستجو"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Group Filter */}
          <div className="md:col-span-3">
            <label htmlFor="jobs-bank-group" className="mb-1.5 block text-xs font-semibold text-slate-700">
              گروه شغلی
            </label>
            <select
              id="jobs-bank-group"
              value={selectedGroup}
              onChange={(event) => setSelectedGroup(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            >
              <option value="all">همه گروه‌ها</option>
              {availableGroups.map((group) => (
                <option key={group} value={String(group)}>
                  گروه {formatFaNumber(group)}
                </option>
              ))}
            </select>
          </div>

          {/* Sort Mode */}
          <div className="md:col-span-3">
            <label htmlFor="jobs-bank-sort" className="mb-1.5 block text-xs font-semibold text-slate-700">
              مرتب‌سازی
            </label>
            <select
              id="jobs-bank-sort"
              value={sortMode}
              onChange={(event) => setSortMode(event.target.value as SortMode)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            >
              <option value="official">ترتیب رسمی دستورالعمل</option>
              <option value="group_asc">گروه شغلی (کم به زیاد)</option>
              <option value="group_desc">گروه شغلی (زیاد به کم)</option>
              <option value="title_asc">عنوان شغل (الفبایی)</option>
            </select>
          </div>
        </div>

        {/* Qualification Matcher Row */}
        <div className="border-t border-slate-200/80 pt-3.5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
            <div className="md:col-span-4">
              <label htmlFor="jobs-matcher-edu" className="mb-1.5 block text-xs font-semibold text-slate-700">
                تطبیق شرایط احراز — مدرک تحصیلی کارگر
              </label>
              <select
                id="jobs-matcher-edu"
                value={workerEducation}
                onChange={(event) => {
                  const next = event.target.value as EducationLevel | "";
                  setWorkerEducation(next);
                  if (!next) setOnlyQualified(false);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              >
                <option value="">غیرفعال (مشاهده همه بدون ارزیابی)</option>
                {EDUCATION_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="jobs-matcher-exp" className="mb-1.5 block text-xs font-semibold text-slate-700">
                سابقه کار مرتبط (سال)
              </label>
              <input
                id="jobs-matcher-exp"
                type="text"
                inputMode="numeric"
                value={workerExperienceInput}
                disabled={!isMatcherActive}
                onChange={(event) => setWorkerExperienceInput(event.target.value)}
                placeholder="۰"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="md:col-span-3 flex items-center h-[38px]">
              <label
                className={`inline-flex items-center gap-2 text-xs font-medium select-none ${
                  isMatcherActive ? "text-slate-800 cursor-pointer" : "text-slate-400 cursor-not-allowed"
                }`}
              >
                <input
                  type="checkbox"
                  checked={onlyQualified}
                  disabled={!isMatcherActive}
                  onChange={(event) => setOnlyQualified(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>فقط مشاغل واجد شرایط احراز</span>
              </label>
            </div>

            <div className="md:col-span-2 flex md:justify-end">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>پاک‌سازی</span>
                </button>
              )}
            </div>
          </div>

          {isMatcherActive && (
            <p className="mt-2.5 text-xs text-slate-600">
              ارزیابی بر پایه مدرک <strong className="text-slate-900">{workerEducation}</strong> و{" "}
              <strong className="text-slate-900 tabular-nums">{formatFaNumber(workerExperienceYears)}</strong>{" "}
              سال سابقه انجام می‌شود. مطابق توضیح ۱ و ۲ دستورالعمل، نداشتن شرایط احراز مانع تطبیق شغل مورد تصدی نیست.
            </p>
          )}
        </div>
      </div>

      {/* Main Jobs Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {filteredEntries.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800">
              شغلی مطابق با فیلترهای انتخابی یافت نشد.
            </p>
            <p className="text-xs text-slate-500">
              عبارت جستجو، بخش فعالیت یا شرط احراز را تغییر دهید تا مشاغل مرتبط نمایش داده شوند.
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>نمایش همه مشاغل</span>
            </button>
          </div>
        ) : (
          <table className="w-full border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                <th scope="col" className="w-16 px-3 py-3 text-center">
                  ردیف
                </th>
                <th scope="col" className="px-4 py-3">
                  عنوان شغل
                </th>
                <th scope="col" className="hidden px-4 py-3 lg:table-cell">
                  بخش فعالیت
                </th>
                <th scope="col" className="w-20 px-3 py-3 text-center">
                  گروه
                </th>
                <th scope="col" className="px-4 py-3">
                  شرایط احراز (حداقل یکی از ترکیب‌ها)
                </th>
                {isMatcherActive && (
                  <th scope="col" className="w-36 px-3 py-3 text-center">
                    وضعیت احراز
                  </th>
                )}
                <th scope="col" className="w-28 px-3 py-3 text-center">
                  عملیات
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEntries.map(({ job, familyKey, match }) => {
                const isExpanded = expandedJobUid === job.uid;
                const familySiblings = jobsByFamily.get(`${job.sector_id}::${familyKey}`) ?? [];
                const isCopied = copiedJobUid === job.uid;
                const customRecord = job.customId
                  ? customJobs.find((item) => item.id === job.customId) ?? null
                  : null;
                const isConfirmingDelete = Boolean(job.customId && confirmDeleteId === job.customId);

                return (
                  <Fragment key={job.uid}>
                    <tr
                      onClick={() => setExpandedJobUid(isExpanded ? null : job.uid)}
                      className={`transition-colors cursor-pointer ${
                        isExpanded
                          ? "bg-blue-50/50"
                          : match?.qualified
                            ? "hover:bg-emerald-50/40"
                            : "hover:bg-slate-50/80"
                      }`}
                    >
                      <td className="px-3 py-3 text-center text-xs font-medium text-slate-500 tabular-nums">
                        {formatFaNumber(job.row)}
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {job.title}
                          {job.isCustom && (
                            <span className="mr-2 text-[11px] font-medium text-indigo-600">
                              · ثبت دستی
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 lg:hidden">
                          {job.sector}
                        </div>
                      </td>

                      <td className="hidden px-4 py-3 text-xs text-slate-600 lg:table-cell">
                        {job.sector}
                      </td>

                      <td className="px-3 py-3 text-center font-bold text-slate-900 tabular-nums">
                        {formatFaNumber(job.group)}
                      </td>

                      <td className="px-4 py-3 text-xs leading-6 text-slate-700">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {job.qualifications.map((condition, idx) => {
                            const conditionMatched = match?.matchedIndices.includes(idx) ?? false;
                            return (
                              <span key={`${job.uid}-q-${idx}`} className="inline-flex items-center gap-1">
                                {idx > 0 && (
                                  <span className="text-slate-400 font-medium mx-0.5">یا</span>
                                )}
                                <span
                                  className={
                                    conditionMatched
                                      ? "font-semibold text-emerald-700"
                                      : "text-slate-700"
                                  }
                                >
                                  {formatSingleQualification(condition)}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      </td>

                      {isMatcherActive && match && (
                        <td className="px-3 py-3 text-center text-xs">
                          {match.qualified ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>واجد شرایط</span>
                            </span>
                          ) : (
                            <span className="text-slate-500">{match.hint}</span>
                          )}
                        </td>
                      )}

                      <td
                        className="px-3 py-3 text-center"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {isConfirmingDelete && customRecord ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === customRecord.id}
                              onClick={() => void handleDeleteCustomJob(customRecord)}
                              className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                            >
                              {deletingId === customRecord.id ? "..." : "حذف"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {onSendToCalculator && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSendToCalculator({
                                    title: job.title,
                                    sector: job.sector,
                                    group: job.group,
                                    isCustom: job.isCustom,
                                  })
                                }
                                title="انتقال به محاسبه‌گر حقوق و مابه‌التفاوت"
                                aria-label={`انتقال ${job.title} به محاسبه‌گر`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100/80 transition-colors cursor-pointer"
                              >
                                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            {canManage && customRecord && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEditCustomJob(customRecord)}
                                  title="ویرایش شغل دستی"
                                  aria-label={`ویرایش ${job.title}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200 bg-amber-50/70 text-amber-700 hover:bg-amber-100/80 transition-colors cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(customRecord.id)}
                                  title="حذف شغل دستی"
                                  aria-label={`حذف ${job.title}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100/80 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCopyCitation(job)}
                              title="کپی مشخصات شغل برای گزارش کارشناسی"
                              aria-label={`کپی مشخصات ${job.title}`}
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs transition-colors cursor-pointer ${
                                isCopied
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                              }`}
                            >
                              {isCopied ? (
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedJobUid(isExpanded ? null : job.uid)}
                              title={isExpanded ? "بستن جزئیات" : "مشاهده جزئیات و طبقات مرتبط"}
                              aria-label={isExpanded ? "بستن جزئیات" : "مشاهده جزئیات"}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={isMatcherActive ? 7 : 6} className="px-5 py-4">
                          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                            {/* Official Specs & Qualification Paths */}
                            <div className="space-y-3 lg:col-span-7">
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                <span>
                                  شناسه در بانک:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {formatFaNumber(job.displayId)}
                                  </strong>
                                </span>
                                <span className="text-slate-300">·</span>
                                <span>
                                  ردیف در بخش:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {formatFaNumber(job.row)}
                                  </strong>
                                </span>
                                <span className="text-slate-300">·</span>
                                <span>
                                  گروه شغلی:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {formatFaNumber(job.group)}
                                  </strong>
                                </span>
                                <span className="text-slate-300">·</span>
                                <span>
                                  منبع:{" "}
                                  <strong className="text-slate-900">
                                    {job.isCustom ? "ثبت دستی کارشناس" : "دستورالعمل ۷۵۰۴۲"}
                                  </strong>
                                </span>
                              </div>

                              <div className="space-y-1.5">
                                <div className="text-xs font-semibold text-slate-700">
                                  مسیرهای مجاز احراز این طبقه (دارا بودن یکی کافی است):
                                </div>
                                <ul className="space-y-1 text-xs text-slate-700">
                                  {job.qualifications.map((condition, idx) => {
                                    const ok = match?.matchedIndices.includes(idx) ?? false;
                                    return (
                                      <li
                                        key={`${job.uid}-detail-q-${idx}`}
                                        className="flex items-center justify-between gap-3 border-b border-slate-200/70 py-1.5 last:border-b-0"
                                      >
                                        <span>
                                          مسیر {formatFaNumber(idx + 1)}:{" "}
                                          <strong className="text-slate-900">
                                            {condition.education}
                                          </strong>{" "}
                                          —{" "}
                                          {condition.experience_years === 0
                                            ? "بدون نیاز به سابقه کار"
                                            : `حداقل ${formatFaNumber(condition.experience_years)} سال سابقه مرتبط`}
                                        </span>
                                        {isMatcherActive && (
                                          <span
                                            className={`shrink-0 font-semibold ${
                                              ok ? "text-emerald-700" : "text-slate-400"
                                            }`}
                                          >
                                            {ok ? "احراز شد" : "احراز نشد"}
                                          </span>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>

                              {job.notes && (
                                <div className="border-t border-slate-200/70 pt-2.5 text-xs leading-6 text-slate-700">
                                  <strong className="text-slate-800">توضیحات / خلاصه وظایف:</strong>{" "}
                                  {job.notes}
                                </div>
                              )}

                              {onSendToCalculator && (
                                <div className="pt-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSendToCalculator({
                                        title: job.title,
                                        sector: job.sector,
                                        group: job.group,
                                        isCustom: job.isCustom,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer"
                                  >
                                    <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>انتقال به محاسبه‌گر حقوق و معوقات (گروه {formatFaNumber(job.group)})</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Sibling Grades in Same Job Family */}
                            <div className="space-y-2.5 border-t border-slate-200/80 pt-3 lg:col-span-5 lg:border-t-0 lg:border-r lg:pr-5 lg:pt-0">
                              <div className="text-xs font-semibold text-slate-700">
                                سایر طبقات و درجات همین رشته شغلی ({formatFaNumber(familySiblings.length)})
                              </div>
                              {familySiblings.length <= 1 ? (
                                <p className="text-xs text-slate-500">
                                  این عنوان شغلی در بخش «{job.sector}» به صورت تک‌طبقه تعریف شده است.
                                </p>
                              ) : (
                                <div className="divide-y divide-slate-200/70 text-xs">
                                  {familySiblings.map((sibling) => {
                                    const isCurrent = sibling.uid === job.uid;
                                    const siblingMatch = isMatcherActive
                                      ? evaluateJobQualification(
                                          sibling.qualifications,
                                          workerEducation,
                                          workerExperienceYears,
                                        )
                                      : null;
                                    return (
                                      <button
                                        key={sibling.uid}
                                        type="button"
                                        onClick={() => setExpandedJobUid(sibling.uid)}
                                        className={`flex w-full items-center justify-between gap-2 py-1.5 text-right transition-colors cursor-pointer ${
                                          isCurrent
                                            ? "font-bold text-blue-700"
                                            : "text-slate-700 hover:text-blue-700"
                                        }`}
                                      >
                                        <span>{sibling.title}</span>
                                        <span className="shrink-0 tabular-nums text-slate-500">
                                          گروه {formatFaNumber(sibling.group)}
                                          {siblingMatch?.qualified ? " · احراز" : ""}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Official Legal Notes Footer */}
      <div className="border-t border-slate-200/80 pt-4">
        <button
          type="button"
          onClick={() => setNotesOpen((current) => !current)}
          aria-expanded={notesOpen}
          className="flex w-full items-center justify-between gap-2 text-right text-sm font-semibold text-slate-800 hover:text-slate-950 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Scale className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <span>توضیحات قانونی و ضابطه احراز دستورالعمل ۷۵۰۴۲</span>
          </span>
          {notesOpen ? (
            <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
          )}
        </button>

        {notesOpen && (
          <div className="mt-3 space-y-2 text-xs leading-6 text-slate-600">
            <p>
              <strong className="text-slate-800">قاعده احراز:</strong>{" "}
              دارا بودن تنها یکی از ترکیب‌های مدرک تحصیلی و سابقه کارِ درج‌شده برای احراز آن طبقه شغلی کافی است.
            </p>
            {nationalJobs75042.metadata.legal_notes.map((note, idx) => (
              <p key={`legal-note-${idx}`}>{note}</p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
