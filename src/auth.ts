const encoder = new TextEncoder();
const SESSION_COOKIE = "__Host-kardad_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12;
const PASSWORD_ITERATIONS = 600_000;
const DUMMY_SALT = new Uint8Array([17, 42, 91, 6, 73, 12, 55, 99, 31, 88, 4, 61, 27, 10, 80, 3]);

export type AuthBindings = Env & { BOOTSTRAP_SECRET?: string };

export type AuthUser = {
  id: string;
  email: string | null;
  mobile: string | null;
  display_name: string;
  status: string;
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toBase64Url(new Uint8Array(digest));
}

function constantTimeEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < length; i += 1) {
    difference |= (a.charCodeAt(i % (a.length || 1)) || 0) ^
      (b.charCodeAt(i % (b.length || 1)) || 0);
  }
  return difference === 0;
}

async function derivePassword(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await derivePassword(password, salt, PASSWORD_ITERATIONS);
  return `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${toBase64Url(salt)}$${digest}`;
}

export async function verifyStoredPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) {
    await derivePassword(password, DUMMY_SALT, PASSWORD_ITERATIONS);
    return false;
  }
  const [algorithm, rawIterations, rawSalt, expected] = stored.split("$");
  const iterations = Number(rawIterations);
  if (algorithm !== "pbkdf2-sha256" || !Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000 || !rawSalt || !expected) {
    await derivePassword(password, DUMMY_SALT, PASSWORD_ITERATIONS);
    return false;
  }
  try {
    const actual = await derivePassword(password, fromBase64Url(rawSalt), iterations);
    return constantTimeEqual(actual, expected);
  } catch {
    await derivePassword(password, DUMMY_SALT, PASSWORD_ITERATIONS);
    return false;
  }
}

function readCookie(request: Request, name: string): string | null {
  const cookie = request.headers.get("Cookie") ?? "";
  for (const part of cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return null;
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

export function expiredSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

export async function createSession(
  db: D1Database,
  userId: string,
  request: Request,
): Promise<string> {
  const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  const userAgent = (request.headers.get("User-Agent") ?? "").slice(0, 300);
  await db.prepare(
    "INSERT INTO auth_sessions (id, user_id, token_hash, created_at, expires_at, ip_hash, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(),
    userId,
    tokenHash,
    now.toISOString(),
    expiresAt,
    ip ? await sha256(ip) : null,
    userAgent,
  ).run();
  return token;
}

export async function getSessionUser(db: D1Database, request: Request): Promise<AuthUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 128) return null;
  const tokenHash = await sha256(token);
  const now = new Date().toISOString();
  const row = await db.prepare(
    `SELECT u.id, u.email, u.mobile, u.display_name, u.status
     FROM auth_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status = 'ACTIVE'
     LIMIT 1`,
  ).bind(tokenHash, now).first<AuthUser>();
  return row ?? null;
}

export async function revokeSession(db: D1Database, request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 128) return;
  const tokenHash = await sha256(token);
  await db.prepare(
    "UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
  ).bind(new Date().toISOString(), tokenHash).run();
}

export async function checkLoginLimit(
  db: D1Database,
  identifier: string,
  ip: string,
): Promise<{ blocked: boolean; key: string }> {
  const key = await sha256(`${identifier.toLowerCase()}|${ip}`);
  const row = await db.prepare(
    "SELECT blocked_until FROM auth_login_limits WHERE identifier_hash = ?",
  ).bind(key).first<{ blocked_until: string | null }>();
  return { blocked: Boolean(row?.blocked_until && row.blocked_until > new Date().toISOString()), key };
}

export async function recordLoginFailure(db: D1Database, key: string): Promise<void> {
  const now = new Date();
  const iso = now.toISOString();
  const resetBefore = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
  const blockedUntil = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  await db.prepare(
    `INSERT INTO auth_login_limits (identifier_hash, window_started_at, attempts, blocked_until)
     VALUES (?, ?, 1, NULL)
     ON CONFLICT(identifier_hash) DO UPDATE SET
       attempts = CASE WHEN auth_login_limits.window_started_at < ? THEN 1 ELSE auth_login_limits.attempts + 1 END,
       window_started_at = CASE WHEN auth_login_limits.window_started_at < ? THEN excluded.window_started_at ELSE auth_login_limits.window_started_at END,
       blocked_until = CASE
         WHEN (CASE WHEN auth_login_limits.window_started_at < ? THEN 1 ELSE auth_login_limits.attempts + 1 END) >= 8
         THEN ? ELSE auth_login_limits.blocked_until END`,
  ).bind(key, iso, resetBefore, resetBefore, resetBefore, blockedUntil).run();
}

export async function clearLoginFailures(db: D1Database, key: string): Promise<void> {
  await db.prepare("DELETE FROM auth_login_limits WHERE identifier_hash = ?").bind(key).run();
}

export async function verifyBootstrapSecret(provided: string, expected: string | undefined): Promise<boolean> {
  if (!expected || provided.length > 512) return false;
  const [a, b] = await Promise.all([sha256(provided), sha256(expected)]);
  return constantTimeEqual(a, b);
}
