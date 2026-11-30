"use client";

/**
 * پنل «ثبت‌نام‌ها» خانهٔ ادمین (جلسهٔ ۸۴ — به درخواست کاربر: نوتیفیکیشن ثبت‌نام
 * جدید برای مدیر + آیکونی در خانه که درخواست‌دهندگان داخلش دیده شوند).
 * فهرست درخواست‌های ثبت‌نام در انتظار تأیید با دکمهٔ «تأیید» و «رد» + فهرست
 * بررسی‌شده‌ها. داده از والد می‌آید؛ هر عمل با POST /api/admin/registrations
 * انجام و با onRefresh به والد برای به‌روزرسانی پالس/باج برگردانده می‌شود.
 */
import { useState } from "react";
import ClayIcon from "@/app/components/mobile/ClayIcon";
import type { RegistrationEntry } from "@/lib/db";

const jalaliDateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium",
});

function faDate(iso: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "—";
  return jalaliDateFmt.format(date);
}

type RegistrationsPanelProps = {
  pending: RegistrationEntry[];
  reviewed: RegistrationEntry[];
  loaded: boolean;
  onRefresh: () => void;
  onClose: () => void;
};

export default function RegistrationsPanel({
  pending,
  reviewed,
  loaded,
  onRefresh,
  onClose,
}: RegistrationsPanelProps) {
  const [actingId, setActingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function review(userId: string, action: "approve" | "reject") {
    setActingId(userId);
    setError("");
    setMessage("");
    try {
      const r = await fetch("/api/admin/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, action }),
      });
      const d = (await r.json()) as { message?: string; error?: string };
      if (!r.ok) {
        setError(d.error || "بررسی درخواست ناموفق بود.");
        return;
      }
      setMessage(d.message || (action === "approve" ? "تأیید شد." : "رد شد."));
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setActingId("");
    }
  }

  return (
    <div
      className={`max-w-2xl rounded-3xl border p-4 shadow-sm ${
        pending.length > 0
          ? "border-amber-200/80 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/60"
          : "border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-950"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <ClayIcon name="user" size={40} />
          <div>
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              ثبت‌نام‌های در انتظار تأیید
            </p>
            <p className="mt-1 text-xl font-bold text-zinc-800 dark:text-zinc-100">
              {loaded ? (
                <>
                  {pending.length.toLocaleString("fa-IR")}
                  <span className="mr-1 text-xs font-normal opacity-70">درخواست</span>
                </>
              ) : (
                "…"
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-3 py-1.5 text-[11px] font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        >
          بستن
        </button>
      </div>

      {pending.length === 0 && loaded && (
        <p className="mt-3 text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">
          درخواست ثبت‌نام جدیدی نیست؛ هر ثبت‌نام تازه از صفحهٔ عمومی، همین‌جا با
          اعلان (پالس و عدد) نمایش داده می‌شود.
        </p>
      )}

      <div className="mt-3 space-y-2">
        {pending.map((entry) => (
          <div
            key={entry.userId}
            className="rounded-2xl border border-zinc-200/80 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {entry.fullName || "بدون نام"}
                  <span className="mr-2 text-[11px] font-normal text-zinc-500" dir="ltr">
                    @{entry.username}
                  </span>
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  ثبت‌نام: {faDate(entry.requestedAt)}
                  {entry.phone ? ` · تلفن: ${entry.phone}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={actingId === entry.userId}
                  onClick={() => void review(entry.userId, "approve")}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  تأیید
                </button>
                <button
                  type="button"
                  disabled={actingId === entry.userId}
                  onClick={() => void review(entry.userId, "reject")}
                  className="rounded-xl border border-red-300 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  رد
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {reviewed.length > 0 && (
        <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <p className="mb-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            بررسی‌شده‌ها
          </p>
          <div className="space-y-1.5">
            {reviewed.slice(0, 8).map((entry) => (
              <div
                key={entry.userId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-zinc-50 px-3 py-1.5 text-[11px] dark:bg-zinc-900"
              >
                <span className="truncate">
                  {entry.fullName || "بدون نام"}
                  <span className="mr-2 text-zinc-500" dir="ltr">
                    @{entry.username}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-zinc-400">{faDate(entry.reviewedAt ?? "")}</span>
                  <span
                    className={`rounded-lg border px-2 py-0.5 ${
                      entry.status === "approved"
                        ? "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400"
                        : "border-red-200 text-red-600 dark:border-red-900 dark:text-red-400"
                    }`}
                  >
                    {entry.status === "approved" ? "تأییدشده" : "ردشده"}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {message && (
        <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-400" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="mt-3 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
