import { Hono } from "hono";
import { PASSWORD_ITERATIONS } from "./auth-constants";
import { z } from "zod";
import { normalizeEmployerNameForDuplicateDetection } from "./employer-workbook";
import { registerCaseWageAssessmentRoutes } from "./case-wage-assessments";
import {
  checkLoginLimit,
  clearLoginFailures,
  createSession,
  expiredSessionCookie,
  getSessionUser,
  getCanonicalPasswordIdentifier,
  getDummyPasswordSalt,
  hashPasswordVerifier,
  isValidAuthPepper,
  isValidPasswordMaterial,
  recordLoginFailure,
  revokeSession,
  sessionCookie,
  verifyBootstrapSecret,
  verifyLoginProof,
  type AuthBindings,
} from "./auth";

type Variables = {
  requestId: string;
};

const app = new Hono<{ Bindings: AuthBindings; Variables: Variables }>();

app.use("/api/auth/*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store, max-age=0");
  c.header("Pragma", "no-cache");
});

export const createCaseSchema = z.object({
  caseNumber: z.string().trim().min(1).max(100),
  authorityName: z.string().trim().min(2).max(200),
  authorityBranch: z.string().trim().max(200).optional(),
  employerId: z.string().uuid().optional(),
  caseSubject: z.string().trim().max(1000).optional(),
  appointmentDate: z.iso.date().optional(),
  dueDate: z.iso.date().optional(),
}).strict().refine(
  (input) => !input.appointmentDate || !input.dueDate || input.dueDate >= input.appointmentDate,
  { path: ["dueDate"], message: "Due date must not precede the appointment date." },
);

export const createQuestionSchema = z.object({
  questionText: z.string().trim().min(5).max(5000),
}).strict();

export const respondQuestionSchema = z.object({
  responseText: z.string().trim().min(1).max(10000),
}).strict();

export const createCasePartySchema = z.discriminatedUnion("partyType", [
  z.object({
    partyType: z.literal("PERSON"),
    partyRole: z.enum(["CLAIMANT", "RESPONDENT", "THIRD_PARTY", "OTHER"]),
    displayName: z.string().trim().min(2).max(200),
    workerId: z.string().uuid().optional(),
    createWorkerRecord: z.boolean().optional(),
    birthDate: z.iso.date().optional(),
  }).strict().superRefine((input, ctx) => {
    if (input.workerId && input.createWorkerRecord) {
      ctx.addIssue({ code: "custom", message: "Choose an existing worker or create a new worker record, not both.", path: ["workerId"] });
    }
    if (input.birthDate && !input.createWorkerRecord) {
      ctx.addIssue({ code: "custom", message: "Birth date can only be supplied when creating a worker record.", path: ["birthDate"] });
    }
  }),
  z.object({
    partyType: z.literal("ORGANIZATION"),
    partyRole: z.enum(["CLAIMANT", "RESPONDENT", "THIRD_PARTY", "OTHER"]),
    displayName: z.string().trim().min(2).max(200),
    employerId: z.string().uuid().optional(),
    createEmployerRecord: z.boolean().optional(),
  }).strict().superRefine((input, ctx) => {
    if (input.employerId && input.createEmployerRecord) {
      ctx.addIssue({ code: "custom", message: "Choose an existing employer or create a new employer record, not both.", path: ["employerId"] });
    }
  }),
]);

export const createInvitationSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  mobile: z.string().trim().regex(/^\+[1-9][0-9]{7,14}$/).optional(),
  roleCode: z.enum(["EXPERT", "REVIEWER"]),
}).strict().refine(
  (value) => Boolean(value.email || value.mobile),
  { path: ["email"], message: "An email address or international mobile number is required." },
);

const passwordMaterialSchema = z.object({
  salt: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
}).strict().refine((material) => isValidPasswordMaterial(material.salt, material.verifier));

export const bootstrapSaltSchema = z.object({
  email: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  ),
  mobile: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().trim().regex(/^\+?[0-9]{8,20}$/).optional(),
  ),
}).strict().refine((value) => Boolean(value.email || value.mobile));

export const adminPasswordSaltSchema = z.union([
  z.object({
    userId: z.string().uuid(),
  }).strict(),
  bootstrapSaltSchema,
]);

export const createAdminUserSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  email: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  ),
  mobile: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().trim().regex(/^\+?[0-9]{8,20}$/).optional(),
  ),
  roleCode: z.enum(["EXPERT", "REVIEWER"]),
  salt: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
}).strict().refine(
  (value) => Boolean(value.email || value.mobile) && isValidPasswordMaterial(value.salt, value.verifier),
  { path: ["email"], message: "An email address or mobile number and valid password material are required." },
);

export const acceptInvitationSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  salt: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
}).strict().refine((material) => isValidPasswordMaterial(material.salt, material.verifier));

export const createCaseAssignmentSchema = z.object({
  userId: z.string().uuid(),
  assignmentRole: z.enum(["LEAD_EXPERT", "CONTRIBUTOR", "REVIEWER"]),
}).strict();


const employerProfileSchema = z.object({
  legalName: z.string().trim().min(2).max(200),
  nationalId: z.string().trim().max(32).optional(),
  registrationNumber: z.string().trim().max(80).optional(),
  employerType: z.string().trim().max(100).optional(),
  province: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  address: z.string().trim().max(1000).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "UNDER_REVIEW"]).optional(),
}).strict();

const employerWageDecimalSchema = z.string().regex(/^(?:0|[1-9][0-9]{0,12})(?:\.[0-9]{1,2})?$/).max(16);
const employerWageRowSchema = z.object({
  sourceRowNumber: z.number().int().positive().max(100000),
  jobGroup: z.number().int().positive().max(500),
  baseSeniorityRate: employerWageDecimalSchema.nullable(),
  jobWageRial: employerWageDecimalSchema,
  seniorityPoints: z.number().int().nonnegative().max(100000).nullable(),
  rowMultiplier: employerWageDecimalSchema.nullable(),
  rowBaseSalaryRial: employerWageDecimalSchema.nullable(),
}).strict();

const employerWageSheetSchema = z.object({
  sheetName: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(500),
  employerNameInSheet: z.string().trim().min(2).max(200).nullable(),
  versionLabel: z.string().regex(/^\d{4}$/),
  effectiveFromJalali: z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/),
  effectiveFrom: z.iso.date(),
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
  multiplier: employerWageDecimalSchema.nullable(),
  baseSalaryRial: employerWageDecimalSchema.nullable(),
  rows: z.array(employerWageRowSchema).min(1).max(500),
  warnings: z.array(z.string().max(500)).max(100),
}).strict().superRefine((sheet, ctx) => {
  if (sheet.versionLabel !== sheet.effectiveFromJalali.slice(0, 4)) {
    ctx.addIssue({ code: "custom", message: "Version year must match the Jalali effective date.", path: ["versionLabel"] });
  }
  const groups = new Set<number>();
  for (const row of sheet.rows) {
    if (groups.has(row.jobGroup)) {
      ctx.addIssue({ code: "custom", message: "Duplicate job group in a sheet.", path: ["rows"] });
      break;
    }
    groups.add(row.jobGroup);
  }
});

export const employerImportSchema = z.object({
  employerId: z.string().uuid().optional(),
  employer: employerProfileSchema,
  originalFilename: z.string().trim().min(1).max(255).regex(/\.xlsx$/i),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/),
  confirmEmployerMismatch: z.boolean(),
  sheets: z.array(employerWageSheetSchema).min(1).max(20),
}).strict().superRefine((input, ctx) => {
  const years = new Set<string>();
  const sheetNames = new Set<string>();
  let totalRows = 0;
  for (const sheet of input.sheets) {
    totalRows += sheet.rows.length;
    if (sheetNames.has(sheet.sheetName)) {
      ctx.addIssue({ code: "custom", message: "Duplicate sheet name.", path: ["sheets"] });
      break;
    }
    sheetNames.add(sheet.sheetName);
    if (years.has(sheet.versionLabel)) {
      ctx.addIssue({ code: "custom", message: "Duplicate effective year in workbook.", path: ["sheets"] });
      break;
    }
    years.add(sheet.versionLabel);
    const expectedDate = jalaliDateToGregorianIso(sheet.effectiveFromJalali);
    if (!expectedDate || expectedDate !== sheet.effectiveFrom) {
      ctx.addIssue({ code: "custom", message: "Gregorian and Jalali effective dates do not match.", path: ["sheets"] });
      break;
    }
  }
  if (totalRows > 800) {
    ctx.addIssue({ code: "custom", message: "A workbook may contain at most 800 wage rows in one import.", path: ["sheets"] });
  }

});

export const employerManualWageVersionSchema = z.object({
  versionLabel: z.string().regex(/^\d{4}$/),
  effectiveFromJalali: z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/),
  multiplier: employerWageDecimalSchema.nullable(),
  baseSalaryRial: employerWageDecimalSchema.nullable(),
  rows: z.array(employerWageRowSchema).min(1).max(500),
}).strict().superRefine((input, ctx) => {
  const effectiveFrom = jalaliDateToGregorianIso(input.effectiveFromJalali);
  if (!effectiveFrom || input.versionLabel !== input.effectiveFromJalali.slice(0, 4)) {
    ctx.addIssue({ code: "custom", message: "Version year and Jalali effective date must match.", path: ["effectiveFromJalali"] });
  }
  const groups = new Set<number>();
  for (const [index, row] of input.rows.entries()) {
    if (row.jobWageRial === "0") {
      ctx.addIssue({ code: "custom", message: "Daily job wage must be greater than zero.", path: ["rows", index, "jobWageRial"] });
    }
    if (groups.has(row.jobGroup)) {
      ctx.addIssue({ code: "custom", message: "Duplicate job group.", path: ["rows", index, "jobGroup"] });
    }
    groups.add(row.jobGroup);
  }
});

function isJalaliLeapYear(year: number): boolean {
  const epBase = year - (year >= 0 ? 474 : 473);
  const epYear = 474 + (((epBase % 2820) + 2820) % 2820);
  return (((epYear + 38) * 682) % 2816) < 682;
}

function jalaliDateToGregorianIso(value: string): string | null {
  const match = value.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxDay = month <= 6 ? 31 : month <= 11 ? 30 : (isJalaliLeapYear(year) ? 30 : 29);
  if (year < 1200 || year > 1600 || month < 1 || month > 12 ||
      day < 1 || day > maxDay) return null;

  const jy = year + 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) + day;
  days += month < 7 ? (month - 1) * 31 : (month - 7) * 30 + 186;
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor((days - 1) / 36524);
    days %= 36524;
    if (days >= 365) days += 1;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = gy % 4 === 0 && (gy % 100 !== 0 || gy % 400 === 0);
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  while (gm <= 12 && gd > monthLengths[gm - 1]) {
    gd -= monthLengths[gm - 1];
    gm += 1;
  }
  return gm > 12 ? null : `${String(gy).padStart(4, "0")}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}`;
}

function previousIsoDate(value: string): string {
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return new Date(time - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function rialDecimalToHundredths(value: string | null): number | null {
  if (value === null) return null;
  const [whole, fraction = ""] = value.split(".");
  const scaled = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
  if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Rial amount exceeds the safe integer range.");
  }
  return Number(scaled);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function readBoundedJson(
  rawRequest: Request,
  maxBytes: number,
): Promise<{ ok: true; body: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const contentLength = Number(rawRequest.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, status: 413, error: "IMPORT_TOO_LARGE" };
  }
  let text: string;
  try {
    text = await rawRequest.text();
  } catch {
    return { ok: false, status: 400, error: "INVALID_REQUEST" };
  }
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return { ok: false, status: 413, error: "IMPORT_TOO_LARGE" };
  }
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "INVALID_REQUEST" };
  }
}

async function getRoleCodes(db: D1Database, userId: string): Promise<Set<string>> {
  const result = await db.prepare(
    "SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?",
  ).bind(userId).all<{ code: string }>();
  return new Set((result.results ?? []).map((row) => row.code));
}

function createInvitationToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

async function getCaseAccess(
  db: D1Database,
  userId: string,
  isAdmin: boolean,
  caseId: string,
): Promise<{ status: string; canRead: boolean; canWrite: boolean } | null> {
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


app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);

  await next();

  c.header("X-Request-Id", requestId);
  c.header("Content-Security-Policy", "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; frame-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; upgrade-insecure-requests");
  c.header("Strict-Transport-Security", "max-age=31536000");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  c.header("X-Permitted-Cross-Domain-Policies", "none");
  c.header("Cache-Control", "no-store");
});

app.use("/api/*", async (c, next) => {
  const origin = c.req.header("Origin");
  const allowedOrigins = new Set(
    (c.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );

  if (origin) {
    if (!allowedOrigins.has(origin)) {
      return c.json({ error: "ORIGIN_NOT_ALLOWED" }, 403);
    }

    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Credentials", "true");
    c.header("Vary", "Origin");
  }

  if (c.req.method === "OPTIONS") {
    c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id");
    c.header("Access-Control-Max-Age", "600");
    return c.body(null, 204);
  }

  await next();
});

function hasFullOperationalAccess(roles: Set<string>): boolean {
  return roles.has("SYSTEM_ADMIN") || roles.has("EXPERT");
}

app.get("/", (c) =>
  c.json({
    service: "kardad",
    status: "scaffold",
    message: "API foundation is running; business workflows are not enabled yet.",
  }),
);

app.get("/api/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    return c.json({
      status: "ok",
      database: "connected",
      requestId: c.get("requestId"),
    });
  } catch {
    return c.json(
      {
        status: "degraded",
        database: "unavailable",
        requestId: c.get("requestId"),
      },
      503,
    );
  }
});

// One-time, server-to-server bootstrap. Set BOOTSTRAP_SECRET as a Worker secret,
// call without an Origin header, and remove the secret after the first administrator is created.
app.post("/api/auth/bootstrap/salt", async (c) => {
  if (c.req.header("Origin")) return c.json({ error: "BOOTSTRAP_SERVER_ONLY" }, 403);
  const suppliedSecret = c.req.header("X-Kardad-Bootstrap-Secret") ?? "";
  if (!(await verifyBootstrapSecret(suppliedSecret, c.env.BOOTSTRAP_SECRET))) {
    return c.json({ error: "BOOTSTRAP_UNAVAILABLE" }, 404);
  }
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }
  let body: unknown;
  try { body = await c.req.json(); }
  catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const parsed = bootstrapSaltSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);
  const identifier = parsed.data.email || parsed.data.mobile!;
  const salt = await getDummyPasswordSalt(identifier, c.env.AUTH_PEPPER);
  return c.json({ salt, iterations: PASSWORD_ITERATIONS, algorithm: "PBKDF2-SHA-256" });
});

app.post("/api/auth/bootstrap", async (c) => {
  if (c.req.header("Origin")) return c.json({ error: "BOOTSTRAP_SERVER_ONLY" }, 403);
  const suppliedSecret = c.req.header("X-Kardad-Bootstrap-Secret") ?? "";
  if (!(await verifyBootstrapSecret(suppliedSecret, c.env.BOOTSTRAP_SECRET))) {
    return c.json({ error: "BOOTSTRAP_UNAVAILABLE" }, 404);
  }
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }

  let body: unknown;
  try { body = await c.req.json(); }
  catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const input = body as Record<string, unknown>;
  const displayName = typeof input.displayName === "string" ? input.displayName.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const mobile = typeof input.mobile === "string" ? input.mobile.trim() : "";
  const material = passwordMaterialSchema.safeParse({ salt: input.salt, verifier: input.verifier });
  if (
    Object.prototype.hasOwnProperty.call(input, "password") ||
    displayName.length < 2 || displayName.length > 120 ||
    (!email && !mobile) ||
    (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) ||
    (mobile && !/^\+?[0-9]{8,20}$/.test(mobile)) ||
    !material.success ||
    !isValidPasswordMaterial(material.data.salt, material.data.verifier)
  ) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const passwordIdentifier = email || mobile;
  const expectedSalt = await getDummyPasswordSalt(passwordIdentifier, c.env.AUTH_PEPPER);
  if (material.data.salt !== expectedSalt) {
    return c.json({ error: "VALIDATION_FAILED" }, 422);
  }

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPasswordVerifier(
    userId, material.data.salt, material.data.verifier, c.env.AUTH_PEPPER,
  );
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO system_bootstrap (id, completed_by, completed_at) SELECT 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)",
      ).bind(userId, now),
      c.env.DB.prepare(
        "INSERT INTO users (id, email, mobile, display_name, password_hash, status, created_at, updated_at) SELECT ?, ?, ?, ?, ?, 'ACTIVE', ?, ? WHERE EXISTS (SELECT 1 FROM system_bootstrap WHERE id = 1 AND completed_by = ?)",
      ).bind(userId, email || null, mobile || null, displayName, passwordHash, now, now, userId),
      c.env.DB.prepare(
        "INSERT INTO user_roles (user_id, role_id, granted_at) SELECT ?, id, ? FROM roles WHERE code = 'SYSTEM_ADMIN'",
      ).bind(userId, now),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'AUTH_BOOTSTRAP', 'USER', ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), userId, userId, JSON.stringify({ role: "SYSTEM_ADMIN" }), c.get("requestId"), now),
    ]);
  } catch {
    return c.json({ error: "BOOTSTRAP_ALREADY_USED_OR_CONFLICT" }, 409);
  }
  const token = await createSession(c.env.DB, userId, c.req.raw);
  c.header("Set-Cookie", sessionCookie(token));
  return c.json({
    user: { id: userId, email: email || null, mobile: mobile || null, displayName },
    message: "Administrator created. Remove BOOTSTRAP_SECRET from the Worker environment now.",
  }, 201);
});

app.post("/api/auth/salt", async (c) => {
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }
  let body: unknown;
  try { body = await c.req.json(); }
  catch { return c.json({ error: "INVALID_CREDENTIALS" }, 401); }
  const parsed = z.object({ identifier: z.string().trim().min(1).max(254) }).strict().safeParse(body);
  if (!parsed.success) return c.json({ error: "INVALID_CREDENTIALS" }, 401);

  const identifier = parsed.data.identifier;
  const normalized = identifier.includes("@") ? identifier.toLowerCase() : identifier;
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
  const limit = await checkLoginLimit(c.env.DB, normalized, ip);
  if (limit.blocked) return c.json({ error: "TOO_MANY_ATTEMPTS" }, 429, { "Retry-After": "900" });

  const now = new Date();
  const nowIso = now.toISOString();
  const ipWindow = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
  await c.env.DB.prepare(
    "DELETE FROM auth_login_challenges WHERE expires_at <= ?",
  ).bind(nowIso).run();
  const activeChallenges = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM auth_login_challenges WHERE identifier_hash = ? AND created_at > ?",
  ).bind(limit.key, ipWindow).first<{ count: number }>();
  if ((activeChallenges?.count ?? 0) >= 6) {
    return c.json({ error: "TOO_MANY_ATTEMPTS" }, 429, { "Retry-After": "120" });
  }

  const user = await c.env.DB.prepare(
    "SELECT id, email, mobile, status FROM users WHERE lower(email) = ? OR mobile = ? LIMIT 1",
  ).bind(normalized, identifier).first<{
    id: string; email: string | null; mobile: string | null; status: string;
  }>();
  // Accounts with both email and mobile use the same canonical password salt
  // for either login alias. Unknown identifiers still receive a deterministic
  // pepper-derived dummy salt, so repeated requests do not reveal account state.
  const passwordIdentifier = user?.status === "ACTIVE"
    ? getCanonicalPasswordIdentifier(user.email, user.mobile, normalized)
    : normalized;
  const salt = await getDummyPasswordSalt(passwordIdentifier, c.env.AUTH_PEPPER);

  const challengeId = crypto.randomUUID();
  const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
  let nonceBinary = "";
  for (const byte of nonceBytes) nonceBinary += String.fromCharCode(byte);
  const nonce = btoa(nonceBinary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const expiresAt = new Date(now.getTime() + 2 * 60 * 1000).toISOString();
  await c.env.DB.prepare(
    "INSERT INTO auth_login_challenges (id, identifier_hash, user_id, nonce, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(
    challengeId,
    limit.key,
    user?.status === "ACTIVE" ? user.id : null,
    nonce,
    nowIso,
    expiresAt,
  ).run();

  return c.json({
    salt,
    challengeId,
    nonce,
    expiresAt,
    iterations: PASSWORD_ITERATIONS,
    algorithm: "PBKDF2-SHA-256",
  });
});

app.post("/api/auth/login", async (c) => {
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }
  let body: unknown;
  try { body = await c.req.json(); }
  catch { return c.json({ error: "INVALID_CREDENTIALS" }, 401); }
  const parsed = z.object({
    identifier: z.string().trim().min(1).max(254),
    challengeId: z.string().uuid(),
    proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  }).strict().safeParse(body);
  if (!parsed.success) return c.json({ error: "INVALID_CREDENTIALS" }, 401);

  const identifier = parsed.data.identifier;
  const normalized = identifier.includes("@") ? identifier.toLowerCase() : identifier;
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
  const limit = await checkLoginLimit(c.env.DB, normalized, ip);
  if (limit.blocked) return c.json({ error: "TOO_MANY_ATTEMPTS" }, 429, { "Retry-After": "900" });

  const now = new Date().toISOString();
  const challenge = await c.env.DB.prepare(
    "DELETE FROM auth_login_challenges WHERE id = ? AND identifier_hash = ? AND expires_at > ? RETURNING user_id, nonce",
  ).bind(parsed.data.challengeId, limit.key, now).first<{
    user_id: string | null;
    nonce: string;
  }>();

  const user = challenge?.user_id
    ? await c.env.DB.prepare(
        "SELECT id, email, mobile, display_name, password_hash, status FROM users WHERE id = ? AND status = 'ACTIVE' AND (lower(email) = ? OR mobile = ?) LIMIT 1",
      ).bind(challenge.user_id, normalized, identifier).first<{
        id: string; email: string | null; mobile: string | null;
        display_name: string; password_hash: string | null; status: string;
      }>()
    : null;

  const proofValid = await verifyLoginProof(
    user?.id ?? null,
    user?.password_hash ?? null,
    normalized,
    parsed.data.challengeId,
    challenge?.nonce ?? "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
    parsed.data.proof,
    c.env.AUTH_PEPPER,
  );

  if (!challenge || !user || !proofValid) {
    await recordLoginFailure(c.env.DB, limit.key);
    return c.json({ error: "INVALID_CREDENTIALS" }, 401);
  }

  await clearLoginFailures(c.env.DB, limit.key);
  const token = await createSession(c.env.DB, user.id, c.req.raw);
  await c.env.DB.prepare(
    "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'AUTH_LOGIN', 'USER', ?, ?, ?, ?)",
  ).bind(crypto.randomUUID(), user.id, user.id, JSON.stringify({ method: "pbkdf2-hmac-challenge" }), c.get("requestId"), new Date().toISOString()).run();
  c.header("Set-Cookie", sessionCookie(token));
  return c.json({
    user: { id: user.id, email: user.email, mobile: user.mobile, displayName: user.display_name },
  });
});

app.get("/api/auth/me", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await c.env.DB.prepare(
    "SELECT r.code, r.title_fa FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? ORDER BY r.code",
  ).bind(user.id).all<{ code: string; title_fa: string }>();
  return c.json({
    user: {
      id: user.id,
      email: user.email,
      mobile: user.mobile,
      displayName: user.display_name,
      roles: roles.results,
    },
  });
});

app.post("/api/auth/logout", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  await revokeSession(c.env.DB, c.req.raw);
  if (user) {
    await c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'AUTH_LOGOUT', 'USER', ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), user.id, user.id, JSON.stringify({ method: "session" }), c.get("requestId"), new Date().toISOString()).run();
  }
  c.header("Set-Cookie", expiredSessionCookie());
  return c.json({ success: true });
});


app.get("/api/admin/users", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!roleCodes.has("SYSTEM_ADMIN")) return c.json({ error: "FORBIDDEN" }, 403);

  const result = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.email, u.mobile, u.status, u.created_at,
            r.code AS role_code, r.title_fa AS role_title
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     ORDER BY u.created_at DESC, u.display_name ASC`,
  ).all<{
    id: string;
    display_name: string;
    email: string | null;
    mobile: string | null;
    status: string;
    created_at: string;
    role_code: string | null;
    role_title: string | null;
  }>();

  const byId = new Map<string, {
    id: string; displayName: string; email: string | null; mobile: string | null;
    status: string; createdAt: string; roles: { code: string; title: string }[];
  }>();
  for (const row of result.results ?? []) {
    let item = byId.get(row.id);
    if (!item) {
      item = {
        id: row.id,
        displayName: row.display_name,
        email: row.email,
        mobile: row.mobile,
        status: row.status,
        createdAt: row.created_at,
        roles: [],
      };
      byId.set(row.id, item);
    }
    if (row.role_code && row.role_title) item.roles.push({ code: row.role_code, title: row.role_title });
  }
  return c.json({ users: Array.from(byId.values()) });
});

app.post("/api/admin/users/password-salt", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!roleCodes.has("SYSTEM_ADMIN")) return c.json({ error: "FORBIDDEN" }, 403);
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = adminPasswordSaltSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  let canonicalIdentifier = "";
  if ("userId" in parsed.data) {
    const target = await c.env.DB.prepare(
      "SELECT id, email, mobile FROM users WHERE id = ? LIMIT 1",
    ).bind(parsed.data.userId).first<{ id: string; email: string | null; mobile: string | null }>();
    if (!target) return c.json({ error: "USER_NOT_FOUND" }, 404);
    canonicalIdentifier = getCanonicalPasswordIdentifier(target.email, target.mobile, "");
  } else {
    canonicalIdentifier = getCanonicalPasswordIdentifier(parsed.data.email, parsed.data.mobile, "");
  }
  if (!canonicalIdentifier) return c.json({ error: "VALIDATION_FAILED" }, 422);

  return c.json({
    salt: await getDummyPasswordSalt(canonicalIdentifier, c.env.AUTH_PEPPER),
    iterations: PASSWORD_ITERATIONS,
    algorithm: "PBKDF2-SHA-256",
  });
});

app.post("/api/admin/users", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!roleCodes.has("SYSTEM_ADMIN")) return c.json({ error: "FORBIDDEN" }, 403);
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = createAdminUserSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const email = parsed.data.email ?? null;
  const mobile = parsed.data.mobile ?? null;
  const canonicalIdentifier = getCanonicalPasswordIdentifier(email, mobile, "");
  if (!canonicalIdentifier) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const expectedSalt = await getDummyPasswordSalt(canonicalIdentifier, c.env.AUTH_PEPPER);
  if (parsed.data.salt !== expectedSalt) {
    return c.json({ error: "VALIDATION_FAILED" }, 422);
  }

  const existing = await c.env.DB.prepare(
    "SELECT id FROM users WHERE (? IS NOT NULL AND lower(email) = ?) OR (? IS NOT NULL AND mobile = ?) LIMIT 1",
  ).bind(email, email, mobile, mobile).first<{ id: string }>();
  if (existing) return c.json({ error: "USER_ALREADY_EXISTS" }, 409);

  const role = await c.env.DB.prepare(
    "SELECT id, code, title_fa FROM roles WHERE code = ? LIMIT 1",
  ).bind(parsed.data.roleCode).first<{ id: string; code: string; title_fa: string }>();
  if (!role) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPasswordVerifier(
    userId,
    parsed.data.salt,
    parsed.data.verifier,
    c.env.AUTH_PEPPER,
  );

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO users (id, email, mobile, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)",
      ).bind(userId, email, mobile, parsed.data.displayName, passwordHash, now, now),
      c.env.DB.prepare(
        "INSERT INTO user_roles (user_id, role_id, granted_at) VALUES (?, ?, ?)",
      ).bind(userId, role.id, now),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'ADMIN_USER_CREATED', 'USER', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        userId,
        JSON.stringify({ roleCode: role.code, email, mobile }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "USER_ALREADY_EXISTS" }, 409);
  }

  return c.json({
    user: {
      id: userId,
      displayName: parsed.data.displayName,
      email,
      mobile,
      status: "ACTIVE",
      createdAt: now,
      roles: [{ code: role.code, title: role.title_fa }],
    },
  }, 201);
});

app.put("/api/admin/users/:userId/password", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!roleCodes.has("SYSTEM_ADMIN")) return c.json({ error: "FORBIDDEN" }, 403);
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }

  const parsedUserId = z.string().uuid().safeParse(c.req.param("userId"));
  if (!parsedUserId.success) return c.json({ error: "INVALID_REQUEST" }, 400);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = passwordMaterialSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const target = await c.env.DB.prepare(
    "SELECT id, email, mobile, display_name, status FROM users WHERE id = ? LIMIT 1",
  ).bind(parsedUserId.data).first<{
    id: string;
    email: string | null;
    mobile: string | null;
    display_name: string;
    status: string;
  }>();
  if (!target) return c.json({ error: "USER_NOT_FOUND" }, 404);

  const canonicalIdentifier = getCanonicalPasswordIdentifier(target.email, target.mobile, "");
  if (!canonicalIdentifier) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const expectedSalt = await getDummyPasswordSalt(canonicalIdentifier, c.env.AUTH_PEPPER);
  if (parsed.data.salt !== expectedSalt) {
    return c.json({ error: "VALIDATION_FAILED" }, 422);
  }

  const now = new Date().toISOString();
  const passwordHash = await hashPasswordVerifier(
    target.id,
    parsed.data.salt,
    parsed.data.verifier,
    c.env.AUTH_PEPPER,
  );

  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
    ).bind(passwordHash, now, target.id),
    c.env.DB.prepare(
      "UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL",
    ).bind(now, target.id),
    c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'ADMIN_USER_PASSWORD_UPDATED', 'USER', ?, ?, ?, ?)",
    ).bind(
      crypto.randomUUID(),
      user.id,
      target.id,
      JSON.stringify({ selfReset: target.id === user.id }),
      c.get("requestId"),
      now,
    ),
  ]);

  if (target.id === user.id) {
    const freshToken = await createSession(c.env.DB, user.id, c.req.raw);
    c.header("Set-Cookie", sessionCookie(freshToken));
  }

  return c.json({
    userId: target.id,
    updatedAt: now,
  });
});

app.get("/api/admin/invitations", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!roleCodes.has("SYSTEM_ADMIN")) return c.json({ error: "FORBIDDEN" }, 403);

  const result = await c.env.DB.prepare(
    `SELECT i.id, i.email, i.mobile, i.display_name, i.role_code, i.expires_at,
            i.created_at, u.display_name AS invited_by_name
     FROM user_invitations i
     JOIN users u ON u.id = i.invited_by
     WHERE i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?
     ORDER BY i.created_at DESC`,
  ).bind(new Date().toISOString()).all();
  return c.json({ invitations: result.results ?? [] });
});

app.post("/api/admin/invitations", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!roleCodes.has("SYSTEM_ADMIN")) return c.json({ error: "FORBIDDEN" }, 403);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = createInvitationSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);
  const input = parsed.data;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + 72 * 60 * 60 * 1000).toISOString();

  const existingUser = await c.env.DB.prepare(
    `SELECT id FROM users
     WHERE (? IS NOT NULL AND email = ?) OR (? IS NOT NULL AND mobile = ?)
     LIMIT 1`,
  ).bind(input.email ?? null, input.email ?? null, input.mobile ?? null, input.mobile ?? null)
    .first<{ id: string }>();
  if (existingUser) return c.json({ error: "USER_ALREADY_EXISTS" }, 409);

  await c.env.DB.prepare(
    `UPDATE user_invitations SET revoked_at = ?
     WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= ?
       AND ((? IS NOT NULL AND email = ?) OR (? IS NOT NULL AND mobile = ?))`,
  ).bind(nowIso, nowIso, input.email ?? null, input.email ?? null, input.mobile ?? null, input.mobile ?? null).run();

  const duplicate = await c.env.DB.prepare(
    `SELECT id FROM user_invitations
     WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
       AND ((? IS NOT NULL AND email = ?) OR (? IS NOT NULL AND mobile = ?))
     LIMIT 1`,
  ).bind(nowIso, input.email ?? null, input.email ?? null, input.mobile ?? null, input.mobile ?? null)
    .first<{ id: string }>();
  if (duplicate) return c.json({ error: "INVITATION_ALREADY_ACTIVE" }, 409);

  const token = createInvitationToken();
  const tokenHash = await hashInvitationToken(token);
  const invitationId = crypto.randomUUID();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO user_invitations
         (id, email, mobile, display_name, role_code, token_hash, invited_by, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        invitationId, input.email ?? null, input.mobile ?? null, input.displayName,
        input.roleCode, tokenHash, user.id, expiresAt, nowIso,
      ),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'USER_INVITATION_CREATED', 'USER_INVITATION', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(), user.id, invitationId,
        JSON.stringify({ roleCode: input.roleCode, expiresAt }),
        c.get("requestId"), nowIso,
      ),
    ]);
  } catch {
    return c.json({ error: "INVITATION_CREATION_FAILED" }, 409);
  }

  const inviteUrl = new URL("/", c.req.url);
  inviteUrl.hash = `invite=${token}`;
  return c.json({
    invitation: {
      id: invitationId,
      displayName: input.displayName,
      email: input.email ?? null,
      mobile: input.mobile ?? null,
      roleCode: input.roleCode,
      expiresAt,
    },
    inviteUrl: inviteUrl.toString(),
    delivery: "MANUAL",
  }, 201);
});

app.delete("/api/admin/invitations/:invitationId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!roleCodes.has("SYSTEM_ADMIN")) return c.json({ error: "FORBIDDEN" }, 403);

  const invitationId = c.req.param("invitationId");
  const now = new Date().toISOString();
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE user_invitations SET revoked_at = ?
       WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
    ).bind(now, invitationId),
    c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) SELECT ?, ?, 'USER_INVITATION_REVOKED', 'USER_INVITATION', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM user_invitations WHERE id = ? AND revoked_at = ?)",
    ).bind(
      crypto.randomUUID(), user.id, invitationId, JSON.stringify({ revokedAt: now }),
      c.get("requestId"), now, invitationId, now,
    ),
  ]);
  if (!results[0]?.meta.changes) return c.json({ error: "INVITATION_NOT_FOUND" }, 404);
  return c.json({ invitationId, revokedAt: now });
});

app.post("/api/auth/invitation-salt", async (c) => {
  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }
  let body: unknown;
  try { body = await c.req.json(); }
  catch { return c.json({ error: "INVITATION_INVALID_OR_EXPIRED" }, 404); }
  const parsed = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict().safeParse(body);
  if (!parsed.success) return c.json({ error: "INVITATION_INVALID_OR_EXPIRED" }, 404);

  const tokenHash = await hashInvitationToken(parsed.data.token);
  const invitation = await c.env.DB.prepare(
    `SELECT email, mobile FROM user_invitations
     WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
     LIMIT 1`,
  ).bind(tokenHash, new Date().toISOString()).first<{
    email: string | null; mobile: string | null;
  }>();
  if (!invitation) return c.json({ error: "INVITATION_INVALID_OR_EXPIRED" }, 404);

  const identifier = invitation.email?.toLowerCase() || invitation.mobile || "";
  const salt = await getDummyPasswordSalt(identifier, c.env.AUTH_PEPPER);
  return c.json({ salt, iterations: PASSWORD_ITERATIONS, algorithm: "PBKDF2-SHA-256" });
});

app.post("/api/auth/accept-invitation", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = acceptInvitationSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const tokenHash = await hashInvitationToken(parsed.data.token);
  const now = new Date().toISOString();
  const invitation = await c.env.DB.prepare(
    `SELECT id, email, mobile, display_name, role_code
     FROM user_invitations
     WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
     LIMIT 1`,
  ).bind(tokenHash, now).first<{
    id: string; email: string | null; mobile: string | null; display_name: string; role_code: string;
  }>();
  if (!invitation) return c.json({ error: "INVITATION_INVALID_OR_EXPIRED" }, 404);

  const existingUser = await c.env.DB.prepare(
    `SELECT id FROM users
     WHERE (? IS NOT NULL AND email = ?) OR (? IS NOT NULL AND mobile = ?)
     LIMIT 1`,
  ).bind(invitation.email, invitation.email, invitation.mobile, invitation.mobile).first<{ id: string }>();
  if (existingUser) return c.json({ error: "USER_ALREADY_EXISTS" }, 409);

  if (!isValidAuthPepper(c.env.AUTH_PEPPER)) {
    return c.json({ error: "AUTH_CONFIGURATION_ERROR" }, 503);
  }
  const passwordIdentifier = invitation.email?.toLowerCase() || invitation.mobile || "";
  const expectedSalt = await getDummyPasswordSalt(passwordIdentifier, c.env.AUTH_PEPPER);
  if (parsed.data.salt !== expectedSalt) {
    return c.json({ error: "VALIDATION_FAILED" }, 422);
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashPasswordVerifier(
    userId, parsed.data.salt, parsed.data.verifier, c.env.AUTH_PEPPER,
  );
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE user_invitations SET accepted_at = ?, accepted_user_id = ?
         WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
      ).bind(now, userId, invitation.id, now),
      c.env.DB.prepare(
        `INSERT INTO users (id, email, mobile, display_name, password_hash, status, created_at, updated_at)
         SELECT ?, email, mobile, display_name, ?, 'ACTIVE', ?, ?
         FROM user_invitations
         WHERE id = ? AND accepted_at = ? AND accepted_user_id = ?`,
      ).bind(userId, passwordHash, now, now, invitation.id, now, userId),
      c.env.DB.prepare(
        `INSERT INTO user_roles (user_id, role_id, granted_at)
         SELECT ?, id, ? FROM roles WHERE code = ? AND EXISTS (SELECT 1 FROM users WHERE id = ?)`,
      ).bind(userId, now, invitation.role_code, userId),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) SELECT ?, ?, 'USER_INVITATION_ACCEPTED', 'USER', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)",
      ).bind(
        crypto.randomUUID(), userId, userId,
        JSON.stringify({ invitationId: invitation.id, roleCode: invitation.role_code }),
        c.get("requestId"), now, userId,
      ),
    ]);
  } catch {
    return c.json({ error: "INVITATION_ACCEPTANCE_FAILED" }, 409);
  }

  const created = await c.env.DB.prepare(
    "SELECT id, email, mobile, display_name, status FROM users WHERE id = ? LIMIT 1",
  ).bind(userId).first<{ id: string; email: string | null; mobile: string | null; display_name: string; status: string }>();
  if (!created) return c.json({ error: "INVITATION_ALREADY_USED" }, 409);

  const sessionToken = await createSession(c.env.DB, userId, c.req.raw);
  c.header("Set-Cookie", sessionCookie(sessionToken));
  return c.json({
    user: {
      id: created.id,
      email: created.email,
      mobile: created.mobile,
      displayName: created.display_name,
    },
  }, 201);
});

app.get("/api/admin/assignable-users", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roleCodes)) return c.json({ error: "FORBIDDEN" }, 403);

  const result = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.email, u.mobile, u.status,
            GROUP_CONCAT(r.code, ',') AS role_codes
     FROM users u
     INNER JOIN user_roles ur ON ur.user_id = u.id
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE u.status = 'ACTIVE' AND r.code IN ('EXPERT','REVIEWER')
     GROUP BY u.id, u.display_name, u.email, u.mobile, u.status
     ORDER BY u.display_name ASC`,
  ).all<{ id: string; display_name: string; email: string | null; mobile: string | null; status: string; role_codes: string }>();
  return c.json({
    users: (result.results ?? []).map((row) => ({
      id: row.id,
      displayName: row.display_name,
      email: row.email,
      mobile: row.mobile,
      status: row.status,
      roles: row.role_codes.split(","),
    })),
  });
});

app.get("/api/cases/:caseId/assignments", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roleCodes)) return c.json({ error: "FORBIDDEN" }, 403);

  const caseId = c.req.param("caseId");
  const exists = await c.env.DB.prepare("SELECT id FROM expert_cases WHERE id = ? LIMIT 1")
    .bind(caseId).first<{ id: string }>();
  if (!exists) return c.json({ error: "CASE_NOT_FOUND" }, 404);

  const result = await c.env.DB.prepare(
    `SELECT ca.id, ca.user_id, u.display_name, u.email, u.mobile,
            ca.assignment_role, ca.assigned_at, ca.revoked_at, assigner.display_name AS assigned_by_name
     FROM case_assignments ca
     JOIN users u ON u.id = ca.user_id
     JOIN users assigner ON assigner.id = ca.assigned_by
     WHERE ca.case_id = ?
     ORDER BY ca.revoked_at IS NULL DESC, ca.assigned_at DESC`,
  ).bind(caseId).all();
  return c.json({ assignments: result.results ?? [] });
});

app.post("/api/cases/:caseId/assignments", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roleCodes)) return c.json({ error: "FORBIDDEN" }, 403);

  const caseId = c.req.param("caseId");
  const caseRecord = await c.env.DB.prepare("SELECT status FROM expert_cases WHERE id = ? LIMIT 1")
    .bind(caseId).first<{ status: string }>();
  if (!caseRecord) return c.json({ error: "CASE_NOT_FOUND" }, 404);
  if (caseRecord.status === "FINALIZED" || caseRecord.status === "CLOSED") {
    return c.json({ error: "CASE_READ_ONLY" }, 409);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = createCaseAssignmentSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);
  const input = parsed.data;

  const target = await c.env.DB.prepare(
    `SELECT u.id, u.status, GROUP_CONCAT(r.code, ',') AS role_codes
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.id = ? GROUP BY u.id, u.status LIMIT 1`,
  ).bind(input.userId).first<{ id: string; status: string; role_codes: string | null }>();
  if (!target || target.status !== "ACTIVE") return c.json({ error: "ASSIGNEE_NOT_FOUND" }, 404);

  const targetRoles = new Set((target.role_codes ?? "").split(",").filter(Boolean));
  const requiredRole = input.assignmentRole === "REVIEWER" ? "REVIEWER" : "EXPERT";
  if (!targetRoles.has(requiredRole)) return c.json({ error: "ASSIGNEE_ROLE_MISMATCH" }, 422);

  const assignmentId = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    const statements = [];
    if (input.assignmentRole === "LEAD_EXPERT") {
      statements.push(c.env.DB.prepare(
        `UPDATE case_assignments SET revoked_at = ?
         WHERE case_id = ? AND assignment_role = 'LEAD_EXPERT' AND revoked_at IS NULL`,
      ).bind(now, caseId));
      statements.push(c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) SELECT ?, ?, 'CASE_ASSIGNMENT_REVOKED', 'CASE_ASSIGNMENT', ca.id, ?, ?, ? FROM case_assignments ca WHERE ca.case_id = ? AND ca.assignment_role = 'LEAD_EXPERT' AND ca.revoked_at = ?",
      ).bind(
        crypto.randomUUID(), user.id,
        JSON.stringify({ caseId, reason: "LEAD_REASSIGNED", revokedAt: now }),
        c.get("requestId"), now, caseId, now,
      ));
    }
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO case_assignments
         (id, case_id, user_id, assignment_role, assigned_by, assigned_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      ).bind(assignmentId, caseId, input.userId, input.assignmentRole, user.id, now),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CASE_ASSIGNMENT_CREATED', 'CASE_ASSIGNMENT', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(), user.id, assignmentId,
        JSON.stringify({ caseId, assigneeId: input.userId, assignmentRole: input.assignmentRole }),
        c.get("requestId"), now,
      ),
    );
    await c.env.DB.batch(statements);
  } catch {
    return c.json({ error: "CASE_ASSIGNMENT_CONFLICT" }, 409);
  }

  return c.json({ assignmentId, assignmentRole: input.assignmentRole, assignedAt: now }, 201);
});

app.delete("/api/cases/:caseId/assignments/:assignmentId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roleCodes = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roleCodes)) return c.json({ error: "FORBIDDEN" }, 403);

  const caseId = c.req.param("caseId");
  const assignmentId = c.req.param("assignmentId");
  const now = new Date().toISOString();
  const activeAssignment = await c.env.DB.prepare(
    `SELECT ca.assignment_role
     FROM case_assignments ca
     JOIN expert_cases ec ON ec.id = ca.case_id
     WHERE ca.id = ? AND ca.case_id = ? AND ca.revoked_at IS NULL
       AND ec.status NOT IN ('FINALIZED','CLOSED')
     LIMIT 1`,
  ).bind(assignmentId, caseId).first<{ assignment_role: string }>();
  if (!activeAssignment) return c.json({ error: "ACTIVE_ASSIGNMENT_NOT_FOUND" }, 404);
  if (activeAssignment.assignment_role === "LEAD_EXPERT") {
    return c.json({ error: "LEAD_TRANSFER_REQUIRED" }, 409);
  }

  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE case_assignments SET revoked_at = ? WHERE id = ? AND case_id = ? AND revoked_at IS NULL",
    ).bind(now, assignmentId, caseId),
    c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) SELECT ?, ?, 'CASE_ASSIGNMENT_REVOKED', 'CASE_ASSIGNMENT', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM case_assignments WHERE id = ? AND revoked_at = ?)",
    ).bind(
      crypto.randomUUID(), user.id, assignmentId,
      JSON.stringify({ caseId, revokedAt: now }),
      c.get("requestId"), now, assignmentId, now,
    ),
  ]);
  if (!results[0]?.meta.changes) return c.json({ error: "ACTIVE_ASSIGNMENT_NOT_FOUND" }, 404);
  return c.json({ assignmentId, revokedAt: now });
});

app.get("/api/cases", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const limitValue = Number(c.req.query("limit") ?? "25");
  const offsetValue = Number(c.req.query("offset") ?? "0");
  const limit = Number.isInteger(limitValue) ? Math.min(Math.max(limitValue, 1), 100) : 25;
  const offset = Number.isInteger(offsetValue) ? Math.min(Math.max(offsetValue, 0), 10000) : 0;

  const result = hasFullOperationalAccess(roles)
    ? await c.env.DB.prepare(
        "SELECT id, case_number, authority_name, authority_branch, case_subject, received_at, due_date, status, created_at FROM expert_cases ORDER BY received_at DESC LIMIT ? OFFSET ?",
      ).bind(limit, offset).all()
    : await c.env.DB.prepare(
        `SELECT DISTINCT ec.id, ec.case_number, ec.authority_name, ec.authority_branch, ec.case_subject,
                ec.received_at, ec.due_date, ec.status, ec.created_at
         FROM expert_cases ec
         INNER JOIN case_assignments ca ON ca.case_id = ec.id
         WHERE ca.user_id = ? AND ca.revoked_at IS NULL
         ORDER BY ec.received_at DESC LIMIT ? OFFSET ?`,
      ).bind(user.id, limit, offset).all();

  return c.json({ cases: result.results ?? [], limit, offset });
});

app.post("/api/cases", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!roles.has("SYSTEM_ADMIN") && !roles.has("EXPERT")) {
    return c.json({ error: "FORBIDDEN" }, 403);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = createCaseSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const input = parsed.data;
  const caseId = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    const statements = [
      c.env.DB.prepare(
        `INSERT INTO expert_cases
         (id, case_number, authority_name, authority_branch, employer_id, case_subject, appointment_date, received_at, due_date, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`,
      ).bind(
        caseId,
        input.caseNumber,
        input.authorityName,
        input.authorityBranch ?? null,
        input.employerId ?? null,
        input.caseSubject ?? null,
        input.appointmentDate ?? null,
        now,
        input.dueDate ?? null,
        user.id,
        now,
        now,
      ),
    ];
    if (roles.has("EXPERT")) {
      statements.push(c.env.DB.prepare(
        "INSERT INTO case_assignments (id, case_id, user_id, assignment_role, assigned_by, assigned_at) VALUES (?, ?, ?, 'LEAD_EXPERT', ?, ?)",
      ).bind(crypto.randomUUID(), caseId, user.id, user.id, now));
    }
    statements.push(c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CASE_CREATED', 'EXPERT_CASE', ?, ?, ?, ?)",
    ).bind(
      crypto.randomUUID(),
      user.id,
      caseId,
      JSON.stringify({ authorityName: input.authorityName, leadAssignmentRequired: !roles.has("EXPERT") }),
      c.get("requestId"),
      now,
    ));
    await c.env.DB.batch(statements);
  } catch {
    return c.json({ error: "CASE_CREATION_FAILED" }, 409);
  }

  return c.json({ caseId, status: "OPEN", leadAssignmentRequired: !roles.has("EXPERT") }, 201);
});

app.get("/api/cases/:caseId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const record = hasFullOperationalAccess(roles)
    ? await c.env.DB.prepare(
        "SELECT id, case_number, authority_name, authority_branch, employer_id, case_subject, appointment_date, received_at, due_date, status, created_at, updated_at FROM expert_cases WHERE id = ? LIMIT 1",
      ).bind(caseId).first()
    : await c.env.DB.prepare(
        `SELECT DISTINCT ec.id, ec.case_number, ec.authority_name, ec.authority_branch, ec.employer_id,
                ec.case_subject, ec.appointment_date, ec.received_at, ec.due_date, ec.status,
                ec.created_at, ec.updated_at
         FROM expert_cases ec
         INNER JOIN case_assignments ca ON ca.case_id = ec.id
         WHERE ec.id = ? AND ca.user_id = ? AND ca.revoked_at IS NULL LIMIT 1`,
      ).bind(caseId, user.id).first();

  if (!record) return c.json({ error: "CASE_NOT_FOUND" }, 404);
  return c.json({ case: record });
});

app.get("/api/cases/:caseId/questions", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const access = await getCaseAccess(c.env.DB, user.id, hasFullOperationalAccess(roles), caseId);
  if (!access || !access.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);

  const [questionResult, responseResult] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, case_id, question_text, response_text, sort_order, status, created_at
       FROM case_questions WHERE case_id = ? ORDER BY sort_order ASC, created_at ASC`,
    ).bind(caseId).all(),
    c.env.DB.prepare(
      `SELECT r.id, r.question_id, r.revision_number, r.response_text, r.created_at,
              u.display_name AS created_by_name
       FROM case_question_responses r
       INNER JOIN users u ON u.id = r.created_by
       WHERE r.case_id = ? ORDER BY r.question_id ASC, r.revision_number DESC`,
    ).bind(caseId).all(),
  ]);
  const responsesByQuestion: Record<string, unknown[]> = {};
  for (const revision of responseResult.results ?? []) {
    const row = revision as { question_id: string };
    (responsesByQuestion[row.question_id] ??= []).push(revision);
  }
  return c.json({
    questions: questionResult.results ?? [],
    responsesByQuestion,
    canWrite: access.canWrite,
  });
});

app.get("/api/cases/:caseId/parties", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const access = await getCaseAccess(c.env.DB, user.id, hasFullOperationalAccess(roles), caseId);
  if (!access || !access.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);

  const result = await c.env.DB.prepare(
    `SELECT id, case_id, party_type, party_role, display_name, worker_id, employer_id, created_at
     FROM case_parties WHERE case_id = ? ORDER BY party_role ASC, created_at ASC`,
  ).bind(caseId).all();
  return c.json({ parties: result.results ?? [], canWrite: access.canWrite });
});

app.post("/api/cases/:caseId/parties", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const access = await getCaseAccess(c.env.DB, user.id, hasFullOperationalAccess(roles), caseId);
  if (!access || !access.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);
  if (!access.canWrite) return c.json({ error: "FORBIDDEN" }, 403);
  if (access.status === "FINALIZED" || access.status === "CLOSED") {
    return c.json({ error: "CASE_READ_ONLY" }, 409);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = createCasePartySchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const input = parsed.data;
  let workerId: string | null = null;
  let employerId: string | null = null;
  let createWorker = false;
  let createEmployer = false;

  if (input.partyType === "PERSON") {
    if (input.workerId) {
      const worker = await c.env.DB.prepare("SELECT id FROM workers WHERE id = ? LIMIT 1")
        .bind(input.workerId).first<{ id: string }>();
      if (!worker) return c.json({ error: "LINKED_WORKER_NOT_FOUND" }, 422);
      workerId = worker.id;
    } else if (input.createWorkerRecord) {
      workerId = crypto.randomUUID();
      createWorker = true;
    }
  } else {
    if (input.employerId) {
      const employer = await c.env.DB.prepare("SELECT id FROM employers WHERE id = ? LIMIT 1")
        .bind(input.employerId).first<{ id: string }>();
      if (!employer) return c.json({ error: "LINKED_EMPLOYER_NOT_FOUND" }, 422);
      employerId = employer.id;
    } else if (input.createEmployerRecord) {
      const existing = await c.env.DB.prepare(
        "SELECT id FROM employers WHERE lower(trim(legal_name)) = lower(trim(?)) LIMIT 1",
      ).bind(input.displayName).first<{ id: string }>();
      if (existing) {
        employerId = existing.id;
      } else {
        employerId = crypto.randomUUID();
        createEmployer = true;
      }
    }
  }

  const partyId = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements = [];
  if (createWorker && workerId && input.partyType === "PERSON") {
    statements.push(c.env.DB.prepare(
      "INSERT INTO workers (id, full_name, birth_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(workerId, input.displayName, input.birthDate ?? null, now, now));
  }
  if (createEmployer && employerId && input.partyType === "ORGANIZATION") {
    statements.push(c.env.DB.prepare(
      "INSERT INTO employers (id, legal_name, status, created_at, updated_at) VALUES (?, ?, 'ACTIVE', ?, ?)",
    ).bind(employerId, input.displayName, now, now));
  }
  statements.push(c.env.DB.prepare(
    `INSERT INTO case_parties
     (id, case_id, party_type, party_role, display_name, national_id_encrypted, worker_id, employer_id, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
  ).bind(partyId, caseId, input.partyType, input.partyRole, input.displayName, workerId, employerId, now));
  if (workerId) {
    const workerPartyRole = input.partyRole === "CLAIMANT" ? "CLAIMANT" : "OTHER";
    statements.push(c.env.DB.prepare(
      `INSERT INTO case_workers (case_id, worker_id, party_role)
       VALUES (?, ?, ?)
       ON CONFLICT(case_id, worker_id) DO UPDATE SET party_role = excluded.party_role`,
    ).bind(caseId, workerId, workerPartyRole));
  }
  statements.push(c.env.DB.prepare(
    "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CASE_PARTY_CREATED', 'CASE_PARTY', ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(), user.id, partyId,
    JSON.stringify({ caseId, partyType: input.partyType, partyRole: input.partyRole, workerId, employerId, createdWorker: createWorker, createdEmployer: createEmployer }),
    c.get("requestId"), now,
  ));
  try {
    await c.env.DB.batch(statements);
  } catch {
    return c.json({ error: "CASE_PARTY_CREATION_FAILED" }, 409);
  }

  return c.json({ partyId, workerId, employerId, createdWorker: createWorker, createdEmployer: createEmployer }, 201);
});

app.post("/api/cases/:caseId/questions", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const access = await getCaseAccess(c.env.DB, user.id, hasFullOperationalAccess(roles), caseId);
  if (!access) return c.json({ error: "CASE_NOT_FOUND" }, 404);
  if (!access.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);
  if (!access.canWrite) return c.json({ error: "FORBIDDEN" }, 403);
  if (access.status === "FINALIZED" || access.status === "CLOSED") {
    return c.json({ error: "CASE_READ_ONLY" }, 409);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = createQuestionSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const sort = await c.env.DB.prepare(
    "SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM case_questions WHERE case_id = ?",
  ).bind(caseId).first<{ next_order: number }>();
  const questionId = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO case_questions (id, case_id, question_text, response_text, sort_order, status, created_at) VALUES (?, ?, ?, NULL, ?, 'OPEN', ?)",
      ).bind(questionId, caseId, parsed.data.questionText, sort?.next_order ?? 1, now),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CASE_QUESTION_CREATED', 'CASE_QUESTION', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        questionId,
        JSON.stringify({ caseId, textLength: parsed.data.questionText.length }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "QUESTION_CREATION_FAILED" }, 409);
  }

  return c.json({ questionId, status: "OPEN" }, 201);
});

app.put("/api/cases/:caseId/questions/:questionId/response", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const questionId = c.req.param("questionId");
  const access = await getCaseAccess(c.env.DB, user.id, hasFullOperationalAccess(roles), caseId);
  if (!access || !access.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);
  if (!access.canWrite) return c.json({ error: "FORBIDDEN" }, 403);
  if (access.status === "FINALIZED" || access.status === "CLOSED") {
    return c.json({ error: "CASE_READ_ONLY" }, 409);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  const parsed = respondQuestionSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const existing = await c.env.DB.prepare(
    "SELECT id FROM case_questions WHERE id = ? AND case_id = ? LIMIT 1",
  ).bind(questionId, caseId).first<{ id: string }>();
  if (!existing) return c.json({ error: "QUESTION_NOT_FOUND" }, 404);

  const nextRevision = await c.env.DB.prepare(
    "SELECT COALESCE(MAX(revision_number), 0) + 1 AS next_revision FROM case_question_responses WHERE question_id = ?",
  ).bind(questionId).first<{ next_revision: number }>();
  const revisionNumber = nextRevision?.next_revision ?? 1;
  const now = new Date().toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO case_question_responses
         (id, question_id, case_id, revision_number, response_text, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(crypto.randomUUID(), questionId, caseId, revisionNumber, parsed.data.responseText, user.id, now),
      c.env.DB.prepare(
        "UPDATE case_questions SET response_text = ?, status = 'ANSWERED' WHERE id = ? AND case_id = ?",
      ).bind(parsed.data.responseText, questionId, caseId),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CASE_QUESTION_ANSWERED', 'CASE_QUESTION', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        questionId,
        JSON.stringify({ caseId, responseLength: parsed.data.responseText.length, revisionNumber }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "QUESTION_RESPONSE_FAILED" }, 409);
  }

  return c.json({ questionId, status: "ANSWERED", revisionNumber, updatedAt: now });
});


app.get("/api/employers", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const [employerResult, versionResult] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, legal_name, national_id, registration_number, employer_type, province, city, address, status
       FROM employers ORDER BY legal_name COLLATE NOCASE ASC`,
    ).all<{
      id: string; legal_name: string; national_id: string | null;
      registration_number: string | null; employer_type: string | null;
      province: string | null; city: string | null;
      address: string | null; status: string;
    }>(),
    c.env.DB.prepare(
      `SELECT c.employer_id, hv.id, hv.version_label, hv.effective_from, hv.status,
              wt.multiplier_decimal, wt.content_sha256,
              COALESCE(rc.row_count, 0) AS row_count
       FROM employer_job_catalogs c
       INNER JOIN handbook_versions hv ON hv.catalog_id = c.id
       LEFT JOIN employer_wage_tables wt ON wt.handbook_version_id = hv.id
       LEFT JOIN (
         SELECT wage_table_id, COUNT(*) AS row_count
         FROM employer_wage_table_rows
         GROUP BY wage_table_id
       ) rc ON rc.wage_table_id = wt.id
       ORDER BY hv.effective_from DESC, hv.version_label DESC`,
    ).all<{
      employer_id: string; id: string; version_label: string; effective_from: string;
      status: string; multiplier_decimal: string | null; content_sha256: string | null; row_count: number;
    }>(),
  ]);

  const versionsByEmployer = new Map<string, EmployerVersionRecord[]>();
  for (const version of versionResult.results ?? []) {
    const list = versionsByEmployer.get(version.employer_id) ?? [];
    list.push({
      id: version.id,
      version_label: version.version_label,
      effective_from: version.effective_from,
      status: version.status,
      multiplier_decimal: version.multiplier_decimal,
      content_sha256: version.content_sha256,
      row_count: version.row_count,
    });
    versionsByEmployer.set(version.employer_id, list);
  }

  return c.json({
    employers: (employerResult.results ?? []).map((employer) => ({
      ...employer,
      versions: versionsByEmployer.get(employer.id) ?? [],
    })),
  });
});



app.post("/api/employers/:employerId/versions", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const bounded = await readBoundedJson(c.req.raw, 2 * 1024 * 1024);
  if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
  const parsed = employerManualWageVersionSchema.safeParse(bounded.body);
  if (!parsed.success) return c.json({ error: "INVALID_WAGE_VERSION" }, 422);
  const input = parsed.data;
  const effectiveFrom = jalaliDateToGregorianIso(input.effectiveFromJalali);
  if (!effectiveFrom) return c.json({ error: "INVALID_WAGE_VERSION" }, 422);

  const employerId = c.req.param("employerId");
  const employer = await c.env.DB.prepare(
    "SELECT id, legal_name FROM employers WHERE id = ? LIMIT 1",
  ).bind(employerId).first<{ id: string; legal_name: string }>();
  if (!employer) return c.json({ error: "EMPLOYER_NOT_FOUND" }, 404);

  const catalog = await c.env.DB.prepare(
    "SELECT id FROM employer_job_catalogs WHERE employer_id = ? LIMIT 1",
  ).bind(employerId).first<{ id: string }>();
  const catalogId = catalog?.id ?? crypto.randomUUID();
  const existingVersion = catalog
    ? await c.env.DB.prepare(
        "SELECT id FROM handbook_versions WHERE catalog_id = ? AND version_label = ? LIMIT 1",
      ).bind(catalogId, input.versionLabel).first<{ id: string }>()
    : null;
  if (existingVersion) return c.json({ error: "EMPLOYER_WAGE_VERSION_EXISTS" }, 409);

  const existingVersions = catalog
    ? await c.env.DB.prepare(
        "SELECT id, effective_from, effective_to FROM handbook_versions WHERE catalog_id = ? ORDER BY effective_from ASC",
      ).bind(catalogId).all<{ id: string; effective_from: string; effective_to: string | null }>()
    : { results: [] as { id: string; effective_from: string; effective_to: string | null }[] };

  const versionId = crypto.randomUUID();
  const wageTableId = crypto.randomUUID();
  const importId = crypto.randomUUID();
  const now = new Date().toISOString();
  const canonicalContent = JSON.stringify({
    employerId,
    versionLabel: input.versionLabel,
    effectiveFromJalali: input.effectiveFromJalali,
    effectiveFrom,
    multiplier: input.multiplier,
    baseSalaryRial: input.baseSalaryRial,
    rows: input.rows,
  });
  const checksum = await sha256Hex(canonicalContent);
  const timeline = [
    ...(existingVersions.results ?? []).map((version) => ({
      id: version.id,
      effective_from: version.effective_from,
      isNew: false,
    })),
    { id: versionId, effective_from: effectiveFrom, isNew: true },
  ].sort((left, right) => left.effective_from.localeCompare(right.effective_from));
  for (let index = 1; index < timeline.length; index += 1) {
    if (timeline[index - 1].effective_from === timeline[index].effective_from) {
      return c.json({ error: "EFFECTIVE_DATE_CONFLICT" }, 409);
    }
  }

  const statements = [];
  timeline.forEach((version, index) => {
    const next = timeline[index + 1];
    const effectiveTo = next ? previousIsoDate(next.effective_from) : null;
    if (version.isNew) {
      statements.push(c.env.DB.prepare(
        `INSERT INTO handbook_versions
         (id, catalog_id, version_label, effective_from, effective_to, source_document_id, status, approved_at, approved_by, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'DRAFT', NULL, NULL, ?)`,
      ).bind(versionId, catalogId, input.versionLabel, effectiveFrom, effectiveTo, now));
    } else {
      statements.push(c.env.DB.prepare(
        "UPDATE handbook_versions SET effective_to = ? WHERE id = ?",
      ).bind(effectiveTo, version.id));
    }
  });

  if (!catalog) {
    statements.push(c.env.DB.prepare(
      "INSERT INTO employer_job_catalogs (id, employer_id, created_at, created_by) VALUES (?, ?, ?, ?)",
    ).bind(catalogId, employerId, now, user.id));
  }
  statements.push(c.env.DB.prepare(
    `INSERT INTO employer_handbook_imports
     (id, employer_id, imported_by, original_filename, checksum_sha256, sheets_count, imported_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`,
  ).bind(importId, employerId, user.id, `ثبت دستی - نسخه ${input.versionLabel}`, checksum, now));
  statements.push(c.env.DB.prepare(
    `INSERT INTO employer_wage_tables
     (id, handbook_version_id, import_id, source_sheet_name, currency_code, amount_unit,
      multiplier_decimal, base_salary_rial_hundredths, amount_scale, content_sha256,
      review_status, created_at, entry_method, last_edited_at, last_edited_by)
     VALUES (?, ?, ?, 'ثبت دستی', 'IRR', 'RIAL_PER_DAY', ?, ?, 100, ?,
      'NEEDS_REVIEW', ?, 'MANUAL', ?, ?)`,
  ).bind(
    wageTableId,
    versionId,
    importId,
    input.multiplier,
    rialDecimalToHundredths(input.baseSalaryRial),
    checksum,
    now,
    now,
    user.id,
  ));

  input.rows.forEach((row) => {
    statements.push(c.env.DB.prepare(
      `INSERT INTO employer_wage_table_rows
       (id, wage_table_id, source_row_number, job_group, base_seniority_rate_hundredths,
        job_wage_rial_hundredths, seniority_points, row_multiplier_decimal, row_base_salary_rial_hundredths)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      wageTableId,
      row.sourceRowNumber,
      row.jobGroup,
      rialDecimalToHundredths(row.baseSeniorityRate),
      rialDecimalToHundredths(row.jobWageRial),
      row.seniorityPoints,
      row.rowMultiplier,
      rialDecimalToHundredths(row.rowBaseSalaryRial),
    ));
  });
  statements.push(c.env.DB.prepare(
    "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'EMPLOYER_WAGE_VERSION_CREATED', 'HANDBOOK_VERSION', ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(),
    user.id,
    versionId,
    JSON.stringify({ employerId, versionLabel: input.versionLabel, source: "MANUAL", rowCount: input.rows.length, effectiveFrom }),
    c.get("requestId"),
    now,
  ));

  try {
    await c.env.DB.batch(statements);
  } catch {
    return c.json({ error: "EMPLOYER_WAGE_VERSION_CREATE_FAILED" }, 409);
  }
  return c.json({ employerId, versionId, versionLabel: input.versionLabel, rowCount: input.rows.length }, 201);
});

app.put("/api/employers/:employerId/versions/:versionId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const bounded = await readBoundedJson(c.req.raw, 2 * 1024 * 1024);
  if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
  const parsed = employerManualWageVersionSchema.safeParse(bounded.body);
  if (!parsed.success) return c.json({ error: "INVALID_WAGE_VERSION" }, 422);
  const input = parsed.data;
  const effectiveFrom = jalaliDateToGregorianIso(input.effectiveFromJalali);
  if (!effectiveFrom) return c.json({ error: "INVALID_WAGE_VERSION" }, 422);

  const employerId = c.req.param("employerId");
  const versionId = c.req.param("versionId");
  const existing = await c.env.DB.prepare(
    `SELECT hv.id, hv.catalog_id, hv.version_label,
            wt.id AS wage_table_id, wt.import_id
     FROM employer_job_catalogs catalog
     INNER JOIN handbook_versions hv ON hv.catalog_id = catalog.id
     LEFT JOIN employer_wage_tables wt ON wt.handbook_version_id = hv.id
     WHERE catalog.employer_id = ? AND hv.id = ?
     LIMIT 1`,
  ).bind(employerId, versionId).first<{
    id: string;
    catalog_id: string;
    version_label: string;
    wage_table_id: string | null;
    import_id: string | null;
  }>();
  if (!existing || !existing.wage_table_id || !existing.import_id) {
    return c.json({ error: "EMPLOYER_WAGE_VERSION_NOT_FOUND" }, 404);
  }
  if (input.versionLabel !== existing.version_label) {
    return c.json({ error: "INVALID_WAGE_VERSION" }, 422);
  }

  const catalogVersions = await c.env.DB.prepare(
    "SELECT id, effective_from, effective_to FROM handbook_versions WHERE catalog_id = ?",
  ).bind(existing.catalog_id).all<{
    id: string;
    effective_from: string;
    effective_to: string | null;
  }>();
  const timeline = (catalogVersions.results ?? []).map((version) => ({
    ...version,
    effective_from: version.id === versionId ? effectiveFrom : version.effective_from,
  })).sort((left, right) => left.effective_from.localeCompare(right.effective_from));
  for (let index = 1; index < timeline.length; index += 1) {
    if (timeline[index - 1].effective_from === timeline[index].effective_from) {
      return c.json({ error: "EFFECTIVE_DATE_CONFLICT" }, 409);
    }
  }

  const now = new Date().toISOString();
  const canonicalContent = JSON.stringify({
    employerId,
    versionLabel: input.versionLabel,
    effectiveFromJalali: input.effectiveFromJalali,
    effectiveFrom,
    multiplier: input.multiplier,
    baseSalaryRial: input.baseSalaryRial,
    rows: input.rows,
  });
  const contentSha256 = await sha256Hex(canonicalContent);
  const statements = [];
  timeline.forEach((version, index) => {
    const next = timeline[index + 1];
    const effectiveTo = next ? previousIsoDate(next.effective_from) : null;
    if (version.id === versionId) {
      statements.push(c.env.DB.prepare(
        `UPDATE handbook_versions
         SET effective_from = ?, effective_to = ?, status = 'DRAFT',
             approved_at = NULL, approved_by = NULL
         WHERE id = ?`,
      ).bind(effectiveFrom, effectiveTo, versionId));
    } else if (version.effective_to !== effectiveTo) {
      statements.push(c.env.DB.prepare(
        "UPDATE handbook_versions SET effective_to = ? WHERE id = ?",
      ).bind(effectiveTo, version.id));
    }
  });

  statements.push(c.env.DB.prepare(
    `UPDATE employer_wage_tables
     SET multiplier_decimal = ?, base_salary_rial_hundredths = ?,
         content_sha256 = ?, review_status = 'NEEDS_REVIEW',
         last_edited_at = ?, last_edited_by = ?
     WHERE id = ?`,
  ).bind(
    input.multiplier,
    rialDecimalToHundredths(input.baseSalaryRial),
    contentSha256,
    now,
    user.id,
    existing.wage_table_id,
  ));
  statements.push(c.env.DB.prepare(
    "DELETE FROM employer_wage_table_rows WHERE wage_table_id = ?",
  ).bind(existing.wage_table_id));
  input.rows.forEach((row) => {
    statements.push(c.env.DB.prepare(
      `INSERT INTO employer_wage_table_rows
       (id, wage_table_id, source_row_number, job_group, base_seniority_rate_hundredths,
        job_wage_rial_hundredths, seniority_points, row_multiplier_decimal, row_base_salary_rial_hundredths)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      existing.wage_table_id,
      row.sourceRowNumber,
      row.jobGroup,
      rialDecimalToHundredths(row.baseSeniorityRate),
      rialDecimalToHundredths(row.jobWageRial),
      row.seniorityPoints,
      row.rowMultiplier,
      rialDecimalToHundredths(row.rowBaseSalaryRial),
    ));
  });
  statements.push(c.env.DB.prepare(
    "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'EMPLOYER_WAGE_VERSION_UPDATED', 'HANDBOOK_VERSION', ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(),
    user.id,
    versionId,
    JSON.stringify({ employerId, versionLabel: input.versionLabel, rowCount: input.rows.length, effectiveFrom, source: "MANUAL_EDIT" }),
    c.get("requestId"),
    now,
  ));

  try {
    await c.env.DB.batch(statements);
  } catch {
    return c.json({ error: "EMPLOYER_WAGE_VERSION_UPDATE_FAILED" }, 409);
  }
  return c.json({ employerId, versionId, versionLabel: input.versionLabel, rowCount: input.rows.length, updatedAt: now });
});

app.get("/api/employers/:employerId/versions/:versionId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const employerId = c.req.param("employerId");
  const versionId = c.req.param("versionId");
  const version = await c.env.DB.prepare(
    `SELECT hv.id AS version_id, hv.version_label, hv.effective_from, hv.effective_to,
            hv.status AS version_status, wt.id AS table_id, wt.source_sheet_name,
            wt.currency_code, wt.amount_unit, wt.multiplier_decimal,
            wt.base_salary_rial_hundredths, wt.amount_scale, wt.review_status,
            imports.original_filename AS source_filename, imports.imported_at
     FROM employer_job_catalogs catalog
     INNER JOIN handbook_versions hv ON hv.catalog_id = catalog.id
     LEFT JOIN employer_wage_tables wt ON wt.handbook_version_id = hv.id
     LEFT JOIN employer_handbook_imports imports ON imports.id = wt.import_id
     WHERE catalog.employer_id = ? AND hv.id = ?
     LIMIT 1`,
  ).bind(employerId, versionId).first<{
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
  }>();

  if (!version) return c.json({ error: "EMPLOYER_VERSION_NOT_FOUND" }, 404);

  const [rowResult, jobResult] = await Promise.all([
    version.table_id
      ? c.env.DB.prepare(
          `SELECT id, source_row_number, job_group, base_seniority_rate_hundredths,
                  job_wage_rial_hundredths, seniority_points, row_multiplier_decimal,
                  row_base_salary_rial_hundredths
           FROM employer_wage_table_rows
           WHERE wage_table_id = ?
           ORDER BY job_group ASC`,
        ).bind(version.table_id).all<{
          id: string;
          source_row_number: number;
          job_group: number;
          base_seniority_rate_hundredths: number | null;
          job_wage_rial_hundredths: number;
          seniority_points: number | null;
          row_multiplier_decimal: string | null;
          row_base_salary_rial_hundredths: number | null;
        }>()
      : Promise.resolve({ results: [] as {
          id: string;
          source_row_number: number;
          job_group: number;
          base_seniority_rate_hundredths: number | null;
          job_wage_rial_hundredths: number;
          seniority_points: number | null;
          row_multiplier_decimal: string | null;
          row_base_salary_rial_hundredths: number | null;
        }[] }),
    c.env.DB.prepare(
      `SELECT id, job_code, job_title, job_group, duties, source_page, review_status
       FROM handbook_jobs
       WHERE handbook_version_id = ?
       ORDER BY job_group ASC, job_title COLLATE NOCASE ASC`,
    ).bind(versionId).all<{
      id: string;
      job_code: string | null;
      job_title: string;
      job_group: number | null;
      duties: string | null;
      source_page: string | null;
      review_status: string;
    }>(),
  ]);

  return c.json({
    version,
    rows: rowResult.results ?? [],
    jobs: jobResult.results ?? [],
  });
});

app.post("/api/employers", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const parsed = employerProfileSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const input = parsed.data;
  const existingEmployers = await c.env.DB.prepare(
    "SELECT id, legal_name FROM employers",
  ).all<{ id: string; legal_name: string }>();
  const duplicateKey = normalizeEmployerNameForDuplicateDetection(input.legalName);
  const existing = (existingEmployers.results ?? []).find((item) =>
    normalizeEmployerNameForDuplicateDetection(item.legal_name) === duplicateKey,
  );
  if (existing) return c.json({ error: "EMPLOYER_ALREADY_EXISTS" }, 409);

  const employerId = crypto.randomUUID();
  const catalogId = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO employers
         (id, legal_name, national_id, registration_number, employer_type, province, city, address, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        employerId, input.legalName, input.nationalId || null, input.registrationNumber || null,
        input.employerType || null, input.province || null, input.city || null,
        input.address || null, input.status ?? "ACTIVE", now, now,
      ),
      c.env.DB.prepare(
        "INSERT INTO employer_job_catalogs (id, employer_id, created_at, created_by) VALUES (?, ?, ?, ?)",
      ).bind(catalogId, employerId, now, user.id),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'EMPLOYER_CREATED', 'EMPLOYER', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(), user.id, employerId,
        JSON.stringify({ legalName: input.legalName }),
        c.get("requestId"), now,
      ),
    ]);
  } catch {
    return c.json({ error: "EMPLOYER_CREATE_FAILED" }, 409);
  }
  return c.json({ employerId }, 201);
});

app.patch("/api/employers/:employerId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const parsed = employerProfileSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  const employerId = c.req.param("employerId");
  const input = parsed.data;
  const existing = await c.env.DB.prepare(
    "SELECT id FROM employers WHERE id = ? LIMIT 1",
  ).bind(employerId).first<{ id: string }>();
  if (!existing) return c.json({ error: "EMPLOYER_NOT_FOUND" }, 404);

  const existingEmployers = await c.env.DB.prepare(
    "SELECT id, legal_name FROM employers WHERE id <> ?",
  ).bind(employerId).all<{ id: string; legal_name: string }>();
  const duplicateKey = normalizeEmployerNameForDuplicateDetection(input.legalName);
  const duplicate = (existingEmployers.results ?? []).find((item) =>
    normalizeEmployerNameForDuplicateDetection(item.legal_name) === duplicateKey,
  );
  if (duplicate) return c.json({ error: "EMPLOYER_ALREADY_EXISTS" }, 409);

  const now = new Date().toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE employers SET legal_name = ?, national_id = ?, registration_number = ?,
          employer_type = ?, province = ?, city = ?, address = ?, status = ?, updated_at = ? WHERE id = ?`,
      ).bind(
        input.legalName, input.nationalId || null, input.registrationNumber || null,
        input.employerType || null, input.province || null, input.city || null,
        input.address || null, input.status ?? "ACTIVE", now, employerId,
      ),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'EMPLOYER_UPDATED', 'EMPLOYER', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(), user.id, employerId,
        JSON.stringify({ legalName: input.legalName, status: input.status ?? "ACTIVE" }),
        c.get("requestId"), now,
      ),
    ]);
  } catch {
    return c.json({ error: "EMPLOYER_UPDATE_FAILED" }, 409);
  }
  return c.json({ employerId, updatedAt: now });
});

app.delete("/api/employers/:employerId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const employerId = c.req.param("employerId");
  const employer = await c.env.DB.prepare(
    "SELECT id, legal_name FROM employers WHERE id = ? LIMIT 1",
  ).bind(employerId).first<{ id: string; legal_name: string }>();
  if (!employer) return c.json({ error: "EMPLOYER_NOT_FOUND" }, 404);

  const references = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM expert_cases WHERE employer_id = ?) AS cases,
       (SELECT COUNT(*) FROM case_parties WHERE employer_id = ?) AS case_parties,
       (SELECT COUNT(*) FROM employment_periods WHERE employer_id = ?) AS employment_periods,
       (SELECT COUNT(*) FROM documents WHERE employer_id = ?) AS documents,
       (SELECT COUNT(*) FROM calculation_runs cr
        INNER JOIN handbook_versions hv ON hv.id = cr.handbook_version_id
        INNER JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
        WHERE catalog.employer_id = ?) AS calculation_runs,
       (SELECT COUNT(*) FROM case_employment_reviews review
        LEFT JOIN handbook_versions review_version ON review_version.id = review.handbook_version_id
        LEFT JOIN handbook_jobs review_job ON review_job.id = review.employer_handbook_job_id
        LEFT JOIN handbook_versions job_version ON job_version.id = review_job.handbook_version_id
        INNER JOIN employer_job_catalogs catalog ON catalog.employer_id = ?
        WHERE review_version.catalog_id = catalog.id OR job_version.catalog_id = catalog.id
       ) AS employment_reviews,
       (SELECT COUNT(*) FROM handbook_versions hv
        INNER JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
        WHERE catalog.employer_id = ? AND hv.source_document_id IS NOT NULL) AS source_documents`,
  ).bind(employerId, employerId, employerId, employerId, employerId, employerId, employerId)
    .first<{
      cases: number;
      case_parties: number;
      employment_periods: number;
      documents: number;
      calculation_runs: number;
      employment_reviews: number;
      source_documents: number;
    }>();

  const blockers = {
    cases: references?.cases ?? 0,
    caseParties: references?.case_parties ?? 0,
    employmentPeriods: references?.employment_periods ?? 0,
    documents: references?.documents ?? 0,
    calculationRuns: references?.calculation_runs ?? 0,
    employmentReviews: references?.employment_reviews ?? 0,
    sourceDocuments: references?.source_documents ?? 0,
  };
  if (Object.values(blockers).some((count) => count > 0)) {
    return c.json({ error: "EMPLOYER_IN_USE", references: blockers }, 409);
  }

  const now = new Date().toISOString();
  const statements = [
    c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'EMPLOYER_DELETED', 'EMPLOYER', ?, ?, ?, ?)",
    ).bind(
      crypto.randomUUID(), user.id, employerId,
      JSON.stringify({ legalName: employer.legal_name, deletedAt: now }),
      c.get("requestId"), now,
    ),
    c.env.DB.prepare(
      `DELETE FROM employer_wage_tables
       WHERE handbook_version_id IN (
         SELECT hv.id FROM handbook_versions hv
         INNER JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
         WHERE catalog.employer_id = ?
       )`,
    ).bind(employerId),
    c.env.DB.prepare(
      `DELETE FROM handbook_jobs
       WHERE handbook_version_id IN (
         SELECT hv.id FROM handbook_versions hv
         INNER JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
         WHERE catalog.employer_id = ?
       )`,
    ).bind(employerId),
    c.env.DB.prepare(
      `DELETE FROM handbook_versions
       WHERE catalog_id IN (SELECT id FROM employer_job_catalogs WHERE employer_id = ?)`,
    ).bind(employerId),
    c.env.DB.prepare("DELETE FROM employer_job_catalogs WHERE employer_id = ?").bind(employerId),
    c.env.DB.prepare("DELETE FROM employer_handbook_imports WHERE employer_id = ?").bind(employerId),
    c.env.DB.prepare("DELETE FROM employers WHERE id = ?").bind(employerId),
  ];

  try {
    await c.env.DB.batch(statements);
  } catch {
    return c.json({ error: "EMPLOYER_DELETE_FAILED" }, 409);
  }
  return c.json({ employerId, deleted: true });
});

app.post("/api/employers/import", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const bounded = await readBoundedJson(c.req.raw, 2 * 1024 * 1024);
  if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);
  const parsed = employerImportSchema.safeParse(bounded.body);
  if (!parsed.success) return c.json({ error: "INVALID_IMPORT" }, 422);
  const input = parsed.data;

  const targetName = normalizeEmployerNameForDuplicateDetection(input.employer.legalName);
  const hasNameMismatch = input.sheets.some((sheet) =>
    !sheet.employerNameInSheet ||
    normalizeEmployerNameForDuplicateDetection(sheet.employerNameInSheet) !== targetName,
  );
  if (hasNameMismatch && !input.confirmEmployerMismatch) {
    return c.json({ error: "EMPLOYER_NAME_MISMATCH" }, 422);
  }

  const allEmployers = await c.env.DB.prepare(
    "SELECT id, legal_name FROM employers",
  ).all<{ id: string; legal_name: string }>();
  const employerMatches = (allEmployers.results ?? []).filter((item) =>
    normalizeEmployerNameForDuplicateDetection(item.legal_name) === targetName,
  );
  if (!input.employerId && employerMatches.length > 1) {
    return c.json({ error: "EMPLOYER_MATCH_AMBIGUOUS" }, 409);
  }
  const matchedByName = employerMatches[0];
  let employerId = input.employerId ?? matchedByName?.id ?? "";
  let createEmployer = false;
  if (input.employerId) {
    const selected = (allEmployers.results ?? []).find((item) => item.id === input.employerId);
    if (!selected) return c.json({ error: "EMPLOYER_NOT_FOUND" }, 404);
    if (normalizeEmployerNameForDuplicateDetection(selected.legal_name) !== targetName) {
      return c.json({ error: "EMPLOYER_NAME_MISMATCH" }, 422);
    }
  } else if (matchedByName) {
    employerId = matchedByName.id;
  } else {
    createEmployer = true;
    employerId = crypto.randomUUID();
  }

  const previousImport = await c.env.DB.prepare(
    "SELECT id FROM employer_handbook_imports WHERE employer_id = ? AND checksum_sha256 = ? LIMIT 1",
  ).bind(employerId, input.checksumSha256).first<{ id: string }>();
  const catalog = await c.env.DB.prepare(
    "SELECT id FROM employer_job_catalogs WHERE employer_id = ? LIMIT 1",
  ).bind(employerId).first<{ id: string }>();
  const catalogId = catalog?.id ?? crypto.randomUUID();
  const catalogVersions = catalog
    ? await c.env.DB.prepare(
        "SELECT id, effective_from, effective_to FROM handbook_versions WHERE catalog_id = ? ORDER BY effective_from ASC",
      ).bind(catalogId).all<{
        id: string; effective_from: string; effective_to: string | null;
      }>()
    : { results: [] as { id: string; effective_from: string; effective_to: string | null }[] };

  const versionLabels = input.sheets.map((sheet) => sheet.versionLabel);
  const placeholders = versionLabels.map(() => "?").join(", ");
  const existingVersions = await c.env.DB.prepare(
    `SELECT hv.id, hv.version_label, wt.content_sha256
     FROM handbook_versions hv
     INNER JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
     LEFT JOIN employer_wage_tables wt ON wt.handbook_version_id = hv.id
     WHERE catalog.employer_id = ? AND hv.version_label IN (${placeholders})`,
  ).bind(employerId, ...versionLabels).all<{
    id: string; version_label: string; content_sha256: string | null;
  }>();
  const existingByYear = new Map(
    (existingVersions.results ?? []).map((version) => [version.version_label, version]),
  );

  const newSheets: z.infer<typeof employerWageSheetSchema>[] = [];
  const skippedVersions: string[] = [];
  for (const sheet of input.sheets) {
    const existing = existingByYear.get(sheet.versionLabel);
    if (!existing) {
      newSheets.push(sheet);
    } else if (existing.content_sha256 === sheet.contentSha256) {
      skippedVersions.push(sheet.versionLabel);
    } else {
      return c.json({ error: "VERSION_ALREADY_EXISTS", year: sheet.versionLabel }, 409);
    }
  }

  if (newSheets.length === 0) {
    return c.json({
      employerId,
      alreadyImported: true,
      importedVersions: [],
      skippedVersions,
    }, 200);
  }

  const now = new Date().toISOString();
  const importId = previousImport?.id ?? crypto.randomUUID();
  const newVersionIds = new Map(newSheets.map((sheet) => [sheet.versionLabel, crypto.randomUUID()]));
  const timeline = [
    ...(catalogVersions.results ?? []).map((version) => ({
      id: version.id,
      effective_from: version.effective_from,
      effective_to: version.effective_to,
      isNew: false,
    })),
    ...newSheets.map((sheet) => ({
      id: newVersionIds.get(sheet.versionLabel)!,
      effective_from: sheet.effectiveFrom,
      effective_to: null as string | null,
      isNew: true,
    })),
  ].sort((left, right) => left.effective_from.localeCompare(right.effective_from));
  for (let position = 1; position < timeline.length; position += 1) {
    if (timeline[position - 1].effective_from === timeline[position].effective_from) {
      return c.json({ error: "EFFECTIVE_DATE_CONFLICT" }, 409);
    }
  }
  const newVersionEffectiveTo = new Map<string, string | null>();
  const existingPeriodUpdates: { id: string; effectiveTo: string | null }[] = [];
  timeline.forEach((version, position) => {
    const next = timeline[position + 1];
    const effectiveTo = next ? previousIsoDate(next.effective_from) : null;
    if (version.isNew) {
      newVersionEffectiveTo.set(version.id, effectiveTo);
    } else if (version.effective_to !== effectiveTo) {
      existingPeriodUpdates.push({ id: version.id, effectiveTo });
    }
  });
  const statements = [];
  for (const update of existingPeriodUpdates) {
    statements.push(c.env.DB.prepare(
      "UPDATE handbook_versions SET effective_to = ? WHERE id = ?",
    ).bind(update.effectiveTo, update.id));
  }
  if (createEmployer) {
    statements.push(c.env.DB.prepare(
      `INSERT INTO employers
       (id, legal_name, national_id, registration_number, employer_type, province, city, address, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
    ).bind(
      employerId, input.employer.legalName, input.employer.nationalId || null,
      input.employer.registrationNumber || null, input.employer.employerType || null,
      input.employer.province || null, input.employer.city || null,
      input.employer.address || null, now, now,
    ));
  }
  if (!catalog) {
    statements.push(c.env.DB.prepare(
      "INSERT INTO employer_job_catalogs (id, employer_id, created_at, created_by) VALUES (?, ?, ?, ?)",
    ).bind(catalogId, employerId, now, user.id));
  }
  if (!createEmployer) {
    statements.push(c.env.DB.prepare(
      `UPDATE employers
       SET national_id = COALESCE(national_id, ?),
           registration_number = COALESCE(registration_number, ?),
           employer_type = COALESCE(employer_type, ?),
           province = COALESCE(province, ?),
           city = COALESCE(city, ?),
           address = COALESCE(address, ?),
           updated_at = ?
       WHERE id = ?`,
    ).bind(
      input.employer.nationalId || null,
      input.employer.registrationNumber || null,
      input.employer.employerType || null,
      input.employer.province || null,
      input.employer.city || null,
      input.employer.address || null,
      now,
      employerId,
    ));
  }
  if (previousImport) {
    statements.push(c.env.DB.prepare(
      "UPDATE employer_handbook_imports SET sheets_count = sheets_count + ? WHERE id = ?",
    ).bind(newSheets.length, importId));
  } else {
    statements.push(c.env.DB.prepare(
      `INSERT INTO employer_handbook_imports
       (id, employer_id, imported_by, original_filename, checksum_sha256, sheets_count, imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      importId, employerId, user.id, input.originalFilename,
      input.checksumSha256, newSheets.length, now,
    ));
  }

  let rowCount = 0;
  for (const sheet of newSheets) {
    const versionId = newVersionIds.get(sheet.versionLabel)!;
    const wageTableId = crypto.randomUUID();
    statements.push(c.env.DB.prepare(
      `INSERT INTO handbook_versions
       (id, catalog_id, version_label, effective_from, effective_to, source_document_id, status, approved_at, approved_by, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, 'DRAFT', NULL, NULL, ?)`,
    ).bind(
      versionId, catalogId, sheet.versionLabel, sheet.effectiveFrom,
      newVersionEffectiveTo.get(versionId) ?? null, now,
    ));
    statements.push(c.env.DB.prepare(
      `INSERT INTO employer_wage_tables
       (id, handbook_version_id, import_id, source_sheet_name, currency_code, amount_unit,
        multiplier_decimal, base_salary_rial_hundredths, amount_scale, content_sha256, review_status, created_at)
       VALUES (?, ?, ?, ?, 'IRR', 'RIAL_PER_DAY', ?, ?, 100, ?, 'NEEDS_REVIEW', ?)`,
    ).bind(
      wageTableId, versionId, importId, sheet.sheetName,
      sheet.multiplier, rialDecimalToHundredths(sheet.baseSalaryRial), sheet.contentSha256, now,
    ));

    for (const row of sheet.rows) {
      rowCount += 1;
      statements.push(c.env.DB.prepare(
        `INSERT INTO employer_wage_table_rows
         (id, wage_table_id, source_row_number, job_group, base_seniority_rate_hundredths,
          job_wage_rial_hundredths, seniority_points, row_multiplier_decimal, row_base_salary_rial_hundredths)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(), wageTableId, row.sourceRowNumber, row.jobGroup,
        rialDecimalToHundredths(row.baseSeniorityRate), rialDecimalToHundredths(row.jobWageRial)!, row.seniorityPoints,
        row.rowMultiplier, rialDecimalToHundredths(row.rowBaseSalaryRial),
      ));
    }
  }

  statements.push(c.env.DB.prepare(
    "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'EMPLOYER_WAGE_TABLE_IMPORTED', 'EMPLOYER_WAGE_IMPORT', ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(), user.id, importId,
    JSON.stringify({
      originalFilename: input.originalFilename,
      importedVersions: newSheets.map((sheet) => sheet.versionLabel),
      skippedVersions,
      rowCount,
    }),
    c.get("requestId"), now,
  ));

  try {
    await c.env.DB.batch(statements);
  } catch {
    return c.json({ error: "IMPORT_FAILED" }, 409);
  }

  return c.json({
    employerId,
    importId,
    importedVersions: newSheets.map((sheet) => sheet.versionLabel),
    skippedVersions,
    rowCount,
    status: "NEEDS_REVIEW",
  }, 201);
});

const customJobQualificationSchema = z.object({
  education: z.enum(["پایان ابتدایی", "پایان راهنمایی", "دیپلم", "فوق دیپلم", "مقاطع بالاتر"]),
  experience_years: z.number().int().min(0).max(40),
}).strict();

const customJobPayloadSchema = z.object({
  title: z.string().trim().min(2).max(160),
  sectorId: z.string().trim().min(1).max(80).regex(/^[a-z0-9_-]+$/i),
  sectorName: z.string().trim().min(2).max(120),
  rowNumber: z.number().int().min(1).max(9999).optional(),
  jobGroup: z.number().int().min(1).max(20),
  qualifications: z.array(customJobQualificationSchema).min(1).max(10),
  notes: z.string().trim().max(600).optional(),
}).strict();

const customJobUuidSchema = z.string().uuid();

let customJobsTableReady = false;
async function ensureCustomJobsTable(db: AuthBindings["DB"]): Promise<void> {
  if (customJobsTableReady) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS custom_jobs_bank (
        id TEXT PRIMARY KEY,
        sector_id TEXT NOT NULL,
        sector_name TEXT NOT NULL,
        row_number INTEGER NOT NULL CHECK (row_number >= 1),
        title TEXT NOT NULL,
        job_group INTEGER NOT NULL CHECK (job_group >= 1 AND job_group <= 20),
        qualifications_json TEXT NOT NULL,
        notes TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_custom_jobs_bank_sector
       ON custom_jobs_bank (sector_id, row_number)`,
    ),
  ]);
  customJobsTableReady = true;
}

type CustomJobRow = {
  id: string;
  sector_id: string;
  sector_name: string;
  row_number: number;
  title: string;
  job_group: number;
  qualifications_json: string;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

function mapCustomJobRow(row: CustomJobRow) {
  let qualifications: Array<{ education: string; experience_years: number }> = [];
  try {
    const parsed = JSON.parse(row.qualifications_json);
    if (Array.isArray(parsed)) qualifications = parsed;
  } catch {
    qualifications = [];
  }
  return {
    id: row.id,
    sector_id: row.sector_id,
    sector: row.sector_name,
    row: row.row_number,
    title: row.title,
    group: row.job_group,
    qualifications,
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

app.get("/api/custom-jobs", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  await ensureCustomJobsTable(c.env.DB);
  const result = await c.env.DB.prepare(
    `SELECT id, sector_id, sector_name, row_number, title, job_group, qualifications_json, notes, created_by, created_at, updated_at
     FROM custom_jobs_bank
     ORDER BY created_at DESC`,
  ).all<CustomJobRow>();

  return c.json({
    jobs: (result.results ?? []).map(mapCustomJobRow),
  });
});

app.post("/api/custom-jobs", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const parsed = customJobPayloadSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  await ensureCustomJobsTable(c.env.DB);
  const input = parsed.data;

  let resolvedRowNumber = input.rowNumber;
  if (!resolvedRowNumber) {
    const maxRow = await c.env.DB.prepare(
      "SELECT COALESCE(MAX(row_number), 0) AS max_row FROM custom_jobs_bank WHERE sector_id = ?",
    ).bind(input.sectorId).first<{ max_row: number }>();
    resolvedRowNumber = (maxRow?.max_row ?? 0) + 1;
  }

  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();
  const qualificationsJson = JSON.stringify(input.qualifications);

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO custom_jobs_bank
         (id, sector_id, sector_name, row_number, title, job_group, qualifications_json, notes, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        jobId,
        input.sectorId,
        input.sectorName,
        resolvedRowNumber,
        input.title,
        input.jobGroup,
        qualificationsJson,
        input.notes || null,
        user.id,
        now,
        now,
      ),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CUSTOM_JOB_CREATED', 'CUSTOM_JOB', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        jobId,
        JSON.stringify({ title: input.title, sector: input.sectorName, group: input.jobGroup }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "CUSTOM_JOB_CREATE_FAILED" }, 409);
  }

  return c.json({
    job: {
      id: jobId,
      sector_id: input.sectorId,
      sector: input.sectorName,
      row: resolvedRowNumber,
      title: input.title,
      group: input.jobGroup,
      qualifications: input.qualifications,
      notes: input.notes || null,
      created_at: now,
      updated_at: now,
    },
  }, 201);
});

app.patch("/api/custom-jobs/:jobId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const jobId = c.req.param("jobId");
  if (!customJobUuidSchema.safeParse(jobId).success) {
    return c.json({ error: "INVALID_JOB_ID" }, 400);
  }

  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const parsed = customJobPayloadSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  await ensureCustomJobsTable(c.env.DB);
  const existing = await c.env.DB.prepare(
    "SELECT id, row_number, created_at FROM custom_jobs_bank WHERE id = ? LIMIT 1",
  ).bind(jobId).first<{ id: string; row_number: number; created_at: string }>();
  if (!existing) return c.json({ error: "CUSTOM_JOB_NOT_FOUND" }, 404);

  const input = parsed.data;
  const resolvedRowNumber = input.rowNumber ?? existing.row_number;
  const now = new Date().toISOString();
  const qualificationsJson = JSON.stringify(input.qualifications);

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE custom_jobs_bank
         SET sector_id = ?, sector_name = ?, row_number = ?, title = ?, job_group = ?, qualifications_json = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
      ).bind(
        input.sectorId,
        input.sectorName,
        resolvedRowNumber,
        input.title,
        input.jobGroup,
        qualificationsJson,
        input.notes || null,
        now,
        jobId,
      ),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CUSTOM_JOB_UPDATED', 'CUSTOM_JOB', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        jobId,
        JSON.stringify({ title: input.title, sector: input.sectorName, group: input.jobGroup }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "CUSTOM_JOB_UPDATE_FAILED" }, 409);
  }

  return c.json({
    job: {
      id: jobId,
      sector_id: input.sectorId,
      sector: input.sectorName,
      row: resolvedRowNumber,
      title: input.title,
      group: input.jobGroup,
      qualifications: input.qualifications,
      notes: input.notes || null,
      created_at: existing.created_at,
      updated_at: now,
    },
  });
});

app.delete("/api/custom-jobs/:jobId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const jobId = c.req.param("jobId");
  if (!customJobUuidSchema.safeParse(jobId).success) {
    return c.json({ error: "INVALID_JOB_ID" }, 400);
  }

  await ensureCustomJobsTable(c.env.DB);
  const existing = await c.env.DB.prepare(
    "SELECT id, title FROM custom_jobs_bank WHERE id = ? LIMIT 1",
  ).bind(jobId).first<{ id: string; title: string }>();
  if (!existing) return c.json({ error: "CUSTOM_JOB_NOT_FOUND" }, 404);

  const now = new Date().toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM custom_jobs_bank WHERE id = ?").bind(jobId),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CUSTOM_JOB_DELETED', 'CUSTOM_JOB', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        jobId,
        JSON.stringify({ title: existing.title }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "CUSTOM_JOB_DELETE_FAILED" }, 409);
  }

  return c.json({ deletedId: jobId });
});

const wageCircularYearParamSchema = z.coerce.number().int().min(1350).max(1500);
const wageCircularPayloadSchema = z.object({
  pct: z.number().min(0).max(5),
  fixed: z.number().min(0).max(1_000_000_000),
  minWage: z.number().min(0).max(1_000_000_000),
  baseSenG1: z.number().min(0).max(1_000_000_000),
  step1_11: z.number().min(0).max(100_000_000),
  step12_20: z.number().min(0).max(100_000_000),
  h1_fixed: z.number().min(0).max(1_000_000_000).nullable().optional(),
  h1_baseSenG1: z.number().min(0).max(1_000_000_000).nullable().optional(),
  h1_minWage: z.number().min(0).max(1_000_000_000).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
}).strict();

const savedWageCalculationPayloadSchema = z.object({
  calcType: z.enum(["BASE_WAGE", "RETROACTIVE_DIFF"]),
  title: z.string().trim().min(2).max(200),
  workerName: z.string().trim().max(160).nullable().optional(),
  caseId: z.string().uuid().nullable().optional(),
  employerName: z.string().trim().max(200).nullable().optional(),
  jobTitle: z.string().trim().max(160).nullable().optional(),
  jobGroup: z.number().int().min(1).max(20).nullable().optional(),
  calcYear: z.number().int().min(1350).max(1500).nullable().optional(),
  startYear: z.number().int().min(1350).max(1500).nullable().optional(),
  endYear: z.number().int().min(1350).max(1500).nullable().optional(),
  summaryDailyRial: z.number().min(0).max(1e15).nullable().optional(),
  summaryTotalRial: z.number().min(0).max(1e16).nullable().optional(),
  payload: z.record(z.string(), z.unknown()),
}).strict();

let wageClassificationTablesReady = false;
async function ensureWageClassificationTables(db: AuthBindings["DB"]): Promise<void> {
  if (wageClassificationTablesReady) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS wage_circular_years (
        year INTEGER PRIMARY KEY CHECK (year >= 1350 AND year <= 1500),
        pct REAL NOT NULL CHECK (pct >= 0 AND pct <= 5),
        fixed_amount REAL NOT NULL CHECK (fixed_amount >= 0),
        min_wage REAL NOT NULL CHECK (min_wage >= 0),
        base_sen_g1 REAL NOT NULL CHECK (base_sen_g1 >= 0),
        step_1_11 REAL NOT NULL CHECK (step_1_11 >= 0),
        step_12_20 REAL NOT NULL CHECK (step_12_20 >= 0),
        h1_fixed REAL,
        h1_base_sen_g1 REAL,
        h1_min_wage REAL,
        notes TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS saved_wage_calculations (
        id TEXT PRIMARY KEY,
        calc_type TEXT NOT NULL CHECK (calc_type IN ('BASE_WAGE', 'RETROACTIVE_DIFF')),
        title TEXT NOT NULL,
        worker_name TEXT,
        case_id TEXT,
        case_number_snapshot TEXT,
        employer_name TEXT,
        job_title TEXT,
        job_group INTEGER CHECK (job_group IS NULL OR (job_group >= 1 AND job_group <= 20)),
        calc_year INTEGER,
        start_year INTEGER,
        end_year INTEGER,
        summary_daily_rial REAL,
        summary_total_rial REAL,
        payload_json TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_by_name TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_saved_wage_calculations_case
       ON saved_wage_calculations (case_id, created_at DESC)`,
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_saved_wage_calculations_created
       ON saved_wage_calculations (created_at DESC)`,
    ),
  ]);
  wageClassificationTablesReady = true;
}

type WageCircularDbRow = {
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
  created_at: string;
  updated_at: string;
};

function mapWageCircularRow(row: WageCircularDbRow) {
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
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

app.get("/api/wage-circulars", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  await ensureWageClassificationTables(c.env.DB);
  const result = await c.env.DB.prepare(
    `SELECT year, pct, fixed_amount, min_wage, base_sen_g1, step_1_11, step_12_20,
            h1_fixed, h1_base_sen_g1, h1_min_wage, notes, created_at, updated_at
     FROM wage_circular_years
     ORDER BY year ASC`,
  ).all<WageCircularDbRow>();

  return c.json({
    circulars: (result.results ?? []).map(mapWageCircularRow),
  });
});

app.put("/api/wage-circulars/:year", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const parsedYear = wageCircularYearParamSchema.safeParse(c.req.param("year"));
  if (!parsedYear.success) return c.json({ error: "INVALID_YEAR" }, 400);
  const year = parsedYear.data;

  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "INVALID_REQUEST" }, 400); }
  const parsed = wageCircularPayloadSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  await ensureWageClassificationTables(c.env.DB);
  const input = parsed.data;
  const now = new Date().toISOString();

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO wage_circular_years
         (year, pct, fixed_amount, min_wage, base_sen_g1, step_1_11, step_12_20,
          h1_fixed, h1_base_sen_g1, h1_min_wage, notes, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(year) DO UPDATE SET
           pct = excluded.pct,
           fixed_amount = excluded.fixed_amount,
           min_wage = excluded.min_wage,
           base_sen_g1 = excluded.base_sen_g1,
           step_1_11 = excluded.step_1_11,
           step_12_20 = excluded.step_12_20,
           h1_fixed = excluded.h1_fixed,
           h1_base_sen_g1 = excluded.h1_base_sen_g1,
           h1_min_wage = excluded.h1_min_wage,
           notes = excluded.notes,
           updated_at = excluded.updated_at`,
      ).bind(
        year,
        input.pct,
        input.fixed,
        input.minWage,
        input.baseSenG1,
        input.step1_11,
        input.step12_20,
        input.h1_fixed ?? null,
        input.h1_baseSenG1 ?? null,
        input.h1_minWage ?? null,
        input.notes ?? null,
        user.id,
        now,
        now,
      ),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'WAGE_CIRCULAR_UPSERTED', 'WAGE_CIRCULAR', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        String(year),
        JSON.stringify({ year, pct: input.pct, fixed: input.fixed, minWage: input.minWage, baseSenG1: input.baseSenG1 }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "WAGE_CIRCULAR_SAVE_FAILED" }, 409);
  }

  return c.json({
    circular: {
      year,
      pct: input.pct,
      fixed: input.fixed,
      minWage: input.minWage,
      baseSenG1: input.baseSenG1,
      step1_11: input.step1_11,
      step12_20: input.step12_20,
      h1_fixed: input.h1_fixed ?? null,
      h1_baseSenG1: input.h1_baseSenG1 ?? null,
      h1_minWage: input.h1_minWage ?? null,
      notes: input.notes ?? null,
      isCustom: true,
      updated_at: now,
    },
  });
});

app.delete("/api/wage-circulars/:year", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const parsedYear = wageCircularYearParamSchema.safeParse(c.req.param("year"));
  if (!parsedYear.success) return c.json({ error: "INVALID_YEAR" }, 400);
  const year = parsedYear.data;

  await ensureWageClassificationTables(c.env.DB);
  const existing = await c.env.DB.prepare(
    "SELECT year FROM wage_circular_years WHERE year = ? LIMIT 1",
  ).bind(year).first<{ year: number }>();
  if (!existing) return c.json({ error: "WAGE_CIRCULAR_NOT_FOUND" }, 404);

  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM wage_circular_years WHERE year = ?").bind(year),
    c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'WAGE_CIRCULAR_DELETED', 'WAGE_CIRCULAR', ?, ?, ?, ?)",
    ).bind(
      crypto.randomUUID(),
      user.id,
      String(year),
      JSON.stringify({ year }),
      c.get("requestId"),
      now,
    ),
  ]);

  return c.json({ deletedYear: year });
});

type SavedWageCalculationRow = {
  id: string;
  calc_type: "BASE_WAGE" | "RETROACTIVE_DIFF";
  title: string;
  worker_name: string | null;
  case_id: string | null;
  case_number_snapshot: string | null;
  employer_name: string | null;
  job_title: string | null;
  job_group: number | null;
  calc_year: number | null;
  start_year: number | null;
  end_year: number | null;
  summary_daily_rial: number | null;
  summary_total_rial: number | null;
  payload_json: string;
  created_by: string;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};

function mapSavedWageCalcRow(row: SavedWageCalculationRow) {
  let payload: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.payload_json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    calcType: row.calc_type,
    title: row.title,
    workerName: row.worker_name,
    caseId: row.case_id,
    caseNumber: row.case_number_snapshot,
    employerName: row.employer_name,
    jobTitle: row.job_title,
    jobGroup: row.job_group,
    calcYear: row.calc_year,
    startYear: row.start_year,
    endYear: row.end_year,
    summaryDailyRial: row.summary_daily_rial,
    summaryTotalRial: row.summary_total_rial,
    payload,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

app.get("/api/wage-calculations", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  await ensureWageClassificationTables(c.env.DB);
  const caseIdParam = c.req.query("caseId");
  const isAdmin = (await getRoleCodes(c.env.DB, user.id)).has("SYSTEM_ADMIN");

  if (caseIdParam) {
    if (!customJobUuidSchema.safeParse(caseIdParam).success) {
      return c.json({ error: "INVALID_CASE_ID" }, 400);
    }
    const access = await getCaseAccess(c.env.DB, user.id, isAdmin, caseIdParam);
    if (!access || !access.canRead) return c.json({ error: "CASE_NOT_FOUND" }, 404);

    const result = await c.env.DB.prepare(
      `SELECT id, calc_type, title, worker_name, case_id, case_number_snapshot, employer_name,
              job_title, job_group, calc_year, start_year, end_year,
              summary_daily_rial, summary_total_rial, payload_json,
              created_by, created_by_name, created_at, updated_at
       FROM saved_wage_calculations
       WHERE case_id = ?
       ORDER BY created_at DESC
       LIMIT 200`,
    ).bind(caseIdParam).all<SavedWageCalculationRow>();
    return c.json({ calculations: (result.results ?? []).map(mapSavedWageCalcRow) });
  }

  // Return calculations visible to the user (unlinked calculations or calculations linked to accessible cases)
  const result = isAdmin
    ? await c.env.DB.prepare(
        `SELECT id, calc_type, title, worker_name, case_id, case_number_snapshot, employer_name,
                job_title, job_group, calc_year, start_year, end_year,
                summary_daily_rial, summary_total_rial, payload_json,
                created_by, created_by_name, created_at, updated_at
         FROM saved_wage_calculations
         ORDER BY created_at DESC
         LIMIT 200`,
      ).all<SavedWageCalculationRow>()
    : await c.env.DB.prepare(
        `SELECT swc.id, swc.calc_type, swc.title, swc.worker_name, swc.case_id, swc.case_number_snapshot,
                swc.employer_name, swc.job_title, swc.job_group, swc.calc_year, swc.start_year, swc.end_year,
                swc.summary_daily_rial, swc.summary_total_rial, swc.payload_json,
                swc.created_by, swc.created_by_name, swc.created_at, swc.updated_at
         FROM saved_wage_calculations swc
         WHERE (swc.case_id IS NULL AND swc.created_by = ?)
            OR (swc.case_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM case_assignments ca
              WHERE ca.case_id = swc.case_id AND ca.user_id = ? AND ca.revoked_at IS NULL
            ))
         ORDER BY swc.created_at DESC
         LIMIT 200`,
      ).bind(user.id, user.id).all<SavedWageCalculationRow>();

  return c.json({ calculations: (result.results ?? []).map(mapSavedWageCalcRow) });
});

app.post("/api/wage-calculations", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const bounded = await readBoundedJson(c.req.raw, 512 * 1024);
  if (!bounded.ok) return c.json({ error: bounded.error }, bounded.status);

  const parsed = savedWageCalculationPayloadSchema.safeParse(bounded.body);
  if (!parsed.success) return c.json({ error: "VALIDATION_FAILED" }, 422);

  await ensureWageClassificationTables(c.env.DB);
  const input = parsed.data;
  const isAdmin = roles.has("SYSTEM_ADMIN");

  let caseNumberSnapshot: string | null = null;
  if (input.caseId) {
    const access = await getCaseAccess(c.env.DB, user.id, isAdmin, input.caseId);
    if (!access || !access.canWrite) return c.json({ error: "CASE_NOT_FOUND" }, 404);
    if (access.status === "FINALIZED" || access.status === "CLOSED") {
      return c.json({ error: "CASE_READ_ONLY" }, 409);
    }
    const caseRow = await c.env.DB.prepare(
      "SELECT case_number FROM expert_cases WHERE id = ? LIMIT 1",
    ).bind(input.caseId).first<{ case_number: string }>();
    caseNumberSnapshot = caseRow?.case_number ?? null;
  }

  const calcId = crypto.randomUUID();
  const now = new Date().toISOString();
  const payloadJson = JSON.stringify(input.payload);

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO saved_wage_calculations
         (id, calc_type, title, worker_name, case_id, case_number_snapshot, employer_name,
          job_title, job_group, calc_year, start_year, end_year,
          summary_daily_rial, summary_total_rial, payload_json,
          created_by, created_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        calcId,
        input.calcType,
        input.title,
        input.workerName || null,
        input.caseId || null,
        caseNumberSnapshot,
        input.employerName || null,
        input.jobTitle || null,
        input.jobGroup ?? null,
        input.calcYear ?? null,
        input.startYear ?? null,
        input.endYear ?? null,
        input.summaryDailyRial ?? null,
        input.summaryTotalRial ?? null,
        payloadJson,
        user.id,
        user.display_name,
        now,
        now,
      ),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'WAGE_CALCULATION_SAVED', 'WAGE_CALCULATION', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        calcId,
        JSON.stringify({
          calcType: input.calcType,
          title: input.title,
          caseId: input.caseId ?? null,
          summaryTotalRial: input.summaryTotalRial ?? null,
        }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "WAGE_CALCULATION_SAVE_FAILED" }, 409);
  }

  return c.json({
    calculation: {
      id: calcId,
      calcType: input.calcType,
      title: input.title,
      workerName: input.workerName || null,
      caseId: input.caseId || null,
      caseNumber: caseNumberSnapshot,
      employerName: input.employerName || null,
      jobTitle: input.jobTitle || null,
      jobGroup: input.jobGroup ?? null,
      calcYear: input.calcYear ?? null,
      startYear: input.startYear ?? null,
      endYear: input.endYear ?? null,
      summaryDailyRial: input.summaryDailyRial ?? null,
      summaryTotalRial: input.summaryTotalRial ?? null,
      payload: input.payload,
      createdBy: user.id,
      createdByName: user.display_name,
      createdAt: now,
      updatedAt: now,
    },
  }, 201);
});

app.delete("/api/wage-calculations/:calcId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
  const roles = await getRoleCodes(c.env.DB, user.id);
  if (!hasFullOperationalAccess(roles)) return c.json({ error: "FORBIDDEN" }, 403);

  const calcId = c.req.param("calcId");
  if (!customJobUuidSchema.safeParse(calcId).success) {
    return c.json({ error: "INVALID_CALC_ID" }, 400);
  }

  await ensureWageClassificationTables(c.env.DB);
  const existing = await c.env.DB.prepare(
    "SELECT id, title, created_by, case_id FROM saved_wage_calculations WHERE id = ? LIMIT 1",
  ).bind(calcId).first<{ id: string; title: string; created_by: string; case_id: string | null }>();
  if (!existing) return c.json({ error: "WAGE_CALCULATION_NOT_FOUND" }, 404);

  const isAdmin = roles.has("SYSTEM_ADMIN");
  if (!isAdmin && existing.created_by !== user.id) {
    return c.json({ error: "FORBIDDEN" }, 403);
  }
  if (existing.case_id) {
    const access = await getCaseAccess(c.env.DB, user.id, isAdmin, existing.case_id);
    if (access && (access.status === "FINALIZED" || access.status === "CLOSED")) {
      return c.json({ error: "CASE_READ_ONLY" }, 409);
    }
  }

  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM saved_wage_calculations WHERE id = ?").bind(calcId),
    c.env.DB.prepare(
      "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'WAGE_CALCULATION_DELETED', 'WAGE_CALCULATION', ?, ?, ?, ?)",
    ).bind(
      crypto.randomUUID(),
      user.id,
      calcId,
      JSON.stringify({ title: existing.title }),
      c.get("requestId"),
      now,
    ),
  ]);

  return c.json({ deletedId: calcId });
});

type EmployerVersionRecord = {
  id: string;
  version_label: string;
  effective_from: string;
  status: string;
  multiplier_decimal: string | null;
  row_count: number;
  content_sha256: string | null;
};

registerCaseWageAssessmentRoutes(app);

app.notFound((c) => c.json({ error: "NOT_FOUND" }, 404));

app.onError((error, c) => {
  console.error("Unhandled API error", {
    requestId: c.get("requestId"),
    errorName: error.name,
  });

  return c.json(
    {
      error: "INTERNAL_SERVER_ERROR",
      requestId: c.get("requestId"),
    },
    500,
  );
});

export default app;
