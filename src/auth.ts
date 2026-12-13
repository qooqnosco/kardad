import { PASSWORD_ITERATIONS, PASSWORD_STORAGE_SCHEME } from "./auth-constants";

const encoder = new TextEncoder();
const SESSION_COOKIE = "__Host-kardad_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12;
const PASSWORD_SALT_BYTES = 16;
const PASSWORD_VERIFIER_BYTES = 32;
const DUMMY_SALT = "AAECAwQFBgcICQoLDA0ODw";
const DUMMY_VERIFIER = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

export type AuthBindings = Env & {
  BOOTSTRAP_SECRET?: string;
  AUTH_PEPPER?: string;
};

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
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function isCanonicalBase64Url(value: string, byteLength: number): boolean {
  try {
    const bytes = fromBase64Url(value);
    return bytes.length === byteLength && toBase64Url(bytes) === value;
  } catch {
    return false;
  }
}

export function isValidAuthPepper(pepper: string | undefined): pepper is string {
  return typeof pepper === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(pepper) &&
    isCanonicalBase64Url(pepper, 32);
}

export function isValidPasswordMaterial(salt: string, verifier: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(salt) &&
    /^[A-Za-z0-9_-]{43}$/.test(verifier) &&
    isCanonicalBase64Url(salt, PASSWORD_SALT_BYTES) &&
    isCanonicalBase64Url(verifier, PASSWORD_VERIFIER_BYTES);
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function hmacDigest(pepper: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(fromBase64Url(pepper)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toBase64Url(new Uint8Array(digest));
}

async function deriveVerifierEncryptionKey(userId: string, pepper: string): Promise<CryptoKey> {
  const root = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(fromBase64Url(pepper)),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: asArrayBuffer(encoder.encode(userId)),
      info: asArrayBuffer(encoder.encode("kardad/password-verifier-storage/v1")),
    },
    root,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function passwordVerifierAad(userId: string, salt: string): Uint8Array {
  return encoder.encode(
    `${PASSWORD_STORAGE_SCHEME}\\n${PASSWORD_ITERATIONS}\\n${userId}\\n${salt}`,
  );
}

type ParsedPasswordHash = {
  salt: string;
  iv: string;
  ciphertext: string;
};

function parsePasswordHash(stored: string | null): ParsedPasswordHash | null {
  if (!stored) return null;
  const [scheme, rawIterations, salt, iv, ciphertext, extra] = stored.split("$");
  if (
    extra !== undefined ||
    scheme !== PASSWORD_STORAGE_SCHEME ||
    Number(rawIterations) !== PASSWORD_ITERATIONS ||
    !salt || !iv || !ciphertext ||
    !isCanonicalBase64Url(salt, PASSWORD_SALT_BYTES) ||
    !isCanonicalBase64Url(iv, 12) ||
    !isCanonicalBase64Url(ciphertext, PASSWORD_VERIFIER_BYTES + 16)
  ) return null;
  return { salt, iv, ciphertext };
}

export function getStoredPasswordSalt(stored: string | null): string | null {
  return parsePasswordHash(stored)?.salt ?? null;
}

export function getCanonicalPasswordIdentifier(
  email: string | null | undefined,
  mobile: string | null | undefined,
  suppliedIdentifier: string,
): string {
  if (email?.trim()) return email.trim().toLowerCase();
  if (mobile?.trim()) return mobile.trim();
  const fallback = suppliedIdentifier.trim();
  return fallback.includes("@") ? fallback.toLowerCase() : fallback;
}

export async function getDummyPasswordSalt(identifier: string, pepper: string): Promise<string> {
  const digest = fromBase64Url(await hmacDigest(pepper, `kardad-login-salt-v1\\n${identifier}`));
  return toBase64Url(digest.slice(0, PASSWORD_SALT_BYTES));
}

export async function hashPasswordVerifier(
  userId: string, salt: string, verifier: string, pepper: string | undefined,
): Promise<string> {
  if (!isValidAuthPepper(pepper)) throw new Error("AUTH_CONFIGURATION_ERROR");
  if (!isValidPasswordMaterial(salt, verifier)) throw new Error("INVALID_PASSWORD_MATERIAL");

  const ivBuffer = crypto.getRandomValues(new Uint8Array(12));
  const iv = asArrayBuffer(ivBuffer);
  const key = await deriveVerifierEncryptionKey(userId, pepper);
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: asArrayBuffer(passwordVerifierAad(userId, salt)),
      tagLength: 128,
    },
    key,
    asArrayBuffer(fromBase64Url(verifier)),
  );
  return [
    PASSWORD_STORAGE_SCHEME,
    PASSWORD_ITERATIONS,
    salt,
    toBase64Url(ivBuffer),
    toBase64Url(new Uint8Array(ciphertext)),
  ].join("$");
}

async function decryptPasswordVerifier(
  userId: string,
  stored: string | null,
  pepper: string,
): Promise<Uint8Array | null> {
  const parsed = parsePasswordHash(stored);
  if (!parsed) return null;
  try {
    const key = await deriveVerifierEncryptionKey(userId, pepper);
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: asArrayBuffer(fromBase64Url(parsed.iv)),
        additionalData: asArrayBuffer(passwordVerifierAad(userId, parsed.salt)),
        tagLength: 128,
      },
      key,
      asArrayBuffer(fromBase64Url(parsed.ciphertext)),
    );
    const verifier = new Uint8Array(plaintext);
    return verifier.length === PASSWORD_VERIFIER_BYTES ? verifier : null;
  } catch {
    return null;
  }
}

export async function canDecryptPasswordHash(
  userId: string,
  stored: string | null,
  pepper: string,
): Promise<boolean> {
  if (!isValidAuthPepper(pepper) || !stored) return false;
  return (await decryptPasswordVerifier(userId, stored, pepper)) !== null;
}

async function createProofBytes(
  verifier: Uint8Array,
  identifier: string,
  challengeId: string,
  nonce: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(verifier),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = `kardad-login-proof-v1\\n${identifier}\\n${challengeId}\\n${nonce}`;
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toBase64Url(new Uint8Array(signature));
}

export async function verifyLoginProof(
  userId: string | null,
  stored: string | null,
  identifier: string,
  challengeId: string,
  nonce: string,
  proof: string,
  pepper: string,
): Promise<boolean> {
  const verifier = userId
    ? await decryptPasswordVerifier(userId, stored, pepper)
    : null;
  const candidateKey = verifier ?? fromBase64Url(DUMMY_VERIFIER);
  const expected = await createProofBytes(candidateKey, identifier, challengeId, nonce);
  const proofValid = isCanonicalBase64Url(proof, 32);
  const matches = constantTimeEqual(expected, proofValid ? proof : "A".repeat(43));
  return Boolean(userId && verifier && proofValid && matches);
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
