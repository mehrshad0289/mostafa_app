"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ClayIcon, { toneForIcon, type ClayIconName } from "./ClayIcon";
import HouseLogo from "./HouseLogo";
import ServiceDetailScreen from "./ServiceDetailScreen";
import type { SettingsSection } from "./nav";
import { useBackHandler } from "./backGuard";
import type { PublicUser } from "@/lib/db";

/**
 * اسلاید «خدمات» (مدیر) / «بیشتر» (عضو) — جلسه ۵۲ به درخواست کاربر:
 * ۱) صفحهٔ «تنظیمات» حذف شد و همهٔ آیتم‌هایش به‌صورت مربع در همین گرید آمد؛
 * ۲) بدون دوتیکه‌سازی و بدون عنوان گروه — همهٔ مربع‌ها در یک گرید تخت؛
 * ۳) «حساب‌های واریز» به «اطلاعات واریز» تغییر نام داد؛
 * ۴) «پرداخت سهام» و «تسهیلات» حذف شدند (از جلسه ۶۶ در تب «خدمات» عضو هستند).
 * لمس هر مربع جزئیات همان بخش را باز می‌کند (ServiceDetailScreen) و
 * مربع «خروج از حساب» مودال تأیید خروج را باز می‌کند.
 * جلسه ۶۶ (به درخواست کاربر): برای عضو بالای این صفحه یک مستطیل یک‌تیکهٔ
 * برند (آرم فم بانک روی زمینهٔ سرمه‌ای گرادیانی، هم‌رنگ لوگو) اضافه شد تا
 * پس از حذف نوار بالایی پوسته، هویت برند در تب «بیشتر» هم دیده شود.
 * جلسه ۷۱ (به درخواست کاربر «app موبایلی همین پروژه رو طراحی»): مربع
 * «نصب اپ» اضافه شد — بخش نصب اپ موبایل (PWA) با دکمهٔ نصب مستقیم اندروید
 * و راهنمای iOS.
 */

type ServiceTile = {
  label: string;
  icon: ClayIconName;
  target: { section: SettingsSection } | { href: string } | { logout: true };
  adminOnly?: boolean;
  memberOnly?: boolean;
  /** تُن آیکون سفارشی (مثل خروج از حساب) */
  tone?: [string, string];
};

function tilesFor(isAdmin: boolean): ServiceTile[] {
  const tiles: ServiceTile[] = [
    { label: "اطلاعات واریز", icon: "wallet", target: { section: "deposits" } },
    { label: "پروفایل من", icon: "user", target: { section: "profile" } },
    { label: "امنیت و رمز", icon: "shield", target: { section: "security" } },
    { label: "پیام‌ها", icon: "note", target: { section: "messages" }, memberOnly: true },
    { label: "پشتیبان‌گیری", icon: "download", target: { section: "backup" } },
    { label: "ظاهر و تم", icon: "palette", target: { section: "appearance" } },
    { label: "نصب اپ", icon: "download", target: { section: "install" } },
    { label: "راهنما", icon: "info", target: { section: "guide" } },
    { label: "درباره اپ", icon: "info", target: { section: "about" } },
    { label: "تنظیمات بانک", icon: "settings", target: { section: "fund" }, adminOnly: true },
    { label: "پنل مدیریت", icon: "building", target: { href: "/admin" }, adminOnly: true },
  ];
  return tiles.filter((t) => (!t.adminOnly || isAdmin) && (!t.memberOnly || !isAdmin));
}

type ServicesScreenProps = {
  me: PublicUser;
  /** بخش جزئیات باز از قبل (پرش از جای دیگر پنل) — null یعنی گرید مربع‌ها */
  section: SettingsSection | null;
  onSectionChange: (section: SettingsSection | null) => void;
};

export default function ServicesScreen({ me, section, onSectionChange }: ServicesScreenProps) {
  const router = useRouter();
  const isAdmin = me.role === "admin";
  const tiles = tilesFor(isAdmin);

  // مودال تأیید خروج از حساب
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [busy, setBusy] = useState(false);

  /**
   * جلسهٔ ۸۶ — متن بالای صفحهٔ خدمات که ادمین از کارت «متن‌های خانه و خدمات»
   * در خانهٔ پنل مدیریت تنظیم می‌کند؛ خالی یعنی بدون کارت
   */
  const [servicesNotice, setServicesNotice] = useState("");
  useEffect(() => {
    let alive = true;
    fetch("/api/bank/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { servicesNotice?: string } | null) => {
        if (alive && s?.servicesNotice) setServicesNotice(s.servicesNotice);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  /** جلسه ۵۴ — دکمهٔ برگشت گوشی مودال تأیید خروجِ باز را می‌بندد */
  useBackHandler(() => {
    if (confirmLogout) {
      setConfirmLogout(false);
      return true;
    }
    return false;
  }, 2);

  function openTile(tile: ServiceTile) {
    if ("logout" in tile.target) {
      setConfirmLogout(true);
      return;
    }
    if ("href" in tile.target) {
      router.push(tile.target.href);
      return;
    }
    onSectionChange(tile.target.section);
  }

  async function logout() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  /* ---------- نمای جزئیات یک بخش (باز شده از گرید یا پرش از جای دیگر) ---------- */
  if (section) {
    return (
      <ServiceDetailScreen
        me={me}
        section={section}
        onBack={() => onSectionChange(null)}
      />
    );
  }

  /* ---------- گرید تخت مربع‌های خدمات ---------- */
  /* جلسه ۷۲ (به درخواست کاربر — «اندازهٔ تمام صفحات یکسان باشد») ریشهٔ تب
     بیشتر هم پدینگ پایین همان بقیهٔ صفحات (pb-6) گرفت و مودال خروج هم
     max-w-md شد تا هم‌قامت بقیهٔ پنجره‌های بازشو باشد. */
  return (
    <div className="space-y-5 px-4 pb-6 pt-4">
      {/* جلسه ۶۶ — مستطیل یک‌تیکهٔ برند فم بانک (فقط عضو / تب «بیشتر»):
          زمینهٔ گرادیان سرمه‌ای همان لوگو + لوگوی مربعی در راست + نام برند */}
      {!isAdmin && (
        <div
          className="relative overflow-hidden rounded-3xl px-4 py-5 text-white shadow-lg shadow-primary-950/30"
          style={{ background: "linear-gradient(140deg, #212F5A 0%, #0F1B3D 78%)" }}
        >
          <div aria-hidden className="pointer-events-none absolute -top-10 left-6 size-32 rounded-full" style={{ background: "radial-gradient(closest-side, rgba(56,189,248,0.22), transparent)" }} />
          <div aria-hidden className="pointer-events-none absolute -bottom-12 right-10 size-32 rounded-full" style={{ background: "radial-gradient(closest-side, rgba(125,211,252,0.16), transparent)" }} />
          <div className="relative flex items-center gap-3.5">
            <HouseLogo size={58} />
            <div className="min-w-0">
              <p className="text-lg font-black leading-7">فَم بانک</p>
              <p dir="ltr" className="mt-0.5 text-right text-[11px] font-medium tracking-wide text-white/60">
                Fam Bank
              </p>
            </div>
          </div>
        </div>
      )}
      {/* جلسهٔ ۸۶ — متن بالای صفحهٔ خدمات (تنظیم از خانهٔ پنل مدیریت) */}
      {servicesNotice && (
        <div className="rounded-3xl border border-primary-200/70 bg-gradient-to-bl from-primary-50 to-white px-4 py-3 text-center text-sm font-semibold leading-7 text-primary-800 shadow-sm dark:border-primary-900 dark:from-primary-950/50 dark:to-zinc-950 dark:text-primary-200">
          {servicesNotice}
        </div>
      )}
      <div className="grid grid-cols-4 gap-2.5">
        {tiles.map((tile) => {
          const [toneA, toneB] = tile.tone ?? toneForIcon(tile.icon);
          return (
            <button
              key={tile.label}
              type="button"
              onClick={() => openTile(tile)}
              style={{ backgroundImage: `linear-gradient(145deg, ${toneA}30 0%, ${toneB}17 55%, transparent 100%)` }}
              className="clay-press flex flex-col items-center gap-2 rounded-3xl border border-zinc-200/70 bg-white px-1.5 py-3.5 shadow-md shadow-primary-900/5 transition hover:border-primary-300 hover:shadow-lg hover:shadow-primary-900/10 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <ClayIcon name={tile.icon} size={46} tone={tile.tone} />
              <span className="text-center text-[10.5px] font-medium leading-4 text-zinc-700 dark:text-zinc-300">
                {tile.label}
              </span>
            </button>
          );
        })}
        {/* مربع خروج از حساب — آخر گرید، با تُن قرمز */}
        <button
          type="button"
          onClick={() => setConfirmLogout(true)}
          style={{ backgroundImage: "linear-gradient(145deg, #FCA9A930 0%, #D9505017 55%, transparent 100%)" }}
          className="clay-press flex flex-col items-center gap-2 rounded-3xl border border-red-200/70 bg-white px-1.5 py-3.5 shadow-md shadow-primary-900/5 transition hover:border-red-300 hover:shadow-lg hover:shadow-primary-900/10 dark:border-red-900 dark:bg-zinc-950"
        >
          <ClayIcon name="logout" size={46} tone={["#FCA9A9", "#D95050"]} />
          <span className="text-center text-[10.5px] font-medium leading-4 text-red-700 dark:text-red-400">
            خروج از حساب
          </span>
        </button>
      </div>

      <p className="pb-2 text-center text-[11px] leading-6 text-zinc-400">
        برای هر خدمت فقط کافی است مربعش را بزنید؛ مستقیم به همان بخش می‌روید.
      </p>

      {/* مودال تأیید خروج */}
      {confirmLogout && (
        <div data-swipe-ignore className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-3xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
            <ClayIcon name="logout" size={48} tone={["#FCA9A9", "#D95050"]} />
            <h3 className="mt-3 text-sm font-bold">خروج از حساب</h3>
            <p className="mt-1.5 text-xs leading-6 text-zinc-600 dark:text-zinc-400">
              مطمئنید که می‌خواهید از فَم بانک خارج شوید؟
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => void logout()}
                disabled={busy}
                className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busy ? "در حال خروج…" : "خروج"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmLogout(false)}
                className="flex-1 rounded-xl border border-zinc-300 px-4 py-2.5 text-xs font-semibold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
