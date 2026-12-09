import { Hono } from "hono";
import { z } from "zod";
import {
  checkLoginLimit,
  clearLoginFailures,
  createSession,
  expiredSessionCookie,
  getSessionUser,
  hashPassword,
  recordLoginFailure,
  revokeSession,
  sessionCookie,
  verifyBootstrapSecret,
  verifyStoredPassword,
  type AuthBindings,
} from "./auth";

type Variables = {
  requestId: string;
};

const app = new Hono<{ Bindings: AuthBindings; Variables: Variables }>();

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
  }).strict(),
  z.object({
    partyType: z.literal("ORGANIZATION"),
    partyRole: z.enum(["CLAIMANT", "RESPONDENT", "THIRD_PARTY", "OTHER"]),
    displayName: z.string().trim().min(2).max(200),
    employerId: z.string().uuid().optional(),
  }).strict(),
]);

async function getRoleCodes(db: D1Database, userId: string): Promise<Set<string>> {
  const result = await db.prepare(
    "SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?",
  ).bind(userId).all<{ code: string }>();
  return new Set((result.results ?? []).map((row) => row.code));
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
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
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
app.post("/api/auth/bootstrap", async (c) => {
  if (c.req.header("Origin")) {
    return c.json({ error: "BOOTSTRAP_SERVER_ONLY" }, 403);
  }
  const suppliedSecret = c.req.header("X-Kardad-Bootstrap-Secret") ?? "";
  if (!(await verifyBootstrapSecret(suppliedSecret, c.env.BOOTSTRAP_SECRET))) {
    return c.json({ error: "BOOTSTRAP_UNAVAILABLE" }, 404);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }
  if (!body || typeof body !== "object") {
    return c.json({ error: "INVALID_REQUEST" }, 400);
  }

  const input = body as Record<string, unknown>;
  const displayName = typeof input.displayName === "string" ? input.displayName.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const mobile = typeof input.mobile === "string" ? input.mobile.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";

  if (
    displayName.length < 2 || displayName.length > 120 ||
    (!email && !mobile) ||
    (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) ||
    (mobile && !/^\+?[0-9]{8,20}$/.test(mobile)) ||
    password.length < 14 || password.length > 128
  ) {
    return c.json({ error: "VALIDATION_FAILED" }, 422);
  }

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(password);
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

app.post("/api/auth/login", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "INVALID_CREDENTIALS" }, 401);
  }
  if (!body || typeof body !== "object") {
    return c.json({ error: "INVALID_CREDENTIALS" }, 401);
  }
  const input = body as Record<string, unknown>;
  const identifier = typeof input.identifier === "string" ? input.identifier.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!identifier || identifier.length > 254 || !password || password.length > 128) {
    return c.json({ error: "INVALID_CREDENTIALS" }, 401);
  }

  const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
  const limit = await checkLoginLimit(c.env.DB, identifier, ip);
  if (limit.blocked) {
    return c.json({ error: "TOO_MANY_ATTEMPTS" }, 429, { "Retry-After": "900" });
  }

  const normalized = identifier.includes("@") ? identifier.toLowerCase() : identifier;
  const user = await c.env.DB.prepare(
    "SELECT id, email, mobile, display_name, password_hash, status FROM users WHERE lower(email) = ? OR mobile = ? LIMIT 1",
  ).bind(normalized, identifier).first<{
    id: string;
    email: string | null;
    mobile: string | null;
    display_name: string;
    password_hash: string | null;
    status: string;
  }>();

  const passwordValid = await verifyStoredPassword(password, user?.password_hash ?? null);
  if (!user || user.status !== "ACTIVE" || !passwordValid) {
    await recordLoginFailure(c.env.DB, limit.key);
    return c.json({ error: "INVALID_CREDENTIALS" }, 401);
  }

  await clearLoginFailures(c.env.DB, limit.key);
  const token = await createSession(c.env.DB, user.id, c.req.raw);
  await c.env.DB.prepare(
    "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'AUTH_LOGIN', 'USER', ?, ?, ?, ?)",
  ).bind(crypto.randomUUID(), user.id, user.id, JSON.stringify({ method: "password" }), c.get("requestId"), new Date().toISOString()).run();
  c.header("Set-Cookie", sessionCookie(token));
  return c.json({
    user: {
      id: user.id,
      email: user.email,
      mobile: user.mobile,
      displayName: user.display_name,
    },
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


app.get("/api/cases", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const limitValue = Number(c.req.query("limit") ?? "25");
  const offsetValue = Number(c.req.query("offset") ?? "0");
  const limit = Number.isInteger(limitValue) ? Math.min(Math.max(limitValue, 1), 100) : 25;
  const offset = Number.isInteger(offsetValue) ? Math.min(Math.max(offsetValue, 0), 10000) : 0;

  const result = roles.has("SYSTEM_ADMIN")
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
    await c.env.DB.batch([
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
      c.env.DB.prepare(
        "INSERT INTO case_assignments (id, case_id, user_id, assignment_role, assigned_by, assigned_at) VALUES (?, ?, ?, 'LEAD_EXPERT', ?, ?)",
      ).bind(crypto.randomUUID(), caseId, user.id, user.id, now),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CASE_CREATED', 'EXPERT_CASE', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        caseId,
        JSON.stringify({ authorityName: input.authorityName }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "CASE_CREATION_FAILED" }, 409);
  }

  return c.json({ caseId, status: "OPEN" }, 201);
});

app.get("/api/cases/:caseId", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const record = roles.has("SYSTEM_ADMIN")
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
  const access = await getCaseAccess(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), caseId);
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
  const access = await getCaseAccess(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), caseId);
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
  const access = await getCaseAccess(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), caseId);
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
  if (input.partyType === "PERSON" && input.workerId) {
    const worker = await c.env.DB.prepare("SELECT id FROM workers WHERE id = ? LIMIT 1")
      .bind(input.workerId).first<{ id: string }>();
    if (!worker) return c.json({ error: "LINKED_WORKER_NOT_FOUND" }, 422);
  }
  if (input.partyType === "ORGANIZATION" && input.employerId) {
    const employer = await c.env.DB.prepare("SELECT id FROM employers WHERE id = ? LIMIT 1")
      .bind(input.employerId).first<{ id: string }>();
    if (!employer) return c.json({ error: "LINKED_EMPLOYER_NOT_FOUND" }, 422);
  }

  const partyId = crypto.randomUUID();
  const now = new Date().toISOString();
  const workerId = input.partyType === "PERSON" ? input.workerId ?? null : null;
  const employerId = input.partyType === "ORGANIZATION" ? input.employerId ?? null : null;
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO case_parties
         (id, case_id, party_type, party_role, display_name, national_id_encrypted, worker_id, employer_id, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      ).bind(partyId, caseId, input.partyType, input.partyRole, input.displayName, workerId, employerId, now),
      c.env.DB.prepare(
        "INSERT INTO audit_events (id, actor_user_id, action, entity_type, entity_id, change_summary_json, request_id, created_at) VALUES (?, ?, 'CASE_PARTY_CREATED', 'CASE_PARTY', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        partyId,
        JSON.stringify({ caseId, partyType: input.partyType, partyRole: input.partyRole }),
        c.get("requestId"),
        now,
      ),
    ]);
  } catch {
    return c.json({ error: "CASE_PARTY_CREATION_FAILED" }, 409);
  }

  return c.json({ partyId }, 201);
});

app.post("/api/cases/:caseId/questions", async (c) => {
  const user = await getSessionUser(c.env.DB, c.req.raw);
  if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);

  const roles = await getRoleCodes(c.env.DB, user.id);
  const caseId = c.req.param("caseId");
  const access = await getCaseAccess(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), caseId);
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
  const access = await getCaseAccess(c.env.DB, user.id, roles.has("SYSTEM_ADMIN"), caseId);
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
