import { Hono } from "hono";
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
    service: "kardad-api",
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
