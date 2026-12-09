import { Hono } from "hono";

type Bindings = {
  DB: D1Database;
  APP_ENV?: string;
  ALLOWED_ORIGINS?: string;
};

type Variables = {
  requestId: string;
};

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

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

app.notFound((c) => c.json({ error: "NOT_FOUND" }, 404));

app.onError((error, c) => {
  // Do not expose exception details or sensitive request data to clients.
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
