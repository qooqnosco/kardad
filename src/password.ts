import { PASSWORD_ITERATIONS } from "./auth-constants";

const encoder = new TextEncoder();

export type PasswordMaterial = { salt: string; verifier: string };

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeSalt(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]{22}$/.test(value)) throw new Error("نمک احراز هویت معتبر نیست.");
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytes.length !== 16 || toBase64Url(bytes) !== value) throw new Error("نمک احراز هویت معتبر نیست.");
  return bytes;
}

export async function derivePasswordMaterial(password: string, existingSalt?: string): Promise<PasswordMaterial> {
  if (password.length < 14 || password.length > 128) {
    throw new Error("گذرواژه باید بین ۱۴ تا ۱۲۸ نویسه باشد.");
  }
  const salt = existingSalt ? decodeSalt(existingSalt) : crypto.getRandomValues(new Uint8Array(16));
  const saltBuffer = new ArrayBuffer(16);
  new Uint8Array(saltBuffer).set(salt);
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations: PASSWORD_ITERATIONS },
    key,
    256,
  );
  return { salt: toBase64Url(new Uint8Array(saltBuffer)), verifier: toBase64Url(new Uint8Array(bits)) };
}
