import { useState, type FormEvent } from "react";

type Track = "EMPLOYER_HANDBOOK" | "NATIONAL_SCHEME";

type EmploymentPeriod = {
  id: string;
  start_date: string;
  end_date: string | null;
  position_title: string | null;
  recorded_job_group: number | null;
  evidence_status: string;
};

type TrackPeriod = {
  id: string;
  employment_period_id: string;
  calculation_track: Track;
  period_start: string;
  period_end: string | null;
  employer_job_title: string | null;
  expert_job_title: string | null;
  recorded_group: number | null;
  expert_assessed_group: number | null;
  handbook_version_id: string | null;
  national_scheme_version_id: string | null;
  review_status: "NEEDS_REVIEW" | "SUPPORTED" | "DISPUTED" | "INCONCLUSIVE";
  rationale: string | null;
};

type EmployerVersion = {
  id: string;
  versionLabel: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: string;
  tableReviewStatus: string | null;
  multiplierDecimal: string | null;
  baseSalaryRialHundredths: number | null;
  rowCount: number;
  calculationReady: boolean;
};

type NationalVersion = {
  id: string;
  sourceTitle: string;
  issuingAuthority: string | null;
  referenceNumber: string | null;
  versionLabel: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  dataStatus: string;
  sourceDocumentReviewStatus: string | null;
  schemaValid: boolean;
  annualYears: number[];
  schemaIssues: string[];
  calculationReady: boolean;
};

type TimelineDraft = {
  employmentPeriodId: string;
  periodStart: string;
  periodEnd: string;
  employerJobTitle: string;
  expertJobTitle: string;
  recordedGroup: string;
  expertAssessedGroup: string;
  sourceVersionId: string;
  rationale: string;
};

type Props = {
  assessmentId: string;
  canWrite: boolean;
  readOnly: boolean;
};

type Workspace = {
  employmentPeriods: EmploymentPeriod[];
  periods: TrackPeriod[];
  employerVersions: EmployerVersion[];
  nationalVersions: NationalVersion[];
};

const trackMeta: Record<Track, { title: string; description: string }> = {
  EMPLOYER_HANDBOOK: {
    title: "طرح طبقه‌بندی کارفرما",
    description: "گروه ثبت‌شده در دفترچه همین کارفرما با گروه تشخیصی کارشناس مقایسه می‌شود.",
  },
  NATIONAL_SCHEME: {
    title: "طرح طبقه‌بندی کشوری",
    description: "گروه ثبت‌شده در مسیر کشوری و گروه تشخیصی کارشناس مستقل از گروه‌های دفترچه کارفرما ثبت می‌شوند.",
  },
};

function emptyDraft(): TimelineDraft {
  return {
    employmentPeriodId: "",
    periodStart: "",
    periodEnd: "",
    employerJobTitle: "",
    expertJobTitle: "",
    recordedGroup: "",
    expertAssessedGroup: "",
    sourceVersionId: "",
    rationale: "",
  };
}

function statusLabel(status: TrackPeriod["review_status"]): string {
  if (status === "SUPPORTED") return "بررسی و تأیید شده";
  if (status === "DISPUTED") return "مورد اختلاف";
  if (status === "INCONCLUSIVE") return "نیازمند نظر تکمیلی";
  return "نیازمند بازبینی";
}

async function responseError(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json() as { error?: string };
    const messages: Record<string, string> = {
      UNAUTHENTICATED: "نشست کاربری معتبر نیست.",
      FORBIDDEN: "دسترسی لازم به پرونده وجود ندارد.",
      ASSESSMENT_PERIOD_OVERLAP: "این بازه با بازه دیگری در همین مسیر هم‌پوشانی دارد.",
      EMPLOYMENT_PERIOD_MISMATCH_OR_DATE_OUTSIDE: "بازه انتخاب‌شده خارج از دوره اشتغال است.",
      HANDBOOK_VERSION_NOT_FOR_EMPLOYER: "نسخه دفترچه به کارفرمای این ارزیابی تعلق ندارد.",
      HANDBOOK_VERSION_OUTSIDE_PERIOD: "تاریخ اعتبار دفترچه همه بازه انتخاب‌شده را پوشش نمی‌دهد.",
      NATIONAL_SCHEME_VERSION_INVALID: "نسخه منبع کشوری معتبر نیست.",
      NATIONAL_SCHEME_VERSION_OUTSIDE_PERIOD: "تاریخ اعتبار منبع کشوری همه بازه انتخاب‌شده را پوشش نمی‌دهد.",
      ASSESSMENT_PERIOD_NOT_FOUND: "بازه مورد نظر پیدا نشد.",
      ASSESSMENT_PERIOD_END_BEFORE_START: "تاریخ پایان نمی‌تواند پیش از تاریخ شروع باشد.",
      ASSESSMENT_HAS_CALCULATION_RUNS_CREATE_REVISION: "برای حفظ سوابق محاسبات قبلی، پس از اجرای محاسبه باید نسخه جدیدی از ارزیابی بسازید.",
      ASSESSMENT_PERIOD_UPDATE_FAILED: "اصلاح بازه انجام نشد؛ یکپارچگی منبع و بازه را بررسی کنید.",
      EMPLOYMENT_PERIOD_REQUIRED: "انتخاب یک دوره اشتغال الزامی است.",
      SOURCE_VERSION_REQUIRED: "نسخه منبع برای مسیر انتخاب‌شده الزامی است.",
    };
    return body.error ? messages[body.error] ?? fallback : fallback;
  } catch {
    return fallback;
  }
}

export function WageAssessmentTimelineEditor({ assessmentId, canWrite, readOnly }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingTrack, setSavingTrack] = useState<Track | null>(null);
  const [reviewingPeriod, setReviewingPeriod] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [drafts, setDrafts] = useState<Record<Track, TimelineDraft>>({
    EMPLOYER_HANDBOOK: emptyDraft(),
    NATIONAL_SCHEME: emptyDraft(),
  });

  async function loadWorkspace(): Promise<void> {
    setLoading(true);
    setError("");
    try {
      const [detailResponse, sourceResponse] = await Promise.all([
        fetch(`/api/wage-assessments/${encodeURIComponent(assessmentId)}`, { credentials: "same-origin" }),
        fetch(`/api/wage-assessments/${encodeURIComponent(assessmentId)}/source-options`, { credentials: "same-origin" }),
      ]);
      if (!detailResponse.ok) throw new Error(await responseError(detailResponse, "دریافت بازه‌های ارزیابی ناموفق بود."));
      if (!sourceResponse.ok) throw new Error(await responseError(sourceResponse, "دریافت نسخه‌های منبع ناموفق بود."));
      const detail = await detailResponse.json() as {
        employmentPeriods?: EmploymentPeriod[];
        periods?: TrackPeriod[];
      };
      const sources = await sourceResponse.json() as {
        employerVersions?: EmployerVersion[];
        nationalVersions?: NationalVersion[];
      };
      setWorkspace({
        employmentPeriods: detail.employmentPeriods ?? [],
        periods: detail.periods ?? [],
        employerVersions: sources.employerVersions ?? [],
        nationalVersions: sources.nationalVersions ?? [],
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "دریافت اطلاعات مسیرهای محاسبه ناموفق بود.");
    } finally {
      setLoading(false);
    }
  }

  async function toggleOpen(): Promise<void> {
    const next = !open;
    setOpen(next);
    if (next && !workspace) await loadWorkspace();
  }

  function updateDraft(track: Track, changes: Partial<TimelineDraft>): void {
    setDrafts((current) => ({
      ...current,
      [track]: { ...current[track], ...changes },
    }));
  }

  function onEmploymentChange(track: Track, employmentPeriodId: string): void {
    const employment = workspace?.employmentPeriods.find((item) => item.id === employmentPeriodId);
    updateDraft(track, {
      employmentPeriodId,
      ...(employment ? {
        periodStart: employment.start_date,
        periodEnd: employment.end_date ?? "",
        employerJobTitle: employment.position_title ?? "",
        // Never carry an employer group number into the national-scheme track.
        recordedGroup: track === "EMPLOYER_HANDBOOK"
          ? employment.recorded_job_group?.toString() ?? ""
          : "",
      } : {}),
    });
  }

  function sourceOptions(track: Track): Array<{ id: string; label: string; ready: boolean }> {
    if (!workspace) return [];
    if (track === "EMPLOYER_HANDBOOK") {
      return workspace.employerVersions
        .filter((source) => source.status !== "RETIRED")
        .map((source) => ({
          id: source.id,
          label: `${source.versionLabel} · ${source.effectiveFrom}${source.effectiveTo ? ` تا ${source.effectiveTo}` : " به بعد"} · ${source.rowCount.toLocaleString("fa-IR")} ردیف · ${source.calculationReady ? "تأییدشده" : "در انتظار تأیید"}`,
          ready: source.calculationReady,
        }));
    }
    return workspace.nationalVersions
      .filter((source) => source.dataStatus !== "REJECTED")
      .map((source) => ({
        id: source.id,
        label: `${source.sourceTitle} · ${source.versionLabel} · سال‌ها: ${source.annualYears.join("، ") || "نامشخص"} · ${source.effectiveFrom}${source.effectiveTo ? ` تا ${source.effectiveTo}` : " به بعد"} · ${source.calculationReady ? "تأییدشده" : source.schemaValid ? "در انتظار تأیید سند/داده" : "ساختار داده نامعتبر"}`,
        ready: source.calculationReady,
      }));
  }

  async function createTrackPeriod(track: Track, event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const draft = drafts[track];
    const recordedGroup = Number(draft.recordedGroup);
    const expertAssessedGroup = Number(draft.expertAssessedGroup);
    if (!draft.employmentPeriodId || !draft.periodStart || !draft.sourceVersionId ||
        !Number.isInteger(recordedGroup) || recordedGroup < 1 || recordedGroup > 20 ||
        !Number.isInteger(expertAssessedGroup) || expertAssessedGroup < 1 || expertAssessedGroup > 20) {
      setError("دوره اشتغال، تاریخ شروع، نسخه منبع و هر دو گروه باید معتبر و کامل باشند.");
      return;
    }
    setSavingTrack(track);
    setError("");
    setFeedback("");
    try {
      const response = await fetch(`/api/wage-assessments/${encodeURIComponent(assessmentId)}/periods`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employmentPeriodId: draft.employmentPeriodId,
          calculationTrack: track,
          periodStart: draft.periodStart,
          periodEnd: draft.periodEnd || null,
          employerJobTitle: draft.employerJobTitle.trim() || null,
          expertJobTitle: draft.expertJobTitle.trim() || null,
          recordedGroup,
          expertAssessedGroup,
          sourceVersionId: draft.sourceVersionId,
          rationale: draft.rationale.trim() || undefined,
        }),
      });
      if (!response.ok) throw new Error(await responseError(response, "ثبت بازه گروه‌بندی انجام نشد."));
      setFeedback(`بازه در مسیر «${trackMeta[track].title}» ثبت شد و برای بازبینی کارشناس در وضعیت انتظار قرار گرفت.`);
      setDrafts((current) => ({ ...current, [track]: emptyDraft() }));
      await loadWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ثبت بازه گروه‌بندی انجام نشد.");
    } finally {
      setSavingTrack(null);
    }
  }

  async function reviewPeriod(periodId: string): Promise<void> {
    setReviewingPeriod(periodId);
    setError("");
    setFeedback("");
    try {
      const response = await fetch(
        `/api/wage-assessments/${encodeURIComponent(assessmentId)}/periods/${encodeURIComponent(periodId)}/review`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewStatus: "SUPPORTED", reviewNote: "تطبیق توسط کارشناس مسئول انجام شد." }),
        },
      );
      if (!response.ok) throw new Error(await responseError(response, "ثبت تأیید بازه ناموفق بود."));
      setFeedback("بازبینی این بازه ثبت شد.");
      await loadWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ثبت تأیید بازه ناموفق بود.");
    } finally {
      setReviewingPeriod(null);
    }
  }

  function renderTrack(track: Track) {
    const meta = trackMeta[track];
    const periods = (workspace?.periods ?? []).filter((item) => item.calculation_track === track);
    const options = sourceOptions(track);
    const draft = drafts[track];
    return (
      <section className="assessment-track-editor" key={track}>
        <div className="assessment-track-heading">
          <div>
            <strong>{meta.title}</strong>
            <p>{meta.description}</p>
          </div>
          <span>{periods.length.toLocaleString("fa-IR")} بازه</span>
        </div>
        {periods.length > 0 ? (
          <div className="assessment-track-period-list">
            {periods.map((period) => (
              <article className="assessment-track-period" key={period.id}>
                <div className="assessment-track-period-main">
                  <div className="assessment-track-period-title">
                    <strong>{period.employer_job_title || "عنوان ثبت‌شده مشخص نیست"}</strong>
                    <span>←</span>
                    <strong>{period.expert_job_title || "عنوان تشخیصی مشخص نیست"}</strong>
                  </div>
                  <div className="assessment-track-period-groups">
                    <span>گروه ثبت‌شده: {period.recorded_group?.toLocaleString("fa-IR") ?? "—"}</span>
                    <span>گروه تشخیصی: {period.expert_assessed_group?.toLocaleString("fa-IR") ?? "—"}</span>
                  </div>
                  <small>{period.period_start} تا {period.period_end ?? "ادامه دارد"}</small>
                </div>
                <div className="assessment-track-period-actions">
                  <span className={`employment-review-status employment-review-${period.review_status.toLowerCase()}`}>
                    {statusLabel(period.review_status)}
                  </span>
                  {canWrite && !readOnly && period.review_status !== "SUPPORTED" && (
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => void reviewPeriod(period.id)}
                      disabled={reviewingPeriod === period.id}
                    >
                      {reviewingPeriod === period.id ? "در حال ثبت..." : "تأیید بازبینی"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="privacy-note">برای این مسیر هنوز بازه‌ای ثبت نشده است.</p>
        )}
        {canWrite && !readOnly && (
          <form className="assessment-track-form" onSubmit={(event) => void createTrackPeriod(track, event)}>
            <h4>افزودن بازه به این مسیر</h4>
            {workspace?.employmentPeriods.length ? (
              <>
                <div className="assessment-track-grid">
                  <div className="field field-wide">
                    <label htmlFor={`track-employment-${assessmentId}-${track}`}>دوره اشتغال مرتبط</label>
                    <select
                      id={`track-employment-${assessmentId}-${track}`}
                      value={draft.employmentPeriodId}
                      onChange={(event) => onEmploymentChange(track, event.target.value)}
                      required
                    >
                      <option value="">انتخاب دوره اشتغال</option>
                      {workspace.employmentPeriods.map((employment) => (
                        <option key={employment.id} value={employment.id}>
                          {employment.position_title || "عنوان شغلی نامشخص"} · {employment.start_date} تا {employment.end_date ?? "ادامه دارد"}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`track-start-${assessmentId}-${track}`}>شروع بازه</label>
                    <input id={`track-start-${assessmentId}-${track}`} type="date" value={draft.periodStart} onChange={(event) => updateDraft(track, { periodStart: event.target.value })} required />
                  </div>
                  <div className="field">
                    <label htmlFor={`track-end-${assessmentId}-${track}`}>پایان بازه (اختیاری)</label>
                    <input id={`track-end-${assessmentId}-${track}`} type="date" value={draft.periodEnd} onChange={(event) => updateDraft(track, { periodEnd: event.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor={`track-employer-title-${assessmentId}-${track}`}>عنوان ثبت‌شده توسط کارفرما</label>
                    <input id={`track-employer-title-${assessmentId}-${track}`} maxLength={300} value={draft.employerJobTitle} onChange={(event) => updateDraft(track, { employerJobTitle: event.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor={`track-expert-title-${assessmentId}-${track}`}>عنوان تشخیصی کارشناس</label>
                    <input id={`track-expert-title-${assessmentId}-${track}`} maxLength={300} value={draft.expertJobTitle} onChange={(event) => updateDraft(track, { expertJobTitle: event.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor={`track-recorded-group-${assessmentId}-${track}`}>گروه اعلامی</label>
                    <input id={`track-recorded-group-${assessmentId}-${track}`} type="number" min="1" max="20" step="1" value={draft.recordedGroup} onChange={(event) => updateDraft(track, { recordedGroup: event.target.value })} required />
                  </div>
                  <div className="field">
                    <label htmlFor={`track-expert-group-${assessmentId}-${track}`}>گروه تشخیصی</label>
                    <input id={`track-expert-group-${assessmentId}-${track}`} type="number" min="1" max="20" step="1" value={draft.expertAssessedGroup} onChange={(event) => updateDraft(track, { expertAssessedGroup: event.target.value })} required />
                  </div>
                  <div className="field field-wide">
                    <label htmlFor={`track-source-${assessmentId}-${track}`}>نسخه منبع این مسیر</label>
                    <select
                      id={`track-source-${assessmentId}-${track}`}
                      value={draft.sourceVersionId}
                      onChange={(event) => updateDraft(track, { sourceVersionId: event.target.value })}
                      required
                    >
                      <option value="">انتخاب نسخه منبع</option>
                      {options.map((source) => (
                        <option key={source.id} value={source.id}>
                          {source.label}
                        </option>
                      ))}
                    </select>
                    {track === "NATIONAL_SCHEME" && workspace?.nationalVersions.some((item) => !item.schemaValid) && (
                      <small>نسخه‌هایی که ساختار داده آن‌ها نامعتبر است، برای آمادگی محاسبه قابل استفاده نیستند.</small>
                    )}
                  </div>
                  <div className="field field-wide">
                    <label htmlFor={`track-rationale-${assessmentId}-${track}`}>مبنای تشخیص و توضیح</label>
                    <textarea id={`track-rationale-${assessmentId}-${track}`} rows={2} maxLength={5000} value={draft.rationale} onChange={(event) => updateDraft(track, { rationale: event.target.value })} />
                  </div>
                </div>
                <div className="form-actions">
                  <button className="primary-button" type="submit" disabled={savingTrack !== null || options.length === 0}>
                    {savingTrack === track ? "در حال ثبت..." : "ثبت بازه این مسیر"}
                  </button>
                </div>
              </>
            ) : (
              <p className="privacy-note">ابتدا در بخش «مدیریت سوابق اشتغال» یک دوره اشتغال برای این کارگر و کارفرما ثبت کنید.</p>
            )}
          </form>
        )}
      </section>
    );
  }

  return (
    <section className="assessment-timeline-workspace">
      <div className="form-actions">
        <button className="secondary-button action-manage-wage-timeline" type="button" onClick={() => void toggleOpen()} disabled={loading}>
          {loading ? "در حال دریافت..." : open ? "بستن بازه‌های محاسبه" : "مدیریت بازه‌های دو مسیر محاسبه"}
        </button>
        {open && <button className="secondary-button" type="button" onClick={() => void loadWorkspace()} disabled={loading}>به‌روزرسانی</button>}
      </div>
      {open && (
        <div className="assessment-timeline-editor">
          {error && <div className="form-error inline-error" role="alert">{error}</div>}
          {feedback && <div className="form-success" role="status">{feedback}</div>}
          {loading && <div className="inline-loading">در حال دریافت سوابق و نسخه‌های منبع...</div>}
          {!loading && workspace && (
            <>
              {workspace.employmentPeriods.length === 0 && (
                <p className="privacy-note">برای تعریف بازه‌های محاسبه، ابتدا دوره اشتغال و مستند حکم/قرارداد را ثبت و تأیید کنید.</p>
              )}
              {workspace.employerVersions.length === 0 && (
                <p className="privacy-note">برای این کارفرما هنوز نسخه‌ای از دفترچه یا جدول مزد ثبت نشده است.</p>
              )}
              {workspace.nationalVersions.length === 0 && (
                <p className="privacy-note">هنوز نسخه‌ای از منبع طرح کشوری در سامانه ثبت نشده است.</p>
              )}
              {renderTrack("EMPLOYER_HANDBOOK")}
              {renderTrack("NATIONAL_SCHEME")}
            </>
          )}
        </div>
      )}
    </section>
  );
}
