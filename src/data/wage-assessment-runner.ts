import type { AuthBindings } from "../auth";
import { jalaliDateToIso } from "../employer-workbook";
import {
  calculateWageAssessmentTrackFromSources,
  WAGE_ASSESSMENT_EXECUTION_VERSION,
  type WageAssessmentAnnualProfile,
  type WageAssessmentExecutionServicePeriod,
} from "./wage-assessment-execution";
import {
  getNationalBaseSeniorityRialHundredths,
  getNationalDailyJobWageRialHundredths,
  parseNationalWageSource,
  type NationalWageSourceV1,
} from "./national-wage-source";
import { resolveActualPaidDailyBaseWage } from "./wage-assessment-payroll";
import {
  mergeCirculars,
  type CircularYear,
  type CustomEmployerWageTable,
} from "./wageClassificationEngine";
import {
  WAGE_ASSESSMENT_AGGREGATION_VERSION,
  type WageAssessmentTrackResult,
} from "./wage-assessment-timeline";

type DB = AuthBindings["DB"];
type Track = "EMPLOYER_HANDBOOK" | "NATIONAL_SCHEME";

export class WageAssessmentExecutionError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly blockers: string[] = [],
  ) {
    super(message);
    this.name = "WageAssessmentExecutionError";
  }
}

interface AssessmentIdentity {
  id: string;
  case_id: string;
  worker_id: string;
  employer_id: string;
  assessment_date: string;
  current_wage_amount_rial_hundredths: number | null;
  current_wage_unit: string;
  current_wage_period_start: string | null;
  current_wage_period_end: string | null;
  current_wage_components_json: string;
  status: string;
}

interface TimelineRow {
  id: string;
  employment_period_id: string | null;
  calculation_track: Track;
  period_start: string;
  period_end: string | null;
  recorded_group: number | null;
  expert_assessed_group: number | null;
  handbook_version_id: string | null;
  national_scheme_version_id: string | null;
  employer_job_title: string | null;
  expert_job_title: string | null;
  rationale: string | null;
  review_status: string;
}

interface ServiceRow {
  id: string;
  employment_period_id: string | null;
  period_start: string;
  period_end: string;
  insured_days: number;
  review_status: string;
  evidence_review_status: string;
}

interface EmploymentRow {
  id: string;
  start_date: string;
  end_date: string | null;
  position_title: string | null;
  recorded_job_group: number | null;
  evidence_status: string;
  has_verified_order_link: number;
}

interface PayRow {
  id: string;
  period_start: string;
  period_end: string;
  paid_days: number | null;
  base_wage_rial_hundredths: number | null;
  base_wage_basis: "DAILY_RATE" | "PERIOD_TOTAL" | null;
  review_status: "NEEDS_REVIEW" | "VERIFIED" | "REJECTED";
  evidence_review_status: "NEEDS_REVIEW" | "VERIFIED" | "REJECTED";
}

interface CircularDbRow {
  year: number;
  pct: number;
  fixed_amount: number;
  min_wage: number;
  base_sen_g1: number;
  step_1_11: number;
  step_12_20: number;
  h1_fixed: number | null;
  h1_base_sen_g1: number | null;
  h1_min_wage: number | null;
  notes: string | null;
}

interface EmployerSourceRow {
  id: string;
  version_label: string;
  effective_from: string;
  effective_to: string | null;
  handbook_status: string;
  employer_id: string;
  source_document_id: string | null;
  source_document_review_status: string | null;
  wage_table_id: string | null;
  currency_code: string | null;
  amount_unit: string | null;
  amount_scale: number | null;
  multiplier_decimal: string | null;
  base_salary_rial_hundredths: number | null;
  content_sha256: string | null;
  table_review_status: string | null;
  source_sheet_name: string | null;
}

interface EmployerWageRow {
  job_group: number;
  job_wage_rial_hundredths: number;
  base_seniority_rate_hundredths: number | null;
}

interface NationalSourceRow {
  id: string;
  source_id: string;
  version_label: string;
  effective_from: string;
  effective_to: string | null;
  data_status: string;
  structured_data_json: string;
  source_type: string;
  source_document_id: string | null;
  source_document_review_status: string | null;
}

interface EmployerSourceSnapshot {
  versionId: string;
  versionLabel: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  contentSha256: string | null;
  sourceSheetName: string | null;
  multiplierDecimal: string;
  baseSalaryRialHundredths: number;
  wageTable: CustomEmployerWageTable;
}

interface NationalSourceSnapshot {
  versionId: string;
  sourceId: string;
  versionLabel: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  sourceDocumentId: string;
  source: NationalWageSourceV1;
}

interface BuiltExecution {
  calculation: WageAssessmentTrackResult;
  profiles: WageAssessmentAnnualProfile[];
  sourceSnapshot: Record<string, unknown>;
  anchorSourceVersionId: string;
  sourceVersionIds: string[];
}

function fail(code: string, blockers: string[] = [], status = 422): never {
  throw new WageAssessmentExecutionError(code, status, blockers);
}

function parseIsoDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return Math.floor(time / 86400000);
}

function addIsoDays(value: string, days: number): string | null {
  const day = parseIsoDay(value);
  if (day === null) return null;
  return new Date((day + days) * 86400000).toISOString().slice(0, 10);
}

function getJalaliYear(value: string): number | null {
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(value);
  if (!match || parseIsoDay(value) === null) return null;
  const gregorianYear = Number(match[1]);
  for (const year of [gregorianYear - 622, gregorianYear - 621, gregorianYear - 620]) {
    const start = jalaliDateToIso(`${year}/01/01`);
    const next = jalaliDateToIso(`${year + 1}/01/01`);
    if (start && next && value >= start && value < next) return year;
  }
  return null;
}

function getJalaliYearRange(year: number): { start: string; end: string } {
  const start = jalaliDateToIso(`${year}/01/01`);
  const next = jalaliDateToIso(`${year + 1}/01/01`);
  const end = next ? addIsoDays(next, -1) : null;
  if (!start || !end) fail(`JALALI_YEAR_BOUNDARY_UNRESOLVED:${year}`);
  return { start, end };
}

function maxDate(left: string, right: string): string {
  return left >= right ? left : right;
}

function minDate(left: string, right: string): string {
  return left <= right ? left : right;
}

function intervalContains(
  outerStart: string,
  outerEnd: string | null,
  innerStart: string,
  innerEnd: string,
): boolean {
  return outerStart <= innerStart && (outerEnd === null || outerEnd >= innerEnd);
}

function resolveAnnualTimelineProfile(
  rows: readonly TimelineRow[],
  employmentPeriodId: string,
  activeStart: string,
  activeEnd: string,
  track: Track,
  jalaliYear: number,
): { recordedGroup: number; expertAssessedGroup: number; sourceVersionId: string; rowIds: string[] } {
  const activeStartDay = parseIsoDay(activeStart);
  const activeEndDay = parseIsoDay(activeEnd);
  if (activeStartDay === null || activeEndDay === null || activeEndDay < activeStartDay) {
    fail(`INVALID_ACTIVE_EMPLOYMENT_INTERVAL:${employmentPeriodId}:${jalaliYear}`);
  }

  const candidates = rows
    .filter((row) =>
      row.calculation_track === track &&
      row.employment_period_id === employmentPeriodId &&
      row.period_start <= activeEnd &&
      (row.period_end === null || row.period_end >= activeStart),
    )
    .sort((left, right) => left.period_start.localeCompare(right.period_start));

  let cursor = activeStartDay;
  let chosen: { recordedGroup: number; expertAssessedGroup: number; sourceVersionId: string } | null = null;
  const rowIds: string[] = [];

  for (const row of candidates) {
    const rowStart = parseIsoDay(row.period_start);
    const rowEnd = row.period_end === null ? activeEndDay : parseIsoDay(row.period_end);
    if (rowStart === null || rowEnd === null || rowEnd < rowStart) {
      fail(`INVALID_GROUP_TIMELINE_DATES:${track}:${row.id}`);
    }
    const clippedStart = Math.max(rowStart, activeStartDay);
    const clippedEnd = Math.min(rowEnd, activeEndDay);
    if (clippedEnd < clippedStart) continue;

    if (row.review_status !== "SUPPORTED") {
      fail(`GROUP_TIMELINE_NOT_SUPPORTED:${track}:${row.id}`);
    }
    const versionId = track === "EMPLOYER_HANDBOOK"
      ? row.handbook_version_id
      : row.national_scheme_version_id;
    if (!versionId ||
        !Number.isInteger(row.recorded_group) ||
        !Number.isInteger(row.expert_assessed_group) ||
        (row.recorded_group as number) < 1 || (row.recorded_group as number) > 20 ||
        (row.expert_assessed_group as number) < 1 || (row.expert_assessed_group as number) > 20) {
      fail(`GROUP_OR_SOURCE_MISSING:${track}:${row.id}`);
    }

    if (clippedStart > cursor) {
      fail(`GROUP_TIMELINE_GAP:${track}:${employmentPeriodId}:${jalaliYear}`);
    }
    if (clippedStart < cursor && rowIds.length > 0) {
      fail(`GROUP_TIMELINE_OVERLAP:${track}:${employmentPeriodId}:${jalaliYear}`);
    }

    const profile = {
      recordedGroup: row.recorded_group as number,
      expertAssessedGroup: row.expert_assessed_group as number,
      sourceVersionId: versionId,
    };
    if (chosen && (
      chosen.recordedGroup !== profile.recordedGroup ||
      chosen.expertAssessedGroup !== profile.expertAssessedGroup ||
      chosen.sourceVersionId !== profile.sourceVersionId
    )) {
      fail(`INTRA_YEAR_TRACK_CHANGE:${track}:${jalaliYear}`);
    }
    chosen ??= profile;
    rowIds.push(row.id);
    cursor = clippedEnd + 1;
    if (cursor > activeEndDay) {
      return { ...chosen, rowIds };
    }
  }

  fail(`GROUP_TIMELINE_DOES_NOT_COVER_YEAR:${track}:${employmentPeriodId}:${jalaliYear}`);
}

function mapCircularDbRow(row: CircularDbRow): CircularYear {
  return {
    year: row.year,
    pct: row.pct,
    fixed: row.fixed_amount,
    minWage: row.min_wage,
    baseSenG1: row.base_sen_g1,
    step1_11: row.step_1_11,
    step12_20: row.step_12_20,
    h1_fixed: row.h1_fixed,
    h1_baseSenG1: row.h1_base_sen_g1,
    h1_minWage: row.h1_min_wage,
    notes: row.notes,
    isCustom: true,
  };
}

function rialFromHundredths(value: number): number {
  return value / 100;
}

function nationalCircular(source: NationalWageSourceV1, year: number): CircularYear {
  const rule = source.annualRules.find((candidate) => candidate.jalaliYear === year);
  if (!rule) fail(`NATIONAL_SOURCE_YEAR_MISSING:${year}`);
  return {
    year,
    pct: rule.annualIncreaseRate,
    fixed: rialFromHundredths(rule.fixedDailyIncreaseRialHundredths),
    minWage: rialFromHundredths(rule.minimumDailyWageRialHundredths),
    baseSenG1: rialFromHundredths(rule.baseSeniorityGroup1RialHundredths),
    step1_11: rialFromHundredths(rule.seniorityStepGroups1To11RialHundredths),
    step12_20: rialFromHundredths(rule.seniorityStepGroups12To20RialHundredths),
    h1_fixed: rule.firstQuarter1399
      ? rialFromHundredths(rule.firstQuarter1399.fixedDailyIncreaseRialHundredths)
      : null,
    h1_baseSenG1: rule.firstQuarter1399
      ? rialFromHundredths(rule.firstQuarter1399.baseSeniorityGroup1RialHundredths)
      : null,
    h1_minWage: rule.firstQuarter1399
      ? rialFromHundredths(rule.firstQuarter1399.minimumDailyWageRialHundredths)
      : null,
    isCustom: true,
  };
}

function nationalWageTable(
  source: NationalWageSourceV1,
  year: number,
  firstQuarter1399 = false,
): CustomEmployerWageTable {
  const groupWages: Record<number, number> = {};
  const baseSeniorityByGroup: Record<number, number> = {};
  for (let group = 1; group <= 20; group += 1) {
    const jobWage = getNationalDailyJobWageRialHundredths(source, year, group, firstQuarter1399);
    const seniority = getNationalBaseSeniorityRialHundredths(source, year, group, firstQuarter1399);
    if (jobWage !== null) groupWages[group] = rialFromHundredths(jobWage);
    if (seniority !== null) baseSeniorityByGroup[group] = rialFromHundredths(seniority);
  }
  return {
    sourceName: `national-source-${year}${firstQuarter1399 ? "-1399-h1" : ""}`,
    mode: "MANUAL_GROUPS",
    groupWages,
    baseSeniorityByGroup,
  };
}

function nationalSourceSnapshot(
  version: NationalSourceRow,
  activeStart: string,
  activeEnd: string,
): NationalSourceSnapshot {
  if (version.source_type !== "NATIONAL_SCHEME" || version.data_status !== "VERIFIED") {
    fail(`NATIONAL_SOURCE_NOT_VERIFIED:${version.id}`);
  }
  if (!version.source_document_id || version.source_document_review_status !== "VERIFIED") {
    fail(`NATIONAL_SOURCE_DOCUMENT_NOT_VERIFIED:${version.id}`);
  }
  if (!intervalContains(version.effective_from, version.effective_to, activeStart, activeEnd)) {
    fail(`NATIONAL_SOURCE_OUTSIDE_PERIOD:${version.id}`);
  }
  let parsed: ReturnType<typeof parseNationalWageSource>;
  try {
    parsed = parseNationalWageSource(JSON.parse(version.structured_data_json));
  } catch {
    fail(`NATIONAL_SOURCE_DATA_INVALID:${version.id}`);
  }
  if (!parsed.ok) fail(`NATIONAL_SOURCE_DATA_INVALID:${version.id}`);
  return {
    versionId: version.id,
    sourceId: version.source_id,
    versionLabel: version.version_label,
    effectiveFrom: version.effective_from,
    effectiveTo: version.effective_to,
    sourceDocumentId: version.source_document_id,
    source: parsed.data,
  };
}

async function loadEmployerSource(
  db: DB,
  versionId: string,
  employerId: string,
  activeStart: string,
  activeEnd: string,
): Promise<EmployerSourceSnapshot> {
  const source = await db.prepare(
    `SELECT hv.id, hv.version_label, hv.effective_from, hv.effective_to, hv.status AS handbook_status,
            catalog.employer_id, hv.source_document_id,
            source_document.review_status AS source_document_review_status,
            ewt.id AS wage_table_id, ewt.currency_code, ewt.amount_unit, ewt.amount_scale,
            ewt.multiplier_decimal, ewt.base_salary_rial_hundredths, ewt.content_sha256,
            ewt.review_status AS table_review_status, ewt.source_sheet_name
     FROM handbook_versions hv
     JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
     LEFT JOIN employer_wage_tables ewt ON ewt.handbook_version_id = hv.id
     LEFT JOIN documents source_document ON source_document.id = hv.source_document_id
     WHERE hv.id = ? LIMIT 1`,
  ).bind(versionId).first<EmployerSourceRow>();

  if (!source || source.employer_id !== employerId ||
      source.handbook_status !== "APPROVED" ||
      source.table_review_status !== "VERIFIED") {
    fail(`EMPLOYER_SOURCE_NOT_VERIFIED:${versionId}`);
  }
  if (source.source_document_id && source.source_document_review_status !== "VERIFIED") {
    fail(`EMPLOYER_SOURCE_DOCUMENT_NOT_VERIFIED:${versionId}`);
  }
  if (!intervalContains(source.effective_from, source.effective_to, activeStart, activeEnd)) {
    fail(`EMPLOYER_SOURCE_OUTSIDE_PERIOD:${versionId}`);
  }
  if (!source.wage_table_id || source.currency_code !== "IRR" ||
      source.amount_unit !== "RIAL_PER_DAY" || source.amount_scale !== 100) {
    fail(`EMPLOYER_WAGE_TABLE_UNIT_INVALID:${versionId}`);
  }
  if (!source.multiplier_decimal || !Number.isFinite(Number(source.multiplier_decimal)) ||
      Number(source.multiplier_decimal) <= 0 ||
      source.base_salary_rial_hundredths === null || source.base_salary_rial_hundredths <= 0) {
    fail(`EMPLOYER_ANNUAL_COEFFICIENT_OR_BASE_MISSING:${versionId}`);
  }

  const rows = await db.prepare(
    `SELECT job_group, job_wage_rial_hundredths, base_seniority_rate_hundredths
     FROM employer_wage_table_rows WHERE wage_table_id = ? ORDER BY job_group`,
  ).bind(source.wage_table_id).all<EmployerWageRow>();
  const groupWages: Record<number, number> = {};
  const baseSeniorityByGroup: Record<number, number> = {};
  for (const row of rows.results ?? []) {
    if (Number.isInteger(row.job_group) &&
        Number.isSafeInteger(row.job_wage_rial_hundredths) &&
        row.job_wage_rial_hundredths > 0) {
      groupWages[row.job_group] = rialFromHundredths(row.job_wage_rial_hundredths);
    }
    if (Number.isInteger(row.job_group) &&
        Number.isSafeInteger(row.base_seniority_rate_hundredths) &&
        row.base_seniority_rate_hundredths !== null &&
        row.base_seniority_rate_hundredths >= 0) {
      baseSeniorityByGroup[row.job_group] = rialFromHundredths(row.base_seniority_rate_hundredths);
    }
  }

  return {
    versionId,
    versionLabel: source.version_label,
    effectiveFrom: source.effective_from,
    effectiveTo: source.effective_to,
    contentSha256: source.content_sha256,
    sourceSheetName: source.source_sheet_name,
    multiplierDecimal: source.multiplier_decimal,
    baseSalaryRialHundredths: source.base_salary_rial_hundredths,
    wageTable: {
      sourceName: `employer-handbook-${source.version_label}`,
      mode: "EMPLOYER_TABLE",
      groupWages,
      baseSeniorityByGroup,
    },
  };
}

async function loadNationalSource(
  db: DB,
  versionId: string,
  activeStart: string,
  activeEnd: string,
): Promise<NationalSourceSnapshot> {
  const version = await db.prepare(
    `SELECT wsv.id, wsv.source_id, wsv.version_label, wsv.effective_from, wsv.effective_to,
            wsv.data_status, wsv.structured_data_json, wsv.source_document_id,
            source_document.review_status AS source_document_review_status,
            ws.source_type
     FROM wage_source_versions wsv
     JOIN wage_sources ws ON ws.id = wsv.source_id
     LEFT JOIN documents source_document ON source_document.id = wsv.source_document_id
     WHERE wsv.id = ? LIMIT 1`,
  ).bind(versionId).first<NationalSourceRow>();
  if (!version) fail(`NATIONAL_SOURCE_NOT_FOUND:${versionId}`);
  return nationalSourceSnapshot(version, activeStart, activeEnd);
}

function resolveTrackAnnualProfile(
  track: Track,
  sourceVersionId: string,
  employmentPeriodId: string,
  jalaliYear: number,
  recordedGroup: number,
  expertAssessedGroup: number,
  employerSource: EmployerSourceSnapshot | null,
  nationalSource: NationalSourceSnapshot | null,
  employerCirculars: readonly CircularYear[],
): WageAssessmentAnnualProfile {
  if (track === "EMPLOYER_HANDBOOK") {
    if (!employerSource) fail(`EMPLOYER_SOURCE_NOT_LOADED:${sourceVersionId}`);
    const circular = employerCirculars.find((item) => item.year === jalaliYear);
    if (!circular) fail(`EMPLOYER_CIRCULAR_MISSING:${jalaliYear}`);
    return {
      employmentPeriodId,
      jalaliYear,
      sourceVersionId,
      recordedGroup,
      expertAssessedGroup,
      circular,
      wageTable: employerSource.wageTable,
    };
  }

  if (!nationalSource) fail(`NATIONAL_SOURCE_NOT_LOADED:${sourceVersionId}`);
  const rule = nationalSource.source.annualRules.find((item) => item.jalaliYear === jalaliYear);
  if (!rule) fail(`NATIONAL_SOURCE_YEAR_MISSING:${sourceVersionId}:${jalaliYear}`);
  const firstQuarter1399WageTable = rule.firstQuarter1399
    ? nationalWageTable(nationalSource.source, jalaliYear, true)
    : undefined;
  return {
    employmentPeriodId,
    jalaliYear,
    sourceVersionId,
    recordedGroup,
    expertAssessedGroup,
    circular: nationalCircular(nationalSource.source, jalaliYear),
    wageTable: nationalWageTable(nationalSource.source, jalaliYear),
    ...(firstQuarter1399WageTable ? { firstQuarter1399WageTable } : {}),
  };
}

async function loadEmployerCirculars(db: DB): Promise<CircularYear[]> {
  const result = await db.prepare(
    `SELECT year, pct, fixed_amount, min_wage, base_sen_g1, step_1_11, step_12_20,
            h1_fixed, h1_base_sen_g1, h1_min_wage, notes
     FROM wage_circular_years ORDER BY year`,
  ).all<CircularDbRow>();
  return mergeCirculars((result.results ?? []).map(mapCircularDbRow));
}

function serviceIsFirstQuarter1399(row: ServiceRow): boolean {
  return row.period_start >= "2020-03-20" && row.period_end <= "2020-06-20";
}

function sourceVersionsForProfiles(profiles: readonly WageAssessmentAnnualProfile[]): string[] {
  return [...new Set(profiles.map((profile) => profile.sourceVersionId))].sort();
}

/**
 * Execute a case-based wage assessment and persist two immutable calculation
 * runs. Authentication and case/assessment write access are checked by the route
 * before this function is called.
 */
export async function executeWageAssessment(
  db: DB,
  assessmentId: string,
  actorUserId: string,
  requestId: string,
): Promise<{
  assessmentId: string;
  algorithmVersion: string;
  actualPaidBaselineComplete: boolean;
  eligibleInsuredDays: number;
  runIds: Record<Track, string>;
  results: Record<Track, WageAssessmentTrackResult>;
}> {
  const assessment = await db.prepare(
    `SELECT id, case_id, worker_id, employer_id, assessment_date,
            current_wage_amount_rial_hundredths, current_wage_unit,
            current_wage_period_start, current_wage_period_end,
            current_wage_components_json, status
     FROM case_wage_assessments WHERE id = ? LIMIT 1`,
  ).bind(assessmentId).first<AssessmentIdentity>();
  if (!assessment) fail("ASSESSMENT_NOT_FOUND", [], 404);
  if (assessment.status === "FINALIZED" || assessment.status === "CANCELLED") {
    fail("ASSESSMENT_READ_ONLY", [], 409);
  }

  const previousRuns = await db.prepare(
    "SELECT COUNT(*) AS count FROM calculation_runs WHERE assessment_id = ?",
  ).bind(assessmentId).first<{ count: number }>();
  if ((previousRuns?.count ?? 0) > 0) {
    fail("ASSESSMENT_HAS_CALCULATION_RUNS_CREATE_REVISION", [], 409);
  }

  const [timelineResult, serviceResult, employmentResult, payResult] = await Promise.all([
    db.prepare(
      `SELECT id, employment_period_id, calculation_track, period_start, period_end,
              recorded_group, expert_assessed_group, handbook_version_id, national_scheme_version_id,
              employer_job_title, expert_job_title, rationale, review_status
       FROM case_wage_assessment_periods WHERE assessment_id = ?
       ORDER BY calculation_track, period_start`,
    ).bind(assessmentId).all<TimelineRow>(),
    db.prepare(
      `SELECT s.id, s.employment_period_id, s.period_start, s.period_end, s.insured_days,
              s.review_status, evidence.review_status AS evidence_review_status
       FROM case_wage_service_periods s
       JOIN case_wage_assessment_evidence evidence ON evidence.id = s.evidence_id
       WHERE s.assessment_id = ? ORDER BY s.period_start, s.period_end`,
    ).bind(assessmentId).all<ServiceRow>(),
    db.prepare(
      `SELECT ep.id, ep.start_date, ep.end_date, ep.position_title, ep.recorded_job_group,
              ep.evidence_status,
              EXISTS (
                SELECT 1
                FROM employment_period_evidence epe
                JOIN case_wage_assessment_evidence ae ON ae.id = epe.assessment_evidence_id
                WHERE epe.employment_period_id = ep.id
                  AND epe.invalidated_at IS NULL
                  AND ae.assessment_id = ?
                  AND ae.review_status = 'VERIFIED'
              ) AS has_verified_order_link
       FROM employment_periods ep
       JOIN case_assessment_employment_periods cap ON cap.employment_period_id = ep.id
       WHERE cap.assessment_id = ? AND ep.worker_id = ? AND ep.employer_id = ?
       ORDER BY ep.start_date`,
    ).bind(assessmentId, assessmentId, assessment.worker_id, assessment.employer_id)
      .all<EmploymentRow>(),
    db.prepare(
      `SELECT p.id, p.period_start, p.period_end, p.paid_days, p.base_wage_rial_hundredths,
              p.base_wage_basis, p.review_status,
              evidence.review_status AS evidence_review_status
       FROM case_wage_pay_periods p
       JOIN case_wage_assessment_evidence evidence ON evidence.id = p.evidence_id
       WHERE p.assessment_id = ? ORDER BY p.period_start, p.period_end`,
    ).bind(assessmentId).all<PayRow>(),
  ]);

  const timelineRows = timelineResult.results ?? [];
  const allServiceRows = serviceResult.results ?? [];
  const verifiedServiceRows = allServiceRows.filter((row) =>
    row.review_status === "VERIFIED" && row.evidence_review_status === "VERIFIED",
  );
  if (allServiceRows.some((row) => row.review_status === "NEEDS_REVIEW" ||
      (row.review_status === "VERIFIED" && row.evidence_review_status !== "VERIFIED"))) {
    fail("UNREVIEWED_SOCIAL_SECURITY_ROWS", ["سوابق بیمه یا سند مادر آن‌ها هنوز تأیید نشده است."]);
  }
  if (verifiedServiceRows.length === 0) fail("NO_VERIFIED_SOCIAL_SECURITY_PERIODS");

  const employmentRows = employmentResult.results ?? [];
  if (employmentRows.length !== 1) {
    fail("MULTIPLE_OR_MISSING_EMPLOYMENT_PERIODS_REQUIRE_REVIEW", [
      "برای اجرای خودکار این نسخه، یک دوره اشتغال پیوسته و تأییدشده لازم است.",
    ]);
  }
  const employment = employmentRows[0];
  if (employment.evidence_status !== "VERIFIED" || !employment.has_verified_order_link) {
    fail("EMPLOYMENT_PERIOD_NOT_VERIFIED", [
      "دوره اشتغال باید به حکم یا قرارداد تأییدشده در همین ارزیابی متصل باشد.",
    ]);
  }
  if (!employment.start_date || parseIsoDay(employment.start_date) === null ||
      (employment.end_date !== null && parseIsoDay(employment.end_date) === null)) {
    fail("INVALID_EMPLOYMENT_PERIOD_DATES");
  }

  if (verifiedServiceRows.some((row) =>
    row.employment_period_id !== employment.id ||
    !intervalContains(employment.start_date, employment.end_date, row.period_start, row.period_end),
  )) {
    fail("SERVICE_PERIOD_NOT_COVERED_BY_VERIFIED_EMPLOYMENT");
  }

  const hireYear = getJalaliYear(employment.start_date);
  if (hireYear === null) fail("EMPLOYMENT_START_JALALI_YEAR_UNRESOLVED");
  if (hireYear < 1386) {
    fail("PRE_1386_EMPLOYER_TABLE_TIMELINE_REQUIRES_LEGAL_REVIEW", [
      "موتور فعلی، تاریخچه مزد اختصاصی کارفرما را برای استخدام‌های پیش از ۱۳۸۶ بدون قاعده تکمیلی کف مزد اجرا نمی‌کند.",
    ]);
  }

  const serviceYearById = new Map<string, number>();
  for (const row of verifiedServiceRows) {
    const startYear = getJalaliYear(row.period_start);
    const endYear = getJalaliYear(row.period_end);
    if (startYear === null || endYear === null) {
      fail(`SERVICE_PERIOD_JALALI_YEAR_UNRESOLVED:${row.id}`);
    }
    if (startYear !== endYear) {
      fail(`SERVICE_PERIOD_CROSSES_JALALI_YEAR:${row.id}`, [
        "ردیف سابقه بیمه باید در مرز سال شمسی شکسته و روزهای بیمه‌شده هر بخش جداگانه ثبت شود.",
      ]);
    }
    if (!Number.isInteger(row.insured_days) || row.insured_days <= 0 || row.insured_days > 366) {
      fail(`INVALID_INSURED_DAYS:${row.id}`);
    }
    serviceYearById.set(row.id, startYear);
  }

  for (const track of ["EMPLOYER_HANDBOOK", "NATIONAL_SCHEME"] as const) {
    const trackRows = timelineRows.filter((row) => row.calculation_track === track);
    if (trackRows.length === 0) fail(`MISSING_TRACK:${track}`);
    if (trackRows.some((row) => row.review_status !== "SUPPORTED" ||
        row.employment_period_id !== employment.id ||
        row.recorded_group === null || row.expert_assessed_group === null)) {
      fail(`UNSUPPORTED_GROUP_TIMELINE:${track}`);
    }
  }

  const payrollEvidence = (payResult.results ?? []).map((row) => ({
    id: row.id,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    paidDays: row.paid_days,
    baseWageRialHundredths: row.base_wage_rial_hundredths,
    baseWageBasis: row.base_wage_basis,
    reviewStatus: row.review_status,
    evidenceReviewStatus: row.evidence_review_status,
  }));
  const actualPaid = verifiedServiceRows.map((row) => ({
    servicePeriodId: row.id,
    insuredDays: row.insured_days,
    ...resolveActualPaidDailyBaseWage(
      { periodStart: row.period_start, periodEnd: row.period_end },
      payrollEvidence,
    ),
  }));
  const actualPaidByServiceId = new Map(actualPaid.map((row) =>
    [row.servicePeriodId, row.dailyBaseWageRialHundredths],
  ));
  const actualPaidBaselineComplete = actualPaid.length > 0 &&
    actualPaid.every((row) => row.dailyBaseWageRialHundredths !== null);

  const customCircularRows = await db.prepare(
    `SELECT year, pct, fixed_amount, min_wage, base_sen_g1, step_1_11, step_12_20,
            h1_fixed, h1_base_sen_g1, h1_min_wage, notes
     FROM wage_circular_years ORDER BY year`,
  ).all<CircularDbRow>();
  const employerCirculars = mergeCirculars((customCircularRows.results ?? []).map(mapCircularDbRow));

  const profileSets: Record<Track, WageAssessmentAnnualProfile[]> = {
    EMPLOYER_HANDBOOK: [],
    NATIONAL_SCHEME: [],
  };
  const employerSourceCache = new Map<string, EmployerSourceSnapshot>();
  const nationalSourceCache = new Map<string, NationalSourceSnapshot>();
  const annualHistorySnapshot: Record<Track, Array<Record<string, unknown>>> = {
    EMPLOYER_HANDBOOK: [],
    NATIONAL_SCHEME: [],
  };
  const maxServiceYear = Math.max(...serviceYearById.values());

  for (let year = hireYear; year <= maxServiceYear; year += 1) {
    const bounds = getJalaliYearRange(year);
    const activeStart = maxDate(bounds.start, employment.start_date);
    const activeEnd = employment.end_date ? minDate(bounds.end, employment.end_date) : bounds.end;
    if (activeStart > activeEnd) continue;

    for (const track of ["EMPLOYER_HANDBOOK", "NATIONAL_SCHEME"] as const) {
      const timelineProfile = resolveAnnualTimelineProfile(
        timelineRows, employment.id, activeStart, activeEnd, track, year,
      );

      if (track === "EMPLOYER_HANDBOOK") {
        let source = employerSourceCache.get(timelineProfile.sourceVersionId);
        if (!source) {
          source = await loadEmployerSource(
            db, timelineProfile.sourceVersionId, assessment.employer_id, activeStart, activeEnd,
          );
          employerSourceCache.set(timelineProfile.sourceVersionId, source);
        } else if (!intervalContains(source.effectiveFrom, source.effectiveTo, activeStart, activeEnd)) {
          fail(`EMPLOYER_SOURCE_OUTSIDE_PERIOD:${source.versionId}`);
        }
        const circular = employerCirculars.find((item) => item.year === year);
        if (!circular) fail(`EMPLOYER_CIRCULAR_MISSING:${year}`);
        const profile: WageAssessmentAnnualProfile = {
          employmentPeriodId: employment.id,
          jalaliYear: year,
          sourceVersionId: timelineProfile.sourceVersionId,
          recordedGroup: timelineProfile.recordedGroup,
          expertAssessedGroup: timelineProfile.expertAssessedGroup,
          circular,
          wageTable: source.wageTable,
        };
        profileSets[track].push(profile);
        annualHistorySnapshot[track].push({
          jalaliYear: year,
          activeStart,
          activeEnd,
          timelineRowIds: timelineProfile.rowIds,
          recordedGroup: profile.recordedGroup,
          expertAssessedGroup: profile.expertAssessedGroup,
          sourceVersionId: profile.sourceVersionId,
          source: source,
          circular,
        });
      } else {
        let source = nationalSourceCache.get(timelineProfile.sourceVersionId);
        if (!source) {
          source = await loadNationalSource(
            db, timelineProfile.sourceVersionId, activeStart, activeEnd,
          );
          nationalSourceCache.set(timelineProfile.sourceVersionId, source);
        } else if (!intervalContains(source.effectiveFrom, source.effectiveTo, activeStart, activeEnd)) {
          fail(`NATIONAL_SOURCE_OUTSIDE_PERIOD:${source.versionId}`);
        }
        const profile = resolveTrackAnnualProfile(
          track,
          timelineProfile.sourceVersionId,
          employment.id,
          year,
          timelineProfile.recordedGroup,
          timelineProfile.expertAssessedGroup,
          null,
          source,
          employerCirculars,
        );
        profileSets[track].push(profile);
        annualHistorySnapshot[track].push({
          jalaliYear: year,
          activeStart,
          activeEnd,
          timelineRowIds: timelineProfile.rowIds,
          recordedGroup: profile.recordedGroup,
          expertAssessedGroup: profile.expertAssessedGroup,
          sourceVersionId: profile.sourceVersionId,
          source: {
            versionId: source.versionId,
            sourceId: source.sourceId,
            versionLabel: source.versionLabel,
            effectiveFrom: source.effectiveFrom,
            effectiveTo: source.effectiveTo,
            sourceDocumentId: source.sourceDocumentId,
            annualRule: source.source.annualRules.find((rule) => rule.jalaliYear === year),
          },
          circular: profile.circular,
        });
      }
    }
  }

  const employerServicePeriods: WageAssessmentExecutionServicePeriod[] = verifiedServiceRows.map((row) => ({
    id: row.id,
    employmentPeriodId: employment.id,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    insuredDays: row.insured_days,
    actualPaidDailyBaseWageRialHundredths: actualPaidByServiceId.get(row.id) ?? null,
    hireYear,
    jalaliYear: serviceYearById.get(row.id)!,
  }));
  const nationalServicePeriods: WageAssessmentExecutionServicePeriod[] = employerServicePeriods.map((row) => ({
    ...row,
    firstQuarter1399: row.jalaliYear === 1399 &&
      verifiedServiceRows.some((serviceRow) =>
        serviceRow.id === row.id && serviceIsFirstQuarter1399(serviceRow),
      ),
  }));

  const employerCalculation = calculateWageAssessmentTrackFromSources({
    calculationTrack: "EMPLOYER_HANDBOOK",
    servicePeriods: employerServicePeriods,
    annualProfiles: profileSets.EMPLOYER_HANDBOOK,
    roundEachYear: true,
  });
  const nationalCalculation = calculateWageAssessmentTrackFromSources({
    calculationTrack: "NATIONAL_SCHEME",
    servicePeriods: nationalServicePeriods,
    annualProfiles: profileSets.NATIONAL_SCHEME,
    roundEachYear: true,
  });
  if (employerCalculation.eligibleInsuredDays !== nationalCalculation.eligibleInsuredDays) {
    fail("TRACK_INSURED_DAYS_MISMATCH");
  }

  const algorithmVersion =
    `source-backed-${WAGE_ASSESSMENT_EXECUTION_VERSION}+aggregation-${WAGE_ASSESSMENT_AGGREGATION_VERSION}`;
  const runIds: Record<Track, string> = {
    EMPLOYER_HANDBOOK: crypto.randomUUID(),
    NATIONAL_SCHEME: crypto.randomUUID(),
  };
  const now = new Date().toISOString();
  const assessmentInputSnapshot = {
    assessment: {
      id: assessment.id,
      caseId: assessment.case_id,
      workerId: assessment.worker_id,
      employerId: assessment.employer_id,
      assessmentDate: assessment.assessment_date,
      currentWageAmountRialHundredths: assessment.current_wage_amount_rial_hundredths,
      currentWageUnit: assessment.current_wage_unit,
      currentWagePeriodStart: assessment.current_wage_period_start,
      currentWagePeriodEnd: assessment.current_wage_period_end,
      currentWageComponents: (() => {
        try { return JSON.parse(assessment.current_wage_components_json); } catch { return {}; }
      })(),
    },
    employmentPeriod: employment,
    servicePeriods: verifiedServiceRows,
    payrollEvidence: payrollEvidence.filter((row) =>
      row.reviewStatus === "VERIFIED" && row.evidenceReviewStatus === "VERIFIED",
    ),
    actualPaidBaseline: actualPaid,
    groupTimeline: timelineRows,
  };
  const rulesSnapshot = {
    algorithmVersion,
    monetaryUnit: "IRR",
    amountScale: 100,
    rounding: "ROUND_EACH_YEAR_TO_WHOLE_RIAL",
    seniorityProgression: "JALALI_YEAR_BASED_FROM_EMPLOYMENT_START_YEAR",
    annualProfiles: annualHistorySnapshot,
    limitations: [
      "یک دوره اشتغال پیوسته برای هر ارزیابی پشتیبانی می‌شود.",
      "تغییر گروه یا منبع در میانه سال شمسی پشتیبانی نمی‌شود.",
      "ردیف سابقه بیمه باید در مرز سال شمسی شکسته شده باشد.",
      "استخدام‌های پیش از ۱۳۸۶ نیازمند بررسی جداگانه کف مزد هستند.",
      "مابه‌التفاوت مزد مبنا است؛ سایر مزایا در این اجرای نسخه محاسبه نمی‌شوند.",
    ],
  };
  const resultByTrack: Record<Track, WageAssessmentTrackResult> = {
    EMPLOYER_HANDBOOK: employerCalculation,
    NATIONAL_SCHEME: nationalCalculation,
  };

  const employerVersions = sourceVersionsForProfiles(profileSets.EMPLOYER_HANDBOOK);
  const nationalVersions = sourceVersionsForProfiles(profileSets.NATIONAL_SCHEME);
  const latestEmployerSource = profileSets.EMPLOYER_HANDBOOK
    .slice().sort((a, b) => b.jalaliYear - a.jalaliYear)[0]?.sourceVersionId;
  const latestNationalSource = profileSets.NATIONAL_SCHEME
    .slice().sort((a, b) => b.jalaliYear - a.jalaliYear)[0]?.sourceVersionId;
  if (!latestEmployerSource || !latestNationalSource) fail("CALCULATION_SOURCE_ANCHOR_MISSING");

  const actualPaidStatus = actualPaidBaselineComplete ? "COMPLETED" : "NEEDS_REVIEW";
  const statements = [
    db.prepare(
      `INSERT INTO calculation_runs
       (id, case_id, worker_id, calculation_track, handbook_version_id,
        national_scheme_version_id, algorithm_version, input_snapshot_json, rules_snapshot_json,
        result_snapshot_json, currency_code, amount_unit, status, created_by, created_at, assessment_id)
       VALUES (?, ?, ?, 'EMPLOYER_HANDBOOK', ?, NULL, ?, ?, ?, ?, 'IRR', 'RIAL', ?, ?, ?, ?)`,
    ).bind(
      runIds.EMPLOYER_HANDBOOK,
      assessment.case_id,
      assessment.worker_id,
      latestEmployerSource,
      algorithmVersion,
      JSON.stringify({ ...assessmentInputSnapshot, calculationTrack: "EMPLOYER_HANDBOOK" }),
      JSON.stringify({ ...rulesSnapshot, calculationTrack: "EMPLOYER_HANDBOOK" }),
      JSON.stringify({
        calculation: employerCalculation,
        actualPaidBaselineComplete,
        actualPaidBaselineMissingDays: employerCalculation.actualPaidMissingDays,
      }),
      actualPaidStatus,
      actorUserId,
      now,
      assessmentId,
    ),
    db.prepare(
      `INSERT INTO calculation_runs
       (id, case_id, worker_id, calculation_track, handbook_version_id,
        national_scheme_version_id, algorithm_version, input_snapshot_json, rules_snapshot_json,
        result_snapshot_json, currency_code, amount_unit, status, created_by, created_at, assessment_id)
       VALUES (?, ?, ?, 'NATIONAL_SCHEME', NULL, ?, ?, ?, ?, ?, 'IRR', 'RIAL', ?, ?, ?, ?)`,
    ).bind(
      runIds.NATIONAL_SCHEME,
      assessment.case_id,
      assessment.worker_id,
      latestNationalSource,
      algorithmVersion,
      JSON.stringify({ ...assessmentInputSnapshot, calculationTrack: "NATIONAL_SCHEME" }),
      JSON.stringify({ ...rulesSnapshot, calculationTrack: "NATIONAL_SCHEME" }),
      JSON.stringify({
        calculation: nationalCalculation,
        actualPaidBaselineComplete,
        actualPaidBaselineMissingDays: nationalCalculation.actualPaidMissingDays,
      }),
      actualPaidStatus,
      actorUserId,
      now,
      assessmentId,
    ),
    ...employerVersions.map((versionId) => db.prepare(
      `INSERT INTO calculation_run_handbook_sources
       (calculation_run_id, handbook_version_id, source_role, created_at)
       VALUES (?, ?, 'WAGE_TABLE', ?)`,
    ).bind(runIds.EMPLOYER_HANDBOOK, versionId, now)),
    ...nationalVersions.map((versionId) => db.prepare(
      `INSERT INTO calculation_run_national_sources
       (calculation_run_id, wage_source_version_id, source_role, created_at)
       VALUES (?, ?, 'NATIONAL_SCHEME', ?)`,
    ).bind(runIds.NATIONAL_SCHEME, versionId, now)),
    db.prepare(
      `UPDATE case_wage_assessments
       SET status = ?, updated_at = ?
       WHERE id = ? AND status NOT IN ('FINALIZED','CANCELLED')`,
    ).bind(actualPaidBaselineComplete ? "COMPLETED" : "PARTIALLY_CALCULATED", now, assessmentId),
    db.prepare(
      `INSERT INTO audit_events
       (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at)
       VALUES (?, ?, 'CASE_WAGE_ASSESSMENT_CALCULATED', 'CASE_WAGE_ASSESSMENT', ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      actorUserId,
      assessmentId,
      JSON.stringify({
        runIds,
        algorithmVersion,
        actualPaidBaselineComplete,
        eligibleInsuredDays: employerCalculation.eligibleInsuredDays,
        sourceVersionIds: {
          EMPLOYER_HANDBOOK: employerVersions,
          NATIONAL_SCHEME: nationalVersions,
        },
      }),
      requestId,
      now,
    ),
  ];

  try {
    await db.batch(statements);
  } catch {
    fail("WAGE_ASSESSMENT_RUN_PERSIST_FAILED", [
      "ثبت دو اجرای مستقل یا پیوند نسخه‌های منبع انجام نشد؛ پرونده تغییر داده نشده است.",
    ], 409);
  }

  return {
    assessmentId,
    algorithmVersion,
    actualPaidBaselineComplete,
    eligibleInsuredDays: employerCalculation.eligibleInsuredDays,
    runIds,
    results: resultByTrack,
  };
}
