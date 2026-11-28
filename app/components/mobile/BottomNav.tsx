"use client";

import ClayIcon, { type ClayIconName } from "./ClayIcon";

/** جلسه ۵۲: نوار پایین ۳ آیتمی به ترتیب درخواست کاربر — خانه، تراکنش‌ها،
 *  خدمات؛ «تنظیمات» حذف شد و همهٔ آیتم‌هایش به‌صورت مربع در «خدمات» آمد.
 *  جلسه ۶۶ (به درخواست کاربر — فقط لایه یوزر): نوار پایین عضو ۴ آیتمی شد به
 *  ترتیب خدمات ← خانه ← گزارش ← بیشتر؛ «گزارش» همان صفحهٔ تراکنش‌های قبلی است
 *  (فقط برچسب عوض شد) و «بیشتر» همان گرید خدمات قبلی است. مدیر با ساختار
 *  قبلی (۳ آیتم) می‌ماند تا درخواست «برای یوزر» دقیق اجرا شده باشد.
 *  ترتیب آرایه = ترتیب دیداری راست‌به‌چپ (RTL). */
export type MobileTab = "home" | "transactions" | "services" | "more";

type NavItem = { key: MobileTab; label: string; icon: ClayIconName };

/** نوار پایین عضو — جلسه ۶۶: خدمات اول، بعد خانه، بعد گزارش، بعد بیشتر */
const NAV_MEMBER: NavItem[] = [
  { key: "services", label: "خدمات", icon: "grid" },
  { key: "home", label: "خانه", icon: "home" },
  { key: "transactions", label: "گزارش", icon: "chart" },
  { key: "more", label: "بیشتر", icon: "more" },
];

/** نوار پایین مدیر — ساختار قبلی (جلسه ۵۲) دست‌نخورده */
const NAV_ADMIN: NavItem[] = [
  { key: "home", label: "خانه", icon: "home" },
  { key: "transactions", label: "تراکنش‌ها", icon: "swap" },
  { key: "services", label: "خدمات", icon: "grid" },
];

type BottomNavProps = {
  active: MobileTab;
  onChange: (tab: MobileTab) => void;
  /** جلسه ۶۶ — نقش کاربر برای انتخاب ستون آیتم‌ها؛ قبل از لود کاربر false */
  isAdmin?: boolean;
};

/** نوار ناوبری پایین ثابت — جلسه ۳۶: فوتر سفید به درخواست کاربر (جلوهٔ زیباتر)
 *  با قرص فعال تینت برند، آیکون فعال رنگی و آیکون/برچسب غیرفعال خاکستری؛
 *  نوار باریک برند بالای نوار حفظ شد تا هویت برند بماند (جلسه ۳۷: آبی آسمانی).
 *  جلسه ۶۰ — آیتم فعال = مربع گرد گرادیان آبی با گلیف سفید + برچسب آبی پررنگ.
 *  جلسه ۶۶ — عضو ۴ آیتم (خدمات/خانه/گزارش/بیشتر)، مدیر ۳ آیتم قبلی. */
export default function BottomNav({ active, onChange, isAdmin = false }: BottomNavProps) {
  const items = isAdmin ? NAV_ADMIN : NAV_MEMBER;
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200/80 bg-white shadow-[0_-10px_30px_-15px_rgba(15,23,42,0.25)] dark:border-zinc-800 dark:bg-zinc-950"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="ناوبری اصلی"
    >
      {/* نوار باریک برند آبی آسمانی — هماهنگ با لوگو و هدر (جلسه ۳۷) */}
      <div aria-hidden className="h-[2px] w-full bg-gradient-to-l from-sky-200 via-sky-300 to-primary-500" />
      <div className="mx-auto flex max-w-md items-stretch justify-around gap-1 px-2 py-1.5">
        {items.map((item) => {
          const isActive = active === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onChange(item.key)}
              aria-current={isActive ? "page" : undefined}
              className={`clay-press flex flex-1 flex-col items-center gap-1 rounded-2xl px-1 py-1 transition-colors ${
                isActive ? "" : "opacity-90"
              }`}
            >
              {isActive ? (
                <>
                  <span
                    aria-hidden
                    className="grid size-10 place-items-center rounded-2xl bg-gradient-to-tl from-primary-700 to-primary-500 shadow-md shadow-primary-600/40"
                  >
                    <ClayIcon name={item.icon} size={22} ghost ghostColor="#fff" />
                  </span>
                  <span className="text-[10px] font-bold leading-3 text-primary-700 dark:text-primary-300">
                    {item.label}
                  </span>
                </>
              ) : (
                <>
                  <span className="grid size-10 place-items-center">
                    <ClayIcon name={item.icon} size={36} ghost ghostColor="#94a3b8" />
                  </span>
                  <span className="text-[10px] leading-3 text-zinc-500 dark:text-zinc-400">{item.label}</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
