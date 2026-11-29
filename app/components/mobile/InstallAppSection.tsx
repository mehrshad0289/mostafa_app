"use client";

import { useEffect, useState } from "react";
import ClayIcon from "./ClayIcon";
import HouseLogo from "./HouseLogo";

/**
 * بخش «نصب اپ روی گوشی» (جلسه ۷۱) — فَم بانک حالا یک اپ موبایل واقعی است:
 * manifest + آیکون + سرویس‌ورکر (public/manifest.webmanifest و public/sw.js)
 * و از layout ریشه لینک می‌شوند. روی اندروید (کروم) اگر مرورگر رویداد
 * beforeinstallprompt بدهد، دکمهٔ نصب مستقیم می‌آید؛ روی iOS نصب با
 * «افزودن به صفحه اصلی» سافاری انجام می‌شود. اگر اپ از قبل نصب باشد و در
 * حالت standalone باز شود، پیام نصب‌بودن نشان داده می‌شود.
 * این بخش فقط توضیح و دکمه است و هیچ داده‌ای از سرور نمی‌خواند.
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const STEPS_ANDROID = [
  "این صفحه را در مرورگر Chrome گوشی باز کنید.",
  "از منوی سه‌نقطهٔ بالای مرورگر (⋮) گزینهٔ «نصب برنامه» یا «افزودن به صفحه اصلی» را بزنید.",
  "پنجرهٔ بازشده را تأیید کنید؛ آیکون فم بانک کنار بقیه اپ‌های گوشی می‌نشیند.",
];

const STEPS_IOS = [
  "این صفحه را در Safari گوشی باز کنید.",
  "دکمهٔ اشتراک‌گذاری (مربع با فلش رو به بالا) را بزنید.",
  "گزینهٔ «افزودن به صفحه اصلی» را انتخاب و تأیید کنید؛ اپ تمام‌صفحه و بدون نوار مرورگر باز می‌شود.",
];

function StepList({ steps }: { steps: string[] }) {
  return (
    <ul className="mt-2.5 space-y-1.5">
      {steps.map((line, index) => (
        <li
          key={line}
          className="flex items-start gap-2 text-xs leading-6 text-zinc-600 dark:text-zinc-300"
        >
          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary-100 text-[10px] font-bold text-primary-800 dark:bg-primary-950 dark:text-primary-300">
            {(index + 1).toLocaleString("fa-IR")}
          </span>
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );
}

export default function InstallAppSection() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
    // setState داخل تایمر — همان الگوی رعایت قانون eslint set-state-in-effect
    // (پیشینه جلسه‌های ۶۴ و ۶۹)
    const timer = window.setTimeout(() => {
      if (standalone) setInstalled(true);
    }, 0);
    function onPrompt(event: Event) {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    }
    function onInstalled() {
      setInstalled(true);
      setPromptEvent(null);
    }
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "accepted") setAccepted(true);
    setPromptEvent(null);
  }

  return (
    <div className="space-y-3">
      {/* معرفی اپ */}
      <div className="rounded-3xl border border-primary-200 bg-gradient-to-bl from-primary-50 to-white p-4 shadow-sm dark:border-primary-900 dark:from-primary-950/50 dark:to-zinc-950">
        <div className="flex items-center gap-3">
          <HouseLogo size={52} />
          <p className="text-xs leading-6 text-zinc-600 dark:text-zinc-300">
            فَم بانک را روی صفحهٔ اصلی گوشی نصب کنید: بدون نوار مرورگر، تمام‌صفحه،
            با آیکون اختصاصی و باز شدن سریع — دقیقاً مثل بقیهٔ اپ‌های گوشی.
          </p>
        </div>
      </div>

      {/* اگر اپ همین حالا نصب است و در حالت standalone باز شده */}
      {installed && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-300 bg-emerald-50 px-3 py-3 text-xs leading-6 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <ClayIcon name="check" size={22} ghost ghostColor="#10B981" />
          فَم بانک روی این گوشی نصب است — از آیکونش روی صفحهٔ اصلی بازش کنید.
        </div>
      )}

      {/* دکمهٔ نصب مستقیم (اندروید/کروم وقتی مرورگر اجازه بدهد) */}
      {!installed && promptEvent && (
        <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
          {accepted ? (
            <p className="flex items-center gap-2 text-xs leading-6 text-emerald-700 dark:text-emerald-400">
              <ClayIcon name="check" size={20} ghost ghostColor="#10B981" />
              نصب انجام شد؛ آیکون فم بانک را در صفحهٔ اصلی گوشی ببینید.
            </p>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void install()}
                className="w-full rounded-xl bg-gradient-to-l from-primary-700 to-primary-500 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-primary-600/25"
              >
                نصب روی گوشی
              </button>
              <p className="mt-2 text-[11px] leading-5 text-zinc-500">
                با این دکمه خودِ گوشی اپ را نصب می‌کند؛ نیازی به مراحل راهنما نیست.
              </p>
            </>
          )}
        </div>
      )}

      {/* راهنمای اندروید */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-2.5">
          <ClayIcon name="phone" size={36} />
          <h3 className="text-sm font-bold">اندروید — مرورگر Chrome</h3>
        </div>
        <StepList steps={STEPS_ANDROID} />
      </div>

      {/* راهنمای iOS */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-2.5">
          <ClayIcon name="phone" size={36} tone={["#C3AEF5", "#8460D6"]} />
          <h3 className="text-sm font-bold">آیفون و آیپد — Safari</h3>
        </div>
        <StepList steps={STEPS_IOS} />
      </div>

      {/* نکتهٔ امنیتی/کاربردی */}
      <div className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
        <p className="text-[11px] leading-6 text-zinc-500 dark:text-zinc-400">
          نصب فقط روی همین گوشی انجام می‌شود و دسترسی جدیدی به داده‌های بانک
          نمی‌دهد؛ بعد از نصب هم همان نام کاربری و رمز خودتان لازم است.
        </p>
      </div>
    </div>
  );
}
