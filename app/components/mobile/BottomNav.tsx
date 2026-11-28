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

/** نوار پایین عضو — جلسه ۶۶: خدمات اول، بعد خانه، بعد گزارش؛ جلسه ۶۷: برچسب
 *  «گزارش‌ها» دقیقاً طبق عکس طراحی کاربر */
const NAV_MEMBER: NavItem[] = [
  { key: "services", label: "خدمات", icon: "grid" },
  { key: "home", label: "خانه", icon: "home" },
  { key: "transactions", label: "گزارش‌ها", icon: "chart" },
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

/** نوار ناوبری پایین ثابت — جلسه ۶۰: آیتم فعال = مربع گرد گرادیان آبی با گلیف سفید.
 *  جلسه ۶۷ (به درخواست کاربر — دقیقاً مطابق عکس طراحی): نوار شناور گردگوشه با
 *  فاصله از لبه‌ها (بدون نوار باریک برند بالای آن) و آیتم فعال = دایرهٔ کامل
 *  گرادیان آبی؛ ساختار آیتم‌ها (عضو ۴ / مدیر ۳) دست‌نخورده. */
export default function BottomNav({ active, onChange, isAdmin = false }: BottomNavProps) {
  const items = isAdmin ? NAV_ADMIN : NAV_MEMBER;
  return (
    <nav
      className="fixed inset-x-3 z-40 rounded-[1.75rem] border border-zinc-200/70 bg-white/95 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.40)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95"
      style={{ bottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}
      aria-label="ناوبری اصلی"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around gap-1 px-2 py-2">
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
                    className="grid size-10 place-items-center rounded-full bg-gradient-to-tl from-primary-700 to-primary-500 shadow-md shadow-primary-600/40"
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
