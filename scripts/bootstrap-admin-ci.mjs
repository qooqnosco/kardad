#!/usr/bin/env node
import { webcrypto } from "node:crypto";

const BASE_URL = "https://kardad.qooqnos.workers.dev";
const ITERATIONS = 600_000;
const encoder = new TextEncoder();

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function main() {
  if (Number(process.versions.node.split(".")[0]) < 22) {
    throw new Error("Node.js 22 or newer is required.");
  }

  const email = required("KARDAD_BOOTSTRAP_EMAIL").trim().toLowerCase();
  const displayName = required("KARDAD_BOOTSTRAP_NAME").trim();
  const bootstrapSecret = required("KARDAD_BOOTSTRAP_SECRET");
  const password = required("KARDAD_BOOTSTRAP_PASSWORD");

  if (password.length < 14 || password.length > 128) throw new Error("Password length is invalid.");
  if (displayName.length < 2 || displayName.length > 120) throw new Error("Display name is invalid.");

  const headers = {
    "Content-Type": "application/json",
    "X-Kardad-Bootstrap-Secret": bootstrapSecret,
  };

  const saltResponse = await fetch(`${BASE_URL}/api/auth/bootstrap/salt`, {
    method: "POST",
    headers,
    body: JSON.stringify({ email }),
    redirect: "error",
  });
  const saltPayload = await saltResponse.json().catch(() => ({}));
  if (!saltResponse.ok) {
    throw new Error(`Bootstrap salt endpoint rejected the request (HTTP ${saltResponse.status}, ${saltPayload.error ?? "UNKNOWN"}).`);
  }
  if (saltPayload.iterations !== ITERATIONS || saltPayload.algorithm !== "PBKDF2-SHA-256") {
    throw new Error("Server password derivation parameters did not match expected values.");
  }

  const saltBytes = Buffer.from(saltPayload.salt, "base64url");
  if (saltBytes.length !== 16) throw new Error("Server returned an invalid password salt.");

  const passwordKey = await webcrypto.subtle.importKey(
    "raw",
    encoder.encode(password.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const verifierBits = await webcrypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: ITERATIONS },
    passwordKey,
    256,
  );
  const salt = saltBytes.toString("base64url");
  const verifier = Buffer.from(verifierBits).toString("base64url");

  const bootstrapResponse = await fetch(`${BASE_URL}/api/auth/bootstrap`, {
    method: "POST",
    headers,
    body: JSON.stringify({ displayName, email, mobile: "", salt, verifier }),
    redirect: "error",
  });
  const bootstrapPayload = await bootstrapResponse.json().catch(() => ({}));
  if (!bootstrapResponse.ok) {
    throw new Error(`Administrator bootstrap failed (HTTP ${bootstrapResponse.status}, ${bootstrapPayload.error ?? "UNKNOWN"}).`);
  }
  if (!bootstrapPayload.user?.id || bootstrapPayload.user.email !== email) {
    throw new Error("Bootstrap response did not contain the expected administrator identity.");
  }

  process.stdout.write(`KARDAD_BOOTSTRAP_SUCCESS ${JSON.stringify({
    userId: bootstrapPayload.user.id,
    email: bootstrapPayload.user.email,
    displayName: bootstrapPayload.user.displayName,
  })}\n`);
}

main().catch((error) => {
  process.stderr.write(`KARDAD_BOOTSTRAP_FAILED ${error instanceof Error ? error.message : "UNKNOWN"}\n`);
  process.exitCode = 1;
});
