import { Hono } from "hono";
import { z } from "zod";
import { getSessionUser, type AuthBindings } from "./auth";
import { resolveActualPaidDailyBaseWage } from "./data/wage-assessment-payroll";
import { executeWageAssessment, WageAssessmentExecutionError } from "./data/wage-assessment-runner";
import {
  getNationalDailyJobWageRialHundredths,
  getNationalBaseSeniorityRialHundredths,
  parseNationalWageSource,
  type NationalWageSourceV1,
} from "./data/national-wage-source";

type RouteVariables = { requestId: string };
type RouteApp = Hono<{ Bindings: AuthBindings; Variables: RouteVariables }>;

const dateSchema = z.iso.date();
const rialHundredthsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const createWageAssessmentSchema = z.object({
  workerId: z.string().uuid(),
  employerId: z.string().uuid(),
  assessmentDate: dateSchema,
  supersedesAssessmentId: z.string().uuid().optional(),
  currentWageAmountRialHundredths: rialHundredthsSchema.nullable().optional(),
  currentWageUnit: z.enum(["RIAL_PER_DAY", "RIAL_PER_MONTH"]).optional(),
  currentWagePeriodStart: dateSchema.optional(),
  currentWagePeriodEnd: dateSchema.optional(),
  currentWageComponents: z.record(z.string(), z.unknown()).optional(),
  notes: z.string().trim().max(5000).optional(),
}).strict().superRefine((input, ctx) => {
  if (input.currentWagePeriodStart && input.currentWagePeriodEnd &&
      input.currentWagePeriodEnd < input.currentWagePeriodStart) {
    ctx.addIssue({
      code: "custom",
      message: "Current wage period end must not precede its start.",
      path: ["currentWagePeriodEnd"],
    });
  }
});

export const createWageAssessmentPeriodSchema = z.object({
  employmentPeriodId: z.string().uuid(),
  calculationTrack: z.enum(["EMPLOYER_HANDBOOK", "NATIONAL_SCHEME"]),
  periodStart: dateSchema,
  periodEnd: dateSchema.nullable().optional(),
  employerJobTitle: z.string().trim().max(300).nullable().optional(),
  expertJobTitle: z.string().trim().max(300).nullable().optional(),
  recordedGroup: z.number().int().min(1).max(20).nullable().optional(),
  expertAssessedGroup: z.number().int().min(1).max(20).nullable().optional(),
  sourceVersionId: z.string().uuid(),
  rationale: z.string().trim().max(5000).optional(),
}).strict().superRefine((input, ctx) => {
  if (input.periodEnd && input.periodEnd < input.periodStart) {
    ctx.addIssue({ code: "custom", message: "Period end must not precede period start.", path: ["periodEnd"] });
  }
});

export const updateWageAssessmentPeriodSchema = z.object({
  employmentPeriodId: z.string().uuid().optional(),
  calculationTrack: z.enum(["EMPLOYER_HANDBOOK", "NATIONAL_SCHEME"]).optional(),
  periodStart: dateSchema.optional(),
  periodEnd: dateSchema.nullable().optional(),
  employerJobTitle: z.string().trim().max(300).nullable().optional(),
  expertJobTitle: z.string().trim().max(300).nullable().optional(),
  recordedGroup: z.number().int().min(1).max(20).nullable().optional(),
  expertAssessedGroup: z.number().int().min(1).max(20).nullable().optional(),
  sourceVersionId: z.string().uuid().optional(),
  rationale: z.string().trim().max(5000).nullable().optional(),
}).strict().superRefine((input, ctx) => {
  if (Object.keys(input).length === 0) {
    ctx.addIssue({ code: "custom", message: "At least one field must be provided." });
  }
  if (input.periodStart && input.periodEnd && input.periodEnd !== null &&
      input.periodEnd < input.periodStart) {
    ctx.addIssue({ code: "custom", message: "Period end must not precede start.", path: ["periodEnd"] });
  }
});

export const createWageAssessmentEvidenceSchema = z.object({
  documentId: z.string().uuid(),
  evidenceRole: z.enum([
    "PAYSLIP",
    "EMPLOYMENT_ORDER",
    "SOCIAL_SECURITY_HISTORY",
    "EMPLOYER_HANDBOOK",
    "NATIONAL_SCHEME_SOURCE",
    "CONTRACT",
    "OTHER",
  ]),
  periodStart: dateSchema.optional(),
  periodEnd: dateSchema.optional(),
}).strict().superRefine((input, ctx) => {
  if (input.periodStart && input.periodEnd && input.periodEnd < input.periodStart) {
    ctx.addIssue({ code: "custom", message: "Evidence end must not precede start.", path: ["periodEnd"] });
  }
});

const wageAmountBasisSchema = z.enum(["DAILY_RATE", "PERIOD_TOTAL"]).nullable().optional();

export const createWagePayPeriodSchema = z.object({
  evidenceId: z.string().uuid(),
  periodStart: dateSchema,
  periodEnd: dateSchema,
  paidDays: z.number().int().min(0).max(366).nullable().optional(),
  jobWageRialHundredths: rialHundredthsSchema.nullable().optional(),
  jobWageBasis: wageAmountBasisSchema,
  seniorityWageRialHundredths: rialHundredthsSchema.nullable().optional(),
  seniorityWageBasis: wageAmountBasisSchema,
  baseWageRialHundredths: rialHundredthsSchema.nullable().optional(),
  baseWageBasis: wageAmountBasisSchema,
  grossPayRialHundredths: rialHundredthsSchema.nullable().optional(),
  netPayRialHundredths: rialHundredthsSchema.nullable().optional(),
  otherComponents: z.record(z.string(), z.unknown()).optional(),
  deductions: z.record(z.string(), z.unknown()).optional(),
}).strict().superRefine((input, ctx) => {
  if (input.periodEnd < input.periodStart) {
    ctx.addIssue({ code: "custom", message: "Pay period end must not precede start.", path: ["periodEnd"] });
  }
  if (input.paidDays !== null && input.paidDays !== undefined &&
      input.paidDays > inclusiveDayCount(input.periodStart, input.periodEnd)) {
    ctx.addIssue({ code: "custom", message: "Paid days cannot exceed the calendar days in the period.", path: ["paidDays"] });
  }

  const components = [
    ["jobWageRialHundredths", "jobWageBasis"],
    ["seniorityWageRialHundredths", "seniorityWageBasis"],
    ["baseWageRialHundredths", "baseWageBasis"],
  ] as const;
  for (const [amountField, basisField] of components) {
    const amount = input[amountField];
    const basis = input[basisField];
    if (amount !== null && amount !== undefined && !basis) {
      ctx.addIssue({
        code: "custom",
        message: "Every wage amount must explicitly state whether it is a daily rate or a period total.",
        path: [basisField],
      });
    }
    if ((amount === null || amount === undefined) && basis) {
      ctx.addIssue({
        code: "custom",
        message: "A wage amount basis cannot be set without its amount.",
        path: [basisField],
      });
    }
  }
  if (input.baseWageBasis === "PERIOD_TOTAL" && (!input.paidDays || input.paidDays <= 0)) {
    ctx.addIssue({
      code: "custom",
      message: "A period-total base wage requires a positive paid-days value.",
      path: ["paidDays"],
    });
  }
});

export const createAssessmentEmploymentPeriodSchema = z.object({
  startDate: dateSchema,
  endDate: dateSchema.nullable().optional(),
  positionTitle: z.string().trim().max(300).nullable().optional(),
  recordedJobGroup: z.number().int().min(1).max(20).nullable().optional(),
  contractReference: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
}).strict().superRefine((input, ctx) => {
  if (input.endDate && input.endDate < input.startDate) {
    ctx.addIssue({ code: "custom", message: "Employment end date must not precede its start.", path: ["endDate"] });
  }
});

export const updateAssessmentEmploymentPeriodSchema = z.object({
  startDate: dateSchema.optional(),
  endDate: dateSchema.nullable().optional(),
  positionTitle: z.string().trim().max(300).nullable().optional(),
  recordedJobGroup: z.number().int().min(1).max(20).nullable().optional(),
  contractReference: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
}).strict().superRefine((input, ctx) => {
  if (Object.keys(input).length === 0) {
    ctx.addIssue({ code: "custom", message: "At least one employment field must be provided." });
  }
  if (input.startDate && input.endDate && input.endDate !== null && input.endDate < input.startDate) {
    ctx.addIssue({ code: "custom", message: "Employment end date must not precede its start.", path: ["endDate"] });
  }
});

export const reviewAssessmentEmploymentPeriodSchema = z.object({
  evidenceStatus: z.enum(["NEEDS_REVIEW", "VERIFIED", "REJECTED"]),
  reviewNote: z.string().trim().max(3000).optional(),
}).strict();

export const createWageServicePeriodSchema = z.object({
  evidenceId: z.string().uuid(),
  employmentPeriodId: z.string().uuid(),
  sourceRowNumber: z.number().int().positive().max(100000).optional(),
  periodStart: dateSchema,
  periodEnd: dateSchema,
  insuredDays: z.number().int().min(0).max(366),
  reportedWageRialHundredths: rialHundredthsSchema.nullable().optional(),
  employerNameSnapshot: z.string().trim().max(300).optional(),
  employerCodeSnapshot: z.string().trim().max(100).optional(),
  workplaceSnapshot: z.string().trim().max(500).optional(),
  jobTitleSnapshot: z.string().trim().max(300).optional(),
  jobGroupSnapshot: z.number().int().min(1).max(20).nullable().optional(),
  sourcePage: z.string().trim().max(100).optional(),
}).strict().superRefine((input, ctx) => {
  if (input.periodEnd < input.periodStart) {
    ctx.addIssue({ code: "custom", message: "Service period end must not precede start.", path: ["periodEnd"] });
  }
  if (input.insuredDays > inclusiveDayCount(input.periodStart, input.periodEnd)) {
    ctx.addIssue({ code: "custom", message: "Insured days cannot exceed the number of calendar days in the period.", path: ["insuredDays"] });
  }
});

function inclusiveDayCount(start: string, end: string): number {
  const from = Date.parse(`${start}T00:00:00.000Z`);
  const to = Date.parse(`${end}T00:00:00.000Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.floor((to - from) / 86400000) + 1;
}

export function wagePeriodsOverlap(
  left: { period_start: string; period_end: string | null },
  right: { period_start: string; period_end: string | null },
): boolean {
  return (left.period_end === null || left.period_end >= right.period_start) &&
    (right.period_end === null || right.period_end >= left.period_start);
}

export function wagePeriodContainsInterval(
  period: { period_start: string; period_end: string | null },
  interval: { period_start: string; period_end: string },
): boolean {
  return period.period_start <= interval.period_start &&
    (period.period_end === null || period.period_end >= interval.period_end);
}

/** Return the Jalali year of an ISO Gregorian date using the Persian calendar. */
export function getJalaliYearFromIsoDate(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return null;

  const gregorianYear = Number(match[1]);
  const gregorianMonth = Number(match[2]);
  const gregorianDay = Number(match[3]);
  const date = new Date(Date.UTC(gregorianYear, gregorianMonth - 1, gregorianDay));
  if (
    date.getUTCFullYear() !== gregorianYear ||
    date.getUTCMonth() !== gregorianMonth - 1 ||
    date.getUTCDate() !== gregorianDay
  ) return null;

  // Arithmetic Gregorian-to-Jalali conversion; independent of ICU locale data,
  // host language, default timezone, and digit shaping.
  const gregorianMonthDays = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jalaliYear = 0;
  let adjustedGregorianYear = gregorianYear;

  if (gregorianYear > 1600) {
    jalaliYear = 979;
    adjustedGregorianYear -= 1600;
  } else {
    adjustedGregorianYear -= 621;
  }

  const adjustedYearForLeap = gregorianMonth > 2
    ? adjustedGregorianYear + 1
    : adjustedGregorianYear;
  let days = 365 * adjustedGregorianYear +
    Math.floor((adjustedYearForLeap + 3) / 4) -
    Math.floor((adjustedYearForLeap + 99) / 100) +
    Math.floor((adjustedYearForLeap + 399) / 400) -
    80 + gregorianDay + gregorianMonthDays[gregorianMonth - 1];

  jalaliYear += 33 * Math.floor(days / 12053);
  days %= 12053;
  jalaliYear += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jalaliYear += Math.floor((days - 1) / 365);
  }

  return jalaliYear >= 1200 && jalaliYear <= 1600 ? jalaliYear : null;
}

async function readJsonBody(request: Request, maxBytes = 128 * 1024): Promise<
  { ok: true; body: unknown } | { ok: false; status: 400 | 413; error: string }
> {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(length) && length > maxBytes) {
    return { ok: false, status: 413, error: "REQUEST_TOO_LARGE" };
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, status: 400, error: "INVALID_REQUEST" };
  }
  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
    return { ok: false, status: 413, error: "REQUEST_TOO_LARGE" };
  }
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, error: "INVALID_REQUEST" };
  }
}

async function getRoles(db: D1Database, userId: string): Promise<Set<string>> {
  const result = await db.prepare(
    "SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?",
  ).bind(userId).all<{ code: string }>();
  return new Set((result.results ?? []).map((row) => row.code));
}

async function getCaseAccess(db: D1Database, userId: string, isAdmin: boolean, caseId: string) {
  const row = await db.prepare(
    `SELECT ec.status,
            EXISTS (
              SELECT 1 FROM case_assignments ca
              WHERE ca.case_id = ec.id AND ca.user_id = ? AND ca.revoked_at IS NULL
            ) AS has_assignment,
            EXISTS (
              SELECT 1 FROM case_assignments ca
              WHERE ca.case_id = ec.id AND ca.user_id = ? AND ca.revoked_at IS NULL
                AND ca.assignment_role IN ('LEAD_EXPERT', 'CONTRIBUTOR')
            ) AS can_write
     FROM expert_cases ec WHERE ec.id = ? LIMIT 1`,
  ).bind(userId, userId, caseId).first<{
    status: string;
    has_assignment: number;
    can_write: number;
  }>();
  if (!row) return null;
  return {
    status: row.status,
    canRead: isAdmin || Boolean(row.has_assignment),
    canWrite: isAdmin || Boolean(row.can_write),
  };
}

type AssessmentRow = {
  id: string;
  case_id: string;
  worker_id: string;
  employer_id: string;
  status: string;
  assessment_date: string;
};

async function getAssessment(
  db: D1Database,
  assessmentId: string,
): Promise<AssessmentRow | null> {
  return db.prepare(
    "SELECT id, case_id, worker_id, employer_id, status, assessment_date FROM case_wage_assessments WHERE id = ? LIMIT 1",
  ).bind(assessmentId).first<AssessmentRow>();
}

async function canAccessAssessment(
  db: D1Database,
  userId: string,
  isAdmin: boolean,
  assessmentId: string,
  write: boolean,
) {
  const assessment = await getAssessment(db, assessmentId);
  if (!assessment) return { error: "ASSESSMENT_NOT_FOUND" as const, status: 404 as const };
  const access = await getCaseAccess(db, userId, isAdmin, assessment.case_id);
  if (!access || !access.canRead) return { error: "ASSESSMENT_NOT_FOUND" as const, status: 404 as const };
  if (write && !access.canWrite) return { error: "FORBIDDEN" as const, status: 403 as const };
  if (write && (access.status === "FINALIZED" || access.status === "CLOSED")) {
    return { error: "CASE_READ_ONLY" as const, status: 409 as const };
  }
  if (write && (assessment.status === "FINALIZED" || assessment.status === "CANCELLED")) {
    return { error: "ASSESSMENT_READ_ONLY" as const, status: 409 as const };
  }
  return { assessment, access };
}

function auditStatement(
  db: D1Database,
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: Record<string, unknown>,
  requestId: string,
  now: string,
) {
  return db.prepare(
    "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(), userId, action, entityType, entityId,
    JSON.stringify(summary), requestId, now,
  );
}

export function registerCaseWageAssessmentRoutes(app: RouteApp): void {
  app.get("/api/cases/:caseId/wage-assessments", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const caseId = c.req.param("caseId");
    const access = await getCaseAccess(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), caseId);
    if (!access?.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);

    const result = await c.env.DB.prepare(
      `SELECT a.id, a.case_id, a.worker_id, w.full_name AS worker_name,
              a.employer_id, e.legal_name AS employer_name, a.revision_number,
              a.supersedes_assessment_id, a.assessment_date,
              a.current_wage_amount_rial_hundredths, a.current_wage_unit,
              a.current_wage_period_start, a.current_wage_period_end,
              a.status, a.notes, a.created_at, a.updated_at, a.finalized_at
       FROM case_wage_assessments a
       JOIN workers w ON w.id = a.worker_id
       JOIN employers e ON e.id = a.employer_id
       WHERE a.case_id = ?
       ORDER BY a.created_at DESC, a.revision_number DESC
       LIMIT 200`,
    ).bind(caseId).all();
    return c.json({ assessments: result.results ?? [], canWrite: access.canWrite });
  });

  app.post("/api/cases/:caseId/wage-assessments", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const caseId = c.req.param("caseId");
    const isAdmin = roles.has("SYSTEM_ADMIN");
    const access = await getCaseAccess(c.env.DB, user.id, isAdmin, caseId);
    if (!access) return c.json({ error: "CASE_NOT_FOUND" }, 404);
    if (!access.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);
    if (!access.canWrite) return c.json({ error: "FORBIDDEN" }, 403);
    if (access.status === "FINALIZED" || access.status === "CLOSED") {
      return c.json({ error: "CASE_READ_ONLY" }, 409);
    }

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = createWageAssessmentSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const input = parsed.data;

    const [caseWorker, employerLink] = await Promise.all([
      c.env.DB.prepare(
        "SELECT 1 AS ok FROM case_workers WHERE case_id = ? AND worker_id = ? LIMIT 1",
      ).bind(caseId, input.workerId).first<{ ok: number }>(),
      c.env.DB.prepare(
        `SELECT
           (ec.employer_id = ?) AS direct_match,
           EXISTS (
             SELECT 1 FROM case_parties cp
             WHERE cp.case_id = ec.id AND cp.employer_id = ?
               AND cp.party_role IN ('RESPONDENT','THIRD_PARTY')
           ) AS party_match,
           EXISTS (
             SELECT 1 FROM employment_periods ep
             WHERE ep.worker_id = ? AND ep.employer_id = ?
           ) AS history_match
         FROM expert_cases ec WHERE ec.id = ? LIMIT 1`,
      ).bind(input.employerId, input.employerId, input.workerId, input.employerId, caseId)
        .first<{ direct_match: number; party_match: number; history_match: number }>(),
    ]);
    if (!caseWorker) return c.json({ error: "WORKER_NOT_IN_CASE" }, 422);
    if (!employerLink || !(
      employerLink.direct_match || employerLink.party_match || employerLink.history_match
    )) return c.json({ error: "EMPLOYER_NOT_LINKED_TO_CASE_OR_WORKER" }, 422);

    if (input.supersedesAssessmentId) {
      const previous = await c.env.DB.prepare(
        "SELECT id FROM case_wage_assessments WHERE id = ? AND case_id = ? AND worker_id = ? AND employer_id = ? LIMIT 1",
      ).bind(input.supersedesAssessmentId, caseId, input.workerId, input.employerId)
        .first<{ id: string }>();
      if (!previous) return c.json({ error: "INVALID_SUPERSEDED_ASSESSMENT" }, 422);
    }

    const revision = await c.env.DB.prepare(
      "SELECT COALESCE(MAX(revision_number), 0) + 1 AS next_revision FROM case_wage_assessments WHERE case_id = ? AND worker_id = ? AND employer_id = ?",
    ).bind(caseId, input.workerId, input.employerId).first<{ next_revision: number }>();
    const assessmentId = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO case_wage_assessments
           (id, case_id, worker_id, employer_id, revision_number, supersedes_assessment_id,
            assessment_date, current_wage_amount_rial_hundredths, current_wage_unit,
            current_wage_period_start, current_wage_period_end, current_wage_components_json,
            status, notes, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?)`,
        ).bind(
          assessmentId, caseId, input.workerId, input.employerId,
          revision?.next_revision ?? 1, input.supersedesAssessmentId ?? null,
          input.assessmentDate, input.currentWageAmountRialHundredths ?? null,
          input.currentWageUnit ?? "RIAL_PER_MONTH",
          input.currentWagePeriodStart ?? null, input.currentWagePeriodEnd ?? null,
          JSON.stringify(input.currentWageComponents ?? {}), input.notes ?? null,
          user.id, now, now,
        ),
        auditStatement(c.env.DB, user.id, "CASE_WAGE_ASSESSMENT_CREATED",
          "CASE_WAGE_ASSESSMENT", assessmentId,
          { caseId, workerId: input.workerId, employerId: input.employerId, revision: revision?.next_revision ?? 1 },
          c.get("requestId"), now),
      ]);
    } catch {
      return c.json({ error: "ASSESSMENT_CREATION_FAILED" }, 409);
    }
    return c.json({ assessmentId, revisionNumber: revision?.next_revision ?? 1, status: "DRAFT" }, 201);
  });

  app.post("/api/wage-assessments/:assessmentId/employment-periods", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = createAssessmentEmploymentPeriodSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const input = parsed.data;
    const overlaps = await c.env.DB.prepare(
      "SELECT start_date, end_date FROM employment_periods WHERE worker_id = ? AND employer_id = ?",
    ).bind(access.assessment.worker_id, access.assessment.employer_id)
      .all<{ start_date: string; end_date: string | null }>();
    if ((overlaps.results ?? []).some((row) => wagePeriodsOverlap(
      { period_start: row.start_date, period_end: row.end_date },
      { period_start: input.startDate, period_end: input.endDate ?? null },
    ))) return c.json({ error: "EMPLOYMENT_PERIOD_OVERLAP" }, 409);

    const employmentPeriodId = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO employment_periods
           (id, worker_id, employer_id, start_date, end_date, position_title,
            recorded_job_group, contract_reference, evidence_status, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NEEDS_REVIEW', ?, ?, ?)`,
        ).bind(
          employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id,
          input.startDate, input.endDate ?? null, input.positionTitle ?? null,
          input.recordedJobGroup ?? null, input.contractReference ?? null,
          input.notes ?? null, now, now,
        ),
        c.env.DB.prepare(
          `INSERT INTO case_assessment_employment_periods
           (assessment_id, employment_period_id, linked_by, linked_at)
           VALUES (?, ?, ?, ?)`,
        ).bind(assessmentId, employmentPeriodId, user.id, now),
        auditStatement(c.env.DB, user.id, "ASSESSMENT_EMPLOYMENT_PERIOD_CREATED",
          "EMPLOYMENT_PERIOD", employmentPeriodId,
          { assessmentId, workerId: access.assessment.worker_id, employerId: access.assessment.employer_id, startDate: input.startDate, endDate: input.endDate ?? null },
          c.get("requestId"), now),
      ]);
    } catch {
      return c.json({ error: "EMPLOYMENT_PERIOD_CREATION_FAILED" }, 409);
    }
    return c.json({ employmentPeriodId, evidenceStatus: "NEEDS_REVIEW" }, 201);
  });

  app.patch("/api/wage-assessments/:assessmentId/employment-periods/:employmentPeriodId", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const employmentPeriodId = c.req.param("employmentPeriodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = updateAssessmentEmploymentPeriodSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const current = await c.env.DB.prepare(
      `SELECT id, start_date, end_date, position_title, recorded_job_group,
              contract_reference, notes, evidence_status
       FROM employment_periods
       WHERE id = ? AND worker_id = ? AND employer_id = ?
         AND EXISTS (
           SELECT 1 FROM case_assessment_employment_periods cap
           WHERE cap.assessment_id = ? AND cap.employment_period_id = employment_periods.id
         )
       LIMIT 1`,
    ).bind(employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id, assessmentId)
      .first<{
        id: string; start_date: string; end_date: string | null; position_title: string | null;
        recorded_job_group: number | null; contract_reference: string | null;
        notes: string | null; evidence_status: string;
      }>();
    if (!current) return c.json({ error: "EMPLOYMENT_PERIOD_NOT_FOUND" }, 404);

    const has = (key: string) => Object.prototype.hasOwnProperty.call(parsed.data, key);
    const startDate = has("startDate") ? parsed.data.startDate! : current.start_date;
    const endDate = has("endDate") ? parsed.data.endDate ?? null : current.end_date;
    const positionTitle = has("positionTitle") ? parsed.data.positionTitle ?? null : current.position_title;
    const recordedJobGroup = has("recordedJobGroup") ? parsed.data.recordedJobGroup ?? null : current.recorded_job_group;
    const contractReference = has("contractReference") ? parsed.data.contractReference ?? null : current.contract_reference;
    const notes = has("notes") ? parsed.data.notes ?? null : current.notes;
    if (endDate !== null && endDate < startDate) {
      return c.json({ error: "EMPLOYMENT_END_BEFORE_START" }, 422);
    }

    const overlaps = await c.env.DB.prepare(
      `SELECT id, start_date, end_date FROM employment_periods
       WHERE worker_id = ? AND employer_id = ? AND id <> ?`,
    ).bind(access.assessment.worker_id, access.assessment.employer_id, employmentPeriodId)
      .all<{ id: string; start_date: string; end_date: string | null }>();
    if ((overlaps.results ?? []).some((row) => wagePeriodsOverlap(
      { period_start: row.start_date, period_end: row.end_date },
      { period_start: startDate, period_end: endDate },
    ))) return c.json({ error: "EMPLOYMENT_PERIOD_OVERLAP" }, 409);

    const changed = startDate !== current.start_date || endDate !== current.end_date ||
      positionTitle !== current.position_title || recordedJobGroup !== current.recorded_job_group ||
      contractReference !== current.contract_reference || notes !== current.notes;
    const now = new Date().toISOString();
    const statements = [];
    if (changed) {
      statements.push(c.env.DB.prepare(
        `UPDATE employment_period_evidence
         SET invalidated_at = ?
         WHERE employment_period_id = ? AND invalidated_at IS NULL`,
      ).bind(now, employmentPeriodId));
    }
    statements.push(c.env.DB.prepare(
      `UPDATE employment_periods
       SET start_date = ?, end_date = ?, position_title = ?, recorded_job_group = ?,
           contract_reference = ?, notes = ?,
           evidence_status = CASE WHEN ? = 1 THEN 'NEEDS_REVIEW' ELSE evidence_status END,
           evidence_reviewed_by = CASE WHEN ? = 1 THEN NULL ELSE evidence_reviewed_by END,
           evidence_reviewed_at = CASE WHEN ? = 1 THEN NULL ELSE evidence_reviewed_at END,
           updated_at = ?
       WHERE id = ? AND worker_id = ? AND employer_id = ?
         AND EXISTS (
           SELECT 1 FROM case_assessment_employment_periods cap
           WHERE cap.assessment_id = ? AND cap.employment_period_id = employment_periods.id
         )`,
    ).bind(
      startDate, endDate, positionTitle, recordedJobGroup, contractReference, notes,
      changed ? 1 : 0, changed ? 1 : 0, changed ? 1 : 0, now,
      employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id, assessmentId,
    ));
    statements.push(auditStatement(c.env.DB, user.id, "ASSESSMENT_EMPLOYMENT_PERIOD_UPDATED",
      "EMPLOYMENT_PERIOD", employmentPeriodId,
      { assessmentId, changedFields: Object.keys(parsed.data), reviewReset: changed },
      c.get("requestId"), now));
    await c.env.DB.batch(statements);
    return c.json({
      employmentPeriodId,
      evidenceStatus: changed ? "NEEDS_REVIEW" : current.evidence_status,
      reviewReset: changed,
      updatedAt: now,
    });
  });

  app.patch("/api/wage-assessments/:assessmentId/employment-periods/:employmentPeriodId/review", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const employmentPeriodId = c.req.param("employmentPeriodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = reviewAssessmentEmploymentPeriodSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);

    const period = await c.env.DB.prepare(
      `SELECT id, start_date, end_date, evidence_status
       FROM employment_periods
       WHERE id = ? AND worker_id = ? AND employer_id = ?
         AND EXISTS (
           SELECT 1 FROM case_assessment_employment_periods cap
           WHERE cap.assessment_id = ? AND cap.employment_period_id = employment_periods.id
         )
       LIMIT 1`,
    ).bind(employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id, assessmentId)
      .first<{ id: string; start_date: string; end_date: string | null; evidence_status: string }>();
    if (!period) return c.json({ error: "EMPLOYMENT_PERIOD_NOT_FOUND" }, 404);

    let orderEvidenceRows: Array<{ id: string }> = [];
    if (parsed.data.evidenceStatus === "VERIFIED") {
      const orderEvidence = await c.env.DB.prepare(
        `SELECT id FROM case_wage_assessment_evidence
         WHERE assessment_id = ? AND evidence_role IN ('EMPLOYMENT_ORDER', 'CONTRACT') AND review_status = 'VERIFIED'
           AND (period_start IS NULL OR period_start <= ?)
           AND (
             ( ? IS NULL AND period_end IS NULL )
             OR
             ( ? IS NOT NULL AND (period_end IS NULL OR period_end >= ?) )
           )
         ORDER BY created_at, id`,
      ).bind(
        assessmentId, period.start_date, period.end_date, period.end_date, period.end_date,
      ).all<{ id: string }>();
      orderEvidenceRows = orderEvidence.results ?? [];
      if (orderEvidenceRows.length === 0) {
        return c.json({ error: "VERIFIED_EMPLOYMENT_ORDER_REQUIRED" }, 409);
      }
    }

    const now = new Date().toISOString();
    const statements = [];
    if (parsed.data.evidenceStatus === "VERIFIED") {
      for (const evidence of orderEvidenceRows) {
        statements.push(c.env.DB.prepare(
          `INSERT INTO employment_period_evidence
           (employment_period_id, assessment_evidence_id, linked_by, linked_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(employment_period_id, assessment_evidence_id)
           DO UPDATE SET linked_by = excluded.linked_by,
                         linked_at = excluded.linked_at,
                         invalidated_at = NULL`,
        ).bind(employmentPeriodId, evidence.id, user.id, now));
      }
    }
    statements.push(c.env.DB.prepare(
      `UPDATE employment_periods
       SET evidence_status = ?, evidence_reviewed_by = ?, evidence_reviewed_at = ?, updated_at = ?
       WHERE id = ? AND worker_id = ? AND employer_id = ?
         AND EXISTS (
           SELECT 1 FROM case_assessment_employment_periods cap
           WHERE cap.assessment_id = ? AND cap.employment_period_id = employment_periods.id
         )`,
    ).bind(
      parsed.data.evidenceStatus,
      parsed.data.evidenceStatus === "NEEDS_REVIEW" ? null : user.id,
      parsed.data.evidenceStatus === "NEEDS_REVIEW" ? null : now,
      now, employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id, assessmentId,
    ));
    statements.push(auditStatement(c.env.DB, user.id, "ASSESSMENT_EMPLOYMENT_PERIOD_REVIEWED",
      "EMPLOYMENT_PERIOD", employmentPeriodId,
      { assessmentId, evidenceStatus: parsed.data.evidenceStatus, reviewNote: parsed.data.reviewNote ?? null },
      c.get("requestId"), now));
    await c.env.DB.batch(statements);
    return c.json({ employmentPeriodId, evidenceStatus: parsed.data.evidenceStatus });
  });

  app.get("/api/wage-assessments/:assessmentId", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, false);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const [assessment, periods, evidence, payPeriods, servicePeriods, runs, employmentPeriods] = await Promise.all([
      c.env.DB.prepare(
        `SELECT a.*, w.full_name AS worker_name, e.legal_name AS employer_name
         FROM case_wage_assessments a
         JOIN workers w ON w.id = a.worker_id
         JOIN employers e ON e.id = a.employer_id
         WHERE a.id = ? LIMIT 1`,
      ).bind(assessmentId).first(),
      c.env.DB.prepare(
        "SELECT * FROM case_wage_assessment_periods WHERE assessment_id = ? ORDER BY calculation_track, period_start",
      ).bind(assessmentId).all(),
      c.env.DB.prepare(
        `SELECT ae.*, d.original_filename, d.mime_type, d.size_bytes, d.uploaded_at
         FROM case_wage_assessment_evidence ae
         JOIN documents d ON d.id = ae.document_id
         WHERE ae.assessment_id = ? ORDER BY ae.created_at DESC`,
      ).bind(assessmentId).all(),
      c.env.DB.prepare(
        "SELECT * FROM case_wage_pay_periods WHERE assessment_id = ? ORDER BY period_start",
      ).bind(assessmentId).all(),
      c.env.DB.prepare(
        "SELECT * FROM case_wage_service_periods WHERE assessment_id = ? ORDER BY period_start",
      ).bind(assessmentId).all(),
      c.env.DB.prepare(
        "SELECT id, calculation_track, algorithm_version, status, result_snapshot_json, created_at, finalized_at FROM calculation_runs WHERE assessment_id = ? ORDER BY created_at DESC",
      ).bind(assessmentId).all(),
      c.env.DB.prepare(
        `SELECT ep.*
         FROM employment_periods ep
         JOIN case_assessment_employment_periods cap ON cap.employment_period_id = ep.id
         WHERE cap.assessment_id = ? AND ep.worker_id = ? AND ep.employer_id = ?
         ORDER BY ep.start_date, ep.created_at`,
      ).bind(assessmentId, access.assessment.worker_id, access.assessment.employer_id).all(),
    ]);
    return c.json({
      assessment,
      periods: periods.results ?? [],
      evidence: evidence.results ?? [],
      payPeriods: payPeriods.results ?? [],
      servicePeriods: servicePeriods.results ?? [],
      employmentPeriods: employmentPeriods.results ?? [],
      calculationRuns: runs.results ?? [],
      canWrite: access.access.canWrite,
    });
  });

  app.get("/api/wage-assessments/:assessmentId/source-options", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(
      c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, false,
    );
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const [employerVersions, nationalVersions] = await Promise.all([
      c.env.DB.prepare(
        `SELECT hv.id, hv.version_label, hv.effective_from, hv.effective_to, hv.status,
                ewt.review_status AS table_review_status,
                ewt.multiplier_decimal, ewt.base_salary_rial_hundredths,
                ewt.content_sha256,
                COALESCE(row_counts.row_count, 0) AS row_count
         FROM handbook_versions hv
         JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
         LEFT JOIN employer_wage_tables ewt ON ewt.handbook_version_id = hv.id
         LEFT JOIN (
           SELECT wage_table_id, COUNT(*) AS row_count
           FROM employer_wage_table_rows
           GROUP BY wage_table_id
         ) row_counts ON row_counts.wage_table_id = ewt.id
         WHERE catalog.employer_id = ?
         ORDER BY hv.effective_from DESC, hv.version_label DESC`,
      ).bind(access.assessment.employer_id).all<{
        id: string;
        version_label: string;
        effective_from: string;
        effective_to: string | null;
        status: string;
        table_review_status: string | null;
        multiplier_decimal: string | null;
        base_salary_rial_hundredths: number | null;
        content_sha256: string | null;
        row_count: number;
      }>(),
      c.env.DB.prepare(
        `SELECT wsv.id, wsv.source_id, ws.title AS source_title,
                ws.issuing_authority, ws.reference_number,
                wsv.version_label, wsv.published_at, wsv.effective_from,
                wsv.effective_to, wsv.source_document_id, sd.review_status AS source_document_review_status,
                wsv.data_status, wsv.structured_data_json
         FROM wage_source_versions wsv
         JOIN wage_sources ws ON ws.id = wsv.source_id
         LEFT JOIN documents sd ON sd.id = wsv.source_document_id
         WHERE ws.source_type = 'NATIONAL_SCHEME'
         ORDER BY wsv.effective_from DESC, wsv.version_label DESC`,
      ).all<{
        id: string;
        source_id: string;
        source_title: string;
        issuing_authority: string | null;
        reference_number: string | null;
        version_label: string;
        published_at: string | null;
        effective_from: string;
        effective_to: string | null;
        source_document_id: string | null;
        source_document_review_status: string | null;
        data_status: string;
        structured_data_json: string;
      }>(),
    ]);

    const nationalOptions = (nationalVersions.results ?? []).map((version) => {
      let parsed: ReturnType<typeof parseNationalWageSource>;
      try {
        parsed = parseNationalWageSource(JSON.parse(version.structured_data_json));
      } catch {
        parsed = { ok: false, issues: ["structured_data_json is not valid JSON"] };
      }
      return {
        id: version.id,
        sourceId: version.source_id,
        sourceTitle: version.source_title,
        issuingAuthority: version.issuing_authority,
        referenceNumber: version.reference_number,
        versionLabel: version.version_label,
        publishedAt: version.published_at,
        effectiveFrom: version.effective_from,
        effectiveTo: version.effective_to,
        sourceDocumentId: version.source_document_id,
        sourceDocumentReviewStatus: version.source_document_review_status,
        dataStatus: version.data_status,
        schemaValid: parsed.ok,
        annualYears: parsed.ok ? parsed.data.annualRules.map((rule) => rule.jalaliYear) : [],
        schemaIssues: parsed.ok ? [] : parsed.issues.slice(0, 8),
        calculationReady: version.data_status === "VERIFIED" && parsed.ok &&
          version.source_document_review_status === "VERIFIED",
      };
    });

    return c.json({
      employerVersions: (employerVersions.results ?? []).map((version) => ({
        id: version.id,
        versionLabel: version.version_label,
        effectiveFrom: version.effective_from,
        effectiveTo: version.effective_to,
        status: version.status,
        tableReviewStatus: version.table_review_status,
        multiplierDecimal: version.multiplier_decimal,
        baseSalaryRialHundredths: version.base_salary_rial_hundredths,
        contentSha256: version.content_sha256,
        rowCount: version.row_count,
        calculationReady: version.status === "APPROVED" &&
          version.table_review_status === "VERIFIED" &&
          Boolean(version.multiplier_decimal) &&
          version.base_salary_rial_hundredths !== null &&
          version.base_salary_rial_hundredths > 0,
      })),
      nationalVersions: nationalOptions,
    });
  });

  app.post("/api/wage-assessments/:assessmentId/periods", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = createWageAssessmentPeriodSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const input = parsed.data;

    const employment = await c.env.DB.prepare(
      "SELECT id, start_date, end_date FROM employment_periods WHERE id = ? AND worker_id = ? AND employer_id = ? LIMIT 1",
    ).bind(input.employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id)
      .first<{ id: string; start_date: string; end_date: string | null }>();
    if (!employment || input.periodStart < employment.start_date ||
        (employment.end_date !== null &&
          (input.periodEnd === null || input.periodEnd === undefined || input.periodEnd > employment.end_date))) {
      return c.json({ error: "EMPLOYMENT_PERIOD_MISMATCH_OR_DATE_OUTSIDE" }, 422);
    }

    if (input.calculationTrack === "EMPLOYER_HANDBOOK") {
      const source = await c.env.DB.prepare(
        `SELECT hv.id, hv.effective_from, hv.effective_to, hv.status, catalog.employer_id
         FROM handbook_versions hv
         JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
         WHERE hv.id = ? LIMIT 1`,
      ).bind(input.sourceVersionId).first<{
        id: string; effective_from: string; effective_to: string | null; status: string; employer_id: string;
      }>();
      if (!source || source.employer_id !== access.assessment.employer_id) {
        return c.json({ error: "HANDBOOK_VERSION_NOT_FOR_EMPLOYER" }, 422);
      }
      if (source.status === "RETIRED" || source.effective_from > input.periodStart ||
          (source.effective_to !== null &&
            (input.periodEnd === null || input.periodEnd === undefined || source.effective_to < input.periodEnd))) {
        return c.json({ error: "HANDBOOK_VERSION_OUTSIDE_PERIOD" }, 422);
      }
    } else {
      const source = await c.env.DB.prepare(
        `SELECT wsv.id, wsv.effective_from, wsv.effective_to, wsv.data_status, ws.source_type
         FROM wage_source_versions wsv
         JOIN wage_sources ws ON ws.id = wsv.source_id
         WHERE wsv.id = ? LIMIT 1`,
      ).bind(input.sourceVersionId).first<{
        id: string; effective_from: string; effective_to: string | null; data_status: string; source_type: string;
      }>();
      if (!source || source.source_type !== "NATIONAL_SCHEME" || source.data_status === "REJECTED") {
        return c.json({ error: "NATIONAL_SCHEME_VERSION_INVALID" }, 422);
      }
      if (source.effective_from > input.periodStart ||
          (source.effective_to !== null &&
            (input.periodEnd === null || input.periodEnd === undefined || source.effective_to < input.periodEnd))) {
        return c.json({ error: "NATIONAL_SCHEME_VERSION_OUTSIDE_PERIOD" }, 422);
      }
    }

    const existing = await c.env.DB.prepare(
      "SELECT period_start, period_end FROM case_wage_assessment_periods WHERE assessment_id = ? AND calculation_track = ?",
    ).bind(assessmentId, input.calculationTrack).all<{ period_start: string; period_end: string | null }>();
    if ((existing.results ?? []).some((period) => wagePeriodsOverlap(period, {
      period_start: input.periodStart,
      period_end: input.periodEnd ?? null,
    }))) return c.json({ error: "ASSESSMENT_PERIOD_OVERLAP" }, 409);

    const periodId = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO case_wage_assessment_periods
           (id, assessment_id, employment_period_id, calculation_track, period_start, period_end,
            employer_job_title, expert_job_title, recorded_group, expert_assessed_group,
            handbook_version_id, national_scheme_version_id, rationale, review_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEEDS_REVIEW', ?)`,
        ).bind(
          periodId, assessmentId, input.employmentPeriodId ?? null, input.calculationTrack,
          input.periodStart, input.periodEnd ?? null, input.employerJobTitle ?? null,
          input.expertJobTitle ?? null, input.recordedGroup ?? null,
          input.expertAssessedGroup ?? null,
          input.calculationTrack === "EMPLOYER_HANDBOOK" ? input.sourceVersionId : null,
          input.calculationTrack === "NATIONAL_SCHEME" ? input.sourceVersionId : null,
          input.rationale ?? null, now,
        ),
        c.env.DB.prepare(
          `INSERT INTO case_assessment_employment_periods
           (assessment_id, employment_period_id, linked_by, linked_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(assessment_id, employment_period_id) DO NOTHING`,
        ).bind(assessmentId, input.employmentPeriodId, user.id, now),
        auditStatement(c.env.DB, user.id, "CASE_WAGE_ASSESSMENT_PERIOD_CREATED",
          "CASE_WAGE_ASSESSMENT_PERIOD", periodId,
          { assessmentId, calculationTrack: input.calculationTrack, periodStart: input.periodStart, periodEnd: input.periodEnd ?? null },
          c.get("requestId"), now),
        c.env.DB.prepare(
          "UPDATE case_wage_assessments SET status = 'NEEDS_REVIEW', updated_at = ? WHERE id = ? AND status = 'DRAFT'",
        ).bind(now, assessmentId),
      ]);
    } catch {
      return c.json({ error: "ASSESSMENT_PERIOD_CREATION_FAILED" }, 409);
    }
    return c.json({ periodId, reviewStatus: "NEEDS_REVIEW" }, 201);
  });

  app.post("/api/wage-assessments/:assessmentId/evidence", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = createWageAssessmentEvidenceSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const input = parsed.data;

    const document = await c.env.DB.prepare(
      `SELECT id FROM documents
       WHERE id = ?
         AND (case_id = ? OR (case_id IS NULL AND (worker_id = ? OR employer_id = ?)))
         AND (worker_id IS NULL OR worker_id = ?)
         AND (employer_id IS NULL OR employer_id = ?)
       LIMIT 1`,
    ).bind(
      input.documentId, access.assessment.case_id, access.assessment.worker_id,
      access.assessment.employer_id, access.assessment.worker_id, access.assessment.employer_id,
    ).first<{ id: string }>();
    if (!document) return c.json({ error: "DOCUMENT_NOT_LINKED_TO_ASSESSMENT" }, 422);

    const evidenceId = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO case_wage_assessment_evidence
           (id, assessment_id, document_id, evidence_role, period_start, period_end,
            extraction_status, review_status, extracted_data_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'NOT_EXTRACTED', 'NEEDS_REVIEW', '{}', ?, ?)`,
        ).bind(
          evidenceId, assessmentId, input.documentId, input.evidenceRole,
          input.periodStart ?? null, input.periodEnd ?? null, user.id, now,
        ),
        auditStatement(c.env.DB, user.id, "CASE_WAGE_EVIDENCE_LINKED",
          "CASE_WAGE_ASSESSMENT_EVIDENCE", evidenceId,
          { assessmentId, documentId: input.documentId, evidenceRole: input.evidenceRole },
          c.get("requestId"), now),
      ]);
    } catch {
      return c.json({ error: "EVIDENCE_LINK_FAILED_OR_DUPLICATE" }, 409);
    }
    return c.json({ evidenceId, extractionStatus: "NOT_EXTRACTED", reviewStatus: "NEEDS_REVIEW" }, 201);
  });

  app.patch("/api/wage-assessments/:assessmentId/evidence/:evidenceId/review", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const evidenceId = c.req.param("evidenceId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = z.object({
      reviewStatus: z.enum(["NEEDS_REVIEW", "VERIFIED", "REJECTED"]),
      reviewNote: z.string().trim().max(3000).optional(),
    }).strict().safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const existing = await c.env.DB.prepare(
      "SELECT id FROM case_wage_assessment_evidence WHERE id = ? AND assessment_id = ? LIMIT 1",
    ).bind(evidenceId, assessmentId).first<{ id: string }>();
    if (!existing) return c.json({ error: "EVIDENCE_NOT_FOUND" }, 404);

    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE case_wage_assessment_evidence
         SET review_status = ?, verified_by = ?, verified_at = ?
         WHERE id = ? AND assessment_id = ?`,
      ).bind(
        parsed.data.reviewStatus,
        parsed.data.reviewStatus === "VERIFIED" ? user.id : null,
        parsed.data.reviewStatus === "VERIFIED" ? now : null,
        evidenceId, assessmentId,
      ),
      auditStatement(c.env.DB, user.id, "CASE_WAGE_EVIDENCE_REVIEWED",
        "CASE_WAGE_ASSESSMENT_EVIDENCE", evidenceId,
        { assessmentId, reviewStatus: parsed.data.reviewStatus, reviewNote: parsed.data.reviewNote ?? null },
        c.get("requestId"), now),
    ]);
    return c.json({ evidenceId, reviewStatus: parsed.data.reviewStatus });
  });

  app.patch("/api/wage-assessments/:assessmentId/periods/:periodId", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const periodId = c.req.param("periodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = updateWageAssessmentPeriodSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);

    const current = await c.env.DB.prepare(
      `SELECT id, employment_period_id, calculation_track, period_start, period_end,
              employer_job_title, expert_job_title, recorded_group, expert_assessed_group,
              handbook_version_id, national_scheme_version_id, rationale, review_status
       FROM case_wage_assessment_periods
       WHERE id = ? AND assessment_id = ? LIMIT 1`,
    ).bind(periodId, assessmentId).first<{
      id: string;
      employment_period_id: string | null;
      calculation_track: "EMPLOYER_HANDBOOK" | "NATIONAL_SCHEME";
      period_start: string;
      period_end: string | null;
      employer_job_title: string | null;
      expert_job_title: string | null;
      recorded_group: number | null;
      expert_assessed_group: number | null;
      handbook_version_id: string | null;
      national_scheme_version_id: string | null;
      rationale: string | null;
      review_status: string;
    }>();
    if (!current) return c.json({ error: "ASSESSMENT_PERIOD_NOT_FOUND" }, 404);

    const priorRuns = await c.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM calculation_runs WHERE assessment_id = ?",
    ).bind(assessmentId).first<{ count: number }>();
    if ((priorRuns?.count ?? 0) > 0) {
      return c.json({ error: "ASSESSMENT_HAS_CALCULATION_RUNS_CREATE_REVISION" }, 409);
    }

    const has = (key: keyof typeof parsed.data) =>
      Object.prototype.hasOwnProperty.call(parsed.data, key);
    const input = parsed.data;
    const calculationTrack = input.calculationTrack ?? current.calculation_track;
    const employmentPeriodId = input.employmentPeriodId ?? current.employment_period_id;
    const periodStart = input.periodStart ?? current.period_start;
    const periodEnd = has("periodEnd") ? input.periodEnd ?? null : current.period_end;
    const employerJobTitle = has("employerJobTitle") ? input.employerJobTitle ?? null : current.employer_job_title;
    const expertJobTitle = has("expertJobTitle") ? input.expertJobTitle ?? null : current.expert_job_title;
    const recordedGroup = has("recordedGroup") ? input.recordedGroup ?? null : current.recorded_group;
    const expertAssessedGroup = has("expertAssessedGroup") ? input.expertAssessedGroup ?? null : current.expert_assessed_group;
    const rationale = has("rationale") ? input.rationale ?? null : current.rationale;
    const existingSourceVersionId = current.calculation_track === "EMPLOYER_HANDBOOK"
      ? current.handbook_version_id
      : current.national_scheme_version_id;
    const sourceVersionId = input.sourceVersionId ??
      (calculationTrack === current.calculation_track ? existingSourceVersionId : null);

    if (!employmentPeriodId) return c.json({ error: "EMPLOYMENT_PERIOD_REQUIRED" }, 422);
    if (!sourceVersionId) return c.json({ error: "SOURCE_VERSION_REQUIRED" }, 422);
    if (periodEnd !== null && periodEnd < periodStart) {
      return c.json({ error: "ASSESSMENT_PERIOD_END_BEFORE_START" }, 422);
    }

    const employment = await c.env.DB.prepare(
      "SELECT id, start_date, end_date FROM employment_periods WHERE id = ? AND worker_id = ? AND employer_id = ? LIMIT 1",
    ).bind(employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id)
      .first<{ id: string; start_date: string; end_date: string | null }>();
    if (!employment || periodStart < employment.start_date ||
        (employment.end_date !== null &&
          (periodEnd === null || periodEnd > employment.end_date))) {
      return c.json({ error: "EMPLOYMENT_PERIOD_MISMATCH_OR_DATE_OUTSIDE" }, 422);
    }

    if (calculationTrack === "EMPLOYER_HANDBOOK") {
      const source = await c.env.DB.prepare(
        `SELECT hv.id, hv.effective_from, hv.effective_to, hv.status, catalog.employer_id
         FROM handbook_versions hv
         JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
         WHERE hv.id = ? LIMIT 1`,
      ).bind(sourceVersionId).first<{
        id: string; effective_from: string; effective_to: string | null;
        status: string; employer_id: string;
      }>();
      if (!source || source.employer_id !== access.assessment.employer_id) {
        return c.json({ error: "HANDBOOK_VERSION_NOT_FOR_EMPLOYER" }, 422);
      }
      if (source.status === "RETIRED" || source.effective_from > periodStart ||
          (source.effective_to !== null && (periodEnd === null || source.effective_to < periodEnd))) {
        return c.json({ error: "HANDBOOK_VERSION_OUTSIDE_PERIOD" }, 422);
      }
    } else {
      const source = await c.env.DB.prepare(
        `SELECT wsv.id, wsv.effective_from, wsv.effective_to, wsv.data_status, ws.source_type
         FROM wage_source_versions wsv
         JOIN wage_sources ws ON ws.id = wsv.source_id
         WHERE wsv.id = ? LIMIT 1`,
      ).bind(sourceVersionId).first<{
        id: string; effective_from: string; effective_to: string | null;
        data_status: string; source_type: string;
      }>();
      if (!source || source.source_type !== "NATIONAL_SCHEME" || source.data_status === "REJECTED") {
        return c.json({ error: "NATIONAL_SCHEME_VERSION_INVALID" }, 422);
      }
      if (source.effective_from > periodStart ||
          (source.effective_to !== null && (periodEnd === null || source.effective_to < periodEnd))) {
        return c.json({ error: "NATIONAL_SCHEME_VERSION_OUTSIDE_PERIOD" }, 422);
      }
    }

    const overlaps = await c.env.DB.prepare(
      `SELECT id, period_start, period_end FROM case_wage_assessment_periods
       WHERE assessment_id = ? AND calculation_track = ? AND id <> ?`,
    ).bind(assessmentId, calculationTrack, periodId)
      .all<{ id: string; period_start: string; period_end: string | null }>();
    if ((overlaps.results ?? []).some((row) => wagePeriodsOverlap(
      { period_start: row.period_start, period_end: row.period_end },
      { period_start: periodStart, period_end: periodEnd },
    ))) return c.json({ error: "ASSESSMENT_PERIOD_OVERLAP" }, 409);

    const changed = employmentPeriodId !== current.employment_period_id ||
      calculationTrack !== current.calculation_track ||
      periodStart !== current.period_start || periodEnd !== current.period_end ||
      employerJobTitle !== current.employer_job_title || expertJobTitle !== current.expert_job_title ||
      recordedGroup !== current.recorded_group || expertAssessedGroup !== current.expert_assessed_group ||
      (calculationTrack === "EMPLOYER_HANDBOOK" ? sourceVersionId !== current.handbook_version_id
        : sourceVersionId !== current.national_scheme_version_id) ||
      rationale !== current.rationale;
    if (!changed) {
      return c.json({ periodId, reviewStatus: current.review_status, reviewReset: false });
    }

    const now = new Date().toISOString();
    const statements = [
      c.env.DB.prepare(
        `UPDATE case_wage_assessment_periods
         SET employment_period_id = ?, calculation_track = ?, period_start = ?, period_end = ?,
             employer_job_title = ?, expert_job_title = ?, recorded_group = ?,
             expert_assessed_group = ?, handbook_version_id = ?, national_scheme_version_id = ?,
             rationale = ?, review_status = 'NEEDS_REVIEW', reviewed_by = NULL, reviewed_at = NULL
         WHERE id = ? AND assessment_id = ?`,
      ).bind(
        employmentPeriodId, calculationTrack, periodStart, periodEnd,
        employerJobTitle, expertJobTitle, recordedGroup, expertAssessedGroup,
        calculationTrack === "EMPLOYER_HANDBOOK" ? sourceVersionId : null,
        calculationTrack === "NATIONAL_SCHEME" ? sourceVersionId : null,
        rationale, periodId, assessmentId,
      ),
      c.env.DB.prepare(
        `INSERT INTO case_assessment_employment_periods
         (assessment_id, employment_period_id, linked_by, linked_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(assessment_id, employment_period_id) DO NOTHING`,
      ).bind(assessmentId, employmentPeriodId, user.id, now),
      c.env.DB.prepare(
        `DELETE FROM case_assessment_employment_periods
         WHERE assessment_id = ? AND employment_period_id = ?
           AND NOT EXISTS (
             SELECT 1 FROM case_wage_assessment_periods
             WHERE assessment_id = ? AND employment_period_id = ?
           )
           AND NOT EXISTS (
             SELECT 1 FROM case_wage_service_periods
             WHERE assessment_id = ? AND employment_period_id = ?
           )`,
      ).bind(
        assessmentId, current.employment_period_id ?? "",
        assessmentId, current.employment_period_id ?? "",
        assessmentId, current.employment_period_id ?? "",
      ),
      c.env.DB.prepare(
        "UPDATE case_wage_assessments SET status = 'NEEDS_REVIEW', updated_at = ? WHERE id = ?",
      ).bind(now, assessmentId),
      auditStatement(c.env.DB, user.id, "CASE_WAGE_ASSESSMENT_PERIOD_UPDATED",
        "CASE_WAGE_ASSESSMENT_PERIOD", periodId,
        { assessmentId, changedFields: Object.keys(input), reviewReset: true },
        c.get("requestId"), now),
    ];
    try {
      await c.env.DB.batch(statements);
    } catch {
      return c.json({ error: "ASSESSMENT_PERIOD_UPDATE_FAILED" }, 409);
    }
    return c.json({ periodId, reviewStatus: "NEEDS_REVIEW", reviewReset: true, updatedAt: now });
  });

  app.patch("/api/wage-assessments/:assessmentId/periods/:periodId/review", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const periodId = c.req.param("periodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = z.object({
      reviewStatus: z.enum(["NEEDS_REVIEW", "SUPPORTED", "DISPUTED", "INCONCLUSIVE"]),
      reviewNote: z.string().trim().max(3000).optional(),
    }).strict().safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const existing = await c.env.DB.prepare(
      "SELECT id FROM case_wage_assessment_periods WHERE id = ? AND assessment_id = ? LIMIT 1",
    ).bind(periodId, assessmentId).first<{ id: string }>();
    if (!existing) return c.json({ error: "ASSESSMENT_PERIOD_NOT_FOUND" }, 404);

    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE case_wage_assessment_periods
         SET review_status = ?, reviewed_by = ?, reviewed_at = ?
         WHERE id = ? AND assessment_id = ?`,
      ).bind(
        parsed.data.reviewStatus,
        parsed.data.reviewStatus === "NEEDS_REVIEW" ? null : user.id,
        parsed.data.reviewStatus === "NEEDS_REVIEW" ? null : now,
        periodId, assessmentId,
      ),
      auditStatement(c.env.DB, user.id, "CASE_WAGE_ASSESSMENT_PERIOD_REVIEWED",
        "CASE_WAGE_ASSESSMENT_PERIOD", periodId,
        { assessmentId, reviewStatus: parsed.data.reviewStatus, reviewNote: parsed.data.reviewNote ?? null },
        c.get("requestId"), now),
    ]);
    return c.json({ periodId, reviewStatus: parsed.data.reviewStatus });
  });

  app.post("/api/wage-assessments/:assessmentId/pay-periods", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = createWagePayPeriodSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const input = parsed.data;
    if (input.paidDays !== null && input.paidDays !== undefined &&
        input.paidDays > inclusiveDayCount(input.periodStart, input.periodEnd)) {
      return c.json({ error: "PAID_DAYS_EXCEED_PERIOD" }, 422);
    }
    const evidence = await c.env.DB.prepare(
      "SELECT id, period_start, period_end FROM case_wage_assessment_evidence WHERE id = ? AND assessment_id = ? AND evidence_role = 'PAYSLIP' LIMIT 1",
    ).bind(input.evidenceId, assessmentId).first<{ id: string; period_start: string | null; period_end: string | null }>();
    if (!evidence) return c.json({ error: "PAYSLIP_EVIDENCE_NOT_FOUND" }, 422);
    if ((evidence.period_start && input.periodStart < evidence.period_start) ||
        (evidence.period_end && input.periodEnd > evidence.period_end)) {
      return c.json({ error: "PAY_PERIOD_OUTSIDE_EVIDENCE_PERIOD" }, 422);
    }

    const payPeriodId = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO case_wage_pay_periods
           (id, assessment_id, evidence_id, period_start, period_end, paid_days,
            job_wage_rial_hundredths, job_wage_basis, seniority_wage_rial_hundredths,
            seniority_wage_basis, base_wage_rial_hundredths, base_wage_basis,
            gross_pay_rial_hundredths, net_pay_rial_hundredths, other_components_json,
            deductions_json, review_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEEDS_REVIEW', ?)`,
        ).bind(
          payPeriodId, assessmentId, input.evidenceId, input.periodStart, input.periodEnd,
          input.paidDays ?? null, input.jobWageRialHundredths ?? null,
          input.jobWageBasis ?? null, input.seniorityWageRialHundredths ?? null,
          input.seniorityWageBasis ?? null, input.baseWageRialHundredths ?? null,
          input.baseWageBasis ?? null, input.grossPayRialHundredths ?? null,
          input.netPayRialHundredths ?? null, JSON.stringify(input.otherComponents ?? {}),
          JSON.stringify(input.deductions ?? {}), now,
        ),
        auditStatement(c.env.DB, user.id, "CASE_WAGE_PAY_PERIOD_CREATED",
          "CASE_WAGE_PAY_PERIOD", payPeriodId,
          { assessmentId, evidenceId: input.evidenceId, periodStart: input.periodStart, periodEnd: input.periodEnd },
          c.get("requestId"), now),
      ]);
    } catch {
      return c.json({ error: "PAY_PERIOD_CREATION_FAILED" }, 409);
    }
    return c.json({ payPeriodId, reviewStatus: "NEEDS_REVIEW" }, 201);
  });

  app.post("/api/wage-assessments/:assessmentId/service-periods", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = createWageServicePeriodSchema.safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);
    const input = parsed.data;
    const evidence = await c.env.DB.prepare(
      "SELECT id, period_start, period_end FROM case_wage_assessment_evidence WHERE id = ? AND assessment_id = ? AND evidence_role = 'SOCIAL_SECURITY_HISTORY' LIMIT 1",
    ).bind(input.evidenceId, assessmentId).first<{ id: string; period_start: string | null; period_end: string | null }>();
    if (!evidence) return c.json({ error: "SOCIAL_SECURITY_EVIDENCE_NOT_FOUND" }, 422);
    const employment = await c.env.DB.prepare(
      `SELECT id, start_date, end_date
       FROM employment_periods
       WHERE id = ? AND worker_id = ? AND employer_id = ? LIMIT 1`,
    ).bind(
      input.employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id,
    ).first<{ id: string; start_date: string; end_date: string | null }>();
    if (!employment || input.periodStart < employment.start_date ||
        (employment.end_date !== null && input.periodEnd > employment.end_date)) {
      return c.json({ error: "EMPLOYMENT_PERIOD_MISMATCH_OR_DATE_OUTSIDE" }, 422);
    }
    if ((evidence.period_start && input.periodStart < evidence.period_start) ||
        (evidence.period_end && input.periodEnd > evidence.period_end)) {
      return c.json({ error: "SERVICE_PERIOD_OUTSIDE_EVIDENCE_PERIOD" }, 422);
    }

    const servicePeriodId = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO case_wage_service_periods
           (id, assessment_id, evidence_id, employment_period_id, source_row_number, period_start, period_end,
            insured_days, reported_wage_rial_hundredths, employer_name_snapshot,
            employer_code_snapshot, workplace_snapshot, job_title_snapshot, job_group_snapshot,
            source_page, review_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEEDS_REVIEW', ?)`,
        ).bind(
          servicePeriodId, assessmentId, input.evidenceId, input.employmentPeriodId ?? null,
          input.sourceRowNumber ?? null, input.periodStart, input.periodEnd, input.insuredDays,
          input.reportedWageRialHundredths ?? null, input.employerNameSnapshot ?? null,
          input.employerCodeSnapshot ?? null, input.workplaceSnapshot ?? null,
          input.jobTitleSnapshot ?? null, input.jobGroupSnapshot ?? null,
          input.sourcePage ?? null, now,
        ),
        c.env.DB.prepare(
          `INSERT INTO case_assessment_employment_periods
           (assessment_id, employment_period_id, linked_by, linked_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(assessment_id, employment_period_id) DO NOTHING`,
        ).bind(assessmentId, input.employmentPeriodId, user.id, now),
        auditStatement(c.env.DB, user.id, "CASE_WAGE_SERVICE_PERIOD_CREATED",
          "CASE_WAGE_SERVICE_PERIOD", servicePeriodId,
          { assessmentId, evidenceId: input.evidenceId, periodStart: input.periodStart, periodEnd: input.periodEnd, insuredDays: input.insuredDays },
          c.get("requestId"), now),
      ]);
    } catch {
      return c.json({ error: "SERVICE_PERIOD_CREATION_FAILED_OR_DUPLICATE_ROW" }, 409);
    }
    return c.json({ servicePeriodId, reviewStatus: "NEEDS_REVIEW" }, 201);
  });

  app.patch("/api/wage-assessments/:assessmentId/pay-periods/:payPeriodId", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const payPeriodId = c.req.param("payPeriodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = z.object({
      paidDays: z.number().int().min(0).max(366).nullable().optional(),
      jobWageRialHundredths: rialHundredthsSchema.nullable().optional(),
      jobWageBasis: z.enum(["DAILY_RATE", "PERIOD_TOTAL"]).nullable().optional(),
      seniorityWageRialHundredths: rialHundredthsSchema.nullable().optional(),
      seniorityWageBasis: z.enum(["DAILY_RATE", "PERIOD_TOTAL"]).nullable().optional(),
      baseWageRialHundredths: rialHundredthsSchema.nullable().optional(),
      baseWageBasis: z.enum(["DAILY_RATE", "PERIOD_TOTAL"]).nullable().optional(),
      grossPayRialHundredths: rialHundredthsSchema.nullable().optional(),
      netPayRialHundredths: rialHundredthsSchema.nullable().optional(),
      otherComponents: z.record(z.string(), z.unknown()).optional(),
      deductions: z.record(z.string(), z.unknown()).optional(),
    }).strict().superRefine((input, ctx) => {
      if (Object.keys(input).length === 0) {
        ctx.addIssue({ code: "custom", message: "At least one field must be provided." });
      }
    }).safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);

    const current = await c.env.DB.prepare(
      `SELECT * FROM case_wage_pay_periods
       WHERE id = ? AND assessment_id = ? LIMIT 1`,
    ).bind(payPeriodId, assessmentId).first<Record<string, unknown>>();
    if (!current) return c.json({ error: "PAY_PERIOD_NOT_FOUND" }, 404);

    const mergedValue = <T>(inputKey: string, columnKey: string): T =>
      Object.prototype.hasOwnProperty.call(parsed.data, inputKey)
        ? (parsed.data as Record<string, unknown>)[inputKey] as T
        : current[columnKey] as T;
    const paidDays = mergedValue<number | null>("paidDays", "paid_days");
    const jobWage = mergedValue<number | null>("jobWageRialHundredths", "job_wage_rial_hundredths");
    const jobBasis = mergedValue<string | null>("jobWageBasis", "job_wage_basis");
    const seniorityWage = mergedValue<number | null>("seniorityWageRialHundredths", "seniority_wage_rial_hundredths");
    const seniorityBasis = mergedValue<string | null>("seniorityWageBasis", "seniority_wage_basis");
    const baseWage = mergedValue<number | null>("baseWageRialHundredths", "base_wage_rial_hundredths");
    const baseBasis = mergedValue<string | null>("baseWageBasis", "base_wage_basis");
    const grossPay = mergedValue<number | null>("grossPayRialHundredths", "gross_pay_rial_hundredths");
    const netPay = mergedValue<number | null>("netPayRialHundredths", "net_pay_rial_hundredths");
    const readObjectJson = (rawValue: unknown): Record<string, unknown> => {
      if (typeof rawValue !== "string") return {};
      try {
        const parsedJson: unknown = JSON.parse(rawValue);
        return parsedJson !== null && typeof parsedJson === "object" && !Array.isArray(parsedJson)
          ? parsedJson as Record<string, unknown>
          : {};
      } catch {
        return {};
      }
    };
    const otherComponents = Object.prototype.hasOwnProperty.call(parsed.data, "otherComponents")
      ? parsed.data.otherComponents ?? {}
      : readObjectJson(current.other_components_json);
    const deductions = Object.prototype.hasOwnProperty.call(parsed.data, "deductions")
      ? parsed.data.deductions ?? {}
      : readObjectJson(current.deductions_json);

    const components = [
      ["jobWageRialHundredths", jobWage, "jobWageBasis", jobBasis],
      ["seniorityWageRialHundredths", seniorityWage, "seniorityWageBasis", seniorityBasis],
      ["baseWageRialHundredths", baseWage, "baseWageBasis", baseBasis],
    ] as const;
    for (const [amountField, amount, basisField, basis] of components) {
      if (amount !== null && basis === null) {
        return c.json({ error: "WAGE_COMPONENT_BASIS_REQUIRED", field: basisField }, 422);
      }
      if (amount === null && basis !== null) {
        return c.json({ error: "WAGE_COMPONENT_AMOUNT_REQUIRED", field: amountField }, 422);
      }
    }
    if (baseBasis === "PERIOD_TOTAL" && (!paidDays || paidDays <= 0)) {
      return c.json({ error: "PERIOD_TOTAL_REQUIRES_POSITIVE_PAID_DAYS" }, 422);
    }
    if (paidDays !== null && paidDays !== undefined &&
        paidDays > inclusiveDayCount(String(current.period_start), String(current.period_end))) {
      return c.json({ error: "PAID_DAYS_EXCEED_PERIOD" }, 422);
    }

    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE case_wage_pay_periods
         SET paid_days = ?, job_wage_rial_hundredths = ?, job_wage_basis = ?,
             seniority_wage_rial_hundredths = ?, seniority_wage_basis = ?,
             base_wage_rial_hundredths = ?, base_wage_basis = ?,
             gross_pay_rial_hundredths = ?, net_pay_rial_hundredths = ?,
             other_components_json = ?, deductions_json = ?,
             review_status = 'NEEDS_REVIEW', reviewed_by = NULL, reviewed_at = NULL
         WHERE id = ? AND assessment_id = ?`,
      ).bind(
        paidDays ?? null, jobWage ?? null, jobBasis ?? null,
        seniorityWage ?? null, seniorityBasis ?? null, baseWage ?? null,
        baseBasis ?? null, grossPay ?? null, netPay ?? null,
        JSON.stringify(otherComponents ?? {}), JSON.stringify(deductions ?? {}),
        payPeriodId, assessmentId,
      ),
      auditStatement(c.env.DB, user.id, "CASE_WAGE_PAY_PERIOD_UPDATED",
        "CASE_WAGE_PAY_PERIOD", payPeriodId,
        { assessmentId, fields: Object.keys(parsed.data), reviewReset: true },
        c.get("requestId"), now),
    ]);
    return c.json({ payPeriodId, reviewStatus: "NEEDS_REVIEW", updatedAt: now });
  });

  app.patch("/api/wage-assessments/:assessmentId/pay-periods/:payPeriodId/review", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const payPeriodId = c.req.param("payPeriodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);
    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = z.object({ reviewStatus: z.enum(["NEEDS_REVIEW", "VERIFIED", "REJECTED"]), reviewNote: z.string().trim().max(3000).optional() }).strict().safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);

    const row = await c.env.DB.prepare(
      `SELECT p.id, p.base_wage_rial_hundredths, p.base_wage_basis, p.paid_days,
              e.review_status AS evidence_review_status
       FROM case_wage_pay_periods p
       JOIN case_wage_assessment_evidence e ON e.id = p.evidence_id
       WHERE p.id = ? AND p.assessment_id = ? LIMIT 1`,
    ).bind(payPeriodId, assessmentId).first<{
      id: string; base_wage_rial_hundredths: number | null; base_wage_basis: string | null;
      paid_days: number | null; evidence_review_status: string;
    }>();
    if (!row) return c.json({ error: "PAY_PERIOD_NOT_FOUND" }, 404);
    if (parsed.data.reviewStatus === "VERIFIED" && row.evidence_review_status !== "VERIFIED") {
      return c.json({ error: "PAYSLIP_EVIDENCE_MUST_BE_VERIFIED_FIRST" }, 409);
    }
    if (parsed.data.reviewStatus === "VERIFIED" &&
        (row.base_wage_rial_hundredths === null || row.base_wage_basis === null ||
         (row.base_wage_basis === "PERIOD_TOTAL" && (!row.paid_days || row.paid_days <= 0)))) {
      return c.json({ error: "COMPARABLE_BASE_WAGE_BASIS_REQUIRED" }, 409);
    }
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE case_wage_pay_periods SET review_status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND assessment_id = ?")
        .bind(parsed.data.reviewStatus, parsed.data.reviewStatus === "NEEDS_REVIEW" ? null : user.id, parsed.data.reviewStatus === "NEEDS_REVIEW" ? null : now, payPeriodId, assessmentId),
      auditStatement(c.env.DB, user.id, "CASE_WAGE_PAY_PERIOD_REVIEWED", "CASE_WAGE_PAY_PERIOD", payPeriodId,
        { assessmentId, reviewStatus: parsed.data.reviewStatus, reviewNote: parsed.data.reviewNote ?? null }, c.get("requestId"), now),
    ]);
    return c.json({ payPeriodId, reviewStatus: parsed.data.reviewStatus });
  });

  app.patch("/api/wage-assessments/:assessmentId/service-periods/:servicePeriodId/employment", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const servicePeriodId = c.req.param("servicePeriodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = z.object({ employmentPeriodId: z.string().uuid() }).strict().safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);

    const servicePeriod = await c.env.DB.prepare(
      "SELECT id, period_start, period_end FROM case_wage_service_periods WHERE id = ? AND assessment_id = ? LIMIT 1",
    ).bind(servicePeriodId, assessmentId).first<{ id: string; period_start: string; period_end: string }>();
    if (!servicePeriod) return c.json({ error: "SERVICE_PERIOD_NOT_FOUND" }, 404);

    const employment = await c.env.DB.prepare(
      `SELECT id, start_date, end_date
       FROM employment_periods
       WHERE id = ? AND worker_id = ? AND employer_id = ? LIMIT 1`,
    ).bind(parsed.data.employmentPeriodId, access.assessment.worker_id, access.assessment.employer_id)
      .first<{ id: string; start_date: string; end_date: string | null }>();
    if (!employment || servicePeriod.period_start < employment.start_date ||
        (employment.end_date !== null && servicePeriod.period_end > employment.end_date)) {
      return c.json({ error: "EMPLOYMENT_PERIOD_MISMATCH_OR_DATE_OUTSIDE" }, 422);
    }

    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare(
        "UPDATE case_wage_service_periods SET employment_period_id = ? WHERE id = ? AND assessment_id = ?",
      ).bind(employment.id, servicePeriodId, assessmentId),
      c.env.DB.prepare(
        `INSERT INTO case_assessment_employment_periods
         (assessment_id, employment_period_id, linked_by, linked_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(assessment_id, employment_period_id) DO NOTHING`,
      ).bind(assessmentId, employment.id, user.id, now),
      auditStatement(c.env.DB, user.id, "CASE_WAGE_SERVICE_PERIOD_LINKED_TO_EMPLOYMENT",
        "CASE_WAGE_SERVICE_PERIOD", servicePeriodId,
        { assessmentId, employmentPeriodId: employment.id },
        c.get("requestId"), now),
    ]);
    return c.json({ servicePeriodId, employmentPeriodId: employment.id });
  });

  app.patch("/api/wage-assessments/:assessmentId/service-periods/:servicePeriodId/review", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const servicePeriodId = c.req.param("servicePeriodId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true);
    if ("error" in access) return c.json({ error: access.error }, access.status);
    const bounded = await readJsonBody(c.req.raw);
    if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
    const parsed = z.object({ reviewStatus: z.enum(["NEEDS_REVIEW", "VERIFIED", "REJECTED"]), reviewNote: z.string().trim().max(3000).optional() }).strict().safeParse(bounded.body);
    if (!parsed.success) return c.json({ error: "VALIDATION_FAILED", issues: parsed.error.issues }, 422);

    const row = await c.env.DB.prepare(
      `SELECT p.id, e.review_status AS evidence_review_status
       FROM case_wage_service_periods p
       JOIN case_wage_assessment_evidence e ON e.id = p.evidence_id
       WHERE p.id = ? AND p.assessment_id = ? LIMIT 1`,
    ).bind(servicePeriodId, assessmentId).first<{ id: string; evidence_review_status: string }>();
    if (!row) return c.json({ error: "SERVICE_PERIOD_NOT_FOUND" }, 404);
    if (parsed.data.reviewStatus === "VERIFIED" && row.evidence_review_status !== "VERIFIED") {
      return c.json({ error: "SOCIAL_SECURITY_EVIDENCE_MUST_BE_VERIFIED_FIRST" }, 409);
    }
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE case_wage_service_periods SET review_status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND assessment_id = ?")
        .bind(parsed.data.reviewStatus, parsed.data.reviewStatus === "NEEDS_REVIEW" ? null : user.id, parsed.data.reviewStatus === "NEEDS_REVIEW" ? null : now, servicePeriodId, assessmentId),
      auditStatement(c.env.DB, user.id, "CASE_WAGE_SERVICE_PERIOD_REVIEWED", "CASE_WAGE_SERVICE_PERIOD", servicePeriodId,
        { assessmentId, reviewStatus: parsed.data.reviewStatus, reviewNote: parsed.data.reviewNote ?? null }, c.get("requestId"), now),
    ]);
    return c.json({ servicePeriodId, reviewStatus: parsed.data.reviewStatus });
  });

  app.post("/api/wage-assessments/:assessmentId/calculate", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(
      c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, true,
    );
    if ("error" in access) return c.json({ error: access.error }, access.status);

    try {
      const result = await executeWageAssessment(
        c.env.DB, assessmentId, user.id, c.get("requestId"),
      );
      return c.json({
        ...result,
        status: result.actualPaidBaselineComplete ? "COMPLETED" : "PARTIALLY_CALCULATED",
        message: result.actualPaidBaselineComplete
          ? "محاسبه دو مسیر با موفقیت انجام شد؛ مابه‌التفاوت نسبت به مزد پایه پرداختی نیز قابل مشاهده است."
          : "محاسبه دو مسیر انجام شد، اما پوشش فیش‌های تأییدشده کامل نیست؛ اختلاف با پرداخت واقعی تا تکمیل مدارک قطعی نیست.",
      }, 201);
    } catch (error) {
      if (error instanceof WageAssessmentExecutionError) {
        const status = error.status === 404 ? 404 : error.status === 409 ? 409 : 422;
        return c.json({ error: error.message, blockers: error.blockers }, status);
      }
      return c.json({ error: "WAGE_ASSESSMENT_EXECUTION_FAILED" }, 500);
    }
  });

  app.get("/api/wage-assessments/:assessmentId/readiness", async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const roles = await getRoles(c.env.DB, user.id);
    const assessmentId = c.req.param("assessmentId");
    const access = await canAccessAssessment(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), assessmentId, false);
    if ("error" in access) return c.json({ error: access.error }, access.status);

    const blockers: string[] = [];
    const periods = await c.env.DB.prepare(
      "SELECT * FROM case_wage_assessment_periods WHERE assessment_id = ? ORDER BY calculation_track, period_start",
    ).bind(assessmentId).all<Record<string, unknown>>();
    const rows = periods.results ?? [];
    for (const track of ["EMPLOYER_HANDBOOK", "NATIONAL_SCHEME"] as const) {
      const trackRows = rows.filter((row) => row.calculation_track === track);
      if (trackRows.length === 0) {
        blockers.push(`MISSING_TRACK:${track}`);
        continue;
      }
      for (const row of trackRows) {
        if (row.recorded_group == null || row.expert_assessed_group == null) {
          blockers.push(`MISSING_GROUP:${track}:${String(row.id)}`);
        }
        if (!row.employment_period_id) blockers.push(`PERIOD_NOT_LINKED_TO_EMPLOYMENT:${track}:${String(row.id)}`);
        if (row.review_status !== "SUPPORTED") blockers.push(`PERIOD_NOT_SUPPORTED:${track}:${String(row.id)}`);
      }
      for (let i = 0; i < trackRows.length; i += 1) {
        for (let j = i + 1; j < trackRows.length; j += 1) {
          if (wagePeriodsOverlap(
            { period_start: String(trackRows[i].period_start), period_end: trackRows[i].period_end as string | null },
            { period_start: String(trackRows[j].period_start), period_end: trackRows[j].period_end as string | null },
          )) blockers.push(`OVERLAPPING_PERIODS:${track}`);
        }
      }
    }

    const evidence = await c.env.DB.prepare(
      "SELECT evidence_role, review_status FROM case_wage_assessment_evidence WHERE assessment_id = ?",
    ).bind(assessmentId).all<{ evidence_role: string; review_status: string }>();
    for (const role of ["PAYSLIP", "SOCIAL_SECURITY_HISTORY"]) {
      if (!(evidence.results ?? []).some((row) => row.evidence_role === role && row.review_status === "VERIFIED")) {
        blockers.push(`MISSING_VERIFIED_EVIDENCE:${role}`);
      }
    }
    if (!(evidence.results ?? []).some((row) =>
      ["EMPLOYMENT_ORDER", "CONTRACT"].includes(row.evidence_role) && row.review_status === "VERIFIED",
    )) {
      blockers.push("MISSING_VERIFIED_EVIDENCE:EMPLOYMENT_ORDER");
    }
    const linkedEmployment = await c.env.DB.prepare(
      `SELECT DISTINCT ep.id, ep.evidence_status,
              EXISTS (
                SELECT 1
                FROM employment_period_evidence epe
                JOIN case_wage_assessment_evidence ae
                  ON ae.id = epe.assessment_evidence_id
                WHERE epe.employment_period_id = ep.id
                  AND epe.invalidated_at IS NULL
                  AND ae.assessment_id = cap.assessment_id
                  AND ae.review_status = 'VERIFIED'
              ) AS has_verified_order_link
       FROM employment_periods ep
       JOIN case_assessment_employment_periods cap ON cap.employment_period_id = ep.id
       WHERE cap.assessment_id = ?
         AND ep.worker_id = ? AND ep.employer_id = ?
         AND ep.id IN (
           SELECT employment_period_id FROM case_wage_assessment_periods
           WHERE assessment_id = ? AND employment_period_id IS NOT NULL
           UNION
           SELECT employment_period_id FROM case_wage_service_periods
           WHERE assessment_id = ? AND employment_period_id IS NOT NULL
         )`,
    ).bind(
      assessmentId, access.assessment.worker_id, access.assessment.employer_id, assessmentId, assessmentId,
    ).all<{ id: string; evidence_status: string; has_verified_order_link: number }>();
    for (const period of linkedEmployment.results ?? []) {
      if (period.evidence_status !== "VERIFIED") {
        blockers.push("EMPLOYMENT_PERIOD_NOT_VERIFIED:" + period.id);
      }
      if (!period.has_verified_order_link) {
        blockers.push("EMPLOYMENT_PERIOD_ORDER_EVIDENCE_MISSING:" + period.id);
      }
    }

    const [payRows, serviceRows] = await Promise.all([
      c.env.DB.prepare(
        `SELECT COUNT(*) AS count,
                SUM(CASE WHEN p.base_wage_rial_hundredths IS NOT NULL
                           AND p.base_wage_basis IS NOT NULL
                           AND (p.base_wage_basis <> 'PERIOD_TOTAL' OR COALESCE(p.paid_days, 0) > 0)
                         THEN 1 ELSE 0 END) AS comparable_count
         FROM case_wage_pay_periods p
         JOIN case_wage_assessment_evidence e ON e.id = p.evidence_id
         WHERE p.assessment_id = ?
           AND p.review_status = 'VERIFIED'
           AND e.review_status = 'VERIFIED'`,
      ).bind(assessmentId).first<{ count: number; comparable_count: number | null }>(),
      c.env.DB.prepare(
        `SELECT s.id, s.employment_period_id, s.period_start, s.period_end,
                s.insured_days, s.review_status,
                e.review_status AS evidence_review_status
         FROM case_wage_service_periods s
         JOIN case_wage_assessment_evidence e ON e.id = s.evidence_id
         WHERE s.assessment_id = ? ORDER BY s.period_start`,
      ).bind(assessmentId).all<{
        id: string; employment_period_id: string | null; period_start: string;
        period_end: string; insured_days: number; review_status: string;
        evidence_review_status: string;
      }>(),
    ]);
    const allServiceRows = serviceRows.results ?? [];
    const verifiedServiceRows = allServiceRows.filter((row) =>
      row.review_status === "VERIFIED" && row.evidence_review_status === "VERIFIED",
    );
    for (const row of allServiceRows) {
      if (row.review_status === "VERIFIED" && row.evidence_review_status !== "VERIFIED") {
        blockers.push("SERVICE_EVIDENCE_NOT_VERIFIED:" + row.id);
      }
    }
    const payrollRows = await c.env.DB.prepare(
      `SELECT p.id, p.period_start, p.period_end, p.paid_days,
              p.base_wage_rial_hundredths, p.base_wage_basis, p.review_status,
              e.review_status AS evidence_review_status
       FROM case_wage_pay_periods p
       JOIN case_wage_assessment_evidence e ON e.id = p.evidence_id
       WHERE p.assessment_id = ?
       ORDER BY p.period_start, p.period_end`,
    ).bind(assessmentId).all<{
      id: string;
      period_start: string;
      period_end: string;
      paid_days: number | null;
      base_wage_rial_hundredths: number | null;
      base_wage_basis: "DAILY_RATE" | "PERIOD_TOTAL" | null;
      review_status: "NEEDS_REVIEW" | "VERIFIED" | "REJECTED";
      evidence_review_status: "NEEDS_REVIEW" | "VERIFIED" | "REJECTED";
    }>();
    const payrollEvidence = (payrollRows.results ?? []).map((row) => ({
      id: row.id,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      paidDays: row.paid_days,
      baseWageRialHundredths: row.base_wage_rial_hundredths,
      baseWageBasis: row.base_wage_basis,
      reviewStatus: row.review_status,
      evidenceReviewStatus: row.evidence_review_status,
    }));
    const actualPaidBaselinePeriods = verifiedServiceRows.map((row) => {
      const resolution = resolveActualPaidDailyBaseWage(
        { periodStart: row.period_start, periodEnd: row.period_end },
        payrollEvidence,
      );
      return {
        servicePeriodId: row.id,
        insuredDays: row.insured_days,
        ...resolution,
      };
    });
    const actualPaidBaselineEligibleDays = actualPaidBaselinePeriods.reduce(
      (total, row) => total + row.insuredDays, 0,
    );
    const actualPaidBaselineCoveredDays = actualPaidBaselinePeriods.reduce(
      (total, row) => total + (row.dailyBaseWageRialHundredths === null ? 0 : row.insuredDays), 0,
    );
    const actualPaidBaselineMissingDays =
      actualPaidBaselineEligibleDays - actualPaidBaselineCoveredDays;
    const actualPaidBaselineComplete = actualPaidBaselinePeriods.length > 0 &&
      actualPaidBaselinePeriods.every((row) => row.dailyBaseWageRialHundredths !== null);
    if (!(payRows?.count)) blockers.push("NO_VERIFIED_PAYSLIP_PERIODS");
    if (!(payRows?.comparable_count)) blockers.push("NO_VERIFIED_COMPARABLE_BASE_WAGE");

    if (verifiedServiceRows.length === 0) blockers.push("NO_VERIFIED_SOCIAL_SECURITY_PERIODS");
    if ((serviceRows.results ?? []).some((row) => row.review_status === "NEEDS_REVIEW")) {
      blockers.push("UNREVIEWED_SOCIAL_SECURITY_ROWS");
    }

    const annualTrackProfiles = new Map<string, {
      recordedGroup: number;
      expertAssessedGroup: number;
      sourceVersionId: string;
    }>();
    for (const serviceRow of verifiedServiceRows) {
      if (!serviceRow.employment_period_id) {
        blockers.push(`SERVICE_PERIOD_NOT_LINKED_TO_EMPLOYMENT:${serviceRow.id}`);
        continue;
      }
      const startJalaliYear = getJalaliYearFromIsoDate(serviceRow.period_start);
      const endJalaliYear = getJalaliYearFromIsoDate(serviceRow.period_end);
      if (startJalaliYear === null || endJalaliYear === null || endJalaliYear < startJalaliYear) {
        blockers.push(`SERVICE_PERIOD_JALALI_YEAR_UNRESOLVED:${serviceRow.id}`);
        continue;
      }
      if (startJalaliYear !== endJalaliYear) {
        blockers.push(`SERVICE_PERIOD_CROSSES_JALALI_YEAR:${serviceRow.id}`);
        continue;
      }
      for (const track of ["EMPLOYER_HANDBOOK", "NATIONAL_SCHEME"] as const) {
        const trackRows = rows.filter((row) => row.calculation_track === track);
        const matching = trackRows.filter((row) =>
          row.employment_period_id === serviceRow.employment_period_id &&
          wagePeriodContainsInterval(
            { period_start: String(row.period_start), period_end: row.period_end as string | null },
            { period_start: serviceRow.period_start, period_end: serviceRow.period_end },
          ),
        );
        if (matching.length !== 1) {
          blockers.push(`SERVICE_PERIOD_NOT_COVERED_BY_TRACK:${track}:${serviceRow.id}`);
          continue;
        }

        const row = matching[0];
        const sourceVersionId = String(
          track === "EMPLOYER_HANDBOOK" ? row.handbook_version_id : row.national_scheme_version_id,
        );
        const recordedGroup = Number(row.recorded_group);
        const expertAssessedGroup = Number(row.expert_assessed_group);
        if (!sourceVersionId || sourceVersionId === "null" ||
            !Number.isInteger(recordedGroup) || recordedGroup < 1 || recordedGroup > 20 ||
            !Number.isInteger(expertAssessedGroup) || expertAssessedGroup < 1 || expertAssessedGroup > 20) {
          continue;
        }
        for (let year = startJalaliYear; year <= endJalaliYear; year += 1) {
          const key = `${track}:${year}`;
          const profile = { recordedGroup, expertAssessedGroup, sourceVersionId };
          const previous = annualTrackProfiles.get(key);
          if (previous && (
            previous.recordedGroup !== profile.recordedGroup ||
            previous.expertAssessedGroup !== profile.expertAssessedGroup ||
            previous.sourceVersionId !== profile.sourceVersionId
          )) {
            blockers.push(`INTRA_YEAR_TRACK_CHANGE:${track}:${year}`);
          } else if (!previous) {
            annualTrackProfiles.set(key, profile);
          }
        }
      }
    }

    for (const row of rows) {
      if (row.calculation_track === "EMPLOYER_HANDBOOK") {
        const source = await c.env.DB.prepare(
          `SELECT hv.status, hv.effective_from, hv.effective_to,
                  catalog.employer_id, ewt.review_status, ewt.multiplier_decimal,
                  ewt.base_salary_rial_hundredths
           FROM handbook_versions hv
           JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
           LEFT JOIN employer_wage_tables ewt ON ewt.handbook_version_id = hv.id
           WHERE hv.id = ? LIMIT 1`,
        ).bind(row.handbook_version_id as string).first<{
          status: string; effective_from: string; effective_to: string | null;
          employer_id: string; review_status: string | null; multiplier_decimal: string | null;
          base_salary_rial_hundredths: number | null;
        }>();
        if (!source || source.status !== "APPROVED" || source.review_status !== "VERIFIED" ||
            source.employer_id !== access.assessment.employer_id) {
          blockers.push(`EMPLOYER_SOURCE_NOT_VERIFIED:${String(row.id)}`);
        }
        if (source && (
          source.effective_from > String(row.period_start) ||
          (source.effective_to !== null &&
            (row.period_end === null || row.period_end === undefined ||
             source.effective_to < String(row.period_end)))
        )) {
          blockers.push(`EMPLOYER_SOURCE_OUTSIDE_PERIOD:${String(row.id)}`);
        }
        if (!source?.multiplier_decimal || source.base_salary_rial_hundredths === null || source.base_salary_rial_hundredths <= 0) {
          blockers.push(`EMPLOYER_ANNUAL_COEFFICIENT_OR_BASE_MISSING:${String(row.id)}`);
        }
        const groups = [row.recorded_group, row.expert_assessed_group]
          .filter((value): value is number => Number.isInteger(value));
        if (groups.length === 2) {
          const wageRows = await c.env.DB.prepare(
            `SELECT job_group, base_seniority_rate_hundredths
             FROM employer_wage_table_rows
             WHERE wage_table_id = (
               SELECT id FROM employer_wage_tables WHERE handbook_version_id = ? LIMIT 1
             ) AND job_group IN (?, ?)`,
          ).bind(row.handbook_version_id as string, groups[0], groups[1])
            .all<{ job_group: number; base_seniority_rate_hundredths: number | null }>();
          for (const group of new Set(groups)) {
            const wageRow = (wageRows.results ?? []).find((item) => item.job_group === group);
            if (!wageRow) blockers.push(`EMPLOYER_GROUP_WAGE_ROW_MISSING:${String(row.id)}:${group}`);
            else if (wageRow.base_seniority_rate_hundredths === null) {
              blockers.push(`EMPLOYER_GROUP_SENIORITY_RATE_MISSING:${String(row.id)}:${group}`);
            }
          }
        }
      } else {
        const sourceVersionId = String(row.national_scheme_version_id);
        const source = await c.env.DB.prepare(
          `SELECT wsv.data_status, wsv.structured_data_json, wsv.effective_from, wsv.effective_to,
                  wsv.source_document_id, source_document.review_status AS source_document_review_status,
                  ws.source_type
           FROM wage_source_versions wsv
           JOIN wage_sources ws ON ws.id = wsv.source_id
           LEFT JOIN documents source_document ON source_document.id = wsv.source_document_id
           WHERE wsv.id = ? LIMIT 1`,
        ).bind(sourceVersionId).first<{
          data_status: string;
          structured_data_json: string | null;
          effective_from: string;
          effective_to: string | null;
          source_document_id: string | null;
          source_document_review_status: string | null;
          source_type: string;
        }>();
        if (!source || source.source_type !== "NATIONAL_SCHEME" ||
            source.data_status !== "VERIFIED") {
          blockers.push(`NATIONAL_SOURCE_NOT_VERIFIED:${String(row.id)}`);
          continue;
        }
        if (!source.source_document_id || source.source_document_review_status !== "VERIFIED") {
          blockers.push(`NATIONAL_SOURCE_DOCUMENT_NOT_VERIFIED:${String(row.id)}`);
        }
        if (source.effective_from > String(row.period_start) ||
            (source.effective_to !== null &&
              (row.period_end === null || row.period_end === undefined ||
               source.effective_to < String(row.period_end)))) {
          blockers.push(`NATIONAL_SOURCE_OUTSIDE_PERIOD:${String(row.id)}`);
        }
        if (source.structured_data_json === null) {
          blockers.push(`NATIONAL_SOURCE_DATA_MISSING:${String(row.id)}`);
          continue;
        }

        let parsedNationalSource: ReturnType<typeof parseNationalWageSource>;
        try {
          parsedNationalSource = parseNationalWageSource(JSON.parse(source.structured_data_json));
        } catch {
          parsedNationalSource = { ok: false, issues: ["structured_data_json is not valid JSON"] };
        }
        if (!parsedNationalSource.ok) {
          blockers.push(`NATIONAL_SOURCE_DATA_INVALID:${String(row.id)}`);
          continue;
        }

        const nationalSource: NationalWageSourceV1 = parsedNationalSource.data;
        for (const [profileKey, profile] of annualTrackProfiles) {
          if (!profileKey.startsWith("NATIONAL_SCHEME:") ||
              profile.sourceVersionId !== sourceVersionId) continue;
          const year = Number(profileKey.slice("NATIONAL_SCHEME:".length));
          const yearRule = nationalSource.annualRules.find((item) => item.jalaliYear === year);
          if (!yearRule) {
            blockers.push(`NATIONAL_SOURCE_YEAR_MISSING:${String(row.id)}:${year}`);
            continue;
          }
          for (const group of new Set([profile.recordedGroup, profile.expertAssessedGroup])) {
            if (getNationalDailyJobWageRialHundredths(nationalSource, year, group) === null) {
              blockers.push(`NATIONAL_GROUP_WAGE_MISSING:${String(row.id)}:${year}:${group}`);
            }
            if (getNationalBaseSeniorityRialHundredths(nationalSource, year, group) === null) {
              blockers.push(`NATIONAL_GROUP_SENIORITY_MISSING:${String(row.id)}:${year}:${group}`);
            }
          }
        }

        if (nationalSource.annualRules.some((item) => item.jalaliYear === 1399)) {
          const h1Start = "2020-03-20";
          const h1End = "2020-06-20";
          const h1ServiceRows = verifiedServiceRows.filter((serviceRow) =>
            serviceRow.period_start <= h1End && serviceRow.period_end >= h1Start &&
            rows.some((periodRow) =>
              periodRow.calculation_track === "NATIONAL_SCHEME" &&
              String(periodRow.national_scheme_version_id) === sourceVersionId &&
              periodRow.employment_period_id === serviceRow.employment_period_id &&
              wagePeriodContainsInterval(
                { period_start: String(periodRow.period_start), period_end: periodRow.period_end as string | null },
                { period_start: serviceRow.period_start, period_end: serviceRow.period_end },
              ),
            ),
          );
          for (const serviceRow of h1ServiceRows) {
            const crossesH1Boundary = serviceRow.period_start < "2020-06-21" &&
              serviceRow.period_end >= "2020-06-21";
            if (crossesH1Boundary) {
              blockers.push(`NATIONAL_1399_H1_SPLIT_REQUIRED:${serviceRow.id}`);
              continue;
            }
            const profile = [...annualTrackProfiles.entries()].find(([key, value]) =>
              key === "NATIONAL_SCHEME:1399" && value.sourceVersionId === sourceVersionId,
            )?.[1];
            if (!profile) continue;
            if (!nationalSource.annualRules.find((item) => item.jalaliYear === 1399)?.firstQuarter1399) {
              blockers.push(`NATIONAL_1399_H1_RULE_MISSING:${String(row.id)}`);
              continue;
            }
            for (const group of new Set([profile.recordedGroup, profile.expertAssessedGroup])) {
              if (getNationalDailyJobWageRialHundredths(nationalSource, 1399, group, true) === null ||
                  getNationalBaseSeniorityRialHundredths(nationalSource, 1399, group, true) === null) {
                blockers.push(`NATIONAL_1399_H1_GROUP_DATA_MISSING:${String(row.id)}:${group}`);
              }
            }
          }
        }
      }
    }

    return c.json({
      assessmentId,
      dataReady: blockers.length === 0,
      blockers: [...new Set(blockers)],
      actualPaidBaseline: {
        complete: actualPaidBaselineComplete,
        eligibleInsuredDays: actualPaidBaselineEligibleDays,
        coveredInsuredDays: actualPaidBaselineCoveredDays,
        missingInsuredDays: actualPaidBaselineMissingDays,
        periods: actualPaidBaselinePeriods.map((row) => ({
          servicePeriodId: row.servicePeriodId,
          dailyBaseWageRialHundredths: row.dailyBaseWageRialHundredths,
          coverageCalendarDays: row.coverageCalendarDays,
          missingCalendarDays: row.missingCalendarDays,
          usedPayPeriodIds: row.usedPayPeriodIds,
          warnings: row.warnings,
        })),
      },
      calculationExecutionAvailable: true,
      message: "موتور اجرای دو مسیر محاسباتی فعال است؛ فقط پس از رفع موانع و تأیید منابع، اجرای محاسبه امکان‌پذیر خواهد بود.",
    });
  });
}
