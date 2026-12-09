import { useState } from "react";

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

function App() {
  const [active, setActive] = useState<ModuleId>("dashboard");
  const selected = modules.find((item) => item.id === active) ?? modules[0];

  const groups = [...new Set(modules.map((item) => item.group))];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">ک</div>
          <div>
            <div className="brand-name">کارداد</div>
            <div className="brand-caption">سامانه کارشناسی</div>
          </div>
        </div>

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
                    onClick={() => setActive(item.id)}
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
          <span className="status-dot" />
          محیط توسعه
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">کارداد <span>/</span> {selected.title}</div>
          <div className="topbar-actions">
            <span className="environment-pill">نسخه در حال توسعه</span>
            <div className="user-avatar" aria-label="حساب کاربری">ک</div>
          </div>
        </header>

        <div className="page-content">
          <section className="page-heading">
            <div>
              <div className="eyebrow">سامانه مدیریت امور کارشناسی</div>
              <h1>{selected.title}</h1>
              <p>{descriptions[active]}</p>
            </div>
            {active === "dashboard" && (
              <button className="primary-button" type="button" onClick={() => setActive("cases")}>
                <span aria-hidden="true">＋</span>
                مشاهده پرونده‌ها
              </button>
            )}
          </section>

          {active === "dashboard" ? (
            <>
              <section className="metrics-grid" aria-label="نمای کلی سامانه">
                {[
                  ["پرونده‌های باز", "—", "پس از اتصال داده‌ها نمایش داده می‌شود"],
                  ["پرونده‌های در انتظار", "—", "نیازمند بررسی یا دریافت مدرک"],
                  ["محاسبات نیازمند بازبینی", "—", "پس از راه‌اندازی موتور محاسبه"],
                  ["گزارش‌های نهایی", "—", "گزارش‌های تأییدشده کارشناسی"],
                ].map(([label, value, note]) => (
                  <article className="metric-card" key={label}>
                    <div className="metric-label">{label}</div>
                    <div className="metric-value">{value}</div>
                    <div className="metric-note">{note}</div>
                  </article>
                ))}
              </section>

              <section className="content-card">
                <div className="card-heading">
                  <div>
                    <h2>پرونده‌های اخیر</h2>
                    <p>پرونده‌ها پس از راه‌اندازی ثبت و مدیریت نمایش داده می‌شوند.</p>
                  </div>
                  <button className="text-button" type="button" onClick={() => setActive("cases")}>
                    ورود به پرونده‌ها
                    <span aria-hidden="true">←</span>
                  </button>
                </div>
                <div className="empty-state">
                  <div className="empty-icon" aria-hidden="true">▤</div>
                  <strong>هنوز پرونده‌ای ثبت نشده است</strong>
                  <span>پس از تکمیل ثبت پرونده و اتصال پایگاه داده، اطلاعات این بخش نمایش داده می‌شود.</span>
                </div>
              </section>

              <section className="notice-card">
                <span className="notice-icon" aria-hidden="true">i</span>
                <div>
                  <strong>وضعیت محیط</strong>
                  <p>این نسخه، پوسته اولیه رابط کاربری است. هنوز به اطلاعات واقعی متصل نیست و برای ثبت اطلاعات محرمانه یا استفاده عملیاتی آماده نشده است.</p>
                </div>
              </section>
            </>
          ) : (
            <section className="content-card module-placeholder">
              <div className="placeholder-icon" aria-hidden="true">{selected.icon}</div>
              <h2>بخش «{selected.title}» در حال آماده‌سازی است</h2>
              <p>ساختار این بخش در نقشه راه کارداد تعریف شده است. پیش از فعال‌سازی، گردش کار، سطح دسترسی و اعتبارسنجی اطلاعات آن پیاده‌سازی و آزمون می‌شود.</p>
              <button className="secondary-button" type="button" onClick={() => setActive("dashboard")}>
                بازگشت به داشبورد
              </button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
