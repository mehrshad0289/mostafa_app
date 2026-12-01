"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/** وضعیت ثبت‌نام برای جعبهٔ پایین صفحه (جلسهٔ ۹۰) */
type RegStatus = "pending" | "approved" | "rejected" | "unknown";

/** پیام وضعیت ثبت‌نام به رنگ همان وضعیت — پایین صفحهٔ ورود دیده می‌شود
 *  جلسهٔ ۱۱۱ — متن مراحل به درخواست کاربر: «منتظر تأیید مدیر» → «مدیر تأیید کرد»
 *  / «مدیر رد کرد» با رنگ قرمز */
function regStatusView(status: RegStatus | null): { text: string; sub: string; cls: string } | null {
  if (!status) return null;
  switch (status) {
    case "pending":
      return {
        text: "منتظر تأیید مدیر…",
        sub: "این جعبه هر چند ثانیه خودش به‌روز می‌شود؛ نتیجه را همین‌جا می‌بینید.",
        cls: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300",
      };
    case "approved":
      return {
        text: "مدیر تأیید کرد",
        sub: "حالا می‌توانید با رمز خود وارد شوید.",
        cls: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300",
      };
    case "rejected":
      return {
        text: "مدیر رد کرد",
        sub: "برای پیگیری با مدیر تماس بگیرید.",
        cls: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300",
      };
    case "unknown":
      return {
        text: "ثبت‌نامی از طریق صفحهٔ ثبت‌نام برای این نام کاربری پیدا نشد.",
        sub: "",
        cls: "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300",
      };
  }
}

/** صفحه ورود: نام کاربری + رمز → ادمین به /admin و عضو به /dashboard می‌رود */
export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // جلسهٔ ۹۰ — جعبهٔ «وضعیت ثبت‌نام» پایین صفحه: بعد از تایید/رد مدیر، عضو با
  // نام کاربری‌اش نتیجه را همین‌جا می‌بیند؛ بعد از خطای 403 ورود هم خودکار چک می‌شود
  const [regUsername, setRegUsername] = useState("");
  const [regStatus, setRegStatus] = useState<RegStatus | null>(null);
  const [regBusy, setRegBusy] = useState(false);

  /** بررسی وضعیت ثبت‌نام یک نام کاربری از اندپوینت عمومی و نمایش در جعبهٔ پایین */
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
      const data = (await response.json()) as { status?: RegStatus; error?: string };
      setRegStatus(response.ok && data.status ? data.status : null);
    } catch {
      if (!silent) setRegStatus(null);
    } finally {
      if (!silent) setRegBusy(false);
    }
  }, []);

  // جلسهٔ ۱۱۱ — وقتی وضعیت «در انتظار» است، هر ۱۰ ثانیه یک‌بار خودکار چک می‌شود
  // تا جعبهٔ پایین صفحه بدون لمس دوباره، تایید/رد مدیر را نشان بدهد؛ رسیدن به
  // وضعیت تایید/رد پولینگ را متوقف می‌کند
  useEffect(() => {
    if (regStatus !== "pending" || !regUsername.trim()) return;
    const timer = setInterval(
      () => void checkRegStatus(regUsername, true),
      10_000,
    );
    return () => clearInterval(timer);
  }, [regStatus, regUsername, checkRegStatus]);

  // کلید موقت ورود بدون رمز ادمین در route سرور می‌ماند؛ در UI هیچ نشانه‌ای از آن
  // نمایش داده نمی‌شود تا بازدیدکنندگان سایت از وجود آن خبره نشوند
  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await response.json()) as {
        user?: { role: "admin" | "member" };
        error?: string;
      };
      if (!response.ok || !data.user) {
        setError(data.error || "نام کاربری یا رمز عبور اشتباه است");
        // جلسهٔ ۹۰ — خطاهای 403 (در انتظار تأیید / ردشده) پیغامشان خودکار در
        // جعبهٔ وضعیت پایین صفحه هم می‌آید تا عضو بدون تماس نتیجه را ببیند
        if (response.status === 403 && username.trim()) {
          setRegUsername(username.trim());
          void checkRegStatus(username);
        }
        return;
      }
      // جلسه بیست‌وسوم: عضو بعد از ورود به پوسته موبایل جدید (/mobile) می‌رود
      router.replace(data.user.role === "admin" ? "/admin" : "/mobile");
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-zinc-200 bg-transparent px-3 py-3 text-sm outline-none transition-colors focus:border-primary-500 focus:ring-4 focus:ring-primary-500/10 dark:border-zinc-800 dark:focus:ring-primary-500/20";

  return (
    <main className="mobile-shell flex min-h-screen flex-col items-center justify-center gap-6 bg-gradient-to-b from-primary-100/70 via-zinc-50 to-zinc-50 p-4 dark:from-zinc-950 dark:via-black dark:to-black dark:text-zinc-50">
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
          <h1 className="text-lg font-semibold">ورود به Mostafa App</h1>
          <p className="text-xs text-zinc-500">
            با نام کاربری و رمز عبور خود وارد شوید.
          </p>
        </div>
        <label className="block space-y-1 text-xs text-zinc-500">
          نام کاربری
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            dir="ltr"
            autoComplete="username"
            className={`${inputClass} text-left`}
          />
        </label>
        <label className="block space-y-1 text-xs text-zinc-500">
          رمز عبور
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            dir="ltr"
            autoComplete="current-password"
            className={`${inputClass} text-left`}
          />
        </label>
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-primary-600 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-primary-700 disabled:opacity-50 dark:bg-primary-500 dark:hover:bg-primary-600 dark:text-white"
        >
          {busy ? "در حال ورود…" : "ورود"}
        </button>
        <p className="text-center text-xs text-zinc-500">
          حساب ندارید؟{" "}
          <Link href="/register" className="font-medium text-primary-700 underline underline-offset-4 dark:text-primary-300">
            ثبت‌نام کنید
          </Link>
        </p>
        <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
          {/* جلسهٔ ۹۰ — وضعیت ثبت‌نام پایین صفحهٔ ورود: بعد از تایید/رد مدیر، پیغام همین‌جا می‌آید */}
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">وضعیت ثبت‌نام</p>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={regUsername}
              onChange={(e) => setRegUsername(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void checkRegStatus(regUsername);
                }
              }}
              dir="ltr"
              placeholder="نام کاربری ثبت‌نام‌شده"
              className={`${inputClass} flex-1 text-left`}
            />
            <button
              type="button"
              onClick={() => void checkRegStatus(regUsername)}
              disabled={regBusy}
              className="shrink-0 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {regBusy ? "…" : "بررسی وضعیت"}
            </button>
          </div>
          {(() => {
            const view = regStatusView(regStatus);
            if (!view) return null;
            return (
              <p className={`mt-3 rounded-xl border px-3 py-2 text-xs leading-5 ${view.cls}`} role="status">
                {view.text}
                {view.sub && (
                  <span className="mt-1 block text-[11px] opacity-80">{view.sub}</span>
                )}
              </p>
            );
          })()}
        </div>
      </form>
    </main>
  );
}
