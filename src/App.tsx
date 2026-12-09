import { useEffect, useState, type FormEvent } from "react";

const modules = [
  { id: "dashboard", title: "داشبورد کارشناسی", icon: "▦", group: "اصلی" },
  { id: "cases", title: "پرونده‌های کارشناسی", icon: "▤", group: "پرونده‌ها" },
  { id: "employers", title: "کارفرمایان", icon: "▥", group: "پرونده‌ها" },
  { id: "workers", title: "کارگران و سوابق اشتغال", icon: "♙", group: "پرونده‌ها" },
  { id: "handbooks", title: "دفترچه‌های مشاغل", icon: "▧", group: "اطلاعات پایه" },
  { id: "jobs", title: "بانک مشاغل", icon: "⌕", group: "اطلاعات پایه" },
  { id: "wages", title: "منابع و جداول مزد", icon: "▨", group: "اطلاعات پایه" },
  { id: "calculator", title: "محاسبه‌گر مابه‌التفاوت", icon: "∑", group: "محاسبات" },
  { id: "reviews", title: "کنترل مغایرت‌ها", icon: "◎", group: "محاسبات" },
  { id: "reports", title: "گزارش‌های کارشناسی", icon: "▥", group: "خروجی‌ها" },
  { id: "users", title: "کاربران و دسترسی‌ها", icon: "♧", group: "مدیریت" },
] as const;

type ModuleId = (typeof modules)[number]["id"];
type AuthStatus = "loading" | "anonymous" | "authenticated";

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
  employers: "مدیریت اطلاعات شرکت‌ها و کارفرمایان طرف پرونده",
  workers: "اطلاعات کارگران و دوره‌های اشتغال مستند",
  handbooks: "دفترچه اختصاصی هر کارفرما و نسخه‌های تاریخ‌دار اصلاحیه‌ها",
  jobs: "عناوین، کدها، گروه‌ها و شرح وظایف مشاغل",
  wages: "منابع رسمی مزد، پایه سنوات و نسخه‌های دارای تاریخ اعتبار",
  calculator: "محاسبات مستقل بر اساس دفترچه کارفرما یا طرح طبقه‌بندی کشوری",
  reviews: "بررسی اختلاف عنوان، وظایف واقعی، گروه و داده‌های ثبت‌شده",
  reports: "تهیه گزارش مستند و قابل بازبینی برای پاسخ به قرار کارشناسی",
  users: "مدیریت کاربران، نقش‌ها، مجوزها و سوابق عملیات",
};

const statusLabels: Record<string, string> = {
  OPEN: "باز",
  IN_PROGRESS: "در حال رسیدگی",
  WAITING_FOR_DOCUMENTS: "در انتظار مدارک",
  UNDER_REVIEW: "در حال بازبینی",
  FINALIZED: "نهایی‌شده",
  CLOSED: "مختومه",
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = value.includes("T") ? new Date(value) : new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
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
  if (code === "INVALID_CREDENTIALS" || response.status === 401) {
    return "شناسه ورود یا گذرواژه صحیح نیست.";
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
  busy,
  error,
}: {
  onLogin: (identifier: string, password: string) => Promise<void>;
  busy: boolean;
  error: string;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onLogin(identifier.trim(), password);
  }

  return (
    <main className="auth-layout">
      <section className="auth-card" aria-labelledby="login-title">
        <Brand />
        <div className="auth-intro">
          <span className="eyebrow">دسترسی امن به پرونده‌ها</span>
          <h1 id="login-title">ورود به کارداد</h1>
          <p>برای ادامه، با حساب کاربری اختصاصی خود وارد شوید.</p>
        </div>
        <form className="auth-form" onSubmit={submit}>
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
          <label htmlFor="login-password">گذرواژه</label>
          <input
            id="login-password"
            name="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            placeholder="گذرواژه حساب کاربری"
            required
            maxLength={128}
          />
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="primary-button auth-submit" type="submit" disabled={busy || !identifier.trim() || !password}>
            {busy ? "در حال بررسی..." : "ورود امن"}
          </button>
        </form>
        <div className="auth-note">
          ایجاد حساب از این صفحه امکان‌پذیر نیست. حساب‌های کارشناسی باید از مسیر مدیریت امن سامانه ایجاد شوند.
        </div>
        <div className="auth-footer">کلیه درخواست‌ها با نشست امن و کنترل دسترسی سمت سرور بررسی می‌شوند.</div>
      </section>
    </main>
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

function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [active, setActive] = useState<ModuleId>("dashboard");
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

  const selectedModule = modules.find((item) => item.id === active) ?? modules[0];
  const groups = [...new Set(modules.map((item) => item.group))];
  const canCreateCase = Boolean(user?.roles.some((role) => role.code === "SYSTEM_ADMIN" || role.code === "EXPERT"));
  const openCases = cases.filter((record) => record.status === "OPEN" || record.status === "IN_PROGRESS").length;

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
        if (activeEffect) setCaseError(error instanceof Error ? error.message : "دریافت پرونده‌ها ناموفق بود.");
      } finally {
        if (activeEffect) setIsLoadingCases(false);
      }
    })();
    return () => {
      activeEffect = false;
    };
  }, [authStatus, user]);

  async function handleLogin(identifier: string, password: string) {
    setIsLoggingIn(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const currentUser = await fetchCurrentUser();
      setUser(currentUser);
      setAuthStatus("authenticated");
      setAuthError("");
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "ورود انجام نشد. دوباره تلاش کنید.");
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
      if (!response.ok) throw new Error("LOGOUT_FAILED");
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
      setCaseError(error instanceof Error ? error.message : "دریافت پرونده‌ها ناموفق بود.");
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
    if (caseForm.appointmentDate) payload.appointmentDate = caseForm.appointmentDate;
    if (caseForm.dueDate) payload.dueDate = caseForm.dueDate;

    try {
      const response = await fetch("/api/cases", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setCaseForm(emptyCaseForm);
      setIsCreateOpen(false);
      setCaseFeedback("پرونده با موفقیت ثبت شد.");
      await refreshCases();
    } catch (error) {
      setCaseFeedback(error instanceof Error ? error.message : "ثبت پرونده انجام نشد.");
    } finally {
      setIsSavingCase(false);
    }
  }

  async function handleSelectCase(caseId: string) {
    setActive("cases");
    setSelectedCase(null);
    setDetailError("");
    setIsLoadingDetail(true);
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}`, { credentials: "same-origin" });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as { case: CaseRecord };
      setSelectedCase(body.case);
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : "دریافت جزئیات پرونده ناموفق بود.");
    } finally {
      setIsLoadingDetail(false);
    }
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
    return <LoginScreen onLogin={handleLogin} busy={isLoggingIn} error={authError} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <div className="sidebar-divider" />
        <nav className="navigation" aria-label="منوی اصلی">
          {groups.map((group) => (
            <div className="nav-group" key={group}>
              <div className="nav-group-title">{group}</div>
              {modules
                .filter((item) => item.group === group)
                .map((item) => (
                  <button
                    className={`nav-item ${active === item.id ? "active" : ""}`}
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActive(item.id);
                      setSelectedCase(null);
                      setDetailError("");
                    }}
                    aria-current={active === item.id ? "page" : undefined}
                  >
                    <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                    <span>{item.title}</span>
                  </button>
                ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <span className="status-dot status-dot-online" />
          نشست معتبر
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">کارداد <span>/</span> {selectedModule.title}</div>
          <div className="topbar-actions">
            <div className="topbar-user">
              <div className="user-avatar" aria-hidden="true">{user.displayName.slice(0, 1) || "ک"}</div>
              <div className="topbar-user-info">
                <strong>{user.displayName}</strong>
                <small>{user.roles.map((role) => role.title_fa).join("، ") || "کاربر سامانه"}</small>
              </div>
            </div>
            <button className="logout-button" type="button" onClick={handleLogout} disabled={isLoggingOut}>
              {isLoggingOut ? "در حال خروج..." : "خروج"}
            </button>
          </div>
        </header>

        <div className="page-content">
          {authError && <div className="form-error page-error" role="alert">{authError}</div>}
          <section className="page-heading">
            <div>
              <div className="eyebrow">سامانه مدیریت امور کارشناسی</div>
              <h1>{selectedModule.title}</h1>
              <p>{descriptions[active]}</p>
            </div>
            {active === "dashboard" && (
              <button className="primary-button" type="button" onClick={() => setActive("cases")}>
                <span aria-hidden="true">＋</span>
                مشاهده پرونده‌ها
              </button>
            )}
          </section>

          {active === "dashboard" && (
            <>
              <section className="metrics-grid" aria-label="نمای کلی سامانه">
                <article className="metric-card">
                  <div className="metric-label">پرونده‌های بارگذاری‌شده</div>
                  <div className="metric-value">{isLoadingCases ? "…" : cases.length}</div>
                  <div className="metric-note">حداکثر ۵۰ پرونده اخیر قابل دسترسی</div>
                </article>
                <article className="metric-card">
                  <div className="metric-label">پرونده‌های باز در فهرست فعلی</div>
                  <div className="metric-value">{isLoadingCases ? "…" : openCases}</div>
                  <div className="metric-note">شامل پرونده‌های باز و در حال رسیدگی</div>
                </article>
                <article className="metric-card">
                  <div className="metric-label">نقش‌های حساب کاربری</div>
                  <div className="metric-value">{user.roles.length}</div>
                  <div className="metric-note">بر اساس مجوزهای ثبت‌شده در سامانه</div>
                </article>
                <article className="metric-card">
                  <div className="metric-label">محاسبات نهایی</div>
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
                  <button className="text-button" type="button" onClick={() => setActive("cases")}>
                    همه پرونده‌ها <span aria-hidden="true">←</span>
                  </button>
                </div>
                {caseError && <div className="form-error inline-error" role="alert">{caseError}</div>}
                {isLoadingCases ? <div className="inline-loading">در حال دریافت پرونده‌ها...</div> : <CaseList cases={cases.slice(0, 5)} onSelect={handleSelectCase} />}
              </section>

              <section className="notice-card">
                <span className="notice-icon" aria-hidden="true">i</span>
                <div>
                  <strong>اطلاعیه وضعیت سامانه</strong>
                  <p>مدیریت پرونده‌های پایه به API متصل است. بخش‌های دفترچه مشاغل، اسناد و محاسبات تا تکمیل گردش کار و آزمون‌های تخصصی غیرفعال هستند.</p>
                </div>
              </section>
            </>
          )}

          {active === "cases" && (
            <section className="content-card">
              {selectedCase ? (
                <div className="case-detail">
                  <button className="text-button detail-back" type="button" onClick={() => setSelectedCase(null)}>← بازگشت به فهرست پرونده‌ها</button>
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
                      <p>فهرست از API دریافت می‌شود و دسترسی هر پرونده در سمت سرور کنترل می‌شود.</p>
                    </div>
                    {canCreateCase && (
                      <button className="primary-button" type="button" onClick={() => setIsCreateOpen((value) => !value)}>
                        <span aria-hidden="true">＋</span>
                        {isCreateOpen ? "بستن فرم" : "ثبت پرونده"}
                      </button>
                    )}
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
                          <label htmlFor="appointment-date">تاریخ قرار کارشناسی</label>
                          <input id="appointment-date" type="date" value={caseForm.appointmentDate} onChange={(event) => setCaseForm({ ...caseForm, appointmentDate: event.target.value })} />
                        </div>
                        <div className="field">
                          <label htmlFor="due-date">مهلت پاسخ</label>
                          <input id="due-date" type="date" value={caseForm.dueDate} onChange={(event) => setCaseForm({ ...caseForm, dueDate: event.target.value })} />
                        </div>
                        <div className="field field-wide">
                          <label htmlFor="case-subject">موضوع پرونده</label>
                          <textarea id="case-subject" value={caseForm.caseSubject} onChange={(event) => setCaseForm({ ...caseForm, caseSubject: event.target.value })} rows={3} maxLength={1000} />
                        </div>
                      </div>
                      <div className="form-actions">
                        <button className="secondary-button" type="button" onClick={() => { setIsCreateOpen(false); setCaseForm(emptyCaseForm); }}>انصراف</button>
                        <button className="primary-button" type="submit" disabled={isSavingCase || !caseForm.caseNumber.trim() || caseForm.authorityName.trim().length < 2}>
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

          {active !== "dashboard" && active !== "cases" && (
            <section className="content-card module-placeholder">
              <div className="placeholder-icon" aria-hidden="true">{selectedModule.icon}</div>
              <h2>بخش «{selectedModule.title}» در حال آماده‌سازی است</h2>
              <p>ساختار این بخش در نقشه راه کارداد تعریف شده است. پیش از فعال‌سازی، گردش کار، سطح دسترسی و اعتبارسنجی اطلاعات آن پیاده‌سازی و آزمون می‌شود.</p>
              <button className="secondary-button" type="button" onClick={() => setActive("dashboard")}>بازگشت به داشبورد</button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
