"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

/** وضعیت ثبت‌نام برای جعبهٔ «وضعیت ثبت‌نام» پایین صفحه (جلسهٔ ۱۱۱ — اصلش جلسهٔ ۹۰) */
type RegStatus = "pending" | "approved" | "rejected" | "unknown";

/** صفحه ثبت‌نام عمومی: حساب جدید پیش‌فرض غیرفعال است تا ادمین فعالش کند */
export default function RegisterPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  // جلسهٔ ۹۳ — فیلد جنسیت (به درخواست کاربر)؛ در ساخت خودکار رکورد عضو استفاده می‌شود
  const [gender, setGender] = useState<"male" | "female" | "">("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  // جلسهٔ ۱۱۱ — مراحل وضعیت ثبت‌نام به درخواست کاربر: بعد از ثبت‌نام، پایین صفحه
  // «منتظر تأیید مدیر» می‌ماند و خودکار به‌روز می‌شود؛ مدیر که تایید کرد متن
  // همین‌جا «مدیر تأیید کرد» می‌شود و اگر رد کرد «مدیر رد کرد» با رنگ قرمز
  const [regUsername, setRegUsername] = useState("");
  const [regStatus, setRegStatus] = useState<RegStatus | null>(null);
  const [regBusy, setRegBusy] = useState(false);

  /** بررسی وضعیت ثبت‌نام از اندپوینت عمومی — silent برای به‌روزرسانی خودکار بی‌چشمک */
  const checkRegStatus = useCallback(async (name: string, silent = false) => {
    const wanted = name.trim();
    if (!wanted) {
      setRegStatus(null);
      return;
    }
    if (!silent) setRegBusy(true);
    try {
      const response = await fetch(
        `/api/auth/registration-status?username=${encodeURIComponent(wanted)}`,
      );
      const data = (await response.json()) as { status?: RegStatus };
      setRegStatus(response.ok && data.status ? data.status : null);
    } catch {
      if (!silent) setRegStatus(null);
    } finally {
      if (!silent) setRegBusy(false);
    }
  }, []);

  // جلسهٔ ۱۱۱ — وقتی ثبت‌نام در انتظار است، هر ۱۰ ثانیه یک‌بار خودکار چک می‌شود
  // تا جعبهٔ پایین صفحه بدون لمس، تغییر تایید/رد مدیر را نشان بدهد؛ رسیدن به
  // وضعیت تایید/رد، پولینگ را خودبه‌خود متوقف می‌کند
  useEffect(() => {
    if (regStatus !== "pending" || !regUsername.trim()) return;
    const timer = setInterval(
      () => void checkRegStatus(regUsername, true),
      10_000,
    );
    return () => clearInterval(timer);
  }, [regStatus, regUsername, checkRegStatus]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (password !== confirmPassword) {
      setError("رمز عبور و تکرار آن یکسان نیستند.");
      return;
    }
    if (!gender) {
      setError("جنسیت را انتخاب کنید.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, fullName, phone, gender }),
      });
      const data = (await response.json()) as { ok?: boolean; message?: string; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error || "ثبت‌نام ناموفق بود.");
        return;
      }
      setSuccess(data.message || "ثبت‌نام انجام شد. پس از فعال‌سازی توسط مدیر وارد شوید.");
      // جلسهٔ ۱۱۱ — نام کاربری ثبت‌شده برای جعبهٔ وضعیت پایین صفحه نگه داشته می‌شود
      setRegUsername(username.trim());
      void checkRegStatus(username.trim());
      setUsername("");
      setPassword("");
      setConfirmPassword("");
      setFullName("");
      setPhone("");
      setGender("");
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-zinc-200 bg-transparent px-3 py-3 text-sm outline-none transition-colors focus:border-primary-500 focus:ring-4 focus:ring-primary-500/10 dark:border-zinc-800 dark:focus:ring-primary-500/20";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-gradient-to-b from-primary-100/70 via-zinc-50 to-zinc-50 p-4 py-10 dark:from-zinc-950 dark:via-black dark:to-black dark:text-zinc-50">
      <div className="flex flex-col items-center gap-2">
        <span className="grid size-14 place-items-center rounded-2xl bg-primary-600 text-2xl font-bold text-white shadow-lg shadow-primary-600/30 dark:bg-primary-500">
          م
        </span>
        <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">Mostafa App</p>
      </div>
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-3xl border border-zinc-200 bg-white p-7 shadow-xl shadow-zinc-200/60 dark:border-zinc-800 dark:bg-zinc-950 dark:shadow-none"
      >
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">ثبت‌نام در Mostafa App</h1>
          <p className="text-xs text-zinc-500">
            حساب شما بعد از ثبت‌نام غیرفعال است و پس از تأیید مدیر فعال می‌شود.
          </p>
        </div>
        <label className="block space-y-1 text-xs text-zinc-500">
          نام کاربری (انگلیسی)
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            dir="ltr"
            autoComplete="username"
            className={`${inputClass} text-left`}
            required
          />
        </label>
        <label className="block space-y-1 text-xs text-zinc-500">
          رمز عبور (حداقل ۶ نویسه)
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            dir="ltr"
            autoComplete="new-password"
            className={`${inputClass} text-left`}
            required
          />
        </label>
        <label className="block space-y-1 text-xs text-zinc-500">
          تکرار رمز عبور
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            dir="ltr"
            autoComplete="new-password"
            className={`${inputClass} text-left`}
            required
          />
        </label>
        <label className="block space-y-1 text-xs text-zinc-500">
          نام و نام خانوادگی (اختیاری)
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1 text-xs text-zinc-500">
        {/* جلسهٔ ۹۳ — فیلد جنسیت (به درخواست کاربر): مرد/زن؛ در ساخت خودکار رکورد
            عضو هنگام تایید ثبت‌نام استفاده می‌شود */}
        <div className="space-y-1 text-xs text-zinc-500">
          جنسیت
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setGender("male")}
              aria-pressed={gender === "male"}
              className={`rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                gender === "male"
                  ? "border-primary-500 bg-primary-50 font-medium text-primary-700 dark:border-primary-500 dark:bg-primary-950/40 dark:text-primary-300"
                  : "border-zinc-200 text-zinc-500 dark:border-zinc-800"
              }`}
            >
              مرد
            </button>
            <button
              type="button"
              onClick={() => setGender("female")}
              aria-pressed={gender === "female"}
              className={`rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                gender === "female"
                  ? "border-primary-500 bg-primary-50 font-medium text-primary-700 dark:border-primary-500 dark:bg-primary-950/40 dark:text-primary-300"
                  : "border-zinc-200 text-zinc-500 dark:border-zinc-800"
              }`}
            >
              زن
            </button>
          </div>
        </div>
          شماره تلفن (اختیاری)
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={inputClass}
          />
        </label>
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">
            {success}
            {/* جلسهٔ ۹۰ — راهنمای دیدن نتیجهٔ تایید/رد؛ جلسهٔ ۱۱۱: جعبهٔ پایین همین صفحه
                خودش به‌روز می‌شود و نیازی به رفتن به صفحهٔ ورود نیست */}
            <span className="mt-2 block text-xs text-zinc-500 dark:text-zinc-400">
              وضعیت ثبت‌نام‌تان در جعبهٔ «وضعیت ثبت‌نام» پایین همین صفحه دیده می‌شود
              و وقتی مدیر تایید یا رد کند، خودش عوض می‌شود.
            </span>
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-primary-600 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-primary-700 disabled:opacity-50 dark:bg-primary-500 dark:hover:bg-primary-600 dark:text-white"
        >
          {busy ? "در حال ثبت‌نام…" : "ثبت‌نام"}
        </button>
        {/* جلسهٔ ۱۱۱ — مراحل وضعیت ثبت‌نام پایین صفحه به درخواست کاربر:
            منتظر تأیید مدیر → مدیر تأیید کرد / مدیر رد کرد (قرمز) */}
        {regStatus && regStatus !== "unknown" && (
          <div className="space-y-2 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
            <p className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <span>وضعیت ثبت‌نام</span>
              {regBusy && <span>…</span>}
            </p>
            {regStatus === "pending" && (
              <p
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                role="status"
              >
                منتظر تأیید مدیر…
                <span className="mt-1 block text-[11px] text-amber-700/80 dark:text-amber-300/80">
                  این جعبه هر چند ثانیه خودش به‌روز می‌شود؛ نتیجه را همین‌جا می‌بینید.
                </span>
              </p>
            )}
            {regStatus === "approved" && (
              <p
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
                role="status"
              >
                مدیر تأیید کرد
                <span className="mt-1 block text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                  حالا می‌توانید با رمز خود از صفحهٔ ورود داخل شوید.
                </span>
              </p>
            )}
            {regStatus === "rejected" && (
              <p
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
                role="status"
              >
                مدیر رد کرد
                <span className="mt-1 block text-[11px] text-red-700/80 dark:text-red-300/80">
                  برای پیگیری با مدیر تماس بگیرید.
                </span>
              </p>
            )}
          </div>
        )}
        <p className="text-center text-xs text-zinc-500">
          حساب دارید؟{" "}
          <Link href="/login" className="font-medium text-primary-700 underline underline-offset-4 dark:text-primary-300">
            وارد شوید
          </Link>
        </p>
      </form>
    </main>
  );
}
