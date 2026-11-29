"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminBell from "@/app/components/admin/AdminBell";
import ClayIcon, { toneForSeed, type ClayIconName } from "@/app/components/mobile/ClayIcon";
import HouseLogo from "@/app/components/mobile/HouseLogo";
import LiveClock from "@/app/components/mobile/LiveClock";
import type { PublicUser } from "@/lib/db";

const MENU: { href: string; label: string; icon: ClayIconName; badge?: boolean; badgeKind?: "requests" | "messages" }[] = [
  { href: "/admin", label: "خانه", icon: "home" },
  { href: "/admin/users", label: "مدیریت کاربران", icon: "users" },
  { href: "/admin/requests", label: "درخواست‌های اعضا", icon: "bell", badge: true, badgeKind: "requests" },
  { href: "/bank/messages", label: "پیام‌ها", icon: "note", badge: true, badgeKind: "messages" },
  { href: "/bank/members", label: "اعضا", icon: "user" },
  { href: "/bank/transactions", label: "تراکنش‌ها", icon: "swap" },
  { href: "/bank/loans", label: "وام‌ها و اقساط", icon: "banknote" },
  { href: "/bank/reports", label: "گزارش‌ها", icon: "chart" },
  { href: "/bank/settings", label: "تنظیمات", icon: "settings" },
  { href: "/bank/audit", label: "سوابق", icon: "history" },
];

function faCount(value: number): string {
  return Number(value || 0).toLocaleString("fa-IR");
}

/** نشان قرمز تعداد درخواست‌های خوانده‌نشده */
function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
      {faCount(count)}
    </span>
  );
}

/**
 * قاب پنل ادمین — هم‌سبک با پوسته «فَم بانک» (پنل یوزر):
 * هدر برند با لوگوی خانه سه‌بعدی + «فَم بانک» + زیرنویس انگلیسی Fam Bank +
 * نوار روز/تاریخ/ساعت زنده + چیپ «مدیر» + آواتار سفالی، منوی کناری دسکتاپ
 * و نوار افقی موبایل با آیکون‌های سه‌بعدی پاستلی.
 * منطق قبلی دست‌نخورده: گارد دسترسی، زنگ درخواست‌های خوانده‌نشده (هر ۳۰ ثانیه)، خروج.
 */
export default function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<PublicUser | null | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  /** جلسه ۴۸ — منوی کشویی بخش‌ها در موبایل (سه خط هامبرگر) */
  const [menuOpen, setMenuOpen] = useState(false);
  /** جلسه ۴۹ — تعداد پیام خوانده‌نشدهٔ اعضا برای نشان قرمز منوی «پیام‌ها» */
  const [msgUnread, setMsgUnread] = useState(0);

  const refreshUnread = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/requests/unread");
      if (!r.ok) return;
      const d = (await r.json()) as { count?: number };
      setUnread(Number.isFinite(d.count) ? Number(d.count) : 0);
    } catch {
      // اعلان حیاتی نیست؛ خطای موقت نادیده گرفته می‌شود
    }
    try {
      const r = await fetch("/api/admin/messages");
      if (!r.ok) return;
      const d = (await r.json()) as { unreadInbox?: number };
      setMsgUnread(Number.isFinite(d.unreadInbox) ? Number(d.unreadInbox) : 0);
    } catch {
      // اعلان حیاتی نیست؛ خطای موقت نادیده گرفته می‌شود
    }
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { user: PublicUser | null }) => {
        if (alive) setMe(d.user ?? null);
      })
      .catch(() => {
        if (alive) setMe(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (me === null) router.replace("/login");
    else if (me && me.role !== "admin") router.replace("/dashboard");
  }, [me, router]);

  // شمارش خوانده‌نشده: با ورود به پنل، با هر تغییر صفحه و هر ۳۰ ثانیه
  useEffect(() => {
    if (me?.role !== "admin") return;
    const timer = setTimeout(() => void refreshUnread(), 0);
    const interval = setInterval(() => void refreshUnread(), 30_000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [me, pathname, refreshUnread]);

  // بستن منوی کشویی با هر لمس لینک (بدون setState در effect، طبق lint)

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (me === undefined) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-50 dark:bg-black dark:text-zinc-50">
        <span className="animate-pulse">
          <HouseLogo size={56} />
        </span>
        <p className="text-sm text-zinc-500">در حال باز کردن پنل مدیریت…</p>
      </main>
    );
  }
  if (me === null || me.role !== "admin") {
    return null; // در حال ریدایرکت
  }

  const displayName = me.fullName || me.username;
  const avatarTone = toneForSeed(me.username);

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-black dark:text-zinc-50">
      {/* هدر برند — هم‌سبک با هدر پوسته موبایل فَم بانک؛ جلسه ۳۷: رنگ برند
          آبی آسمانی شد (به درخواست کاربر، هم لایه یوزر هم ادمین) */}
      <header
        className="sticky top-0 z-30 overflow-hidden bg-gradient-to-bl from-primary-700 via-primary-600 to-primary-500 text-white shadow-lg shadow-primary-800/30"
        data-noprint
      >
        {/* درخشش‌های تزئینی — جلسه ۳۵: radial-gradient به‌جای blur زنده (سرعت اسکرول)؛ جلسه ۳۷: پالت آبی آسمانی */}
        <div aria-hidden className="pointer-events-none absolute -top-12 left-16 size-44 rounded-full" style={{ background: "radial-gradient(closest-side, rgba(56,189,248,0.25), transparent)" }} />
        <div aria-hidden className="pointer-events-none absolute -bottom-16 right-24 size-40 rounded-full" style={{ background: "radial-gradient(closest-side, rgba(125,211,252,0.25), transparent)" }} />
        <div aria-hidden className="pointer-events-none absolute -top-8 left-1/2 size-28 rounded-full" style={{ background: "radial-gradient(closest-side, rgba(186,230,253,0.15), transparent)" }} />
        {/* جلسه ۷۶ (اصلاح اشتباه جلسه ۷۵ — به درخواست کاربر): زنگولهٔ اعلان‌ها
            به هدر برگشت، دکمهٔ قرمز فلش‌دار «خروج» از نوار بالا حذف شد (خروج
            از «فهرست» موبایل و منوی کناری دسکتاپ در دسترس است)، آیکون‌های
            نوار بالا یک پله کوچکتر شدند و نوار بالا باز هم بالاتر نشست */}
        <div className="relative mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pt-1.5 pb-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* جلسه ۴۱ + ۷۶: آیکون‌های ردیف بالای هدر یک پله کوچکتر شدند (به
                درخواست کاربر برای کمتر شدن فشردگی فضای بالای صفحه) */}
            <HouseLogo size={28} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-[15px] font-bold leading-5">فَم بانک</h1>
                <span className="hidden shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white ring-1 ring-inset ring-white/25 sm:inline">
                  پنل مدیریت
                </span>
              </div>
              <p dir="ltr" className="mt-0.5 text-right text-[10px] font-medium leading-3 tracking-wide text-white/55">
                Fam Bank
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {/* جلسه ۷۶ — زنگولهٔ اعلان‌های ادمین (جلسه ۵۱) دوباره سر جای خودش
                در نوار بالا نشست؛ اشتباه جلسه ۷۵ اصلاح شد */}
            <AdminBell />
            <span className="max-w-[9rem] truncate text-xs text-white/80">{displayName}</span>
            <span
              className="clay"
              style={{ width: 30, height: 30, background: `linear-gradient(140deg, ${avatarTone[0]}, ${avatarTone[1]})` }}
            >
              <span className="relative z-10 text-[11px] font-bold text-white">{displayName.trim().charAt(0)}</span>
            </span>
          </div>
        </div>

        {/* نوار روز/تاریخ/ساعت زنده (جلسه ۲۷) — روی زمینه آبی روشن با نسخهٔ پررنگ؛
            جلسه ۴۸: فاصلهٔ پایینی بیشتر تا خط جداکننده پایین‌تر بنشیند */}
        <div className="relative mx-auto flex max-w-6xl justify-center px-4 pb-2.5" data-noprint>
          <LiveClock light />
        </div>

        {/* جلسه ۴۸ — منوی موبایل بازطراحی شد (به درخواست کاربر): به‌جای ردیف
            افقی فشرده، «خانه» به‌صورت ثابت می‌ماند و بقیه سر فصل‌ها در یک
            لیست کشویی هستند که با لمس دکمهٔ سه‌خط بالای صفحه باز می‌شود.
            جلسه ۵۰: عنوان دکمه به درخواست کاربر «فهرست» شد (قبلاً «بخش‌ها»). */}
        <div className="relative mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 pb-3 md:hidden" data-noprint>
          <Link
            href="/admin"
            onClick={() => setMenuOpen(false)}
            title="خانه"
            aria-label="خانه"
            className={`flex shrink-0 items-center gap-1.5 rounded-full text-xs font-bold transition-all ${
              pathname === "/admin"
                ? "bg-white px-4 py-2 text-primary-800 shadow-md shadow-black/20"
                : "border border-white/25 bg-white/15 p-2 text-white hover:bg-white/25"
            }`}
          >
            <ClayIcon name="home" size={18} ghost ghostColor={pathname === "/admin" ? "currentColor" : "#fff"} />
            {/* جلسه ۴۹: در بخش‌های دیگر فقط آیکون خانه دیده می‌شود؛ کلمه «خانه"
                فقط روی خود صفحهٔ خانه نمایش داده می‌شود (به درخواست کاربر) */}
            {pathname === "/admin" ? "خانه" : null}
          </Link>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "بستن فهرست" : "باز کردن فهرست"}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-all ${
              menuOpen
                ? "bg-white text-primary-800 shadow-md shadow-black/20"
                : "border border-white/25 bg-white/15 text-white hover:bg-white/25"
            }`}
          >
            {/* سه خط هامبرگر — با لمس، لیست بخش‌ها باز/بسته می‌شود */}
            <span className="flex flex-col gap-[3px]" aria-hidden>
              <span className={`h-[2px] w-3.5 rounded-full ${menuOpen ? "bg-primary-700" : "bg-white"}`} />
              <span className={`h-[2px] w-3.5 rounded-full ${menuOpen ? "bg-primary-700" : "bg-white"}`} />
              <span className={`h-[2px] w-3.5 rounded-full ${menuOpen ? "bg-primary-700" : "bg-white"}`} />
            </span>
            {menuOpen ? "بستن فهرست" : "فهرست"}
          </button>
        </div>

        {/* لیست کشویی بخش‌ها — همه سر فصل‌ها به‌جز «خانه»؛ در جریان صفحه باز
            می‌شود (نه absolute) تا با overflow هدر بریده نشود */}
        {menuOpen && (
          <nav className="relative mx-auto mb-3 max-w-6xl px-4 md:hidden" data-noprint aria-label="فهرست بخش‌های پنل مدیریت">
            <div className="space-y-1 rounded-3xl border border-white/30 bg-white p-2 shadow-2xl shadow-black/30">
              {MENU.filter((item) => item.href !== "/admin").map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className={`clay-press flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-sm transition ${
                      active
                        ? "bg-gradient-to-l from-primary-700 to-primary-500 font-semibold text-white shadow-md shadow-primary-600/25"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <ClayIcon
                      name={item.icon}
                      size={30}
                      ghost
                      ghostColor={active ? "#fff" : "currentColor"}
                    />
                    <span className="flex-1">{item.label}</span>
                    {item.badgeKind === "requests" && <UnreadBadge count={unread} />}
                    {item.badgeKind === "messages" && <UnreadBadge count={msgUnread} />}
                  </Link>
                );
              })}
              {/* جلسه ۷۶ — با حذف دکمهٔ قرمز خروج از نوار بالا، خروج در موبایل
                  از انتهای همین فهرست در دسترس است (دسکتاپ: منوی کناری) */}
              <div className="my-1 h-px bg-zinc-200 dark:bg-zinc-800" aria-hidden />
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="clay-press flex w-full items-center gap-2.5 rounded-2xl bg-red-500/10 px-3 py-2.5 text-sm font-semibold text-red-600 transition hover:bg-red-500/20 dark:text-red-400"
              >
                <ClayIcon name="logout" size={26} ghost ghostColor="currentColor" />
                خروج از حساب
              </button>
            </div>
          </nav>
        )}
        <div className="relative h-[3px] bg-gradient-to-l from-sky-200 via-sky-300 to-primary-500" />
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 gap-6 px-4 py-6">
        {/* منوی کناری دسکتاپ — جلسه ۶۰: پنل گرادیان آبی طبق طراحی PDF کاربر:
            لوگوی «فم بانک» بالای پنل، آیتم فعال قرص سفید با متن آبی، خروج پایین */}
        <aside className="hidden w-60 shrink-0 md:block" data-noprint>
          <nav className="sticky top-6 flex flex-col rounded-3xl bg-gradient-to-b from-primary-600 via-primary-700 to-primary-900 p-3 text-white shadow-lg shadow-primary-900/30">
            <div className="flex items-center gap-2.5 px-2 pb-3 pt-1">
              <HouseLogo size={40} />
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold leading-5">فَم بانک</h2>
                <p dir="ltr" className="mt-0.5 text-right text-[10px] font-medium leading-3 tracking-wide text-white/60">
                  Fam Bank
                </p>
              </div>
            </div>
            <div className="h-px bg-white/15" aria-hidden />
            <div className="flex-1 space-y-1 py-2">
              {MENU.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`clay-press flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-sm transition ${
                      active
                        ? "bg-white font-bold text-primary-800 shadow-md shadow-black/20"
                        : "text-white/85 hover:bg-white/15 hover:text-white"
                    }`}
                  >
                    <ClayIcon name={item.icon} size={30} ghost ghostColor="currentColor" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badgeKind === "requests" && <UnreadBadge count={unread} />}
                    {item.badgeKind === "messages" && <UnreadBadge count={msgUnread} />}
                  </Link>
                );
              })}
            </div>
            <div className="h-px bg-white/15" aria-hidden />
            <button
              type="button"
              onClick={handleLogout}
              className="clay-press mt-2 flex items-center gap-2.5 rounded-2xl bg-red-500/20 px-3 py-2.5 text-sm font-semibold text-red-100 ring-1 ring-inset ring-red-300/30 transition hover:bg-red-500/30 hover:text-white"
            >
              <ClayIcon name="logout" size={26} ghost ghostColor="currentColor" />
              خروج
            </button>
            <p className="px-3 pb-1 pt-2 text-[10px] leading-5 text-white/55">
              پنل مدیریت فَم بانک — نسخه وب
            </p>
          </nav>
        </aside>
        <section className="min-w-0 flex-1">{children}</section>
      </div>
    </div>
  );
}
