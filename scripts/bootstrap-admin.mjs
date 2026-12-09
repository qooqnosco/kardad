#!/usr/bin/env node
import { createInterface } from "node:readline";
import { webcrypto } from "node:crypto";

const PASSWORD_ITERATIONS = 600_000;
const encoder = new TextEncoder();

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function derivePasswordMaterial(password, existingSalt) {
  const salt = existingSalt
    ? Buffer.from(existingSalt, "base64url")
    : webcrypto.getRandomValues(new Uint8Array(16));
  if (salt.length !== 16) throw new Error("نمک احراز هویت معتبر نیست.");
  const key = await webcrypto.subtle.importKey(
    "raw",
    encoder.encode(password.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await webcrypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PASSWORD_ITERATIONS },
    key,
    256,
  );
  return { salt: toBase64Url(salt), verifier: toBase64Url(new Uint8Array(bits)) };
}

const BASE_URL = "https://kardad.qooqnos.workers.dev";

function askVisible(label) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(label, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function askHidden(label) {
  const stdin = process.stdin;
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    return Promise.reject(new Error("این فرمان باید در یک ترمینال تعاملی اجرا شود تا گذرواژه و راز نمایش داده نشوند."));
  }

  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error) => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          finish(new Error("فرایند توسط کاربر لغو شد."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        if (character >= " ") value += character;
      }
    };

    process.stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

function explainError(code) {
  const messages = {
    BOOTSTRAP_UNAVAILABLE: "راز یک‌بارمصرف در Worker تنظیم نشده یا مقدار واردشده درست نیست.",
    AUTH_CONFIGURATION_ERROR: "راز امنیتی AUTH_PEPPER در Worker تنظیم نشده یا قالب آن معتبر نیست.",
    BOOTSTRAP_ALREADY_USED_OR_CONFLICT: "راه‌اندازی اولیه قبلاً انجام شده یا تعارضی در داده‌ها وجود دارد.",
    VALIDATION_FAILED: "نام، رایانامه، شماره همراه یا گذرواژه با قواعد سامانه سازگار نیست.",
    BOOTSTRAP_SERVER_ONLY: "این مسیر فقط باید از اسکریپت محلی و بدون مرورگر فراخوانی شود.",
  };
  return messages[code] ?? `راه‌اندازی مدیر ناموفق بود (HTTP ${code || "نامشخص"}).`;
}

async function main() {
  if (Number(process.versions.node.split(".")[0]) < 22) {
    throw new Error("برای اجرای این ابزار Node.js نسخه 22 یا بالاتر لازم است.");
  }

  console.log("\nراه‌اندازی یک‌باره مدیر سامانه کارداد");
  console.log("اطلاعات فقط در همین فرایند استفاده می‌شوند و در فایل یا تاریخچه فرمان ذخیره نمی‌شوند.\n");

  const displayName = await askVisible("نام و نام خانوادگی مدیر: ");
  const email = await askVisible("رایانامه (در صورت نداشتن خالی بگذارید): ");
  const mobile = await askVisible("شماره همراه با پیش‌شماره کشور (در صورت نداشتن خالی بگذارید): ");
  if (!email && !mobile) throw new Error("حداقل یکی از رایانامه یا شماره همراه باید وارد شود.");

  const bootstrapSecret = await askHidden("راز یک‌بارمصرف BOOTSTRAP_SECRET (بدون نمایش): ");
  if (bootstrapSecret.length < 32) throw new Error("راز یک‌بارمصرف باید دست‌کم ۳۲ نویسه داشته باشد.");

  const password = await askHidden("گذرواژه مدیر (حداقل ۱۴ نویسه، بدون نمایش): ");
  if (password.length < 14 || password.length > 128) throw new Error("گذرواژه باید بین ۱۴ تا ۱۲۸ نویسه باشد.");
  const confirmPassword = await askHidden("تکرار گذرواژه (بدون نمایش): ");
  if (password !== confirmPassword) throw new Error("دو گذرواژه یکسان نیستند.");

  const saltResponse = await fetch(`${BASE_URL}/api/auth/bootstrap/salt`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Kardad-Bootstrap-Secret": bootstrapSecret,
    },
    body: JSON.stringify({
      ...(email ? { email } : {}),
      ...(mobile ? { mobile } : {}),
    }),
    redirect: "error",
  });
  const saltPayload = await saltResponse.json().catch(() => ({}));
  if (!saltResponse.ok) {
    const code = typeof saltPayload.error === "string" ? saltPayload.error : "";
    throw new Error(explainError(code));
  }
  if (saltPayload.iterations !== PASSWORD_ITERATIONS || saltPayload.algorithm !== "PBKDF2-SHA-256") {
    throw new Error("پیکربندی نمک گذرواژه معتبر نیست.");
  }
  const material = await derivePasswordMaterial(password, saltPayload.salt);
  const response = await fetch(`${BASE_URL}/api/auth/bootstrap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Kardad-Bootstrap-Secret": bootstrapSecret,
    },
    body: JSON.stringify({
      displayName,
      email,
      mobile,
      ...material,
    }),
    redirect: "error",
  });

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    // The response is intentionally handled without printing headers or cookies.
  }

  if (!response.ok) {
    const code = typeof payload.error === "string" ? payload.error : "";
    throw new Error(explainError(code));
  }

  console.log("\nحساب مدیر اولیه با موفقیت ایجاد شد.");
  console.log(`شناسه کاربر: ${payload.user?.id ?? "ثبت شد"}`);
  console.log("اکنون در نشانی زیر با رایانامه/شماره همراه و گذرواژه تعیین‌شده وارد شوید:");
  console.log(BASE_URL);
  console.log("\nاقدام امنیتی ضروری: همین حالا در Cloudflare Dashboard به Worker کارداد > Settings > Variables and Secrets بروید و Secret با نام BOOTSTRAP_SECRET را حذف کنید.");
  console.log("این اسکریپت عمداً کوکی نشست یا گذرواژه را چاپ نمی‌کند.");
}

main().catch((error) => {
  console.error(`\nخطا: ${error instanceof Error ? error.message : "عملیات ناموفق بود"}`);
  process.exitCode = 1;
});
