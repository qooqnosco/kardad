import { Suspense, lazy, useEffect, useState, type FormEvent } from "react";
import {
  BookMarked,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileBarChart2,
  FileText,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  PlusCircle,
  RefreshCw,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Table2,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { PASSWORD_ITERATIONS } from "./auth-constants";
import { createLoginProof, derivePasswordMaterial } from "./password";
import { ExportReportButton } from "./ExportReportModal";
import { ModernRtlSidebar, type SidebarGroup } from "./ModernRtlSidebar";
import { JalaliDatePicker } from "./components/JalaliDatePicker";

const EmployersPanel = lazy(() =>
  import("./EmployersPanel").then((module) => ({ default: module.EmployersPanel })),
);
const JobsBankPanel = lazy(() =>
  import("./JobsBankPanel").then((module) => ({ default: module.JobsBankPanel })),
);
const WageSourcesPanel = lazy(() =>
  import("./WageSourcesPanel").then((module) => ({ default: module.WageSourcesPanel })),
);
const WageCalculatorPanel = lazy(() =>
  import("./WageCalculatorPanel").then((module) => ({ default: module.WageCalculatorPanel })),
);
const CaseWageAssessmentsPanel = lazy(() =>
  import("./CaseWageAssessmentsPanel").then((module) => ({ default: module.CaseWageAssessmentsPanel })),
);
import type { CircularYear } from "./data/wageClassificationEngine";
import type { TransferredCalculatorContext } from "./WageCalculatorPanel";
import { jalaliToGregorianIso, toEnglishDigits } from "./utils/validation";

const modules = [
  { id: "dashboard", title: "داشبورد کارشناسی", icon: "▦", group: "اصلی" },
  { id: "cases", title: "پرونده‌های کارشناسی", icon: "▤", group: "پرونده‌ها" },
  { id: "employers", title: "کارفرمایان", icon: "▥", group: "پرونده‌ها" },
  { id: "employerNew", title: "کارفرما جدید", icon: "▤", group: "پرونده‌ها", parentId: "employers" },
  { id: "workers", title: "کارگران و سوابق اشتغال", icon: "♙", group: "پرونده‌ها" },
  { id: "handbooks", title: "دفترچه‌های مشاغل", icon: "▧", group: "اطلاعات پایه" },
  { id: "jobs", title: "بانک مشاغل", icon: "⌕", group: "اطلاعات پایه" },
  { id: "jobNew", title: "شغل جدید", icon: "+", group: "اطلاعات پایه", parentId: "jobs" },
  { id: "wages", title: "منابع و جداول مزد", icon: "▨", group: "اطلاعات پایه" },
  { id: "calculator", title: "محاسبه‌گر مابه‌التفاوت", icon: "∑", group: "محاسبات" },
  { id: "reviews", title: "کنترل مغایرت‌ها", icon: "◎", group: "محاسبات" },
  { id: "reports", title: "گزارش‌های کارشناسی", icon: "▥", group: "خروجی‌ها" },
  { id: "users", title: "کاربران و دسترسی‌ها", icon: "♧", group: "مدیریت" },
] as const;

type ModuleId = (typeof modules)[number]["id"];
type AuthStatus = "loading" | "anonymous" | "authenticated";

function NavModuleIcon({ id }: { id: ModuleId }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };
  switch (id) {
    case "dashboard":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
          <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
          <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
          <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
        </svg>
      );
    case "cases":
      return (
        <svg {...common}>
          <path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" />
          <path d="M9 13h6" />
        </svg>
      );
    case "employers":
      return (
        <svg {...common}>
          <path d="M4 20h16" />
          <path d="M6 20V6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v14" />
          <path d="M14 10h4a1 1 0 0 1 1 1v9" />
          <path d="M9 9h2M9 13h2" />
        </svg>
      );
    case "employerNew":
      return (
        <svg {...common}>
          <path d="M4 20h10" />
          <path d="M6 20V6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v5" />
          <path d="M17 13v6M14 16h6" />
        </svg>
      );
    case "workers":
      return (
        <svg {...common}>
          <circle cx="9.5" cy="8" r="3.2" />
          <path d="M4 19a5.5 5.5 0 0 1 11 0" />
          <path d="M16 11a2.5 2.5 0 1 0 0-5" />
          <path d="M19.5 19a4.2 4.2 0 0 0-3-3.9" />
        </svg>
      );
    case "handbooks":
      return (
        <svg {...common}>
          <path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v18H7.5A2.5 2.5 0 0 0 5 22V4.5Z" />
          <path d="M5 18.5A2.5 2.5 0 0 1 7.5 16H19" />
          <path d="M9.5 7.5h6M9.5 11h4.5" />
        </svg>
      );
    case "jobs":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-4.2-4.2" />
          <path d="M8.5 11h5" />
        </svg>
      );
    case "jobNew":
      return (
        <svg {...common}>
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="m15 15 4.5 4.5" />
          <path d="M10.5 7.5v6M7.5 10.5h6" />
        </svg>
      );
    case "wages":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M3 10h18M9 10v10M15 10v10" />
        </svg>
      );
    case "calculator":
      return (
        <svg {...common}>
          <rect x="5" y="3" width="14" height="18" rx="2.5" />
          <path d="M8.5 7.5h7" />
          <path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01" />
        </svg>
      );
    case "reviews":
      return (
        <svg {...common}>
          <path d="M12 3 4.5 6.5V12c0 4.6 3.2 7.8 7.5 9 4.3-1.2 7.5-4.4 7.5-9V6.5L12 3Z" />
          <path d="m9 12.2 2 2 4-4.2" />
        </svg>
      );
    case "reports":
      return (
        <svg {...common}>
          <path d="M6 3h9l4 4v14H6V3Z" />
          <path d="M14 3v5h5" />
          <path d="M9.5 13h5M9.5 16.5h5M9.5 9.5h2" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 19.5a7 7 0 0 1 14 0" />
        </svg>
      );
  }
}

type UserRole = { code: string; title_fa: string };
type AuthUser = {
  id: string;
  email: string | null;
  mobile: string | null;
  displayName: string;
  roles: UserRole[];
};

type CaseRecord = {
  id: string;
  case_number: string;
  authority_name: string;
  authority_branch: string | null;
  case_subject: string | null;
  appointment_date?: string | null;
  received_at: string;
  due_date: string | null;
  status: string;
  created_at: string;
};

type CaseQuestion = {
  id: string;
  case_id: string;
  question_text: string;
  response_text: string | null;
  sort_order: number;
  status: "OPEN" | "ANSWERED" | "NOT_APPLICABLE" | string;
  created_at: string;
};

type PartyType = "PERSON" | "ORGANIZATION";
type PartyRole = "CLAIMANT" | "RESPONDENT" | "THIRD_PARTY" | "OTHER";
type CaseParty = {
  id: string;
  case_id: string;
  party_type: PartyType;
  party_role: PartyRole;
  display_name: string;
  worker_id: string | null;
  employer_id: string | null;
  created_at: string;
};
type PartyForm = {
  partyType: PartyType;
  partyRole: PartyRole;
  displayName: string;
  createWorkerRecord: boolean;
  birthDate: string;
  createEmployerRecord: boolean;
};

type AdminUser = {
  id: string;
  displayName: string;
  email: string | null;
  mobile: string | null;
  status: string;
  createdAt: string;
  roles: { code: string; title: string }[];
};

type AssignableUser = {
  id: string;
  displayName: string;
  email: string | null;
  mobile: string | null;
  status: string;
  roles: string[];
};

type CaseAssignment = {
  id: string;
  user_id: string;
  display_name: string;
  email: string | null;
  mobile: string | null;
  assignment_role: "LEAD_EXPERT" | "CONTRIBUTOR" | "REVIEWER";
  assigned_at: string;
  revoked_at: string | null;
  assigned_by_name: string;
};

type ResponseRevision = {
  id: string;
  question_id: string;
  revision_number: number;
  response_text: string;
  created_at: string;
  created_by_name: string;
};

type CaseForm = {
  caseNumber: string;
  authorityName: string;
  authorityBranch: string;
  caseSubject: string;
  appointmentDate: string;
  dueDate: string;
};

const emptyCaseForm: CaseForm = {
  caseNumber: "",
  authorityName: "",
  authorityBranch: "",
  caseSubject: "",
  appointmentDate: "",
  dueDate: "",
};

const descriptions: Record<ModuleId, string> = {
  dashboard: "نمای کلی فعالیت‌ها و پرونده‌های کارشناسی",
  cases: "ثبت و پیگیری پرونده، قرار کارشناسی، پرسش‌های مرجع رسیدگی و مستندات",
  employers: "فهرست کارفرمایان و پرونده گروه‌ها و جداول مزد",
  employerNew: "ثبت مشخصات پایه کارفرمای جدید",
  workers: "اطلاعات کارگران و دوره‌های اشتغال مستند",
  handbooks: "دفترچه اختصاصی هر کارفرما و نسخه‌های تاریخ‌دار اصلاحیه‌ها",
  jobs: "عناوین، کدها، گروه‌ها و شرح وظایف مشاغل",
  jobNew: "تعریف دستی شغل جدید، گروه شغلی و شرایط احراز در بانک مشاغل",
  wages: "منابع رسمی مزد، پایه سنوات و نسخه‌های دارای تاریخ اعتبار",
  calculator: "محاسبات مستقل بر اساس دفترچه کارفرما یا طرح طبقه‌بندی کشوری",
  reviews: "بررسی اختلاف عنوان، وظایف واقعی، گروه و داده‌های ثبت‌شده",
  reports: "تهیه گزارش مستند و قابل بازبینی برای پاسخ به قرار کارشناسی",
  users: "مدیریت کاربران، نقش‌ها، مجوزها و سوابق عملیات",
};

const partyTypeLabels: Record<PartyType, string> = {
  PERSON: "شخص",
  ORGANIZATION: "سازمان / کارفرما",
};
const partyRoleLabels: Record<PartyRole, string> = {
  CLAIMANT: "خواهان",
  RESPONDENT: "خوانده",
  THIRD_PARTY: "شخص ثالث",
  OTHER: "سایر",
};

const assignmentRoleLabels: Record<CaseAssignment["assignment_role"], string> = {
  LEAD_EXPERT: "کارشناس مسئول",
  CONTRIBUTOR: "کارشناس همکار",
  REVIEWER: "بازبین",
};

const questionStatusLabels: Record<string, string> = {
  OPEN: "در انتظار پاسخ",
  ANSWERED: "پاسخ ثبت شده",
  NOT_APPLICABLE: "غیرقابل اعمال",
};

const statusLabels: Record<string, string> = {
  OPEN: "باز",
  IN_PROGRESS: "در حال رسیدگی",
  WAITING_FOR_DOCUMENTS: "در انتظار مدارک",
  UNDER_REVIEW: "در حال بازبینی",
  FINALIZED: "نهایی‌شده",
  CLOSED: "مختومه",
};

function safeErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message.trim() : "";
  return /[\u0600-\u06FF]/.test(message) ? message : fallback;
}

const persianMediumDateFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium",
  timeZone: "UTC",
});

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = value.includes("T") ? new Date(value) : new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "—";
  return persianMediumDateFormatter.format(date);
}

async function responseError(response: Response): Promise<string> {
  let code = "";
  try {
    const body = await response.json() as { error?: string };
    code = body.error ?? "";
  } catch {
    // Use the HTTP status when the response does not contain JSON.
  }

  if (response.status === 429 || code === "TOO_MANY_ATTEMPTS") {
    return "تعداد تلاش‌های ورود بیش از حد مجاز است. پس از ۱۵ دقیقه دوباره تلاش کنید.";
  }
  if (code === "AUTH_CONFIGURATION_ERROR" || response.status === 503) {
    return "تنظیمات امنیتی احراز هویت کامل نیست؛ ورود فعلاً در دسترس نیست.";
  }
  if (code === "INVALID_CREDENTIALS" || response.status === 401) {
    return "شناسه ورود یا گذرواژه صحیح نیست.";
  }
  if (code === "FORBIDDEN") {
    return "حساب شما مجوز انجام این عملیات را ندارد.";
  }
  if (code === "CASE_READ_ONLY") {
    return "پرونده نهایی یا مختومه است و امکان تغییر آن وجود ندارد.";
  }
  if (code === "CASE_NOT_FOUND" || code === "QUESTION_NOT_FOUND") {
    return "پرونده یا پرسش یافت نشد، یا دسترسی لازم را ندارید.";
  }
  if (code === "INVITATION_INVALID_OR_EXPIRED" || code === "INVITATION_ALREADY_USED") {
    return "پیوند دعوت معتبر نیست، منقضی شده یا قبلاً استفاده شده است.";
  }
  if (code === "USER_ALREADY_EXISTS") {
    return "برای این رایانامه یا شماره همراه حساب کاربری وجود دارد.";
  }
  if (code === "USER_NOT_FOUND") {
    return "حساب کاربری موردنظر در سامانه یافت نشد.";
  }
  if (code === "INVITATION_ALREADY_ACTIVE") {
    return "برای این مشخصات یک دعوت فعال وجود دارد.";
  }
  if (code === "LEAD_TRANSFER_REQUIRED") {
    return "کارشناس مسئول را نمی‌توان بدون جایگزین لغو کرد؛ ابتدا مسئول جدید را تخصیص دهید.";
  }
  if (code === "ASSIGNEE_NOT_FOUND" || code === "ASSIGNEE_ROLE_MISMATCH") {
    return "کاربر انتخاب‌شده فعال نیست یا نقش سازمانی لازم را ندارد.";
  }
  if (code === "CASE_ASSIGNMENT_CONFLICT") {
    return "این تخصیص تکراری یا با مسئول فعلی پرونده در تعارض است.";
  }
  if (code === "LINKED_WORKER_NOT_FOUND" || code === "LINKED_EMPLOYER_NOT_FOUND") {
    return "شخص یا کارفرمای پیوندشده در سامانه یافت نشد.";
  }
  if (code === "VALIDATION_FAILED") {
    return "اطلاعات واردشده معتبر نیست. متن و تاریخ‌ها را بررسی کنید.";
  }
  if (code === "ORIGIN_NOT_ALLOWED" || response.status === 403) {
    return "درخواست از مبدأ مجاز ارسال نشده است.";
  }
  return "ارتباط با سامانه با خطا مواجه شد. دوباره تلاش کنید.";
}

async function fetchCurrentUser(): Promise<AuthUser> {
  const response = await fetch("/api/auth/me", { credentials: "same-origin" });
  if (!response.ok) throw new Error("نشست معتبر دریافت نشد. دوباره وارد شوید.");
  const body = await response.json() as { user: AuthUser };
  return body.user;
}

function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">ک</div>
      <div>
        <div className="brand-name">کارداد</div>
        <div className="brand-caption">سامانه کارشناسی</div>
      </div>
    </div>
  );
}

function LoginScreen({
  onLogin,
  onBootstrapped,
  busy,
  error,
}: {
  onLogin: (identifier: string, password: string) => Promise<void>;
  onBootstrapped: () => Promise<void>;
  busy: boolean;
  error: string;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [needsPepperReset, setNeedsPepperReset] = useState(false);
  const [setupMode, setSetupMode] = useState(false);
  const [pepperResetMode, setPepperResetMode] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState("");

  useEffect(() => {
    fetch("/api/preview/bootstrap-status", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { needsBootstrap: false, needsPepperReset: false }))
      .then((data: { needsBootstrap?: boolean; needsPepperReset?: boolean }) => {
        if (data.needsBootstrap) setNeedsBootstrap(true);
        if (data.needsPepperReset) {
          setNeedsPepperReset(true);
          setPepperResetMode(true);
        }
      })
      .catch(() => {});
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setupMode && !pepperResetMode) {
      await onLogin(identifier.trim(), password);
      return;
    }
    setSetupError("");
    if (password.length < 14 || password.length > 128) {
      setSetupError("گذرواژه مدیر باید بین ۱۴ تا ۱۲۸ نویسه باشد.");
      return;
    }
    setSetupBusy(true);
    try {
      const trimmed = identifier.trim();
      if (pepperResetMode) {
        const saltRes = await fetch("/api/preview/pepper-reset-salt", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier: trimmed }),
        });
        if (!saltRes.ok) {
          setSetupError("خطا در دریافت نمک احراز هویت برای بازنشانی گذرواژه مدیر.");
          return;
        }
        const { salt } = (await saltRes.json()) as { salt: string };
        const material = await derivePasswordMaterial(password, salt);
        const resetRes = await fetch("/api/preview/pepper-reset", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identifier: trimmed,
            salt: material.salt,
            verifier: material.verifier,
          }),
        });
        if (!resetRes.ok) {
          const data = (await resetRes.json().catch(() => ({}))) as { error?: string };
          if (data.error === "ADMIN_NOT_FOUND") {
            setSetupError("حساب مدیر فعالی با این شماره همراه یا رایانامه در پایگاه داده یافت نشد.");
          } else {
            setSetupError("بازنشانی گذرواژه انجام نشد؛ اطلاعات را بررسی کنید.");
          }
          return;
        }
        setNeedsPepperReset(false);
        setPepperResetMode(false);
        await onBootstrapped();
        return;
      }

      const payload = trimmed.includes("@")
        ? { email: trimmed.toLowerCase() }
        : { mobile: trimmed };
      const saltRes = await fetch("/api/preview/bootstrap-salt", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!saltRes.ok) {
        setSetupError("خطا در دریافت نمک احراز هویت برای راه‌اندازی مدیر اولیه.");
        return;
      }
      const { salt } = (await saltRes.json()) as { salt: string };
      const material = await derivePasswordMaterial(password, salt);
      const bootRes = await fetch("/api/preview/bootstrap", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          ...payload,
          salt: material.salt,
          verifier: material.verifier,
        }),
      });
      if (!bootRes.ok) {
        setSetupError("ثبت مدیر اولیه انجام نشد؛ ورودی‌ها را بررسی کنید.");
        return;
      }
      setNeedsBootstrap(false);
      setSetupMode(false);
      await onBootstrapped();
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "خطا در ثبت اطلاعات مدیر.");
    } finally {
      setSetupBusy(false);
    }
  }

  const isSpecialMode = setupMode || pepperResetMode;

  return (
    <main className="auth-layout">
      <section className="auth-card" aria-labelledby="login-title">
        <Brand />
        <div className="auth-intro">
          <span className="eyebrow">
            {pepperResetMode
              ? "بازنشانی یک‌باره پس از تغییر AUTH_PEPPER"
              : setupMode
                ? "راه‌اندازی یک‌باره مدیر سامانه"
                : "دسترسی امن به پرونده‌ها"}
          </span>
          <h1 id="login-title">
            {pepperResetMode
              ? "تنظیم گذرواژه جدید مدیر"
              : setupMode
                ? "ایجاد مدیر اولیه کارداد"
                : "ورود به کارداد"}
          </h1>
          <p>
            {pepperResetMode
              ? "کلید AUTH_PEPPER جدید روی پایگاه داده D1 فعال شد. رایانامه یا شماره همراه حساب مدیر فعلی و گذرواژه جدید (حداقل ۱۴ نویسه) را وارد کنید تا بدون تغییر در اطلاعات پرونده‌ها وارد شوید."
              : setupMode
                ? "پایگاه داده فعلی خالی است؛ برای ورود به سامانه، حساب مدیر اولیه را با گذرواژه حداقل ۱۴ نویسه‌ای ثبت کنید."
                : "برای ادامه، با حساب کاربری اختصاصی خود وارد شوید."}
          </p>
        </div>
        <form className="auth-form" onSubmit={submit}>
          {setupMode && (
            <>
              <label htmlFor="bootstrap-name">نام و نام خانوادگی مدیر</label>
              <input
                id="bootstrap-name"
                name="displayName"
                type="text"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="نام کامل مدیر سامانه"
                required
                minLength={2}
                maxLength={120}
              />
            </>
          )}
          <label htmlFor="login-identifier">شماره همراه یا رایانامه</label>
          <input
            id="login-identifier"
            name="identifier"
            type="text"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            autoComplete="username"
            inputMode="text"
            placeholder="شماره همراه یا رایانامه ثبت‌شده"
            required
            maxLength={254}
          />
          <label htmlFor="login-password">
            {isSpecialMode ? "گذرواژه جدید (حداقل ۱۴ نویسه)" : "گذرواژه"}
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={isSpecialMode ? "new-password" : "current-password"}
            placeholder={isSpecialMode ? "حداقل ۱۴ نویسه" : "گذرواژه حساب کاربری"}
            required
            maxLength={128}
          />
          {(isSpecialMode ? setupError : error) && (
            <div className="form-error" role="alert">
              {isSpecialMode ? setupError : error}
            </div>
          )}
          <button
            className="primary-button auth-submit action-login"
            type="submit"
            disabled={
              (isSpecialMode ? setupBusy : busy) ||
              !identifier.trim() ||
              !password ||
              (setupMode && displayName.trim().length < 2)
            }
          >
            {pepperResetMode
              ? setupBusy
                ? "در حال بازنشانی گذرواژه (PBKDF2)..."
                : "ذخیره گذرواژه جدید و ورود"
              : setupMode
                ? setupBusy
                  ? "در حال ساخت مدیر (PBKDF2)..."
                  : "ثبت مدیر اولیه و ورود"
                : busy
                  ? "در حال بررسی..."
                  : "ورود امن"}
          </button>
        </form>
        {needsPepperReset && (
          <div className="auth-note">
            <button
              type="button"
              className="secondary-button"
              style={{ width: "100%" }}
              onClick={() => {
                setPepperResetMode((v) => !v);
                setSetupError("");
              }}
            >
              {pepperResetMode ? "بازگشت به صفحه ورود" : "بازنشانی یک‌باره گذرواژه مدیر"}
            </button>
          </div>
        )}
        {needsBootstrap && (
          <div className="auth-note">
            <button
              type="button"
              className="secondary-button"
              style={{ width: "100%" }}
              onClick={() => {
                setSetupMode((v) => !v);
                setSetupError("");
              }}
            >
              {setupMode ? "بازگشت به صفحه ورود" : "راه‌اندازی یک‌باره مدیر اولیه (پایگاه داده خالی است)"}
            </button>
          </div>
        )}
        <div className="auth-footer">کلیه درخواست‌ها با نشست امن و کنترل دسترسی سمت سرور بررسی می‌شوند.</div>
      </section>
    </main>
  );
}

function InvitationScreen({
  onAccept,
  onBack,
  busy,
  error,
}: {
  onAccept: (password: string) => Promise<void>;
  onBack: () => void;
  busy: boolean;
  error: string;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmation) return;
    await onAccept(password);
  }

  return (
    <main className="auth-layout">
      <section className="auth-card" aria-labelledby="invite-title">
        <Brand />
        <div className="auth-intro">
          <span className="eyebrow">دعوت اختصاصی کارداد</span>
          <h1 id="invite-title">تکمیل عضویت</h1>
          <p>برای فعال‌سازی حساب دعوت‌شده، یک گذرواژه قوی تعیین کنید.</p>
        </div>
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="invite-password">گذرواژه جدید</label>
          <input
            id="invite-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            minLength={14}
            maxLength={128}
            required
          />
          <label htmlFor="invite-confirmation">تکرار گذرواژه</label>
          <input
            id="invite-confirmation"
            type="password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="new-password"
            minLength={14}
            maxLength={128}
            required
          />
          {password && confirmation && password !== confirmation && (
            <div className="form-error" role="alert">دو گذرواژه یکسان نیستند.</div>
          )}
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="primary-button auth-submit action-login" type="submit" disabled={busy || password.length < 14 || password !== confirmation}>
            {busy ? "در حال فعال‌سازی..." : "فعال‌سازی حساب"}
          </button>
        </form>
        <div className="auth-note">
          پیوند دعوت یک‌بارمصرف است و پس از ۷۲ ساعت منقضی می‌شود. آن را با دیگران به اشتراک نگذارید.
        </div>
        <button className="text-button invite-back" type="button" onClick={onBack}>بازگشت به ورود</button>
      </section>
    </main>
  );
}

function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;

  const pickUnbiased = (alphabet: string): string => {
    const limit = Math.floor(256 / alphabet.length) * alphabet.length;
    const buf = new Uint8Array(1);
    while (true) {
      crypto.getRandomValues(buf);
      if (buf[0] < limit) return alphabet[buf[0] % alphabet.length];
    }
  };

  const chars: string[] = [
    pickUnbiased(upper),
    pickUnbiased(lower),
    pickUnbiased(digits),
  ];
  while (chars.length < 16) {
    chars.push(pickUnbiased(all));
  }
  // Fisher-Yates shuffle using crypto.getRandomValues
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const limit = Math.floor(256 / (i + 1)) * (i + 1);
    const buf = new Uint8Array(1);
    let rand = 0;
    while (true) {
      crypto.getRandomValues(buf);
      if (buf[0] < limit) {
        rand = buf[0] % (i + 1);
        break;
      }
    }
    const tmp = chars[i];
    chars[i] = chars[rand];
    chars[rand] = tmp;
  }
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}-${chars.slice(12, 16).join("")}`;
}

type IssuedCredential = {
  displayName: string;
  identifier: string;
  password: string;
  mode: "create" | "reset";
};

function AdminUsersPanel({ isAdmin }: { isAdmin: boolean }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [issuedCredential, setIssuedCredential] = useState<IssuedCredential | null>(null);
  const [copiedCredential, setCopiedCredential] = useState(false);

  // Direct create user form state
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [roleCode, setRoleCode] = useState<"EXPERT" | "REVIEWER">("EXPERT");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCreatePassword, setShowCreatePassword] = useState(false);

  // Inline password reset state for existing users
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  async function refresh() {
    if (!isAdmin) return;
    setIsLoading(true);
    setError("");
    try {
      const userResponse = await fetch("/api/admin/users", { credentials: "same-origin" });
      if (!userResponse.ok) throw new Error(await responseError(userResponse));
      const userBody = await userResponse.json() as { users: AdminUser[] };
      setUsers(userBody.users);
    } catch (reason) {
      setError(safeErrorMessage(reason, "دریافت فهرست کاربران ناموفق بود."));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [isAdmin]);

  async function createUserDirectly(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setFeedback("");
    setIssuedCredential(null);
    setCopiedCredential(false);

    const trimmedName = displayName.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedMobile = toEnglishDigits(mobile).replace(/[\s-]/g, "").trim();

    if (trimmedName.length < 2) {
      setError("نام و نام خانوادگی باید حداقل ۲ نویسه باشد.");
      return;
    }
    if (!normalizedEmail && !normalizedMobile) {
      setError("حداقل یکی از رایانامه یا شماره همراه باید وارد شود.");
      return;
    }
    if (normalizedMobile && !/^\+?[0-9]{8,20}$/.test(normalizedMobile)) {
      setError("شماره همراه باید فقط شامل ارقام (و در صورت نیاز علامت + در ابتدا) و بین ۸ تا ۲۰ رقم باشد.");
      return;
    }
    if (password.length < 14 || password.length > 128) {
      setError("گذرواژه باید بین ۱۴ تا ۱۲۸ نویسه باشد.");
      return;
    }
    if (password !== confirmPassword) {
      setError("گذرواژه و تکرار آن یکسان نیستند.");
      return;
    }

    setIsSaving(true);
    try {
      const saltResponse = await fetch("/api/admin/users/password-salt", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail || undefined,
          mobile: normalizedMobile || undefined,
        }),
      });
      if (!saltResponse.ok) throw new Error(await responseError(saltResponse));
      const saltBody = await saltResponse.json() as { salt: string; iterations: number; algorithm: string };
      if (saltBody.algorithm !== "PBKDF2-SHA-256" || saltBody.iterations !== PASSWORD_ITERATIONS) {
        throw new Error("پیکربندی احراز هویت معتبر نیست.");
      }

      const material = await derivePasswordMaterial(password, saltBody.salt);

      const response = await fetch("/api/admin/users", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: trimmedName,
          email: normalizedEmail || undefined,
          mobile: normalizedMobile || undefined,
          roleCode,
          salt: material.salt,
          verifier: material.verifier,
        }),
      });
      if (!response.ok) throw new Error(await responseError(response));

      const createdIdentifier = normalizedEmail || normalizedMobile;
      setIssuedCredential({
        displayName: trimmedName,
        identifier: createdIdentifier,
        password,
        mode: "create",
      });
      setDisplayName("");
      setEmail("");
      setMobile("");
      setPassword("");
      setConfirmPassword("");
      setShowCreatePassword(false);
      setFeedback(`حساب کاربری «${trimmedName}» با گذرواژه اولیه ایجاد شد و اکنون قابل ورود است.`);
      await refresh();
    } catch (reason) {
      setError(safeErrorMessage(reason, "ایجاد حساب کاربری ناموفق بود."));
    } finally {
      setIsSaving(false);
    }
  }

  function openResetForm(userId: string) {
    setError("");
    setFeedback("");
    if (resetUserId === userId) {
      setResetUserId(null);
      setResetPassword("");
      setResetConfirmPassword("");
      setShowResetPassword(false);
      return;
    }
    setResetUserId(userId);
    setResetPassword("");
    setResetConfirmPassword("");
    setShowResetPassword(false);
  }

  async function submitUserPasswordReset(event: FormEvent<HTMLFormElement>, targetUser: AdminUser) {
    event.preventDefault();
    setError("");
    setFeedback("");
    setIssuedCredential(null);
    setCopiedCredential(false);

    if (resetPassword.length < 14 || resetPassword.length > 128) {
      setError("گذرواژه جدید باید بین ۱۴ تا ۱۲۸ نویسه باشد.");
      return;
    }
    if (resetPassword !== resetConfirmPassword) {
      setError("گذرواژه جدید و تکرار آن یکسان نیستند.");
      return;
    }

    setIsResetting(true);
    try {
      const saltResponse = await fetch("/api/admin/users/password-salt", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: targetUser.id }),
      });
      if (!saltResponse.ok) throw new Error(await responseError(saltResponse));
      const saltBody = await saltResponse.json() as { salt: string; iterations: number; algorithm: string };
      if (saltBody.algorithm !== "PBKDF2-SHA-256" || saltBody.iterations !== PASSWORD_ITERATIONS) {
        throw new Error("پیکربندی احراز هویت معتبر نیست.");
      }

      const material = await derivePasswordMaterial(resetPassword, saltBody.salt);

      const response = await fetch(`/api/admin/users/${encodeURIComponent(targetUser.id)}/password`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salt: material.salt,
          verifier: material.verifier,
        }),
      });
      if (!response.ok) throw new Error(await responseError(response));

      setIssuedCredential({
        displayName: targetUser.displayName,
        identifier: targetUser.email || targetUser.mobile || "—",
        password: resetPassword,
        mode: "reset",
      });
      setResetUserId(null);
      setResetPassword("");
      setResetConfirmPassword("");
      setShowResetPassword(false);
      setFeedback(`گذرواژه جدید برای «${targetUser.displayName}» ثبت شد و نشست‌های قبلی این کاربر باطل گردید.`);
    } catch (reason) {
      setError(safeErrorMessage(reason, "تغییر گذرواژه ناموفق بود."));
    } finally {
      setIsResetting(false);
    }
  }

  function handleGenerateCreatePassword() {
    const generated = generateStrongPassword();
    setPassword(generated);
    setConfirmPassword(generated);
    setShowCreatePassword(true);
  }

  function handleGenerateResetPassword() {
    const generated = generateStrongPassword();
    setResetPassword(generated);
    setResetConfirmPassword(generated);
    setShowResetPassword(true);
  }

  async function copyIssuedCredential() {
    if (!issuedCredential) return;
    const text = `نام کاربر: ${issuedCredential.displayName}\nشناسه ورود: ${issuedCredential.identifier}\nگذرواژه: ${issuedCredential.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCredential(true);
      setFeedback("اطلاعات ورود کپی شد؛ آن را فقط از مسیر امن در اختیار کاربر قرار دهید.");
    } catch {
      setFeedback("کپی خودکار ممکن نشد؛ اطلاعات را از کادر زیر انتخاب و کپی کنید.");
    }
  }

  if (!isAdmin) {
    return (
      <section className="content-card module-placeholder">
        <h2>دسترسی محدود</h2>
        <p>مدیریت کاربران و تعیین گذرواژه فقط در اختیار مدیر سامانه است.</p>
      </section>
    );
  }

  const createPasswordMismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const resetPasswordMismatch = resetConfirmPassword.length > 0 && resetPassword !== resetConfirmPassword;

  return (
    <div className="admin-users-layout">
      {error && <div className="form-error" role="alert">{error}</div>}
      {feedback && <div className="form-success" role="status">{feedback}</div>}

      {issuedCredential && (
        <section className="content-card">
          <div className="invite-link-panel !mt-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label>
                {issuedCredential.mode === "create"
                  ? `اطلاعات ورود حساب جدید (${issuedCredential.displayName})`
                  : `گذرواژه جدید ثبت‌شده برای ${issuedCredential.displayName}`}
              </label>
              <button
                type="button"
                className="text-button inline-flex items-center gap-1"
                onClick={() => {
                  setIssuedCredential(null);
                  setCopiedCredential(false);
                }}
              >
                <X className="w-4 h-4" />
                بستن
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-600">شناسه ورود</span>
                <input
                  value={issuedCredential.identifier}
                  readOnly
                  dir="ltr"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm font-mono text-slate-800"
                  onFocus={(event) => event.currentTarget.select()}
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-600">گذرواژه</span>
                <input
                  value={issuedCredential.password}
                  readOnly
                  dir="ltr"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm font-mono text-slate-800"
                  onFocus={(event) => event.currentTarget.select()}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
              <small>این گذرواژه فقط همین یک بار نمایش داده می‌شود و در سرور به صورت متن خام نگهداری نمی‌شود.</small>
              <button
                className="secondary-button inline-flex items-center gap-1.5"
                type="button"
                onClick={() => void copyIssuedCredential()}
              >
                {copiedCredential ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copiedCredential ? "کپی شد" : "کپی اطلاعات ورود"}
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="content-card">
        <div className="card-heading">
          <div>
            <h2>ایجاد کارشناس یا بازبین</h2>
            <p>بدون نیاز به دعوتنامه؛ حساب کاربری با گذرواژه تعیین‌شده توسط مدیر فوراً فعال می‌شود.</p>
          </div>
        </div>
        <form className="admin-invite-form" onSubmit={createUserDirectly} autoComplete="off">
          <div className="case-form-grid">
            <div className="field">
              <label htmlFor="create-user-display-name">نام و نام خانوادگی *</label>
              <input
                id="create-user-display-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                minLength={2}
                maxLength={120}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="create-user-role">نقش</label>
              <select
                id="create-user-role"
                value={roleCode}
                onChange={(event) => setRoleCode(event.target.value as "EXPERT" | "REVIEWER")}
              >
                <option value="EXPERT">کارشناس</option>
                <option value="REVIEWER">بازبین</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="create-user-email">رایانامه</label>
              <input
                id="create-user-email"
                type="email"
                dir="ltr"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="expert@example.com"
                maxLength={254}
              />
            </div>
            <div className="field">
              <label htmlFor="create-user-mobile">شماره همراه</label>
              <input
                id="create-user-mobile"
                type="tel"
                dir="ltr"
                value={mobile}
                onChange={(event) => setMobile(event.target.value)}
                placeholder="09121234567"
                maxLength={20}
              />
            </div>
            <div className="field">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="create-user-password">گذرواژه اولیه * (حداقل ۱۴ نویسه)</label>
                <button
                  type="button"
                  onClick={handleGenerateCreatePassword}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  تولید رمز قوی
                </button>
              </div>
              <div className="relative flex items-center">
                <input
                  id="create-user-password"
                  type={showCreatePassword ? "text" : "password"}
                  dir="ltr"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={14}
                  maxLength={128}
                  required
                  className="w-full !pl-10"
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePassword((prev) => !prev)}
                  aria-label={showCreatePassword ? "پنهان کردن گذرواژه" : "نمایش گذرواژه"}
                  className="absolute left-2.5 text-slate-500 hover:text-slate-800 p-1 cursor-pointer"
                >
                  {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="create-user-confirm-password">تکرار گذرواژه *</label>
              <input
                id="create-user-confirm-password"
                type={showCreatePassword ? "text" : "password"}
                dir="ltr"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                minLength={14}
                maxLength={128}
                required
              />
              {createPasswordMismatch && (
                <small className="text-rose-600 text-xs">تکرار گذرواژه با گذرواژه واردشده مطابقت ندارد.</small>
              )}
            </div>
          </div>
          <p className="privacy-note">
            حداقل یکی از رایانامه یا شماره همراه الزامی است. گذرواژه پیش از ارسال در مرورگر رمزنگاری می‌شود و کاربر بلافاصله می‌تواند با شناسه و گذرواژه تعیین‌شده وارد سامانه شود.
          </p>
          <div className="form-actions">
            <button
              className="primary-button action-invite"
              type="submit"
              disabled={
                isSaving ||
                displayName.trim().length < 2 ||
                (!email.trim() && !mobile.trim()) ||
                password.length < 14 ||
                password !== confirmPassword
              }
            >
              {isSaving ? "در حال ایجاد حساب..." : "ایجاد حساب و ثبت گذرواژه"}
            </button>
          </div>
        </form>
      </section>

      <section className="content-card">
        <div className="card-heading">
          <div>
            <h2>کاربران سامانه</h2>
            <p>{users.length} حساب ثبت‌شده — برای تعیین یا تغییر رمز هر کاربر روی «تعیین رمز» کلیک کنید</p>
          </div>
          <div className="admin-users-heading-actions">
            {users.length > 0 && <ExportReportButton
              title="فهرست کاربران سامانه" filenameBase="فهرست_کاربران"
              rows={users}
              columns={[
                { key: "displayName", label: "نام و نام خانوادگی", width: 24, value: (item) => item.displayName },
                { key: "email", label: "رایانامه", width: 28, value: (item) => item.email || "—" },
                { key: "mobile", label: "شماره همراه", width: 18, value: (item) => item.mobile || "—" },
                { key: "roles", label: "نقش‌ها", width: 22, value: (item) => item.roles.map((role) => role.title).join("، ") || "بدون نقش" },
                { key: "status", label: "وضعیت", width: 14, value: (item) => item.status === "ACTIVE" ? "فعال" : item.status },
              ]}
            />}
            <button className="text-button action-refresh" type="button" onClick={() => void refresh()} disabled={isLoading}>بروزرسانی</button>
          </div>
        </div>
        {isLoading ? <div className="inline-loading">در حال دریافت کاربران...</div> : users.length === 0 ? (
          <div className="question-empty">هنوز حساب کاربری دیگری ایجاد نشده است.</div>
        ) : (
          <div className="staff-list">
            {users.map((item) => {
              const isResetOpen = resetUserId === item.id;
              const contactParts = [item.email, item.mobile].filter(Boolean);
              return (
                <div key={item.id} className="flex flex-col gap-2">
                  <article className="staff-row flex-wrap">
                    <div className="party-avatar" aria-hidden="true">{item.displayName.slice(0, 1) || "ک"}</div>
                    <div className="party-info">
                      <strong>{item.displayName}</strong>
                      <span dir="ltr" className="text-right">
                        {contactParts.length > 0 ? contactParts.join(" · ") : "بدون راه ارتباطی"}
                      </span>
                      <small>{item.roles.map((role) => role.title).join("، ") || "بدون نقش"}</small>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`staff-status ${item.status === "ACTIVE" ? "staff-active" : ""}`}>
                        {item.status === "ACTIVE" ? "فعال" : item.status}
                      </span>
                      <button
                        type="button"
                        className="secondary-button inline-flex items-center gap-1.5 !py-1.5 !px-3 text-xs"
                        onClick={() => openResetForm(item.id)}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        {isResetOpen ? "بستن" : "تعیین رمز"}
                      </button>
                    </div>
                  </article>

                  {isResetOpen && (
                    <form
                      onSubmit={(event) => void submitUserPasswordReset(event, item)}
                      autoComplete="off"
                      className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-sm text-slate-800">
                          تعیین گذرواژه جدید برای {item.displayName}
                        </strong>
                        <button
                          type="button"
                          onClick={handleGenerateResetPassword}
                          className="text-xs font-semibold text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          تولید رمز قوی
                        </button>
                      </div>
                      <div className="case-form-grid">
                        <div className="field">
                          <label htmlFor={`reset-pass-${item.id}`}>گذرواژه جدید * (حداقل ۱۴ نویسه)</label>
                          <div className="relative flex items-center">
                            <input
                              id={`reset-pass-${item.id}`}
                              type={showResetPassword ? "text" : "password"}
                              dir="ltr"
                              autoComplete="new-password"
                              value={resetPassword}
                              onChange={(event) => setResetPassword(event.target.value)}
                              minLength={14}
                              maxLength={128}
                              required
                              className="w-full !pl-10 bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => setShowResetPassword((prev) => !prev)}
                              aria-label={showResetPassword ? "پنهان کردن گذرواژه" : "نمایش گذرواژه"}
                              className="absolute left-2.5 text-slate-500 hover:text-slate-800 p-1 cursor-pointer"
                            >
                              {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                        <div className="field">
                          <label htmlFor={`reset-confirm-${item.id}`}>تکرار گذرواژه جدید *</label>
                          <input
                            id={`reset-confirm-${item.id}`}
                            type={showResetPassword ? "text" : "password"}
                            dir="ltr"
                            autoComplete="new-password"
                            value={resetConfirmPassword}
                            onChange={(event) => setResetConfirmPassword(event.target.value)}
                            minLength={14}
                            maxLength={128}
                            required
                            className="bg-white"
                          />
                          {resetPasswordMismatch && (
                            <small className="text-rose-600 text-xs">تکرار گذرواژه با گذرواژه جدید یکسان نیست.</small>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <small className="text-xs text-slate-600">
                          پس از ذخیره، نشست‌های فعال قبلی این کاربر باطل می‌شود.
                        </small>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => openResetForm(item.id)}
                            disabled={isResetting}
                          >
                            انصراف
                          </button>
                          <button
                            type="submit"
                            className="primary-button"
                            disabled={
                              isResetting ||
                              resetPassword.length < 14 ||
                              resetPassword !== resetConfirmPassword
                            }
                          >
                            {isResetting ? "در حال ذخیره..." : "ذخیره گذرواژه جدید"}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function CaseList({
  cases,
  onSelect,
}: {
  cases: CaseRecord[];
  onSelect: (caseId: string) => void;
}) {
  if (cases.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-icon" aria-hidden="true">▤</div>
        <strong>پرونده‌ای برای نمایش وجود ندارد</strong>
        <span>پس از ثبت پرونده یا تخصیص آن به حساب شما، پرونده در این بخش دیده می‌شود.</span>
      </div>
    );
  }

  return (
    <div className="case-list">
      {cases.map((record) => (
        <button className="case-row" type="button" key={record.id} onClick={() => onSelect(record.id)}>
          <span className="case-row-main">
            <strong>پرونده {record.case_number}</strong>
            <span>{record.authority_name}{record.authority_branch ? ` · ${record.authority_branch}` : ""}</span>
          </span>
          <span className="case-row-meta">
            <span className={`case-status status-${record.status.toLowerCase()}`}>{statusLabels[record.status] ?? record.status}</span>
            <small>دریافت: {formatDate(record.received_at)}</small>
          </span>
          <span className="case-row-arrow" aria-hidden="true">‹</span>
        </button>
      ))}
    </div>
  );
}

const tehranClockFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-arabext", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Tehran",
});

function formatHeaderDateTime(value: Date): string {
  const parts = tehranClockFormatter.formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}/${part("month")}/${part("day")} - ${part("hour")}:${part("minute")}:${part("second")}`;
}

function LiveTehranClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  return (
    <time className="topbar-clock" dateTime={now.toISOString()} aria-label="تاریخ و ساعت تهران">
      {formatHeaderDateTime(now)}
    </time>
  );
}

function App() {

  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const match = window.location.hash.match(/^#invite=([a-f0-9]{64})$/);
    return match?.[1] ?? null;
  });
  const [isAcceptingInvite, setIsAcceptingInvite] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [active, setActive] = useState<ModuleId>("dashboard");
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [selectedEmployerId, setSelectedEmployerId] = useState<string | null>(null);
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [isLoadingCases, setIsLoadingCases] = useState(false);
  const [caseError, setCaseError] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [caseForm, setCaseForm] = useState<CaseForm>(emptyCaseForm);
  const [isSavingCase, setIsSavingCase] = useState(false);
  const [caseFeedback, setCaseFeedback] = useState("");
  const [selectedCase, setSelectedCase] = useState<CaseRecord | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [questions, setQuestions] = useState<CaseQuestion[]>([]);
  const [responsesByQuestion, setResponsesByQuestion] = useState<Record<string, ResponseRevision[]>>({});
  const [questionCanWrite, setQuestionCanWrite] = useState(false);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [questionError, setQuestionError] = useState("");
  const [questionFeedback, setQuestionFeedback] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
  const [isSavingQuestion, setIsSavingQuestion] = useState(false);
  const [parties, setParties] = useState<CaseParty[]>([]);
  const [partyCanWrite, setPartyCanWrite] = useState(false);
  const [isLoadingParties, setIsLoadingParties] = useState(false);
  const [partyError, setPartyError] = useState("");
  const [partyFeedback, setPartyFeedback] = useState("");
  const [isSavingParty, setIsSavingParty] = useState(false);
  const [partyForm, setPartyForm] = useState<PartyForm>({
    partyType: "PERSON",
    partyRole: "CLAIMANT",
    displayName: "",
    createWorkerRecord: false,
    birthDate: "",
    createEmployerRecord: false,
  });
  const [assignments, setAssignments] = useState<CaseAssignment[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [isLoadingAssignments, setIsLoadingAssignments] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");
  const [assignmentFeedback, setAssignmentFeedback] = useState("");
  const [isSavingAssignment, setIsSavingAssignment] = useState(false);
  const [assignmentUserId, setAssignmentUserId] = useState("");
  const [assignmentRole, setAssignmentRole] = useState<CaseAssignment["assignment_role"]>("LEAD_EXPERT");
  const [employerSummary, setEmployerSummary] = useState<{ count: number; wageVersions: number } | null>(null);
  const [isLoadingEmployerSummary, setIsLoadingEmployerSummary] = useState(false);
  const [customCirculars, setCustomCirculars] = useState<CircularYear[]>([]);
  const [transferredCalcContext, setTransferredCalcContext] = useState<TransferredCalculatorContext | null>(null);

  const selectedModule = modules.find((item) => item.id === active) ?? modules[0];
  const sectionToneByGroup: Record<string, string> = {
    "اصلی": "blue",
    "پرونده‌ها": "emerald",
    "اطلاعات پایه": "violet",
    "محاسبات": "amber",
    "خروجی‌ها": "rose",
    "مدیریت": "slate",
  };
  const activeSectionTone = sectionToneByGroup[selectedModule.group] ?? "blue";
  const isAdmin = Boolean(user?.roles.some((role) => role.code === "SYSTEM_ADMIN"));
  const hasFullAccess = Boolean(user?.roles.some((role) => role.code === "SYSTEM_ADMIN" || role.code === "EXPERT"));
  const canCreateCase = hasFullAccess;
  const openCases = cases.filter((record) => record.status === "OPEN" || record.status === "IN_PROGRESS").length;

  const sidebarGroups: SidebarGroup[] = [
    {
      key: "GROUP_MAIN",
      label: "داشبورد کارشناسی",
      icon: LayoutDashboard,
      accentHex: "#2563EB",
      accentToHex: "#1D4ED8",
      directMenuKey: "dashboard",
      children: [],
    },
    {
      key: "GROUP_CASES",
      label: "پرونده‌ها",
      icon: FolderKanban,
      accentHex: "#059669",
      accentToHex: "#047857",
      badgeCount: openCases > 0 ? openCases : undefined,
      children: [
        {
          key: "cases",
          label: "پرونده‌های کارشناسی",
          icon: Briefcase,
          accentHex: "#0284C7",
          badgeCount: openCases > 0 ? openCases : undefined,
        },
        {
          key: "employers",
          label: "کارفرمایان",
          icon: Building2,
          accentHex: "#0D9488",
        },
        ...(hasFullAccess
          ? [
              {
                key: "employerNew",
                label: "کارفرما جدید",
                icon: PlusCircle,
                accentHex: "#059669",
              },
            ]
          : []),
        {
          key: "workers",
          label: "کارگران و سوابق اشتغال",
          icon: Users,
          accentHex: "#0891B2",
        },
      ],
    },
    {
      key: "GROUP_BASE",
      label: "اطلاعات پایه",
      icon: BookOpen,
      accentHex: "#7C3AED",
      accentToHex: "#6D28D9",
      children: [
        {
          key: "handbooks",
          label: "دفترچه‌های مشاغل",
          icon: BookMarked,
          accentHex: "#7C3AED",
        },
        {
          key: "jobs",
          label: "بانک مشاغل",
          icon: Search,
          accentHex: "#6366F1",
        },
        ...(hasFullAccess
          ? [
              {
                key: "jobNew",
                label: "شغل جدید",
                icon: PlusCircle,
                accentHex: "#4F46E5",
              },
            ]
          : []),
        {
          key: "wages",
          label: "منابع و جداول مزد",
          icon: Table2,
          accentHex: "#8B5CF6",
        },
      ],
    },
    {
      key: "GROUP_CALC",
      label: "محاسبات",
      icon: Calculator,
      accentHex: "#D97706",
      accentToHex: "#B45309",
      children: [
        {
          key: "calculator",
          label: "محاسبه‌گر مابه‌التفاوت",
          icon: Calculator,
          accentHex: "#D97706",
        },
        {
          key: "reviews",
          label: "کنترل مغایرت‌ها",
          icon: ShieldCheck,
          accentHex: "#EA580C",
        },
      ],
    },
    {
      key: "GROUP_REPORTS",
      label: "خروجی‌ها",
      icon: FileBarChart2,
      accentHex: "#E11D48",
      accentToHex: "#BE123C",
      children: [
        {
          key: "reports",
          label: "گزارش‌های کارشناسی",
          icon: FileText,
          accentHex: "#E11D48",
        },
      ],
    },
    ...(isAdmin
      ? [
          {
            key: "GROUP_ADMIN",
            label: "مدیریت",
            icon: Settings,
            accentHex: "#475569",
            accentToHex: "#334155",
            children: [
              {
                key: "users",
                label: "کاربران و دسترسی‌ها",
                icon: UserCog,
                accentHex: "#475569",
              },
            ],
          },
        ]
      : []),
  ];

  useEffect(() => {
    if (!isMobileNavOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileNavOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileNavOpen]);

  useEffect(() => {
    if (inviteToken && window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [inviteToken]);

  useEffect(() => {
    let activeEffect = true;
    (async () => {
      try {
        const currentUser = await fetchCurrentUser();
        if (activeEffect) {
          setUser(currentUser);
          setAuthStatus("authenticated");
        }
      } catch {
        if (activeEffect) {
          setAuthStatus("anonymous");
        }
      }
    })();
    return () => {
      activeEffect = false;
    };
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated" || !user) return;
    let activeEffect = true;
    setIsLoadingCases(true);
    setCaseError("");
    (async () => {
      try {
        const response = await fetch("/api/cases?limit=50", { credentials: "same-origin" });
        if (!response.ok) throw new Error(await responseError(response));
        const body = await response.json() as { cases: CaseRecord[] };
        if (activeEffect) setCases(body.cases);
      } catch (error) {
        if (activeEffect) setCaseError(safeErrorMessage(error, "دریافت پرونده‌ها ناموفق بود."));
      } finally {
        if (activeEffect) setIsLoadingCases(false);
      }
    })();
    return () => {
      activeEffect = false;
    };
  }, [authStatus, user]);

  useEffect(() => {
    if (authStatus !== "authenticated" || !user) return;
    let activeEffect = true;
    fetch("/api/wage-circulars", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return;
        const body = (await res.json()) as { circulars?: CircularYear[] };
        if (activeEffect && Array.isArray(body.circulars)) {
          setCustomCirculars(body.circulars);
        }
      })
      .catch(() => {});
    return () => {
      activeEffect = false;
    };
  }, [authStatus, user]);

  useEffect(() => {
    if (authStatus !== "authenticated" || !user || active !== "dashboard") return;
    let activeEffect = true;
    setIsLoadingEmployerSummary(true);
    (async () => {
      try {
        const response = await fetch("/api/employers", { credentials: "same-origin" });
        if (!response.ok) return;
        const body = await response.json() as { employers: { id: string; versions?: unknown[] }[] };
        if (!activeEffect) return;
        const employersList = body.employers ?? [];
        const wageVersions = employersList.reduce(
          (total, item) => total + (Array.isArray(item.versions) ? item.versions.length : 0),
          0,
        );
        setEmployerSummary({ count: employersList.length, wageVersions });
      } catch {
        // Ignore transient dashboard summary fetch errors.
      } finally {
        if (activeEffect) setIsLoadingEmployerSummary(false);
      }
    })();
    return () => {
      activeEffect = false;
    };
  }, [authStatus, user, active]);

  async function handleAcceptInvitation(password: string) {
    if (!inviteToken) return;
    setIsAcceptingInvite(true);
    setInviteError("");
    try {
      const saltResponse = await fetch("/api/auth/invitation-salt", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: inviteToken }),
      });
      if (!saltResponse.ok) throw new Error(await responseError(saltResponse));
      const saltData = await saltResponse.json() as {
        salt: string; iterations: number; algorithm: string;
      };
      if (saltData.iterations !== PASSWORD_ITERATIONS || saltData.algorithm !== "PBKDF2-SHA-256") {
        throw new Error("تنظیمات امنیتی ورود کامل نیست؛ لطفاً با مدیر سامانه تماس بگیرید.");
      }
      const material = await derivePasswordMaterial(password, saltData.salt);
      const response = await fetch("/api/auth/accept-invitation", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: inviteToken, ...material }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const currentUser = await fetchCurrentUser();
      setUser(currentUser);
      setAuthStatus("authenticated");
      setInviteToken(null);
      setInviteError("");
    } catch (reason) {
      setInviteError(safeErrorMessage(reason, "فعال‌سازی دعوت ناموفق بود."));
    } finally {
      setIsAcceptingInvite(false);
    }
  }

  async function handleLogin(identifier: string, password: string) {
    setIsLoggingIn(true);
    setAuthError("");
    try {
      const normalizedIdentifier = identifier.trim().includes("@")
        ? identifier.trim().toLowerCase()
        : identifier.trim();
      const saltResponse = await fetch("/api/auth/salt", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: normalizedIdentifier }),
      });
      if (!saltResponse.ok) throw new Error(await responseError(saltResponse));
      const saltData = await saltResponse.json() as {
        salt: string; iterations: number; algorithm: string;
        challengeId: string; nonce: string;
      };
      if (saltData.iterations !== PASSWORD_ITERATIONS || saltData.algorithm !== "PBKDF2-SHA-256") {
        throw new Error("تنظیمات امنیتی ورود کامل نیست؛ لطفاً با مدیر سامانه تماس بگیرید.");
      }
      const material = await derivePasswordMaterial(password, saltData.salt);
      const proof = await createLoginProof(
        material.verifier,
        normalizedIdentifier,
        saltData.challengeId,
        saltData.nonce,
      );
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: normalizedIdentifier,
          challengeId: saltData.challengeId,
          proof,
        }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const currentUser = await fetchCurrentUser();
      setUser(currentUser);
      setAuthStatus("authenticated");
      setAuthError("");
    } catch (error) {
      setAuthError(safeErrorMessage(error, "ورود انجام نشد. دوباره تلاش کنید."));
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("خروج از سامانه انجام نشد. لطفاً دوباره تلاش کنید.");
      setUser(null);
      setCases([]);
      setSelectedCase(null);
      setAuthStatus("anonymous");
      setActive("dashboard");
    } catch {
      setAuthError("خروج از سامانه انجام نشد. اتصال را بررسی و دوباره تلاش کنید.");
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function refreshCases() {
    setIsLoadingCases(true);
    setCaseError("");
    try {
      const response = await fetch("/api/cases?limit=50", { credentials: "same-origin" });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as { cases: CaseRecord[] };
      setCases(body.cases);
    } catch (error) {
      setCaseError(safeErrorMessage(error, "دریافت پرونده‌ها ناموفق بود."));
    } finally {
      setIsLoadingCases(false);
    }
  }

  async function handleCreateCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSavingCase(true);
    setCaseFeedback("");
    setCaseError("");

    const payload: Record<string, string> = {
      caseNumber: caseForm.caseNumber.trim(),
      authorityName: caseForm.authorityName.trim(),
    };
    if (caseForm.authorityBranch.trim()) payload.authorityBranch = caseForm.authorityBranch.trim();
    if (caseForm.caseSubject.trim()) payload.caseSubject = caseForm.caseSubject.trim();
    if (caseForm.appointmentDate) {
      const isoAppointment = jalaliToGregorianIso(caseForm.appointmentDate);
      if (!isoAppointment) {
        setCaseFeedback("تاریخ قرار کارشناسی معتبر نیست.");
        setIsSavingCase(false);
        return;
      }
      payload.appointmentDate = isoAppointment;
    }
    if (caseForm.dueDate) {
      const isoDue = jalaliToGregorianIso(caseForm.dueDate);
      if (!isoDue) {
        setCaseFeedback("تاریخ مهلت پاسخ معتبر نیست.");
        setIsSavingCase(false);
        return;
      }
      payload.dueDate = isoDue;
    }

    try {
      const response = await fetch("/api/cases", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const created = await response.json() as { leadAssignmentRequired?: boolean };
      setCaseForm(emptyCaseForm);
      setIsCreateOpen(false);
      setCaseFeedback(
        created.leadAssignmentRequired
          ? "پرونده ثبت شد؛ اکنون مدیر باید یک کارشناس مسئول به آن تخصیص دهد."
          : "پرونده با موفقیت ثبت و به حساب کارشناس ایجادکننده تخصیص داده شد.",
      );
      await refreshCases();
    } catch (error) {
      setCaseFeedback(safeErrorMessage(error, "ثبت پرونده انجام نشد."));
    } finally {
      setIsSavingCase(false);
    }
  }

  async function refreshQuestions(caseId: string) {
    setIsLoadingQuestions(true);
    setQuestionError("");
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/questions`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as {
        questions: CaseQuestion[];
        responsesByQuestion?: Record<string, ResponseRevision[]>;
        canWrite: boolean;
      };
      setQuestions(body.questions);
      setResponsesByQuestion(body.responsesByQuestion ?? {});
      setQuestionCanWrite(body.canWrite);
      setAnswerDrafts(Object.fromEntries(body.questions.map((question) => [question.id, question.response_text ?? ""])));
    } catch (error) {
      setQuestionError(safeErrorMessage(error, "دریافت پرسش‌های کارشناسی ناموفق بود."));
      setQuestions([]);
      setResponsesByQuestion({});
      setQuestionCanWrite(false);
    } finally {
      setIsLoadingQuestions(false);
    }
  }

  async function refreshAssignments(caseId: string) {
    if (!hasFullAccess) return;
    setIsLoadingAssignments(true);
    setAssignmentError("");
    try {
      const [assignmentResponse, userResponse] = await Promise.all([
        fetch(`/api/cases/${encodeURIComponent(caseId)}/assignments`, { credentials: "same-origin" }),
        fetch("/api/admin/assignable-users", { credentials: "same-origin" }),
      ]);
      if (!assignmentResponse.ok) throw new Error(await responseError(assignmentResponse));
      if (!userResponse.ok) throw new Error(await responseError(userResponse));
      const [assignmentBody, userBody] = await Promise.all([
        assignmentResponse.json() as Promise<{ assignments: CaseAssignment[] }>,
        userResponse.json() as Promise<{ users: AssignableUser[] }>,
      ]);
      setAssignments(assignmentBody.assignments);
      setAssignableUsers(userBody.users);
      const activeAssigneeIds = new Set(
        assignmentBody.assignments.filter((item) => !item.revoked_at).map((item) => item.user_id),
      );
      const availableUsers = userBody.users.filter((item) =>
        !activeAssigneeIds.has(item.id) &&
        (assignmentRole === "REVIEWER" ? item.roles.includes("REVIEWER") : item.roles.includes("EXPERT"))
      );
      if (!availableUsers.some((item) => item.id === assignmentUserId)) {
        setAssignmentUserId(availableUsers[0]?.id ?? "");
      }
    } catch (reason) {
      setAssignmentError(safeErrorMessage(reason, "دریافت تخصیص‌ها ناموفق بود."));
      setAssignments([]);
      setAssignableUsers([]);
    } finally {
      setIsLoadingAssignments(false);
    }
  }

  async function handleAssignUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCase || !assignmentUserId) return;
    setIsSavingAssignment(true);
    setAssignmentError("");
    setAssignmentFeedback("");
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(selectedCase.id)}/assignments`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: assignmentUserId, assignmentRole }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setAssignmentFeedback(assignmentRole === "LEAD_EXPERT" ? "کارشناس مسئول پرونده به‌روزرسانی شد." : "تخصیص جدید ثبت شد.");
      await refreshAssignments(selectedCase.id);
    } catch (reason) {
      setAssignmentError(safeErrorMessage(reason, "ثبت تخصیص انجام نشد."));
    } finally {
      setIsSavingAssignment(false);
    }
  }

  async function revokeAssignment(assignmentId: string) {
    if (!selectedCase) return;
    setAssignmentError("");
    setAssignmentFeedback("");
    try {
      const response = await fetch(
        `/api/cases/${encodeURIComponent(selectedCase.id)}/assignments/${encodeURIComponent(assignmentId)}`,
        { method: "DELETE", credentials: "same-origin" },
      );
      if (!response.ok) throw new Error(await responseError(response));
      setAssignmentFeedback("تخصیص لغو شد و سابقه آن حفظ شد.");
      await refreshAssignments(selectedCase.id);
    } catch (reason) {
      setAssignmentError(safeErrorMessage(reason, "لغو تخصیص ناموفق بود."));
    }
  }

  async function refreshParties(caseId: string) {
    setIsLoadingParties(true);
    setPartyError("");
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/parties`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as { parties: CaseParty[]; canWrite: boolean };
      setParties(body.parties);
      setPartyCanWrite(body.canWrite);
    } catch (error) {
      setPartyError(safeErrorMessage(error, "دریافت طرفین پرونده ناموفق بود."));
      setParties([]);
      setPartyCanWrite(false);
    } finally {
      setIsLoadingParties(false);
    }
  }

  async function handleCreateParty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCase) return;
    setIsSavingParty(true);
    setPartyFeedback("");
    setPartyError("");
    try {
      const payload = partyForm.partyType === "PERSON"
        ? {
            partyType: partyForm.partyType,
            partyRole: partyForm.partyRole,
            displayName: partyForm.displayName,
            createWorkerRecord: partyForm.createWorkerRecord,
            ...(partyForm.birthDate ? { birthDate: partyForm.birthDate } : {}),
          }
        : {
            partyType: partyForm.partyType,
            partyRole: partyForm.partyRole,
            displayName: partyForm.displayName,
            createEmployerRecord: partyForm.createEmployerRecord,
          };
      const response = await fetch(`/api/cases/${encodeURIComponent(selectedCase.id)}/parties`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as { workerId?: string | null; employerId?: string | null };
      setPartyForm({ partyType: "PERSON", partyRole: "CLAIMANT", displayName: "", createWorkerRecord: false, birthDate: "", createEmployerRecord: false });
      setPartyFeedback(body.workerId ? "طرف پرونده به‌عنوان کارگر ثبت و به پرونده متصل شد." : body.employerId ? "طرف پرونده به‌عنوان کارفرما ثبت و به پرونده متصل شد." : "طرف پرونده ثبت شد.");
      await refreshParties(selectedCase.id);
    } catch (error) {
      setPartyError(safeErrorMessage(error, "ثبت طرف پرونده انجام نشد."));
    } finally {
      setIsSavingParty(false);
    }
  }

  async function handleCreateQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCase) return;
    setIsSavingQuestion(true);
    setQuestionFeedback("");
    setQuestionError("");
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(selectedCase.id)}/questions`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionText }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setQuestionText("");
      setQuestionFeedback("پرسش کارشناسی ثبت شد.");
      await refreshQuestions(selectedCase.id);
    } catch (error) {
      setQuestionError(safeErrorMessage(error, "ثبت پرسش انجام نشد."));
    } finally {
      setIsSavingQuestion(false);
    }
  }

  async function handleRespondQuestion(event: FormEvent<HTMLFormElement>, questionId: string) {
    event.preventDefault();
    if (!selectedCase) return;
    const responseText = answerDrafts[questionId] ?? "";
    setSavingQuestionId(questionId);
    setQuestionFeedback("");
    setQuestionError("");
    try {
      const response = await fetch(
        `/api/cases/${encodeURIComponent(selectedCase.id)}/questions/${encodeURIComponent(questionId)}/response`,
        {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ responseText }),
        },
      );
      if (!response.ok) throw new Error(await responseError(response));
      setQuestionFeedback("پاسخ کارشناسی ثبت شد.");
      await refreshQuestions(selectedCase.id);
    } catch (error) {
      setQuestionError(safeErrorMessage(error, "ثبت پاسخ انجام نشد."));
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleSelectCase(caseId: string) {
    setActive("cases");
    setSelectedCase(null);
    setDetailError("");
    setQuestionFeedback("");
    setQuestionError("");
    setQuestions([]);
    setResponsesByQuestion({});
    setQuestionCanWrite(false);
    setParties([]);
    setPartyCanWrite(false);
    setPartyError("");
    setPartyFeedback("");
    setAssignments([]);
    setAssignableUsers([]);
    setAssignmentError("");
    setAssignmentFeedback("");
    setIsLoadingDetail(true);
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}`, { credentials: "same-origin" });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as { case: CaseRecord };
      setSelectedCase(body.case);
      await Promise.all([
        refreshQuestions(caseId),
        refreshParties(caseId),
        hasFullAccess ? refreshAssignments(caseId) : Promise.resolve(),
      ]);
    } catch (error) {
      setDetailError(safeErrorMessage(error, "دریافت جزئیات پرونده ناموفق بود."));
    } finally {
      setIsLoadingDetail(false);
    }
  }

  if (inviteToken) {
    return (
      <InvitationScreen
        onAccept={handleAcceptInvitation}
        onBack={() => { setInviteToken(null); setInviteError(""); }}
        busy={isAcceptingInvite}
        error={inviteError}
      />
    );
  }

  if (authStatus === "loading") {
    return (
      <main className="auth-layout">
        <section className="auth-card auth-loading">
          <Brand />
          <div className="loading-indicator" />
          <p>در حال بررسی نشست کاربری...</p>
        </section>
      </main>
    );
  }

  if (authStatus === "anonymous" || !user) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        onBootstrapped={async () => {
          const currentUser = await fetchCurrentUser();
          setUser(currentUser);
          setAuthStatus("authenticated");
        }}
        busy={isLoggingIn}
        error={authError}
      />
    );
  }

  return (
    <div className="app-shell">
      <ModernRtlSidebar
        brandTitle="کارداد"
        brandSubtitle="سامانه کارشناسی"
        brandIcon={Scale}
        groups={sidebarGroups}
        activeKey={active}
        onSelect={(menuKey) => {
          setActive(menuKey as ModuleId);
          setSelectedEmployerId(null);
          setSelectedCase(null);
          setDetailError("");
        }}
        mobileOpen={isMobileNavOpen}
        onMobileClose={() => setIsMobileNavOpen(false)}
        primaryColor="#2563EB"
        primaryHoverColor="#1D4ED8"
      />

      <main className="main-area" data-section-tone={activeSectionTone}>
        <header className="topbar">
          <button
            className="mobile-nav-toggle"
            type="button"
            aria-label={isMobileNavOpen ? "بستن منو" : "باز کردن منو"}
            aria-expanded={isMobileNavOpen}
            aria-controls="app-navigation-sidebar"
            onClick={() => setIsMobileNavOpen((open) => !open)}
          >
            <span aria-hidden="true">{isMobileNavOpen ? "×" : "☰"}</span>
            <span>فهرست</span>
          </button>
          <div className="breadcrumb">
            <span className="breadcrumb-root">کارداد</span>
            <span className="breadcrumb-sep">/</span>
            <strong className="breadcrumb-current">{selectedModule.title}</strong>
          </div>
          <div className="topbar-center">
            <div className="topbar-system-title">سامانه مدیریت امور کارشناسی</div>
            <LiveTehranClock />
          </div>
          <div className="topbar-actions">
            <div className="topbar-user">
              <div className="user-avatar" aria-hidden="true">{user.displayName.slice(0, 1) || "ک"}</div>
              <div className="topbar-user-info">
                <strong>{user.displayName}</strong>
                <small>{user.roles.map((role) => role.title_fa).join("، ") || "کاربر سامانه"}</small>
              </div>
            </div>
            <button className="logout-button action-logout" type="button" onClick={handleLogout} disabled={isLoggingOut}>
              {isLoggingOut ? "در حال خروج..." : "خروج"}
            </button>
          </div>
        </header>

        <div className="page-content">
          {authError && <div className="form-error page-error" role="alert">{authError}</div>}
          <section className="page-heading">
            <div>
              <h1>{selectedModule.title}</h1>
              <p>{descriptions[active]}</p>
            </div>
            {active === "dashboard" && (
              <button className="primary-button action-view" type="button" onClick={() => setActive("cases")}>
                مشاهده پرونده‌ها
              </button>
            )}
          </section>

          {active === "dashboard" && (
            <>
              <section className="metrics-grid" aria-label="نمای کلی سامانه">
                <article className="metric-card metric-tone-blue">
                  <div className="metric-card-top">
                    <div className="metric-label">پرونده‌های بارگذاری‌شده</div>
                    <div className="metric-icon" aria-hidden="true"><NavModuleIcon id="cases" /></div>
                  </div>
                  <div className="metric-value">{isLoadingCases ? "…" : cases.length}</div>
                  <div className="metric-note">حداکثر ۵۰ پرونده اخیر قابل دسترسی</div>
                </article>
                <article className="metric-card metric-tone-teal">
                  <div className="metric-card-top">
                    <div className="metric-label">پرونده‌های باز در فهرست فعلی</div>
                    <div className="metric-icon" aria-hidden="true"><NavModuleIcon id="reviews" /></div>
                  </div>
                  <div className="metric-value">{isLoadingCases ? "…" : openCases}</div>
                  <div className="metric-note">شامل پرونده‌های باز و در حال رسیدگی</div>
                </article>
                <article
                  className="metric-card metric-tone-indigo cursor-pointer"
                  role="button"
                  tabIndex={0}
                  onClick={() => setActive("employers")}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setActive("employers");
                    }
                  }}
                >
                  <div className="metric-card-top">
                    <div className="metric-label">کارفرمایان ثبت‌شده</div>
                    <div className="metric-icon" aria-hidden="true"><NavModuleIcon id="employers" /></div>
                  </div>
                  <div className="metric-value">
                    {isLoadingEmployerSummary && !employerSummary ? "…" : (employerSummary?.count ?? 0)}
                  </div>
                  <div className="metric-note">
                    {employerSummary
                      ? `شامل ${employerSummary.wageVersions} نسخه جدول مزد ثبت‌شده`
                      : "مشاهده بانک کارفرمایان و جداول مزد"}
                  </div>
                </article>
                <article className="metric-card metric-tone-slate">
                  <div className="metric-card-top">
                    <div className="metric-label">محاسبات نهایی</div>
                    <div className="metric-icon" aria-hidden="true"><NavModuleIcon id="calculator" /></div>
                  </div>
                  <div className="metric-value">—</div>
                  <div className="metric-note">موتور محاسبه هنوز فعال نشده است</div>
                </article>
              </section>

              <section className="content-card">
                <div className="card-heading">
                  <div>
                    <h2>پرونده‌های اخیر</h2>
                    <p>فقط پرونده‌هایی نمایش داده می‌شوند که دسترسی آن‌ها به حساب شما مجاز است.</p>
                  </div>
                  <button className="text-button action-view" type="button" onClick={() => setActive("cases")}>
                    همه پرونده‌ها <span aria-hidden="true">←</span>
                  </button>
                </div>
                {caseError && <div className="form-error inline-error" role="alert">{caseError}</div>}
                {isLoadingCases ? <div className="inline-loading">در حال دریافت پرونده‌ها...</div> : <CaseList cases={cases.slice(0, 5)} onSelect={handleSelectCase} />}
              </section>

            </>
          )}

          {active === "cases" && (
            <section className="content-card">
              {selectedCase ? (
                <div className="case-detail">
                  <button className="text-button detail-back action-back" type="button" onClick={() => setSelectedCase(null)}>بازگشت به فهرست پرونده‌ها</button>
                  <div className="detail-title-row">
                    <div>
                      <span className="eyebrow">جزئیات پرونده</span>
                      <h2>پرونده {selectedCase.case_number}</h2>
                    </div>
                    <span className="case-status">{statusLabels[selectedCase.status] ?? selectedCase.status}</span>
                  </div>
                  <div className="detail-grid">
                    <div><span>مرجع رسیدگی</span><strong>{selectedCase.authority_name}</strong></div>
                    <div><span>شعبه</span><strong>{selectedCase.authority_branch || "—"}</strong></div>
                    <div><span>تاریخ دریافت</span><strong>{formatDate(selectedCase.received_at)}</strong></div>
                    <div><span>تاریخ قرار کارشناسی</span><strong>{formatDate(selectedCase.appointment_date)}</strong></div>
                    <div><span>مهلت پاسخ</span><strong>{formatDate(selectedCase.due_date)}</strong></div>
                    <div><span>وضعیت</span><strong>{statusLabels[selectedCase.status] ?? selectedCase.status}</strong></div>
                    <div className="detail-wide"><span>موضوع</span><strong>{selectedCase.case_subject || "—"}</strong></div>
                  </div>
                  {hasFullAccess && (
                    <section className="assignment-section" aria-labelledby="assignments-title">
                      <div className="card-heading">
                        <div>
                          <h2 id="assignments-title">تخصیص کارشناسان پرونده</h2>
                          <p>مدیریت کارشناس مسئول، همکار و بازبین برای این پرونده</p>
                        </div>
                      </div>
                      {assignmentFeedback && <div className="form-success" role="status">{assignmentFeedback}</div>}
                      {assignmentError && <div className="form-error inline-error" role="alert">{assignmentError}</div>}
                      {selectedCase.status !== "FINALIZED" && selectedCase.status !== "CLOSED" && (
                        <form className="assignment-form" onSubmit={handleAssignUser}>
                          <div className="field">
                            <label htmlFor="assignment-user">کاربر فعال</label>
                            <select
                              id="assignment-user"
                              value={assignmentUserId}
                              onChange={(event) => setAssignmentUserId(event.target.value)}
                              required
                            >
                              {assignableUsers.filter((item) => !assignments.some((current) => current.user_id === item.id && !current.revoked_at) && (assignmentRole === "REVIEWER" ? item.roles.includes("REVIEWER") : item.roles.includes("EXPERT"))).length === 0 && <option value="">کاربر بدون تخصیص فعال با این نقش موجود نیست</option>}
                              {assignableUsers
                                .filter((item) =>
                                  !assignments.some((current) => current.user_id === item.id && !current.revoked_at) &&
                                  (assignmentRole === "REVIEWER" ? item.roles.includes("REVIEWER") : item.roles.includes("EXPERT"))
                                )
                                .map((item) => (
                                  <option value={item.id} key={item.id}>
                                    {item.displayName} · {item.roles.map((role) => role === "EXPERT" ? "کارشناس" : "بازبین").join("، ")}
                                  </option>
                                ))}
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="assignment-role">نقش در پرونده</label>
                            <select
                              id="assignment-role"
                              value={assignmentRole}
                              onChange={(event) => {
                                const nextRole = event.target.value as CaseAssignment["assignment_role"];
                                setAssignmentRole(nextRole);
                                const nextUser = assignableUsers.find((item) =>
                                  !assignments.some((current) => current.user_id === item.id && !current.revoked_at) &&
                                  (nextRole === "REVIEWER" ? item.roles.includes("REVIEWER") : item.roles.includes("EXPERT"))
                                );
                                setAssignmentUserId(nextUser?.id ?? "");
                              }}
                            >
                              <option value="LEAD_EXPERT">کارشناس مسئول</option>
                              <option value="CONTRIBUTOR">کارشناس همکار</option>
                              <option value="REVIEWER">بازبین</option>
                            </select>
                          </div>
                          <div className="form-actions">
                            <button className="primary-button action-assign" type="submit" disabled={isSavingAssignment || !assignmentUserId || !assignableUsers.some((item) => item.id === assignmentUserId && !assignments.some((current) => current.user_id === item.id && !current.revoked_at) && item.roles.includes(assignmentRole === "REVIEWER" ? "REVIEWER" : "EXPERT"))}>
                              {isSavingAssignment ? "در حال ثبت..." : "ثبت تخصیص"}
                            </button>
                          </div>
                        </form>
                      )}
                      {isLoadingAssignments ? (
                        <div className="inline-loading">در حال دریافت تخصیص‌ها...</div>
                      ) : assignments.filter((item) => !item.revoked_at).length === 0 ? (
                        <div className="question-empty">هیچ تخصیص فعالی ثبت نشده است.</div>
                      ) : (
                        <div className="staff-list">
                          {assignments.filter((item) => !item.revoked_at).map((item) => (
                            <article className="staff-row" key={item.id}>
                              <div className="party-avatar" aria-hidden="true">ک</div>
                              <div className="party-info">
                                <strong>{item.display_name}</strong>
                                <span>{assignmentRoleLabels[item.assignment_role]} · {item.email || item.mobile || "بدون راه ارتباطی"}</span>
                                <small>تخصیص: {formatDate(item.assigned_at)} · توسط {item.assigned_by_name}</small>
                              </div>
                              {selectedCase.status !== "FINALIZED" && selectedCase.status !== "CLOSED" && (
                                item.assignment_role === "LEAD_EXPERT" ? (
                                  <span className="assignment-transfer-hint">با تعیین مسئول جدید جایگزین می‌شود</span>
                                ) : (
                                  <button className="text-button revoke-invite action-delete" type="button" onClick={() => void revokeAssignment(item.id)}>لغو</button>
                                )
                              )}
                            </article>
                          ))}
                        </div>
                      )}
                      {assignments.some((item) => Boolean(item.revoked_at)) && (
                        <details className="assignment-history">
                          <summary>مشاهده سوابق تخصیص‌های لغوشده</summary>
                          <div className="assignment-history-list">
                            {assignments.filter((item) => Boolean(item.revoked_at)).map((item) => (
                              <article className="assignment-history-row" key={item.id}>
                                <strong>{item.display_name} · {assignmentRoleLabels[item.assignment_role]}</strong>
                                <span>تخصیص: {formatDate(item.assigned_at)} · لغو: {formatDate(item.revoked_at)}</span>
                              </article>
                            ))}
                          </div>
                        </details>
                      )}
                      <p className="privacy-note">برای هر پرونده حداکثر یک کارشناس مسئول فعال وجود دارد. با تعیین مسئول جدید، مسئول قبلی به‌صورت تاریخ‌دار لغو می‌شود.</p>
                    </section>
                  )}

                  <section className="parties-section" aria-labelledby="parties-title">
                    <div className="card-heading">
                      <div>
                        <h2 id="parties-title">طرفین پرونده</h2>
                        <p>خواهان، خوانده، اشخاص ثالث و سازمان‌های مرتبط</p>
                      </div>
                      <span className="question-count">{parties.length} طرف</span>
                    </div>
                    {partyFeedback && <div className="form-success" role="status">{partyFeedback}</div>}
                    {partyError && <div className="form-error inline-error" role="alert">{partyError}</div>}
                    {partyCanWrite && selectedCase.status !== "FINALIZED" && selectedCase.status !== "CLOSED" && (
                      <form className="party-create-form" onSubmit={handleCreateParty}>
                        <div className="party-form-grid">
                          <div className="field">
                            <label htmlFor="party-type">نوع طرف</label>
                            <select
                              id="party-type"
                              value={partyForm.partyType}
                              onChange={(event) => {
  const nextType = event.target.value as PartyType;
  setPartyForm({
    ...partyForm,
    partyType: nextType,
    partyRole: nextType === "ORGANIZATION" && partyForm.partyRole === "CLAIMANT" ? "RESPONDENT" : partyForm.partyRole,
    createWorkerRecord: false,
    birthDate: "",
    createEmployerRecord: false,
  });
}}
                            >
                              <option value="PERSON">شخص</option>
                              <option value="ORGANIZATION">سازمان / کارفرما</option>
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="party-role">سمت در پرونده</label>
                            <select
                              id="party-role"
                              value={partyForm.partyRole}
                              onChange={(event) => setPartyForm({ ...partyForm, partyRole: event.target.value as PartyRole })}
                            >
                              <option value="CLAIMANT">خواهان</option>
                              <option value="RESPONDENT">خوانده</option>
                              <option value="THIRD_PARTY">شخص ثالث</option>
                              <option value="OTHER">سایر</option>
                            </select>
                          </div>
                          <div className="field party-name-field">
                            <label htmlFor="party-display-name">نام شخص یا سازمان</label>
                            <input
                              id="party-display-name"
                              value={partyForm.displayName}
                              onChange={(event) => setPartyForm({ ...partyForm, displayName: event.target.value })}
                              minLength={2}
                              maxLength={200}
                              required
                            />
                          </div>
                        </div>
                        {partyForm.partyType === "PERSON" && (
                          <div className="field field-wide party-link-option">
                            <label className="checkbox-label">
                              <input type="checkbox" checked={partyForm.createWorkerRecord} onChange={(event) => setPartyForm({ ...partyForm, createWorkerRecord: event.target.checked, birthDate: event.target.checked ? partyForm.birthDate : "" })} />
                              ثبت این شخص به‌عنوان کارگر و اتصال به پرونده برای ارزیابی مزد
                            </label>
                            {partyForm.createWorkerRecord && (
                              <div className="field party-birth-date-field">
                                <label htmlFor="party-worker-birth-date">تاریخ تولد (اختیاری)</label>
                                <input id="party-worker-birth-date" type="date" value={partyForm.birthDate} onChange={(event) => setPartyForm({ ...partyForm, birthDate: event.target.value })} />
                              </div>
                            )}
                          </div>
                        )}
                        {partyForm.partyType === "ORGANIZATION" && (
                          <div className="field field-wide party-link-option">
                            <label className="checkbox-label">
                              <input type="checkbox" checked={partyForm.createEmployerRecord} onChange={(event) => setPartyForm({ ...partyForm, createEmployerRecord: event.target.checked, partyRole: event.target.checked && partyForm.partyRole === "CLAIMANT" ? "RESPONDENT" : partyForm.partyRole })} />
                              ثبت یا اتصال این سازمان به فهرست کارفرمایان
                            </label>
                          </div>
                        )}
                        <p className="privacy-note">شناسه ملی در این فرم دریافت نمی‌شود. برای ایجاد ارزیابی مزد، کارگر باید به پرونده متصل باشد و کارفرما نیز به‌عنوان خوانده یا شخص ثالثِ سازمانی ثبت شود.</p>
                        <div className="form-actions">
                          <button className="primary-button action-add-party" type="submit" disabled={isSavingParty || partyForm.displayName.trim().length < 2}>
                            {isSavingParty ? "در حال ثبت..." : "افزودن طرف پرونده"}
                          </button>
                        </div>
                      </form>
                    )}
                    {isLoadingParties ? (
                      <div className="inline-loading">در حال دریافت طرفین پرونده...</div>
                    ) : parties.length === 0 ? (
                      <div className="question-empty">هنوز طرفی برای این پرونده ثبت نشده است.</div>
                    ) : (
                      <div className="party-list">
                        {parties.map((party) => (
                          <article className="party-row" key={party.id}>
                            <div className="party-avatar" aria-hidden="true">{party.party_type === "PERSON" ? "ش" : "س"}</div>
                            <div className="party-info">
                              <strong>{party.display_name}</strong>
                              <span>{partyRoleLabels[party.party_role]} · {partyTypeLabels[party.party_type]}{party.worker_id ? " · کارگر متصل" : ""}{party.employer_id ? " · کارفرمای متصل" : ""}</span>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                    {!partyCanWrite && selectedCase.status !== "FINALIZED" && selectedCase.status !== "CLOSED" && (
                      <p className="permission-note">دسترسی حساب شما برای مشاهده طرفین است؛ افزودن طرف جدید نیازمند تخصیص کارشناس مسئول یا همکار است.</p>
                    )}
                  </section>

                  <Suspense fallback={<section className="content-card"><div className="inline-loading">در حال بارگذاری ارزیابی مزد...</div></section>}>
                    <CaseWageAssessmentsPanel
                      caseId={selectedCase.id}
                      parties={parties}
                      canWrite={partyCanWrite}
                      readOnly={selectedCase.status === "FINALIZED" || selectedCase.status === "CLOSED"}
                    />
                  </Suspense>

                  <section className="question-section" aria-labelledby="questions-title">
                    <div className="card-heading question-section-heading">
                      <div>
                        <h2 id="questions-title">پرسش‌های قرار کارشناسی</h2>
                        <p>پرسش‌ها و پاسخ‌های ثبت‌شده برای این پرونده</p>
                      </div>
                      <span className="question-count">{questions.length} پرسش</span>
                    </div>

                    {questionFeedback && <div className="form-success" role="status">{questionFeedback}</div>}
                    {questionError && <div className="form-error inline-error" role="alert">{questionError}</div>}

                    {questionCanWrite && selectedCase.status !== "FINALIZED" && selectedCase.status !== "CLOSED" && (
                      <form className="question-create-form" onSubmit={handleCreateQuestion}>
                        <label htmlFor="new-case-question">افزودن پرسش کارشناسی</label>
                        <textarea
                          id="new-case-question"
                          value={questionText}
                          onChange={(event) => setQuestionText(event.target.value)}
                          placeholder="متن دقیق پرسش مندرج در قرار کارشناسی را وارد کنید..."
                          rows={3}
                          minLength={5}
                          maxLength={5000}
                          required
                        />
                        <div className="form-actions">
                          <button className="primary-button action-add-question" type="submit" disabled={isSavingQuestion || questionText.trim().length < 5}>
                            {isSavingQuestion ? "در حال ثبت..." : "ثبت پرسش"}
                          </button>
                        </div>
                      </form>
                    )}

                    {isLoadingQuestions ? (
                      <div className="inline-loading">در حال دریافت پرسش‌ها...</div>
                    ) : questions.length === 0 ? (
                      <div className="question-empty">هنوز پرسشی برای این پرونده ثبت نشده است.</div>
                    ) : (
                      <div className="question-list">
                        {questions.map((question, index) => (
                          <article className="question-card" key={question.id}>
                            <div className="question-card-heading">
                              <strong>پرسش {index + 1}</strong>
                              <span className={`question-status question-${question.status.toLowerCase()}`}>
                                {questionStatusLabels[question.status] ?? question.status}
                              </span>
                            </div>
                            <p className="question-text">{question.question_text}</p>
                            {question.response_text && (
                              <div className="response-panel">
                                <span>آخرین پاسخ ثبت‌شده</span>
                                <p>{question.response_text}</p>
                              </div>
                            )}
                            {(responsesByQuestion[question.id]?.length ?? 0) > 1 && (
                              <details className="response-history">
                                <summary>مشاهده سوابق پاسخ ({responsesByQuestion[question.id].length} نسخه)</summary>
                                <div className="response-history-list">
                                  {responsesByQuestion[question.id].slice(1).map((revision) => (
                                    <article className="response-history-item" key={revision.id}>
                                      <div className="response-history-meta">
                                        <strong>نسخه {revision.revision_number}</strong>
                                        <span>{revision.created_by_name} · {formatDate(revision.created_at)}</span>
                                      </div>
                                      <p>{revision.response_text}</p>
                                    </article>
                                  ))}
                                </div>
                              </details>
                            )}
                            {questionCanWrite && selectedCase.status !== "FINALIZED" && selectedCase.status !== "CLOSED" && (
                              <form className="answer-form" onSubmit={(event) => handleRespondQuestion(event, question.id)}>
                                <label htmlFor={`answer-${question.id}`}>
                                  {question.response_text ? "ویرایش پاسخ کارشناسی" : "ثبت پاسخ کارشناسی"}
                                </label>
                                <textarea
                                  id={`answer-${question.id}`}
                                  value={answerDrafts[question.id] ?? ""}
                                  onChange={(event) => setAnswerDrafts({ ...answerDrafts, [question.id]: event.target.value })}
                                  rows={3}
                                  maxLength={10000}
                                  required
                                />
                                <div className="form-actions">
                                  <button className="secondary-button action-answer" type="submit" disabled={savingQuestionId === question.id || !(answerDrafts[question.id] ?? "").trim()}>
                                    {savingQuestionId === question.id ? "در حال ثبت..." : "ثبت پاسخ"}
                                  </button>
                                </div>
                              </form>
                            )}
                          </article>
                        ))}
                      </div>
                    )}
                    {!questionCanWrite && selectedCase.status !== "FINALIZED" && selectedCase.status !== "CLOSED" && (
                      <p className="permission-note">دسترسی حساب شما برای مشاهده پرسش‌هاست؛ ثبت و ویرایش پرسش یا پاسخ نیازمند تخصیص کارشناس مسئول یا همکار است.</p>
                    )}
                  </section>

                  <div className="notice-card detail-notice">
                    <span className="notice-icon" aria-hidden="true">i</span>
                    <div>
                      <strong>ادامه گردش پرونده</strong>
                      <p>ثبت طرفین، پرسش‌های قرار، اسناد و تخصیص بازبین هنوز در مرحله توسعه است.</p>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="card-heading">
                    <div>
                      <h2>فهرست پرونده‌های قابل دسترسی</h2>
                    </div>
                    <div className="case-list-heading-actions">
                      {cases.length > 0 && <ExportReportButton
                        title="فهرست پرونده‌های قابل دسترسی" filenameBase="فهرست_پرونده‌ها"
                        rows={cases}
                        columns={[
                          { key: "case_number", label: "شماره پرونده", width: 18, value: (record) => record.case_number },
                          { key: "authority_name", label: "مرجع رسیدگی", width: 24, value: (record) => record.authority_name },
                          { key: "authority_branch", label: "شعبه", width: 20, value: (record) => record.authority_branch || "—" },
                          { key: "case_subject", label: "موضوع پرونده", width: 38, value: (record) => record.case_subject || "—" },
                          { key: "appointment_date", label: "تاریخ قرار کارشناسی", width: 20, value: (record) => formatDate(record.appointment_date) },
                          { key: "received_at", label: "تاریخ دریافت", width: 18, value: (record) => formatDate(record.received_at) },
                          { key: "due_date", label: "مهلت پاسخ", width: 18, value: (record) => formatDate(record.due_date) },
                          { key: "status", label: "وضعیت", width: 16, value: (record) => statusLabels[record.status] ?? record.status },
                        ]}
                      />}
                      {canCreateCase && (
                        <button className="primary-button action-create-case" type="button" onClick={() => setIsCreateOpen((value) => !value)}>
                          {isCreateOpen ? "بستن فرم" : "ثبت پرونده"}
                        </button>
                      )}
                    </div>
                  </div>
                  {caseFeedback && <div className="form-success" role="status">{caseFeedback}</div>}
                  {caseError && <div className="form-error inline-error" role="alert">{caseError}</div>}
                  {isCreateOpen && canCreateCase && (
                    <form className="case-form" onSubmit={handleCreateCase}>
                      <div className="form-section-title">اطلاعات اولیه پرونده</div>
                      <div className="case-form-grid">
                        <div className="field">
                          <label htmlFor="case-number">شماره پرونده *</label>
                          <input id="case-number" value={caseForm.caseNumber} onChange={(event) => setCaseForm({ ...caseForm, caseNumber: event.target.value })} required maxLength={100} />
                        </div>
                        <div className="field">
                          <label htmlFor="authority-name">مرجع رسیدگی *</label>
                          <input id="authority-name" value={caseForm.authorityName} onChange={(event) => setCaseForm({ ...caseForm, authorityName: event.target.value })} required minLength={2} maxLength={200} />
                        </div>
                        <div className="field">
                          <label htmlFor="authority-branch">شعبه</label>
                          <input id="authority-branch" value={caseForm.authorityBranch} onChange={(event) => setCaseForm({ ...caseForm, authorityBranch: event.target.value })} maxLength={200} />
                        </div>
                        <div className="field">
                          <label>تاریخ قرار کارشناسی</label>
                          <JalaliDatePicker
                            value={caseForm.appointmentDate}
                            onChange={(nextValue) => setCaseForm({ ...caseForm, appointmentDate: nextValue })}
                            minYear={1380}
                            maxYear={1420}
                            placeholder="انتخاب تاریخ قرار کارشناسی..."
                            showTodayButton
                            allowClear
                          />
                        </div>
                        <div className="field">
                          <label>مهلت پاسخ</label>
                          <JalaliDatePicker
                            value={caseForm.dueDate}
                            onChange={(nextValue) => setCaseForm({ ...caseForm, dueDate: nextValue })}
                            minYear={1380}
                            maxYear={1420}
                            placeholder="انتخاب مهلت پاسخ..."
                            showTodayButton
                            allowClear
                          />
                        </div>
                        <div className="field field-wide">
                          <label htmlFor="case-subject">موضوع پرونده</label>
                          <textarea id="case-subject" value={caseForm.caseSubject} onChange={(event) => setCaseForm({ ...caseForm, caseSubject: event.target.value })} rows={3} maxLength={1000} />
                        </div>
                      </div>
                      <div className="form-actions">
                        <button className="secondary-button action-cancel" type="button" onClick={() => { setIsCreateOpen(false); setCaseForm(emptyCaseForm); }}>انصراف</button>
                        <button className="primary-button action-save" type="submit" disabled={isSavingCase || !caseForm.caseNumber.trim() || caseForm.authorityName.trim().length < 2}>
                          {isSavingCase ? "در حال ثبت..." : "ثبت پرونده"}
                        </button>
                      </div>
                    </form>
                  )}
                  {!canCreateCase && <p className="permission-note">نقش فعلی شما اجازه ایجاد پرونده را ندارد؛ می‌توانید پرونده‌های تخصیص‌یافته را مشاهده کنید.</p>}
                  {isLoadingCases ? <div className="inline-loading">در حال دریافت پرونده‌ها...</div> : <CaseList cases={cases} onSelect={handleSelectCase} />}
                </>
              )}
              {isLoadingDetail && <div className="inline-loading">در حال دریافت جزئیات پرونده...</div>}
              {detailError && <div className="form-error inline-error" role="alert">{detailError}</div>}
            </section>
          )}

          {(active === "employers" || active === "employerNew") && (
            <Suspense fallback={<section className="content-card"><div className="inline-loading">در حال بارگذاری بخش کارفرمایان...</div></section>}>
              <EmployersPanel
                canManage={hasFullAccess}
                view={active === "employerNew" ? "create" : selectedEmployerId ? "detail" : "list"}
                selectedEmployerId={selectedEmployerId}
                onOpenEmployer={(employerId) => {
                  setSelectedEmployerId(employerId);
                  setActive("employers");
                }}
                onBack={() => {
                  setSelectedEmployerId(null);
                  setActive("employers");
                }}
              />
            </Suspense>
          )}

          {(active === "jobs" || active === "jobNew") && (
            <Suspense fallback={<section className="content-card"><div className="inline-loading">در حال بارگذاری بانک مشاغل...</div></section>}>
              <JobsBankPanel
                canManage={hasFullAccess}
                view={active === "jobNew" ? "create" : "list"}
                onOpenCreate={() => setActive("jobNew")}
                onBackToList={() => setActive("jobs")}
                onSendToCalculator={(job) => {
                  setTransferredCalcContext({
                    jobTitle: job.title,
                    sector: job.sector,
                    group: job.group,
                    isCustomJob: job.isCustom,
                  });
                  setActive("calculator");
                }}
              />
            </Suspense>
          )}

          {active === "wages" && (
            <Suspense fallback={<section className="content-card"><div className="inline-loading">در حال بارگذاری منابع و جداول مزد...</div></section>}>
              <WageSourcesPanel
                canManage={hasFullAccess}
                customCirculars={customCirculars}
                onCircularsChanged={setCustomCirculars}
                onSendGroupToCalculator={(payload) => {
                  setTransferredCalcContext({
                    group: payload.group,
                    calcYear: payload.calcYear,
                    hireYear: payload.hireYear,
                    is1399H1: payload.is1399H1,
                    roundEachYear: payload.roundEachYear,
                  });
                  setActive("calculator");
                }}
              />
            </Suspense>
          )}

          {active === "calculator" && (
            <Suspense fallback={<section className="content-card"><div className="inline-loading">در حال بارگذاری محاسبه‌گر مابه‌التفاوت...</div></section>}>
              <WageCalculatorPanel
                canManage={hasFullAccess}
                customCirculars={customCirculars}
                transferredContext={transferredCalcContext}
                onClearTransferredContext={() => setTransferredCalcContext(null)}
                onOpenJobsBank={() => setActive("jobs")}
                onOpenWageSources={() => setActive("wages")}
              />
            </Suspense>
          )}

          {active === "users" && (
            <AdminUsersPanel isAdmin={isAdmin} />
          )}

          {active !== "dashboard" && active !== "cases" && active !== "users" && active !== "employers" && active !== "employerNew" && active !== "jobs" && active !== "jobNew" && active !== "wages" && active !== "calculator" && (
            <section className="content-card module-placeholder">
              <div className="placeholder-icon" aria-hidden="true"><NavModuleIcon id={selectedModule.id} /></div>
              <h2>بخش «{selectedModule.title}» در حال آماده‌سازی است</h2>
              <p>ساختار این بخش در نقشه راه کارداد تعریف شده است. پیش از فعال‌سازی، گردش کار، سطح دسترسی و اعتبارسنجی اطلاعات آن پیاده‌سازی و آزمون می‌شود.</p>
              <button className="secondary-button action-back" type="button" onClick={() => setActive("dashboard")}>بازگشت به داشبورد</button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
