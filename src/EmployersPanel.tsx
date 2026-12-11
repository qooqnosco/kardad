import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  jalaliDateToIso,
  normalizeDigits,
  normalizeEmployerName,
  normalizeEmployerNameForDuplicateDetection,
  parseEmployerWorkbook,
  type ParsedEmployerWorkbook,
  type ParsedEmployerSheet,
} from "./employer-workbook";
import { ExportReportButton, type ExportColumn } from "./ExportReportModal";
import { createEmployerImportWorkbookBuffer, type EmployerImportWorkbookSheet } from "./employer-import-template";
import { sanitizeFilenameBase } from "./export-utils";

function TrashIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m3.5 3v7m5-7v7" /></svg>;
}

function PencilIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m4 16.5-.8 4.3 4.3-.8L19 8.5a2.8 2.8 0 0 0-4-4L4 16.5Z" /><path d="m13.5 6 4.5 4.5" /></svg>;
}

function ExcelExportIcon() {
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <path d="M9 2h11l4 4v19H9z" />
      <path d="M20 2v5h4" />
      <path className="excel-fold" d="M3 8h12v15H3z" />
      <path className="excel-x" d="m6 12 6 8m0-8-6 8" />
      <path className="excel-download" d="M20 13v7m-3-3 3 3 3-3" />
    </svg>
  );
}

function ExcelImportIcons() {
  return (
    <span className="employer-import-icon-pair" aria-hidden="true">
      <svg className="employer-excel-icon" viewBox="0 0 26 28" focusable="false">
        <path d="M9 2h11l4 4v19H9z" />
        <path d="M20 2v5h4" />
        <path className="excel-fold" d="M3 8h12v15H3z" />
        <path className="excel-x" d="m6 12 6 8m0-8-6 8" />
      </svg>
      <svg className="employer-import-icon" viewBox="0 0 24 28" focusable="false">
        <path d="M12 2v15m-6-6 6 6 6-6M3 19v6h18v-6" />
      </svg>
    </span>
  );
}

type EmployerVersion = {
  id: string;
  version_label: string;
  effective_from: string;
  status: string;
  multiplier_decimal: string | null;
  row_count: number;
  content_sha256: string | null;
};

type EmployerRecord = {
  id: string;
  legal_name: string;
  national_id: string | null;
  registration_number: string | null;
  employer_type: string | null;
  province: string | null;
  city: string | null;
  address: string | null;
  status: string;
  versions: EmployerVersion[];
};

const employerExportColumns: ExportColumn<EmployerRecord>[] = [
  { key: "legal_name", label: "نام کارفرما", width: 30, value: (item) => item.legal_name },
  { key: "national_id", label: "شناسه ملی", width: 20, value: (item) => item.national_id || "—" },
  { key: "registration_number", label: "شماره ثبت", width: 18, value: (item) => item.registration_number || "—" },
  { key: "employer_type", label: "نوع کارفرما", width: 20, value: (item) => item.employer_type || "ثبت نشده" },
  { key: "province", label: "استان", width: 16, value: (item) => item.province || "—" },
  { key: "city", label: "شهر", width: 16, value: (item) => item.city || "—" },
  { key: "address", label: "نشانی", width: 34, value: (item) => item.address || "—" },
  { key: "status", label: "وضعیت", width: 14, value: (item) => item.status === "ACTIVE" ? "فعال" : item.status === "INACTIVE" ? "غیرفعال" : "در بررسی" },
  { key: "versions", label: "نسخه‌های جدول مزد", width: 26, value: (item) => item.versions.map((version) => version.version_label).join("، ") || "ندارد" },
  { key: "version_count", label: "تعداد نسخه‌ها", width: 14, value: (item) => item.versions.length },
];


type EmployerWageRowRecord = {
  id: string;
  source_row_number: number;
  job_group: number;
  base_seniority_rate_hundredths: number | null;
  job_wage_rial_hundredths: number;
  seniority_points: number | null;
  row_multiplier_decimal: string | null;
  row_base_salary_rial_hundredths: number | null;
};

type EmployerJobRecord = {
  id: string;
  job_code: string | null;
  job_title: string;
  job_group: number | null;
  duties: string | null;
  source_page: string | null;
  review_status: string;
};

type EmployerVersionDetail = {
  version: {
    version_id: string;
    version_label: string;
    effective_from: string;
    effective_to: string | null;
    version_status: string;
    table_id: string | null;
    source_sheet_name: string | null;
    currency_code: string | null;
    amount_unit: string | null;
    multiplier_decimal: string | null;
    base_salary_rial_hundredths: number | null;
    amount_scale: number | null;
    review_status: string | null;
    source_filename: string | null;
    imported_at: string | null;
  };
  rows: EmployerWageRowRecord[];
  jobs: EmployerJobRecord[];
};

type WageRowDraft = { localId:string; sourceRowNumber:number; jobGroup:string; baseSeniorityRate:string; jobWageRial:string; seniorityPoints:string; rowMultiplier:string; rowBaseSalaryRial:string; };
type WageVersionDraft = { versionLabel:string; effectiveFromJalali:string; multiplier:string; baseSalaryRial:string; rows:WageRowDraft[]; };
type EmployerForm = {
  legalName: string;
  nationalId: string;
  registrationNumber: string;
  employerType: string;
  province: string;
  city: string;
  address: string;
};

const emptyEmployerForm: EmployerForm = {
  legalName: "",
  nationalId: "",
  registrationNumber: "",
  employerType: "",
  province: "",
  city: "",
  address: "",
};

function makeWageRowDraft(sourceRowNumber=1):WageRowDraft{return {localId:crypto.randomUUID(),sourceRowNumber,jobGroup:"",baseSeniorityRate:"",jobWageRial:"",seniorityPoints:"",rowMultiplier:"",rowBaseSalaryRial:""};}
function makeWageVersionDraft():WageVersionDraft{return {versionLabel:"",effectiveFromJalali:"",multiplier:"",baseSalaryRial:"",rows:[makeWageRowDraft()]};}
function hundredthsInput(value:number|null):string{if(value===null||value===undefined)return "";const whole=Math.floor(value/100),fraction=value%100;return fraction?`${whole}.${String(fraction).padStart(2,"0").replace(/0+$/,"")}`:String(whole);}
function isoJalaliInput(value:string):string{const date=new Date(`${value}T00:00:00Z`);if(Number.isNaN(date.getTime()))return "";const parts=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"UTC"}).formatToParts(date);const get=(type:string)=>normalizeDigits(parts.find(x=>x.type===type)?.value??"");return `${get("year")}/${get("month").padStart(2,"0")}/${get("day").padStart(2,"0")}`;}
function wageNumber(value:string):string{return normalizeDigits(value.trim()).replace(/[٬,]/g,"").replace(/٫/g,".");}
function formatEffectiveDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}


function formatRialHundredths(value: number | null): string {
  if (value === null || value === undefined) return "—";
  const negative = value < 0 ? "−" : "";
  const absolute = Math.abs(value);
  const whole = Math.floor(absolute / 100);
  const fraction = absolute % 100;
  const wholeText = new Intl.NumberFormat("fa-IR").format(whole);
  if (fraction === 0) return `${negative}${wholeText}`;
  const fractionText = new Intl.NumberFormat("fa-IR", {
    minimumIntegerDigits: 2,
    useGrouping: false,
  }).format(fraction);
  return `${negative}${wholeText}٫${fractionText}`;
}

function formatDecimal(value: string | null): string {
  if (!value) return "—";
  return value.replace(/\./g, "٫").replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}

async function readError(response: Response): Promise<string> {
  let code = "";
  try {
    const body = await response.json() as { error?: string };
    code = body.error ?? "";
  } catch {
    // Keep the fallback message for non-JSON responses.
  }
  const messages: Record<string, string> = {
    UNAUTHENTICATED: "برای ادامه باید وارد سامانه شوید.",
    FORBIDDEN: "فقط مدیر سامانه اجازه ثبت یا ورود اطلاعات کارفرما را دارد.",
    EMPLOYER_NOT_FOUND: "کارفرمای انتخاب‌شده پیدا نشد.",
    EMPLOYER_VERSION_NOT_FOUND: "نسخه اطلاعات مزد برای این کارفرما پیدا نشد.",
    EMPLOYER_ALREADY_EXISTS: "کارفرمایی با این نام قبلاً ثبت شده است.",
    EMPLOYER_UPDATE_FAILED: "ذخیره تغییرات کارفرما انجام نشد؛ دوباره تلاش کنید.",
    EMPLOYER_IN_USE: "این کارفرما در پرونده‌ها، سوابق اشتغال، اسناد یا محاسبات استفاده شده است؛ ابتدا ارجاعات آن را تعیین تکلیف کنید.",
    EMPLOYER_DELETE_FAILED: "حذف کارفرما انجام نشد؛ اطلاعات وابسته یا محدودیت پایگاه داده مانع حذف شد.",
    EMPLOYER_MATCH_AMBIGUOUS: "چند کارفرمای مشابه پیدا شد؛ ابتدا موارد تکراری را از فهرست تعیین تکلیف کنید.",
    EMPLOYER_NAME_MISMATCH: "عنوان کارفرما در شیت‌ها با نام کارفرمای مقصد متفاوت است؛ تأیید مغایرت لازم است.",
    VERSION_ALREADY_EXISTS: "برای یکی از سال‌های انتخاب‌شده نسخه دیگری ثبت شده است؛ نسخه موجود بازنویسی نشد.",
    INVALID_IMPORT: "ساختار فایل یا داده‌های ارسالی معتبر نیست.",
    IMPORT_ALREADY_EXISTS: "این فایل قبلاً برای همین کارفرما وارد شده است.",
    IMPORT_FAILED: "ورود اطلاعات انجام نشد؛ هیچ نسخه ناقصی ثبت نشده است.",
    IMPORT_TOO_LARGE: "حجم داده ارسالی از حد مجاز بیشتر است؛ شیت‌های کمتری را در هر مرحله انتخاب کنید.",
    EFFECTIVE_DATE_CONFLICT: "تاریخ شروع نسخه با نسخه دیگری یکسان است؛ تاریخ‌های دفترچه باید بررسی شوند.",
    VALIDATION_FAILED: "برخی داده‌ها با قواعد ثبت سامانه سازگار نیستند.",
  };
  if (response.status === 401 || code === "UNAUTHENTICATED") return "نشست شما پایان یافته است؛ دوباره وارد سامانه شوید.";
  if (response.status === 403 || code === "FORBIDDEN") return "حساب شما مجوز انجام این عملیات را ندارد.";
  if (response.status === 404) return "اطلاعات درخواستی پیدا نشد یا دیگر در دسترس نیست.";
  if (response.status === 413) return "حجم فایل یا اطلاعات ارسالی بیش از حد مجاز است.";
  if (response.status === 429) return "درخواست‌های زیادی ارسال شده است؛ کمی بعد دوباره تلاش کنید.";
  if (response.status >= 500) return "در حال حاضر سامانه در انجام درخواست با مشکل روبه‌رو شده است؛ کمی بعد دوباره تلاش کنید.";
  return messages[code] ?? "انجام این درخواست با مشکل روبه‌رو شد؛ لطفاً اطلاعات را بررسی و دوباره تلاش کنید.";
}

function safeUserError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message.trim() : "";
  return /[\u0600-\u06FF]/.test(message) ? message : fallback;
}

function versionAlreadyExists(
  sheet: ParsedEmployerSheet,
  employer: EmployerRecord | undefined,
): boolean {
  return Boolean(employer?.versions.some((version) =>
    version.version_label === sheet.versionLabel && version.content_sha256 !== sheet.contentSha256
  ));
}

type EmployersPanelProps = {
  isAdmin: boolean;
  view: "list" | "detail" | "create";
  selectedEmployerId: string | null;
  onOpenEmployer: (employerId: string) => void;
  onBack: () => void;
};

export function EmployersPanel({ isAdmin, view, selectedEmployerId, onOpenEmployer, onBack }: EmployersPanelProps) {
  const [employers, setEmployers] = useState<EmployerRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [showImporter, setShowImporter] = useState(false);
  const [createForm, setCreateForm] = useState<EmployerForm>(emptyEmployerForm);
  const [isSavingEmployer, setIsSavingEmployer] = useState(false);
  const [employerFeedback, setEmployerFeedback] = useState("");
  const [employerError, setEmployerError] = useState("");
  const [employerListError, setEmployerListError] = useState("");
  const [employerListFeedback, setEmployerListFeedback] = useState("");
  const [deletingEmployerId, setDeletingEmployerId] = useState<string | null>(null);
  const workbookInputRef = useRef<HTMLInputElement>(null);
  const [employerSearch, setEmployerSearch] = useState("");
  const [employerSearchField, setEmployerSearchField] = useState("ALL");
  const [employerTypeFilter, setEmployerTypeFilter] = useState("ALL");
  const [provinceFilter, setProvinceFilter] = useState("ALL");
  const [cityFilter, setCityFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [wageYearFilter, setWageYearFilter] = useState("ALL");
  const [versionDetails, setVersionDetails] = useState<Record<string, EmployerVersionDetail>>({});
  const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);
  const [loadingVersionId, setLoadingVersionId] = useState<string | null>(null);
  const [versionDetailError, setVersionDetailError] = useState("");
  const [editingEmployerId, setEditingEmployerId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EmployerForm>(emptyEmployerForm);
  const [editStatus, setEditStatus] = useState<"ACTIVE" | "INACTIVE" | "UNDER_REVIEW">("ACTIVE");
  const [isUpdatingEmployer, setIsUpdatingEmployer] = useState(false);
  const [editError, setEditError] = useState("");
  const [editFeedback, setEditFeedback] = useState("");
  const [autoLoadedEmployerId,setAutoLoadedEmployerId]=useState<string|null>(null);
  const [creatingWage,setCreatingWage]=useState(false);
  const [editingWageId,setEditingWageId]=useState<string|null>(null);
  const [wageDraft,setWageDraft]=useState<WageVersionDraft>(makeWageVersionDraft);
  const [savingWage,setSavingWage]=useState(false);
  const [wageError,setWageError]=useState("");
  const [wageFeedback,setWageFeedback]=useState("");
  const [isExportingEmployerWorkbook, setIsExportingEmployerWorkbook] = useState(false);
  const [employerWorkbookError, setEmployerWorkbookError] = useState("");
  const [employerWorkbookFeedback, setEmployerWorkbookFeedback] = useState("");

  const [parsedFile, setParsedFile] = useState<ParsedEmployerWorkbook | null>(null);
  const [parseError, setParseError] = useState("");
  const [targetEmployerId, setTargetEmployerId] = useState("");
  const [targetEmployer, setTargetEmployer] = useState<EmployerForm>(emptyEmployerForm);
  const [includedSheets, setIncludedSheets] = useState<string[]>([]);
  const [confirmMismatch, setConfirmMismatch] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState("");
  const [importError, setImportError] = useState("");

  async function refreshEmployers() {
    setIsLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/employers", { credentials: "same-origin" });
      if (!response.ok) throw new Error(await readError(response));
      const body = await response.json() as { employers: EmployerRecord[] };
      setEmployers(body.employers);
    } catch (error) {
      setLoadError(safeUserError(error, "دریافت فهرست کارفرمایان ناموفق بود."));
      setEmployers([]);
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDeleteEmployer(employer: EmployerRecord) {
    const detail = employer.versions.length
      ? `\n\nهمچنین ${employer.versions.length} نسخه مزد و ردیف‌های وابسته به آن حذف خواهند شد.`
      : "";
    const confirmed = window.confirm(
      `آیا از حذف کارفرمای «${employer.legal_name}» مطمئن هستید؟ این عملیات قابل بازگشت نیست.${detail}`,
    );
    if (!confirmed) return;

    setDeletingEmployerId(employer.id);
    setEmployerListError("");
    setEmployerListFeedback("");
    try {
      const response = await fetch(`/api/employers/${employer.id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(await readError(response));
      setEmployerListFeedback(`کارفرمای «${employer.legal_name}» حذف شد.`);
      await refreshEmployers();
    } catch (error) {
      setEmployerListError(safeUserError(error, "حذف کارفرما ناموفق بود."));
    } finally {
      setDeletingEmployerId(null);
    }
  }

  useEffect(() => {
    void refreshEmployers();
  }, []);

  const employerFilterOptions = useMemo(() => {
    const unique = (values: string[]) => [...new Set(values.map((value) => value.trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "fa"));
    return {
      types: unique(employers.map((employer) => employer.employer_type ?? "")),
      provinces: unique(employers.map((employer) => employer.province ?? "")),
      cities: unique(employers.map((employer) => employer.city ?? "")),
      years: unique(employers.flatMap((employer) => employer.versions.map((version) => version.version_label))),
    };
  }, [employers]);

  const filteredEmployers = useMemo(() => {
    const query = normalizeDigits(employerSearch.trim()).toLocaleLowerCase("fa-IR");
    const matchesText = (value: string | null | undefined) =>
      normalizeDigits(value ?? "").toLocaleLowerCase("fa-IR").includes(query);
    return employers.filter((employer) => {
      const fields: Record<string, string[]> = {
        legal_name: [employer.legal_name],
        national_id: [employer.national_id ?? ""],
        registration_number: [employer.registration_number ?? ""],
        employer_type: [employer.employer_type ?? ""],
        province: [employer.province ?? ""],
        city: [employer.city ?? ""],
        address: [employer.address ?? ""],
      };
      const values = employerSearchField === "ALL" ? Object.values(fields).flat() : (fields[employerSearchField] ?? []);
      return (!query || values.some(matchesText))
        && (employerTypeFilter === "ALL" || employer.employer_type === employerTypeFilter)
        && (provinceFilter === "ALL" || employer.province === provinceFilter)
        && (cityFilter === "ALL" || employer.city === cityFilter)
        && (statusFilter === "ALL" || employer.status === statusFilter)
        && (wageYearFilter === "ALL" || employer.versions.some((version) => version.version_label === wageYearFilter));
    });
  }, [employers, employerSearch, employerSearchField, employerTypeFilter, provinceFilter, cityFilter, statusFilter, wageYearFilter]);

  function resetEmployerFilters() {
    setEmployerSearch("");
    setEmployerSearchField("ALL");
    setEmployerTypeFilter("ALL");
    setProvinceFilter("ALL");
    setCityFilter("ALL");
    setStatusFilter("ALL");
    setWageYearFilter("ALL");
  }

  const selectedImportEmployer = useMemo(
    () => employers.find((employer) => employer.id === targetEmployerId),
    [employers, targetEmployerId],
  );
  const pageEmployer = useMemo(
    () => employers.find((employer) => employer.id === selectedEmployerId),
    [employers, selectedEmployerId],
  );
  const selectedSheetSet = useMemo(
    () => new Set(includedSheets),
    [includedSheets],
  );
  const selectedSheets = useMemo(
    () => parsedFile?.sheets.filter((sheet) => selectedSheetSet.has(sheet.sheetName)) ?? [],
    [parsedFile, selectedSheetSet],
  );
  const sheetNameMismatches = useMemo(() => {
    const target = normalizeEmployerName(targetEmployer.legalName);
    if (!target) return [];
    return selectedSheets.filter((sheet) =>
      !sheet.employerNameInSheet ||
      normalizeEmployerName(sheet.employerNameInSheet) !== target,
    );
  }, [selectedSheets, targetEmployer.legalName]);
  const duplicateSheets = useMemo(
    () => selectedSheets.filter((sheet) => versionAlreadyExists(sheet, selectedImportEmployer)),
    [selectedSheets, selectedImportEmployer],
  );

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setParsedFile(null);
    setParseError("");
    setImportFeedback("");
    setImportError("");
    setConfirmMismatch(false);
    if (!file) return;
    setIsParsing(true);
    try {
      const parsed = await parseEmployerWorkbook(await file.arrayBuffer(), file.name);
      setParsedFile(parsed);
      setShowImporter(true);
      const suggestedName = normalizeEmployerNameForDuplicateDetection(parsed.suggestedEmployerName);
      const matchedSheets = parsed.sheets.filter((sheet) =>
        sheet.employerNameInSheet &&
        normalizeEmployerName(sheet.employerNameInSheet) === suggestedName,
      );
      setIncludedSheets((matchedSheets.length ? matchedSheets : parsed.sheets).map((sheet) => sheet.sheetName));
      const existing = employers.find((item) =>
        normalizeEmployerNameForDuplicateDetection(item.legal_name) === suggestedName,
      );
      setTargetEmployerId(existing?.id ?? "");
      setTargetEmployer({
        legalName: existing?.legal_name ?? parsed.suggestedEmployerName,
        nationalId: existing?.national_id ?? "",
        registrationNumber: existing?.registration_number ?? "",
        employerType: existing?.employer_type ?? "",
        province: existing?.province ?? "",
        city: existing?.city ?? "",
        address: existing?.address ?? "",
      });
    } catch (error) {
      setParseError(safeUserError(error, "خواندن فایل Excel ناموفق بود."));
      setShowImporter(true);
    } finally {
      setIsParsing(false);
      event.target.value = "";
    }
  }

  function handleEmployerSelection(value: string) {
    setTargetEmployerId(value);
    setConfirmMismatch(false);
    if (!value) {
      setTargetEmployer({
        ...emptyEmployerForm,
        legalName: parsedFile?.suggestedEmployerName ?? "",
      });
      return;
    }
    const employer = employers.find((item) => item.id === value);
    if (!employer) return;
    setTargetEmployer({
      legalName: employer.legal_name,
      nationalId: employer.national_id ?? "",
      registrationNumber: employer.registration_number ?? "",
      employerType: employer.employer_type ?? "",
      province: employer.province ?? "",
      city: employer.city ?? "",
      address: employer.address ?? "",
    });
  }

  function handleTargetNameChange(value: string) {
    setTargetEmployer((current) => ({ ...current, legalName: value }));
    setConfirmMismatch(false);
    const match = employers.find((employer) =>
      normalizeEmployerNameForDuplicateDetection(employer.legal_name) === normalizeEmployerNameForDuplicateDetection(value),
    );
    setTargetEmployerId(match?.id ?? "");
  }

  async function handleCreateEmployer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSavingEmployer(true);
    setEmployerFeedback("");
    setEmployerError("");
    try {
      const response = await fetch("/api/employers", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legalName: createForm.legalName.trim(),
          nationalId: createForm.nationalId.trim() || undefined,
          registrationNumber: createForm.registrationNumber.trim() || undefined,
          employerType: createForm.employerType.trim() || undefined,
           province: createForm.province.trim() || undefined,
           city: createForm.city.trim() || undefined,
          address: createForm.address.trim() || undefined,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const body = await response.json() as { employerId: string };
      setCreateForm(emptyEmployerForm);
      setEmployerFeedback("اطلاعات کارفرما با موفقیت ثبت شد.");
      await refreshEmployers();
      onOpenEmployer(body.employerId);
    } catch (error) {
      setEmployerError(safeUserError(error, "ثبت کارفرما ناموفق بود."));
    } finally {
      setIsSavingEmployer(false);
    }
  }

  async function handleExportEmployerWorkbook() {
    if (!pageEmployer) return;
    setEmployerWorkbookError("");
    setEmployerWorkbookFeedback("");
    if (pageEmployer.versions.length === 0) {
      setEmployerWorkbookError("برای این کارفرما جدول مزدی ثبت نشده است؛ ابتدا یک نسخه از جدول مزد وارد کنید.");
      return;
    }
    if (pageEmployer.versions.length > 20) {
      setEmployerWorkbookError("قالب ورود کارداد حداکثر ۲۰ شیت را پشتیبانی می‌کند؛ تعداد نسخه‌های این کارفرما بیشتر از این حد است.");
      return;
    }

    setIsExportingEmployerWorkbook(true);
    try {
      const detailById: Record<string, EmployerVersionDetail> = { ...versionDetails };
      const missingVersions = pageEmployer.versions.filter((version) => !detailById[version.id]);

      for (let offset = 0; offset < missingVersions.length; offset += 4) {
        const batch = missingVersions.slice(offset, offset + 4);
        const loaded = await Promise.all(batch.map(async (version) => {
          const response = await fetch("/api/employers/" + pageEmployer.id + "/versions/" + version.id, {
            credentials: "same-origin",
          });
          if (!response.ok) throw new Error(await readError(response));
          const detail = await response.json() as EmployerVersionDetail;
          if (!detail.version?.version_id || !Array.isArray(detail.rows)) {
            throw new Error("ساختار اطلاعات یکی از نسخه‌های جدول مزد کامل نیست.");
          }
          return [version.id, detail] as const;
        }));
        loaded.forEach(([versionId, detail]) => { detailById[versionId] = detail; });
      }

      const sheets: EmployerImportWorkbookSheet[] = pageEmployer.versions.map((version) => {
        const detail = detailById[version.id];
        if (!detail) throw new Error("دریافت یکی از نسخه‌های جدول مزد کامل نشد.");
        if (!detail.rows.length) {
          throw new Error("جدول مزد سال " + detail.version.version_label + " ردیف ندارد؛ ابتدا اطلاعات آن را تکمیل کنید.");
        }
        const effectiveFromJalali = isoJalaliInput(detail.version.effective_from);
        if (!effectiveFromJalali) {
          throw new Error("تاریخ شروع اعتبار جدول مزد سال " + detail.version.version_label + " معتبر نیست.");
        }
        const decimalFromHundredths = (value: number | null) =>
          value === null || value === undefined ? null : hundredthsInput(value);
        return {
          versionLabel: detail.version.version_label || version.version_label,
          effectiveFromJalali,
          multiplier: detail.version.multiplier_decimal,
          baseSalaryRial: decimalFromHundredths(detail.version.base_salary_rial_hundredths),
          rows: detail.rows.map((row) => ({
            jobGroup: row.job_group,
            baseSeniorityRate: decimalFromHundredths(row.base_seniority_rate_hundredths),
            jobWageRial: hundredthsInput(row.job_wage_rial_hundredths),
            seniorityPoints: row.seniority_points,
            rowMultiplier: row.row_multiplier_decimal || detail.version.multiplier_decimal,
            rowBaseSalaryRial: decimalFromHundredths(
              row.row_base_salary_rial_hundredths ?? detail.version.base_salary_rial_hundredths,
            ),
          })),
        };
      });

      setVersionDetails((current) => ({ ...current, ...detailById }));
      const bytes = await createEmployerImportWorkbookBuffer({ employerName: pageEmployer.legal_name, sheets });
      const blob = new Blob(
        [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
        { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      );
      const downloadUrl = URL.createObjectURL(blob);
      const downloadLink = document.createElement("a");
      downloadLink.href = downloadUrl;
      downloadLink.download = sanitizeFilenameBase("نمونه_دفترچه_مزد_" + pageEmployer.legal_name) + "_" + Date.now() + ".xlsx";
      downloadLink.rel = "noopener";
      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 5000);
      setEmployerWorkbookFeedback("فایل نمونهٔ اکسل با قالب قابل ورود به کارداد ساخته شد.");
    } catch (error) {
      setEmployerWorkbookError(safeUserError(error, "ساخت فایل نمونهٔ اکسل ناموفق بود؛ اطلاعات نسخه‌های کارفرما را بررسی کنید."));
    } finally {
      setIsExportingEmployerWorkbook(false);
    }
  }

  async function loadVersionDetails(employerId: string, versionId: string, toggle = false, force = false) {
    if (toggle && expandedVersionId === versionId) {
      setExpandedVersionId(null);
      setVersionDetailError("");
      return;
    }
    setExpandedVersionId(versionId);
    setVersionDetailError("");
    if (versionDetails[versionId] && !force) return;

    setLoadingVersionId(versionId);
    try {
      const response = await fetch(`/api/employers/${employerId}/versions/${versionId}`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(await readError(response));
      const body = await response.json() as EmployerVersionDetail;
      setVersionDetails((current) => ({ ...current, [versionId]: body }));
    } catch (error) {
      setVersionDetailError(safeUserError(error, "دریافت جدول مزد این نسخه ناموفق بود."));
    } finally {
      setLoadingVersionId((current) => current === versionId ? null : current);
    }
  }


  useEffect(() => {
    if(view!=="detail"){setAutoLoadedEmployerId(null);return;}
    if(!selectedEmployerId||isLoading||autoLoadedEmployerId===selectedEmployerId)return;
    const employer=employers.find(item=>item.id===selectedEmployerId);if(!employer)return;
    setAutoLoadedEmployerId(selectedEmployerId);setEditingEmployerId(null);setCreatingWage(false);setEditingWageId(null);
    setExpandedVersionId(employer.versions[0]?.id??null);setVersionDetailError("");
    if(employer.versions[0])void loadVersionDetails(employer.id,employer.versions[0].id);
  },[view,selectedEmployerId,employers,isLoading,autoLoadedEmployerId]);

  function beginNewWage(){setCreatingWage(true);setEditingWageId(null);setWageDraft(makeWageVersionDraft());setWageError("");setWageFeedback("");}
  function beginEditWage(detail:EmployerVersionDetail){setCreatingWage(false);setEditingWageId(detail.version.version_id);setWageDraft({versionLabel:detail.version.version_label,effectiveFromJalali:isoJalaliInput(detail.version.effective_from),multiplier:detail.version.multiplier_decimal??"",baseSalaryRial:hundredthsInput(detail.version.base_salary_rial_hundredths),rows:detail.rows.map(row=>({localId:row.id,sourceRowNumber:row.source_row_number,jobGroup:String(row.job_group),baseSeniorityRate:hundredthsInput(row.base_seniority_rate_hundredths),jobWageRial:hundredthsInput(row.job_wage_rial_hundredths),seniorityPoints:row.seniority_points===null?"":String(row.seniority_points),rowMultiplier:row.row_multiplier_decimal??"",rowBaseSalaryRial:hundredthsInput(row.row_base_salary_rial_hundredths)}))});setWageError("");setWageFeedback("");}
  function updateWageRow(localId:string,field:keyof Omit<WageRowDraft,"localId"|"sourceRowNumber">,value:string){setWageDraft(current=>({...current,rows:current.rows.map(row=>row.localId===localId?{...row,[field]:value}:row)}));}
  async function submitWageVersion(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!pageEmployer)return;setSavingWage(true);setWageError("");setWageFeedback("");
    try{
      const year=normalizeDigits(wageDraft.versionLabel.trim()),jalali=normalizeDigits(wageDraft.effectiveFromJalali.trim()).replace(/[-.]/g,"/"),effective=jalaliDateToIso(jalali);
      if(!/^\\d{4}$/.test(year)||!effective||jalali.slice(0,4)!==year)throw new Error("سال و تاریخ شروع اعتبار را درست وارد کنید؛ مانند ۱۴۰۴/۰۱/۰۱.");
      if(!wageDraft.rows.length)throw new Error("جدول باید دست‌کم یک ردیف داشته باشد.");
      const pattern=/^(?:0|[1-9][0-9]{0,12})(?:\\.[0-9]{1,2})?$/;
      const rows=wageDraft.rows.map((row,index)=>{const group=Number(normalizeDigits(row.jobGroup.trim())),wage=wageNumber(row.jobWageRial),seniority=wageNumber(row.baseSeniorityRate),pointsText=normalizeDigits(row.seniorityPoints.trim()),points=pointsText===""?null:Number(pointsText),multiplier=wageNumber(row.rowMultiplier),base=wageNumber(row.rowBaseSalaryRial);
        if(!Number.isInteger(group)||group<=0)throw new Error(`شماره گروه در ردیف ${index+1} معتبر نیست.`);
        if(!pattern.test(wage)||Number(wage)<=0)throw new Error(`مزد شغل ردیف ${index+1} باید بیشتر از صفر باشد.`);
        if(seniority&&!pattern.test(seniority)||multiplier&&!pattern.test(multiplier)||base&&!pattern.test(base))throw new Error(`مقادیر عددی ردیف ${index+1} معتبر نیست.`);
        if(points!==null&&(!Number.isInteger(points)||points<0))throw new Error(`امتیاز سنوات ردیف ${index+1} معتبر نیست.`);
        return {sourceRowNumber:row.sourceRowNumber||index+1,jobGroup:group,baseSeniorityRate:seniority||null,jobWageRial:wage,seniorityPoints:points,rowMultiplier:multiplier||null,rowBaseSalaryRial:base||null};});
      if(new Set(rows.map(row=>row.jobGroup)).size!==rows.length)throw new Error("شماره گروه‌های شغلی نباید تکراری باشند.");
      const multiplier=wageNumber(wageDraft.multiplier),baseSalaryRial=wageNumber(wageDraft.baseSalaryRial);
      if(multiplier&&!pattern.test(multiplier)||baseSalaryRial&&!pattern.test(baseSalaryRial))throw new Error("ضریب یا مزد مبنای جدول معتبر نیست.");
      const editing=Boolean(editingWageId),url=editing?`/api/employers/${pageEmployer.id}/versions/${editingWageId}`:`/api/employers/${pageEmployer.id}/versions`;
      const response=await fetch(url,{method:editing?"PUT":"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({versionLabel:year,effectiveFromJalali:jalali,multiplier:multiplier||null,baseSalaryRial:baseSalaryRial||null,rows})});
      if(!response.ok)throw new Error(await readError(response));
      const body=await response.json() as {versionId:string;versionLabel:string};
      setCreatingWage(false);setEditingWageId(null);setExpandedVersionId(body.versionId);setWageDraft(makeWageVersionDraft());
      setWageFeedback(editing?`جدول سال ${body.versionLabel} ذخیره شد و نیازمند بازبینی مجدد است.`:`جدول سال ${body.versionLabel} ثبت شد.`);
      await refreshEmployers();await loadVersionDetails(pageEmployer.id,body.versionId,false,true);
    }catch(error){setWageError(error instanceof Error?error.message:"ذخیره جدول مزد انجام نشد.");}finally{setSavingWage(false);}
  }

  function startEditingEmployer(employer: EmployerRecord) {
    setEditingEmployerId(employer.id);
    setEditForm({
      legalName: employer.legal_name,
      nationalId: employer.national_id ?? "",
      registrationNumber: employer.registration_number ?? "",
      employerType: employer.employer_type ?? "",
      province: employer.province ?? "",
      city: employer.city ?? "",
      address: employer.address ?? "",
    });
    setEditStatus(employer.status as "ACTIVE" | "INACTIVE" | "UNDER_REVIEW");
    setEditError("");
    setEditFeedback("");
  }

  function cancelEditingEmployer() {
    setEditingEmployerId(null);
    setEditError("");
  }

  async function handleUpdateEmployer(event: FormEvent<HTMLFormElement>, employerId: string) {
    event.preventDefault();
    setIsUpdatingEmployer(true);
    setEditError("");
    setEditFeedback("");
    try {
      const response = await fetch(`/api/employers/${employerId}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legalName: editForm.legalName.trim(),
          nationalId: editForm.nationalId.trim() || undefined,
          registrationNumber: editForm.registrationNumber.trim() || undefined,
          employerType: editForm.employerType.trim() || undefined,
           province: editForm.province.trim() || undefined,
           city: editForm.city.trim() || undefined,
          address: editForm.address.trim() || undefined,
          status: editStatus,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setEditingEmployerId(null);
      setEditFeedback("تغییرات مشخصات کارفرما با موفقیت ذخیره شد.");
      await refreshEmployers();
    } catch (error) {
      setEditError(safeUserError(error, "ذخیره تغییرات کارفرما ناموفق بود."));
    } finally {
      setIsUpdatingEmployer(false);
    }
  }

  async function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsedFile || !targetEmployer.legalName.trim() || selectedSheets.length === 0) return;
    if (sheetNameMismatches.length > 0 && !confirmMismatch) return;
    if (duplicateSheets.length > 0) return;
    setIsImporting(true);
    setImportFeedback("");
    setImportError("");
    try {
      const response = await fetch("/api/employers/import", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(targetEmployerId ? { employerId: targetEmployerId } : {}),
          employer: {
            legalName: targetEmployer.legalName.trim(),
            nationalId: targetEmployer.nationalId.trim() || undefined,
            registrationNumber: targetEmployer.registrationNumber.trim() || undefined,
            employerType: targetEmployer.employerType.trim() || undefined,
             province: targetEmployer.province.trim() || undefined,
             city: targetEmployer.city.trim() || undefined,
            address: targetEmployer.address.trim() || undefined,
          },
          originalFilename: parsedFile.originalFilename,
          checksumSha256: parsedFile.checksumSha256,
          confirmEmployerMismatch: confirmMismatch,
          sheets: selectedSheets,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const body = await response.json() as {
        employerId: string;
        importedVersions: string[];
        skippedVersions: string[];
        alreadyImported?: boolean;
      };
      setImportFeedback(
        body.alreadyImported
          ? `نسخه‌های انتخاب‌شده از قبل با همین محتوای داده ثبت شده‌اند: ${body.skippedVersions.join("، ")}`
          : `ورود انجام شد؛ نسخه‌های جدید: ${body.importedVersions.join("، ") || "ندارد"}` +
            (body.skippedVersions.length ? ` · نسخه‌های یکسانِ قبلی بدون تغییر نگه داشته شدند: ${body.skippedVersions.join("، ")}` : ""),
      );
      setParsedFile(null);
      setIncludedSheets([]);
      setShowImporter(false);
      setTargetEmployerId(body.employerId);
      await refreshEmployers();
      onOpenEmployer(body.employerId);
    } catch (error) {
      setImportError(safeUserError(error, "ورود فایل ناموفق بود."));
    } finally {
      setIsImporting(false);
    }
  }

  function openWorkbookPicker() {
    if (!isAdmin || isParsing || isImporting) return;
    setParseError("");
    setImportError("");
    workbookInputRef.current?.click();
  }

  function closeImporter() {
    setShowImporter(false);
    setParsedFile(null);
    setIncludedSheets([]);
    setParseError("");
    setImportError("");
    setConfirmMismatch(false);
  }

  function toggleSheet(sheetName: string) {
    setIncludedSheets((current) =>
      current.includes(sheetName)
        ? current.filter((name) => name !== sheetName)
        : [...current, sheetName],
    );
    setConfirmMismatch(false);
  }

  const activeWageDetail=expandedVersionId?versionDetails[expandedVersionId]:undefined;

  return (
    <div className="employers-layout">
      {view === "list" && (
        <section className="content-card employer-list-page">
          {isAdmin && (
            <input ref={workbookInputRef} className="employer-file-input" id="employer-workbook-file" type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => void handleFileChange(event)} disabled={isParsing || isImporting}
              tabIndex={-1} aria-hidden="true" />
          )}
          <div className="card-heading">
            <div>
              <h2>فهرست کارفرمایان</h2>
              <p>برای مشاهده مشخصات و جدول مزد، نام کارفرما را انتخاب کنید.</p>
            </div>
            <div className="employer-list-heading-actions">
              {filteredEmployers.length > 0 && <ExportReportButton
                title="فهرست کارفرمایان" filenameBase="فهرست_کارفرمایان" defaultOrientation="landscape"
                rows={filteredEmployers} columns={employerExportColumns}
                buttonLabel="خروجی فهرست کارفرمایان" iconOnly iconType="download"
              />}
              {isAdmin && (
                <button
                  className="employer-import-icon-button"
                  type="button"
                  onClick={openWorkbookPicker}
                  disabled={isParsing || isImporting}
                  aria-label="ورود دفترچه و جدول مزد از Excel"
                  title="ورود دفترچه و جدول مزد از Excel"
                >
                  <ExcelImportIcons />
                </button>
              )}
            </div>
          </div>
          {loadError && <div className="form-error inline-error" role="alert">{loadError}</div>}
          {employerListError && <div className="form-error inline-error" role="alert">{employerListError}</div>}
          {employerListFeedback && <div className="form-success" role="status">{employerListFeedback}</div>}
          {!isLoading && employers.length > 0 && (
            <div className="employer-list-toolbar">
              <div className="employer-search-row">
                <label htmlFor="employer-search">
                  جست‌وجو
                  <input id="employer-search" type="search" value={employerSearch}
                    onChange={(event) => setEmployerSearch(event.target.value)}
                    placeholder="نام کارفرما، شناسه ملی یا شماره ثبت" />
                </label>
                <label htmlFor="employer-search-field">
                  جست‌وجو در
                  <select id="employer-search-field" value={employerSearchField} onChange={(event) => setEmployerSearchField(event.target.value)}>
                    <option value="ALL">همه مشخصات</option>
                    <option value="legal_name">نام کارفرما</option>
                    <option value="national_id">شناسه ملی</option>
                    <option value="registration_number">شماره ثبت</option>
                    <option value="employer_type">نوع کارفرما</option>
                    <option value="province">استان</option>
                    <option value="city">شهر</option>
                    <option value="address">نشانی</option>
                  </select>
                </label>
              </div>
              <div className="employer-filter-grid">
                <label htmlFor="employer-filter-type">نوع کارفرما
                  <select id="employer-filter-type" value={employerTypeFilter} onChange={(event) => setEmployerTypeFilter(event.target.value)}>
                    <option value="ALL">همه انواع</option>
                    {employerFilterOptions.types.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label htmlFor="employer-filter-province">استان
                  <select id="employer-filter-province" value={provinceFilter} onChange={(event) => setProvinceFilter(event.target.value)}>
                    <option value="ALL">همه استان‌ها</option>
                    {employerFilterOptions.provinces.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label htmlFor="employer-filter-city">شهر
                  <select id="employer-filter-city" value={cityFilter} onChange={(event) => setCityFilter(event.target.value)}>
                    <option value="ALL">همه شهرها</option>
                    {employerFilterOptions.cities.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label htmlFor="employer-filter-status">وضعیت
                  <select id="employer-filter-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                    <option value="ALL">همه وضعیت‌ها</option>
                    <option value="ACTIVE">فعال</option>
                    <option value="INACTIVE">غیرفعال</option>
                    <option value="UNDER_REVIEW">در بررسی</option>
                  </select>
                </label>
                <label htmlFor="employer-filter-year">سال جدول مزد
                  <select id="employer-filter-year" value={wageYearFilter} onChange={(event) => setWageYearFilter(event.target.value)}>
                    <option value="ALL">همه سال‌ها</option>
                    {employerFilterOptions.years.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
              </div>
              <div className="employer-filter-footer">
                <span>{new Intl.NumberFormat("fa-IR").format(filteredEmployers.length)} کارفرما از {new Intl.NumberFormat("fa-IR").format(employers.length)} مورد</span>
                <button className="employer-filter-reset" type="button" onClick={resetEmployerFilters}>پاک کردن فیلترها</button>
              </div>
            </div>
          )}
          {isLoading ? (
            <div className="inline-loading">در حال دریافت کارفرمایان...</div>
          ) : employers.length === 0 ? (
            <div className="question-empty">هنوز کارفرمایی ثبت نشده است.</div>
          ) : (
            filteredEmployers.length === 0 ? (
              <div className="question-empty">با این جست‌وجو و فیلترها کارفرمایی پیدا نشد.</div>
            ) : (
            <div className="employer-list">
              {filteredEmployers.map((employer) => (
              <div className="employer-list-item" key={employer.id}>
                <div className="employer-row">
                  <button
                    className="employer-row-open"
                    type="button"
                    aria-label={`نمایش پرونده کارفرما: ${employer.legal_name}`}
                    onClick={() => onOpenEmployer(employer.id)}
                  >
                    <div className="employer-avatar" aria-hidden="true">ک</div>
                    <div className="employer-info">
                      <strong>{employer.legal_name}</strong>
                      <span>{employer.employer_type || "نوع کارفرما ثبت نشده"} · {employer.status === "ACTIVE" ? "فعال" : employer.status === "INACTIVE" ? "غیرفعال" : "در بررسی"}</span>
                      {(employer.province || employer.city) && <small className="employer-location-summary">{[employer.province, employer.city].filter(Boolean).join("، ")}</small>}
                      <small>
                        {employer.versions.length
                          ? `${employer.versions.length} نسخه مزد: ${employer.versions.map((version) => version.version_label).join("، ")}`
                          : "هنوز نسخه اطلاعات مزد وارد نشده است"}
                      </small>
                    </div>
                    <div className="employer-version-chips">
                      {employer.versions.slice(0, 4).map((version) => (
                        <span className={version.status === "APPROVED" ? "version-chip version-approved" : "version-chip"} key={version.id}>
                          {version.version_label}
                        </span>
                      ))}
                    </div>
                    <span className="employer-row-chevron" aria-hidden="true">←</span>
                  </button>
                  {isAdmin && (
                    <button
                      className="employer-icon-action employer-icon-delete"
                      type="button"
                      disabled={deletingEmployerId === employer.id}
                      onClick={() => void handleDeleteEmployer(employer)}
                      aria-label={`حذف کارفرما: ${employer.legal_name}`}
                      title={deletingEmployerId === employer.id ? "در حال حذف..." : "حذف کارفرما"}
                    >
                      <TrashIcon />
                    </button>
                  )}
                </div>
              </div>
              ))}
            </div>
            )
          )}
          {!isAdmin && (
            <p className="permission-note">مشاهده اطلاعات کارفرمایان برای شما فعال است؛ ثبت کارفرما و ورود فایل اکسل فقط در اختیار مدیر سامانه است.</p>
          )}
        </section>
      )}


          {showImporter && isAdmin && (
                    <section className="content-card employer-import-card">
          <div className="card-heading">
            <div>
              <h2>ورود دفترچه و جدول مزد</h2>
              {parsedFile && <small className="employer-import-file-name">{parsedFile.originalFilename}</small>}
            </div>
            <button className="secondary-button action-close" type="button" onClick={closeImporter} aria-label="بستن پنجره ورود فایل">بستن</button>
          </div>

          {importFeedback && <div className="form-success" role="status">{importFeedback}</div>}
          {importError && <div className="form-error inline-error" role="alert">{importError}</div>}
          {parseError && <div className="form-error inline-error" role="alert">{parseError}</div>}

          {isParsing && <div className="inline-loading">در حال خواندن فایل...</div>}

          {parsedFile && (
            <form className="employer-import-form" onSubmit={handleImport}>
              <div className="form-section-title">تطبیق کارفرما و اطلاعات نسخه‌ها</div>
              <div className="employer-form-grid">
                <div className="field">
                  <label htmlFor="import-employer-existing">کارفرمای مقصد</label>
                  <select id="import-employer-existing" value={targetEmployerId} onChange={(event) => handleEmployerSelection(event.target.value)}>
                    <option value="">ثبت کارفرمای جدید بر اساس نام زیر</option>
                    {employers.map((employer) => <option key={employer.id} value={employer.id}>{employer.legal_name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="import-employer-name">نام کارفرما / شرکت *</label>
                  <input id="import-employer-name" value={targetEmployer.legalName} onChange={(event) => handleTargetNameChange(event.target.value)} required minLength={2} maxLength={200} />
                </div>
                <div className="field">
                  <label htmlFor="import-employer-national-id">شناسه ملی (اختیاری)</label>
                  <input id="import-employer-national-id" value={targetEmployer.nationalId} onChange={(event) => setTargetEmployer({ ...targetEmployer, nationalId: event.target.value })} maxLength={32} />
                </div>
                <div className="field">
                  <label htmlFor="import-employer-reg">شماره ثبت (اختیاری)</label>
                  <input id="import-employer-reg" value={targetEmployer.registrationNumber} onChange={(event) => setTargetEmployer({ ...targetEmployer, registrationNumber: event.target.value })} maxLength={80} />
                </div>
                <div className="field">
                  <label htmlFor="import-employer-kind">نوع کارفرما (اختیاری)</label>
                  <input id="import-employer-kind" value={targetEmployer.employerType} onChange={(event) => setTargetEmployer({ ...targetEmployer, employerType: event.target.value })} maxLength={100} />
                </div>
                <div className="field">
                  <label htmlFor="import-employer-province">استان</label>
                  <input id="import-employer-province" value={targetEmployer.province} onChange={(event) => setTargetEmployer({ ...targetEmployer, province: event.target.value })} maxLength={100} />
                </div>
                <div className="field">
                  <label htmlFor="import-employer-city">شهر</label>
                  <input id="import-employer-city" value={targetEmployer.city} onChange={(event) => setTargetEmployer({ ...targetEmployer, city: event.target.value })} maxLength={100} />
                </div>
                <div className="field">
                  <label htmlFor="import-employer-address">نشانی (اختیاری)</label>
                  <input id="import-employer-address" value={targetEmployer.address} onChange={(event) => setTargetEmployer({ ...targetEmployer, address: event.target.value })} maxLength={1000} />
                </div>
              </div>

              <div className="import-sheet-list">
                {parsedFile.sheets.map((sheet) => {
                  const included = selectedSheetSet.has(sheet.sheetName);
                  const mismatch = Boolean(
                    targetEmployer.legalName.trim() &&
                    (!sheet.employerNameInSheet || normalizeEmployerName(sheet.employerNameInSheet) !== normalizeEmployerName(targetEmployer.legalName)),
                  );
                  const duplicate = included && versionAlreadyExists(sheet, selectedImportEmployer);
                  return (
                    <article className={`import-sheet-row ${included ? "" : "sheet-excluded"}`} key={sheet.sheetName}>
                      <label className="sheet-checkbox">
                        <input type="checkbox" checked={included} onChange={() => toggleSheet(sheet.sheetName)} />
                        <span />
                      </label>
                      <div className="sheet-main">
                        <strong>شیت «{sheet.sheetName}» · نسخه سال {sheet.versionLabel}</strong>
                        <span>عنوان داخل فایل: {sheet.employerNameInSheet || "نام کارفرما نامشخص"}</span>
                        <small>تاریخ اجرا: {formatEffectiveDate(sheet.effectiveFrom)} · {sheet.rows.length} ردیف گروه · ضریب مزد: {sheet.multiplier ?? "در فایل مشخص نیست"}</small>
                        {mismatch && <em>{sheet.employerNameInSheet ? (included ? "عنوان این شیت با کارفرمای مقصد متفاوت است؛ برای ورود تأیید لازم است." : "عنوان متفاوت دارد و برای جلوگیری از انتساب اشتباه، پیش‌فرض کنار گذاشته شده است.") : "نام کارفرما در عنوان شیت قابل استخراج نیست؛ بازبینی و تأیید لازم است."}</em>}
                        {duplicate && <em>برای این سال از قبل نسخه‌ای ثبت شده است؛ این نسخه بازنویسی نمی‌شود.</em>}
                        {sheet.warnings.map((warning) => <small className="sheet-warning" key={warning}>{warning}</small>)}
                      </div>
                      <span className="sheet-status">{included ? (duplicate ? "تکراری" : "انتخاب شده") : "نادیده‌گرفته‌شده"}</span>
                    </article>
                  );
                })}
              </div>

              {parsedFile.warnings.map((warning) => <p className="import-warning" key={warning}>{warning}</p>)}
              {sheetNameMismatches.length > 0 && (
                <label className="import-confirmation">
                  <input type="checkbox" checked={confirmMismatch} onChange={(event) => setConfirmMismatch(event.target.checked)} />
                  تأیید می‌کنم همه شیت‌های انتخاب‌شده، با وجود تفاوت عنوان داخلی، متعلق به کارفرمای مقصد هستند.
                </label>
              )}
              {duplicateSheets.length > 0 && (
                <p className="form-error inline-error">سال‌های تکراری را از انتخاب خارج کنید یا نسخه موجود را جداگانه بررسی کنید. داده قبلی هیچ‌گاه خودکار جایگزین نمی‌شود.</p>
              )}

              <div className="form-actions">
                <button className="secondary-button action-cancel" type="button" onClick={closeImporter}>
                  لغو فایل
                </button>
                <button
                  className="primary-button action-import"
                  type="submit"
                  disabled={isImporting || selectedSheets.length === 0 || targetEmployer.legalName.trim().length < 2 || (sheetNameMismatches.length > 0 && !confirmMismatch) || duplicateSheets.length > 0}
                >
                  {isImporting ? "در حال ثبت نسخه‌ها..." : "ثبت اطلاعات"}
                </button>
              </div>
            </form>
          )}
        </section>
          )}
      {view === "detail" && (
        <section className="content-card employer-detail-page">
          <div className="employer-page-toolbar">
            <button className="secondary-button action-back" type="button" onClick={onBack}>بازگشت به فهرست کارفرمایان</button>
            <div>
              <h2>{pageEmployer?.legal_name ?? "پرونده کارفرما"}</h2>
              <p>مشخصات کارفرما، نسخه‌های طرح و جداول گروه و مزد</p>
            </div>
            {pageEmployer && (
              <button
                className="employer-sample-export-button"
                type="button"
                onClick={() => void handleExportEmployerWorkbook()}
                disabled={isLoading || isExportingEmployerWorkbook || pageEmployer.versions.length === 0}
                title={pageEmployer.versions.length === 0 ? "برای این کارفرما جدول مزدی ثبت نشده است" : "دانلود نمونه اکسل قابل ورود"}
              >
                <ExcelExportIcon />
                <span>{isExportingEmployerWorkbook ? "در حال ساخت فایل..." : "دانلود نمونه اکسل"}</span>
              </button>
            )}
          </div>
          {employerWorkbookFeedback && <div className="form-success" role="status">{employerWorkbookFeedback}</div>}
          {employerWorkbookError && <div className="form-error inline-error" role="alert">{employerWorkbookError}</div>}
          {loadError && <div className="form-error inline-error" role="alert">{loadError}</div>}
          {isLoading ? (
            <div className="inline-loading">در حال دریافت پرونده کارفرما...</div>
          ) : pageEmployer ? (
<section className="employer-detail-panel" aria-label={`جزئیات ${pageEmployer.legal_name}`}>
                    {editFeedback && editingEmployerId === null && <div className="form-success" role="status">{editFeedback}</div>}
                    <div className="employer-detail-heading">
                      <div>
                        <strong>مشخصات کارفرما</strong>
                      </div>
                      {isAdmin && editingEmployerId !== pageEmployer.id && (
                        <button
                          className="employer-icon-action employer-icon-edit"
                          type="button"
                          onClick={() => startEditingEmployer(pageEmployer)}
                          aria-label="ویرایش مشخصات کارفرما"
                          title="ویرایش مشخصات کارفرما"
                        >
                          <PencilIcon />
                        </button>
                      )}
                    </div>

                    {editingEmployerId === pageEmployer.id ? (
                      <form className="employer-edit-form" onSubmit={(event) => void handleUpdateEmployer(event, pageEmployer.id)}>
                        {editError && <div className="form-error inline-error" role="alert">{editError}</div>}
                        <div className="employer-form-grid">
                          <div className="field">
                            <label htmlFor={`edit-employer-name-${pageEmployer.id}`}>نام کارفرما / شرکت *</label>
                            <input id={`edit-employer-name-${pageEmployer.id}`} value={editForm.legalName} onChange={(event) => setEditForm({ ...editForm, legalName: event.target.value })} minLength={2} maxLength={200} required />
                          </div>
                          <div className="field">
                            <label htmlFor={`edit-employer-national-${pageEmployer.id}`}>شناسه ملی</label>
                            <input id={`edit-employer-national-${pageEmployer.id}`} value={editForm.nationalId} onChange={(event) => setEditForm({ ...editForm, nationalId: event.target.value })} maxLength={32} />
                          </div>
                          <div className="field">
                            <label htmlFor={`edit-employer-registration-${pageEmployer.id}`}>شماره ثبت</label>
                            <input id={`edit-employer-registration-${pageEmployer.id}`} value={editForm.registrationNumber} onChange={(event) => setEditForm({ ...editForm, registrationNumber: event.target.value })} maxLength={80} />
                          </div>
                          <div className="field">
                            <label htmlFor={`edit-employer-type-${pageEmployer.id}`}>نوع کارفرما</label>
                            <input id={`edit-employer-type-${pageEmployer.id}`} value={editForm.employerType} onChange={(event) => setEditForm({ ...editForm, employerType: event.target.value })} maxLength={100} />
                          </div>
                          <div className="field">
                            <label htmlFor={`edit-employer-province-${pageEmployer.id}`}>استان</label>
                            <input id={`edit-employer-province-${pageEmployer.id}`} value={editForm.province} onChange={(event) => setEditForm({ ...editForm, province: event.target.value })} maxLength={100} />
                          </div>
                          <div className="field">
                            <label htmlFor={`edit-employer-city-${pageEmployer.id}`}>شهر</label>
                            <input id={`edit-employer-city-${pageEmployer.id}`} value={editForm.city} onChange={(event) => setEditForm({ ...editForm, city: event.target.value })} maxLength={100} />
                          </div>
                          <div className="field">
                            <label htmlFor={`edit-employer-status-${pageEmployer.id}`}>وضعیت</label>
                            <select id={`edit-employer-status-${pageEmployer.id}`} value={editStatus} onChange={(event) => setEditStatus(event.target.value as "ACTIVE" | "INACTIVE" | "UNDER_REVIEW")}>
                              <option value="ACTIVE">فعال</option>
                              <option value="INACTIVE">غیرفعال</option>
                              <option value="UNDER_REVIEW">در بررسی</option>
                            </select>
                          </div>
                          <div className="field employer-address-field">
                            <label htmlFor={`edit-employer-address-${pageEmployer.id}`}>نشانی</label>
                            <textarea id={`edit-employer-address-${pageEmployer.id}`} value={editForm.address} onChange={(event) => setEditForm({ ...editForm, address: event.target.value })} maxLength={1000} rows={2} />
                          </div>
                        </div>
                        <div className="form-actions">
                          <button className="secondary-button" type="button" onClick={cancelEditingEmployer} disabled={isUpdatingEmployer}>انصراف</button>
                          <button className="primary-button" type="submit" disabled={isUpdatingEmployer || editForm.legalName.trim().length < 2}>
                            {isUpdatingEmployer ? "در حال ذخیره..." : "ذخیره تغییرات"}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="employer-detail-grid">
                          <div><span>نام کارفرما</span><strong>{pageEmployer.legal_name}</strong></div>
                          <div><span>شناسه ملی</span><strong>{pageEmployer.national_id || "ثبت نشده"}</strong></div>
                          <div><span>شماره ثبت</span><strong>{pageEmployer.registration_number || "ثبت نشده"}</strong></div>
                          <div><span>نوع کارفرما</span><strong>{pageEmployer.employer_type || "ثبت نشده"}</strong></div>
                          <div><span>استان</span><strong>{pageEmployer.province || "ثبت نشده"}</strong></div>
                          <div><span>شهر</span><strong>{pageEmployer.city || "ثبت نشده"}</strong></div>
                          <div><span>وضعیت</span><strong>{pageEmployer.status === "ACTIVE" ? "فعال" : pageEmployer.status === "INACTIVE" ? "غیرفعال" : "در بررسی"}</strong></div>
                          <div className="employer-detail-wide"><span>نشانی</span><strong>{pageEmployer.address || "ثبت نشده"}</strong></div>
                        </div>
                        <div className="employer-detail-versions">
                          <div className="employer-years-heading"><strong>سال‌های جدول مزد</strong>{isAdmin&&<button className="primary-button employer-add-year-button action-add-year" type="button" onClick={beginNewWage}>افزودن سال</button>}</div>
                          {pageEmployer.versions.length>0?<div className="employer-year-tabs" role="tablist" aria-label="سال‌های جدول مزد">{pageEmployer.versions.map(version=><button key={version.id} type="button" role="tab" aria-selected={expandedVersionId===version.id} className={`employer-year-tab ${expandedVersionId===version.id?"employer-year-tab-active":""}`} onClick={()=>{setCreatingWage(false);setEditingWageId(null);setExpandedVersionId(version.id);setVersionDetailError("");void loadVersionDetails(pageEmployer.id,version.id);}}><strong>{version.version_label}</strong><small>{new Intl.NumberFormat("fa-IR").format(version.row_count)} گروه</small></button>)}</div>:<p className="employer-catalog-empty">برای این کارفرما جدولی ثبت نشده است. نخستین سال را دستی وارد کنید.</p>}
                        </div>
                        {wageFeedback&&<div className="form-success" role="status">{wageFeedback}</div>}{wageError&&<div className="form-error inline-error" role="alert">{wageError}</div>}
                        {(creatingWage||editingWageId===expandedVersionId)&&isAdmin&&<form className="employer-wage-editor-form" onSubmit={event=>void submitWageVersion(event)}>
                          <div className="employer-wage-editor-heading"><strong>{creatingWage?"ثبت دستی جدول مزد سال جدید":`ویرایش جدول مزد سال ${wageDraft.versionLabel}`}</strong><small>مبالغ را به ریال در روز وارد کنید. پس از ویرایش، نسخه نیازمند بازبینی مجدد خواهد بود.</small></div>
                          <div className="employer-wage-editor-meta">
                            <label>سال شمسی<input value={wageDraft.versionLabel} onChange={e=>setWageDraft({...wageDraft,versionLabel:e.target.value})} maxLength={4} readOnly={Boolean(editingWageId)} required /></label>
                            <label>تاریخ شروع اعتبار<input value={wageDraft.effectiveFromJalali} onChange={e=>setWageDraft({...wageDraft,effectiveFromJalali:e.target.value})} placeholder="۱۴۰۴/۰۱/۰۱" required /></label>
                            <label>ضریب ریالی جدول<input value={wageDraft.multiplier} onChange={e=>setWageDraft({...wageDraft,multiplier:e.target.value})} inputMode="decimal" /></label>
                            <label>مزد مبنای روزانه (ریال)<input value={wageDraft.baseSalaryRial} onChange={e=>setWageDraft({...wageDraft,baseSalaryRial:e.target.value})} inputMode="decimal" /></label>
                          </div>
                          <div className="employer-wage-table-scroll"><table className="employer-wage-data-table employer-wage-edit-table"><thead><tr><th>گروه</th><th>نرخ پایه سنوات</th><th>مزد شغل روزانه</th><th>امتیاز سنوات</th><th>مزد مبنای روزانه</th><th>عملیات</th></tr></thead><tbody>
                            {wageDraft.rows.map(row=><tr key={row.localId}>
                              <td><input aria-label="شماره گروه" value={row.jobGroup} onChange={e=>updateWageRow(row.localId,"jobGroup",e.target.value)} required /></td>
                              <td><input aria-label="نرخ پایه سنوات" value={row.baseSeniorityRate} onChange={e=>updateWageRow(row.localId,"baseSeniorityRate",e.target.value)} inputMode="decimal" /></td>
                              <td><input aria-label="مزد شغل روزانه" value={row.jobWageRial} onChange={e=>updateWageRow(row.localId,"jobWageRial",e.target.value)} inputMode="decimal" required /></td>
                              <td><input aria-label="امتیاز سنوات" value={row.seniorityPoints} onChange={e=>updateWageRow(row.localId,"seniorityPoints",e.target.value)} /></td>
                              <td><input aria-label="مزد مبنای روزانه ردیف" value={row.rowBaseSalaryRial} onChange={e=>updateWageRow(row.localId,"rowBaseSalaryRial",e.target.value)} inputMode="decimal" /></td>
                              <td>
                                <button
                                  type="button"
                                  className="employer-icon-action employer-icon-delete employer-wage-row-delete"
                                  onClick={()=>setWageDraft(current=>({...current,rows:current.rows.filter(item=>item.localId!==row.localId)}))}
                                  aria-label={`حذف ردیف گروه ${row.jobGroup}`}
                                  title="حذف ردیف"
                                >
                                  <TrashIcon />
                                </button>
                              </td>
                            </tr>)}
                          </tbody></table></div>
                          <div className="employer-wage-editor-footer"><button className="secondary-button action-add-row" type="button" onClick={()=>setWageDraft(current=>({...current,rows:[...current.rows,makeWageRowDraft(current.rows.length+1)]}))}>افزودن ردیف</button><div className="form-actions"><button className="secondary-button action-cancel" type="button" disabled={savingWage} onClick={()=>{setCreatingWage(false);setEditingWageId(null);setWageError("");}}>انصراف</button><button className="primary-button action-save" type="submit" disabled={savingWage||!wageDraft.rows.length}>{savingWage?"در حال ذخیره...":"ذخیره جدول"}</button></div></div>
                        </form>}
                        {expandedVersionId&&pageEmployer.versions.some(v=>v.id===expandedVersionId)&&<div className="employer-version-detail">
                          {loadingVersionId===expandedVersionId&&<div className="inline-loading">در حال دریافت جدول مزد...</div>}
                          {versionDetailError&&<div className="form-error inline-error" role="alert">{versionDetailError}</div>}
                          {activeWageDetail && (<><div className="employer-wage-heading"><div><strong>جدول مزد گروه‌های شغلی · سال {activeWageDetail.version.version_label}</strong><small>تاریخ اجرا: {formatEffectiveDate(activeWageDetail.version.effective_from)}</small></div><div className="employer-wage-heading-actions">
                            {activeWageDetail.rows.length > 0 && <ExportReportButton
                              title="جدول مزد گروه‌های شغلی"
                              companyName={pageEmployer.legal_name}
                              headerSubtitle={"سال جدول مزد: " + activeWageDetail.version.version_label}
                              filenameBase={"جدول_مزد_" + pageEmployer.legal_name + "_" + activeWageDetail.version.version_label}
                              defaultOrientation="landscape" rows={activeWageDetail.rows}
                              columns={[
                                { key: "job_group", label: "گروه", width: 12, value: (row) => new Intl.NumberFormat("fa-IR").format(row.job_group) },
                                { key: "base_seniority", label: "نرخ پایه سنوات", width: 22, value: (row) => formatRialHundredths(row.base_seniority_rate_hundredths) },
                                { key: "job_wage", label: "مزد شغل روزانه", width: 22, value: (row) => formatRialHundredths(row.job_wage_rial_hundredths) },
                                { key: "seniority_points", label: "امتیاز سنوات", width: 16, value: (row) => row.seniority_points === null ? "—" : new Intl.NumberFormat("fa-IR").format(row.seniority_points) },
                                { key: "row_base_salary", label: "مزد مبنای روزانه", width: 24, value: (row) => formatRialHundredths(row.row_base_salary_rial_hundredths ?? activeWageDetail.version.base_salary_rial_hundredths) },
                              ]}
                              buttonLabel="چاپ و خروجی جدول مزد" iconOnly iconType="printer"
                            />}
                            {isAdmin&&!editingWageId&&!creatingWage&&<button
                              className="employer-icon-action employer-icon-edit"
                              type="button"
                              onClick={()=>beginEditWage(activeWageDetail)}
                              aria-label="ویرایش جدول مزد"
                              title="ویرایش جدول مزد"
                            ><PencilIcon /></button>}
                          </div></div>
                          {!editingWageId&&!creatingWage&&<><div className="employer-wage-summary"><div><span>ضریب ریالی جدول مزد</span><strong>{formatDecimal(activeWageDetail.version.multiplier_decimal)}</strong></div><div><span>مزد مبنای روزانه</span><strong>{formatRialHundredths(activeWageDetail.version.base_salary_rial_hundredths)} ریال</strong></div><div><span>تعداد گروه‌ها</span><strong>{new Intl.NumberFormat("fa-IR").format(activeWageDetail.rows.length)}</strong></div><div><span>وضعیت بازبینی</span><strong>{activeWageDetail.version.review_status==="VERIFIED"?"تأیید کارشناسی":activeWageDetail.version.review_status==="REJECTED"?"ردشده":"نیازمند بررسی"}</strong></div></div>
                          {activeWageDetail.rows.length>0?<div className="employer-wage-table-scroll"><table className="employer-wage-data-table"><thead><tr><th>گروه</th><th>نرخ پایه سنوات</th><th>مزد شغل روزانه</th><th>امتیاز سنوات</th><th>مزد مبنای روزانه</th></tr></thead><tbody>{activeWageDetail.rows.map(row=><tr key={row.id}><td>{new Intl.NumberFormat("fa-IR").format(row.job_group)}</td><td>{formatRialHundredths(row.base_seniority_rate_hundredths)}</td><td><strong>{formatRialHundredths(row.job_wage_rial_hundredths)}</strong></td><td>{row.seniority_points===null?"—":new Intl.NumberFormat("fa-IR").format(row.seniority_points)}</td><td>{formatRialHundredths(row.row_base_salary_rial_hundredths??activeWageDetail.version.base_salary_rial_hundredths)}</td></tr>)}</tbody></table></div>:<div className="question-empty">برای این نسخه ردیفی ثبت نشده است.</div>}</>}
                        <div className="employer-job-catalog">
                                  <div className="employer-wage-heading">
                                    <div><strong>فهرست عناوین شغلی و شرح وظایف</strong><small>این اطلاعات جدا از جدول مزد گروه‌ها نگهداری می‌شود.</small></div>
                                    {versionDetails[expandedVersionId].jobs.length > 0 && <ExportReportButton
                                      title={"فهرست عناوین شغلی " + activeWageDetail.version.version_label}
                                      filenameBase={"عناوین_شغلی_" + pageEmployer.legal_name}
                                      defaultOrientation="landscape" rows={versionDetails[expandedVersionId].jobs}
                                      columns={[
                                        { key: "job_code", label: "کد شغل", width: 16, value: (job) => job.job_code || "—" },
                                        { key: "job_title", label: "عنوان شغل", width: 28, value: (job) => job.job_title },
                                        { key: "job_group", label: "گروه", width: 12, value: (job) => job.job_group === null ? "—" : new Intl.NumberFormat("fa-IR").format(job.job_group) },
                                        { key: "duties", label: "شرح وظایف", width: 48, value: (job) => job.duties || "ثبت نشده" },
                                        { key: "review_status", label: "وضعیت بررسی", width: 18, value: (job) => job.review_status === "VERIFIED" ? "تأییدشده" : job.review_status === "REJECTED" ? "ردشده" : "نیازمند بررسی" },
                                      ]}
                                      buttonLabel="خروجی فهرست مشاغل" iconOnly iconType="download"
                                    />}
                                  </div>
                                  {versionDetails[expandedVersionId].jobs.length > 0 ? (
                                    <div className="employer-wage-table-scroll">
                                      <table className="employer-wage-data-table">
                                        <thead><tr><th>کد شغل</th><th>عنوان شغل</th><th>گروه</th><th>شرح وظایف</th><th>وضعیت بررسی</th></tr></thead>
                                        <tbody>
                                          {versionDetails[expandedVersionId].jobs.map((job) => (
                                            <tr key={job.id}>
                                              <td>{job.job_code || "—"}</td>
                                              <td><strong>{job.job_title}</strong></td>
                                              <td>{job.job_group === null ? "—" : new Intl.NumberFormat("fa-IR").format(job.job_group)}</td>
                                              <td className="employer-duties-cell">{job.duties || "ثبت نشده"}</td>
                                              <td>{job.review_status === "VERIFIED" ? "تأییدشده" : job.review_status === "REJECTED" ? "ردشده" : "نیازمند بررسی"}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <p className="employer-catalog-empty">
                                      برای این نسخه هنوز عنوان شغل و شرح وظایف وارد نشده است. فایل اکسل فعلی فقط جدول مزد گروه‌ها را دارد؛ برای تکمیل این بخش باید دفترچه یا فهرست مشاغل کارفرما جداگانه دریافت و وارد شود.
                                    </p>
                                  )}
                                  <p className="employer-review-note">
                                    {versionDetails[expandedVersionId].version.review_status === "VERIFIED"
                                      ? "جدول مزد توسط کارشناس تأیید شده است."
                                      : "این داده‌ها هنوز تأیید کارشناسی نشده‌اند و پیش از استفاده در محاسبات نهایی باید بازبینی شوند."}
                                  </p>
                                </div>
                              </>
                            )}
                          </div>
                        }
                      </>
                    )}
                  </section>
          ) : (
            <div className="question-empty">پروندهٔ کارفرمای موردنظر پیدا نشد.</div>
          )}
        </section>
      )}

      {view === "create" && (
        <>
          <section className="content-card employer-create-page">
            <div className="card-heading employer-create-heading">
              <div>
                <button className="secondary-button employer-back-button action-back" type="button" onClick={onBack}>بازگشت به فهرست کارفرمایان</button>
                <h2>کارفرما جدید</h2>
                <p>مشخصات پایه کارفرما را ثبت کنید.</p>
              </div>
            </div>
            {employerFeedback && <div className="form-success" role="status">{employerFeedback}</div>}
            {employerError && <div className="form-error inline-error" role="alert">{employerError}</div>}
            {isAdmin ? (
                        <form className="employer-form" onSubmit={handleCreateEmployer}>
            <div className="form-section-title">مشخصات پایه کارفرما</div>
            <div className="employer-form-grid">
              <div className="field">
                <label htmlFor="employer-legal-name">نام کارفرما / شرکت *</label>
                <input id="employer-legal-name" value={createForm.legalName} onChange={(event) => setCreateForm({ ...createForm, legalName: event.target.value })} minLength={2} maxLength={200} required />
              </div>
              <div className="field">
                <label htmlFor="employer-national-id">شناسه ملی</label>
                <input id="employer-national-id" value={createForm.nationalId} onChange={(event) => setCreateForm({ ...createForm, nationalId: event.target.value })} maxLength={32} />
              </div>
              <div className="field">
                <label htmlFor="employer-registration-number">شماره ثبت</label>
                <input id="employer-registration-number" value={createForm.registrationNumber} onChange={(event) => setCreateForm({ ...createForm, registrationNumber: event.target.value })} maxLength={80} />
              </div>
              <div className="field">
                <label htmlFor="employer-type">نوع کارفرما</label>
                <input id="employer-type" value={createForm.employerType} onChange={(event) => setCreateForm({ ...createForm, employerType: event.target.value })} maxLength={100} placeholder="برای نمونه: دستگاه اجرایی، شرکت خصوصی..." />
              </div>
              <div className="field">
                <label htmlFor="employer-province">استان</label>
                <input id="employer-province" value={createForm.province} onChange={(event) => setCreateForm({ ...createForm, province: event.target.value })} maxLength={100} />
              </div>
              <div className="field">
                <label htmlFor="employer-city">شهر</label>
                <input id="employer-city" value={createForm.city} onChange={(event) => setCreateForm({ ...createForm, city: event.target.value })} maxLength={100} />
              </div>
              <div className="field employer-address-field">
                <label htmlFor="employer-address">نشانی</label>
                <textarea id="employer-address" value={createForm.address} onChange={(event) => setCreateForm({ ...createForm, address: event.target.value })} maxLength={1000} rows={2} />
              </div>
            </div>
            <p className="privacy-note">در نمونه Excel فقط نام کارفرما از عنوان جدول قابل استخراج است؛ شناسه ملی، شماره ثبت، نوع و نشانی در صورت نیاز دستی تکمیل می‌شوند.</p>
            <div className="form-actions">
              <button className="secondary-button action-cancel" type="button" onClick={() => { setCreateForm(emptyEmployerForm); setEmployerError(""); }}>انصراف</button>
              <button className="primary-button action-save" type="submit" disabled={isSavingEmployer || createForm.legalName.trim().length < 2}>
                {isSavingEmployer ? "در حال ثبت..." : "ثبت مشخصات"}
              </button>
            </div>
          </form>
            ) : (
              <p className="permission-note">ثبت کارفرما و ورود فایل اکسل فقط در اختیار مدیر سامانه است.</p>
            )}
          </section>

        </>
      )}
    </div>
  );
}
