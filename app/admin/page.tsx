"use client";
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import AdminShell from "@/app/components/admin/AdminShell";
// جلسه ۷۴ — نوار «سرچ کلی» بالای هیروی صفحهٔ اول ادمین (به درخواست کاربر)
import GlobalSearch from "@/app/components/GlobalSearch";
import ClayIcon, { toneForIcon, type ClayIconName, type ClayTone } from "@/app/components/mobile/ClayIcon";
import { useAlertDismissed, useAlertSetVisible } from "@/app/components/useAlertDismiss";
import { jalaliParts } from "@/lib/bank";
import { isWithdrawType } from "@/lib/deposit-types";
import type { BankDeposit, RegistrationEntry } from "@/lib/db";
import RegistrationsPanel from "@/app/components/admin/RegistrationsPanel";

/** نمایش اعداد به فارسی با جداکننده هزارگان */
function faMoney(value: number): string {
  return Number(value || 0).toLocaleString("fa-IR");
}

/** تاریخ شمسی کوتاه برای نمایش سررسید اقساط (جلسه ۳۸) */
function faDate(iso: string): string {
  try {
    const p = jalaliParts(new Date(iso));
    return `${p.year}/${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}`;
  } catch {
    return "—";
  }
}

type DashboardData = {
  fund: {
    balance: number;
    totalInterest: number;
    totalShares: number;
    members: number;
    amountPerShare: number;
  };
  shareMonthlyDue: number;
  shareUnpaid: {
    amount: number;
    members: number;
    // جلسه ۳۸: مشخصات هر عضو پرداخت‌نکرده برای نمایش در اعلان و کارت جزئیات
    details: { memberId: string; name: string; shares: number; monthlyDue: number; left: number }[];
  };
  // جلسه ۳۸: مهلت پرداخت سهام = روز ۵ هر ماه شمسی
  shareDeadline: { day: number; daysLeft: number; past: boolean; ym: string };
  loanMonthlyDue: { amount: number; count: number; paid: number; unpaid: number };
  loanOverdue: {
    amount: number;
    count: number;
    loans: number;
    // جلسه ۳۸: مشخصات تک‌تک اقساط سررسیدشده و پرداخت‌نشده
    details: { loanId: string; memberName: string; principal: number; number: number; amount: number; dueAt: string }[];
  };
  loanRemaining: { amount: number; loans: number };
  loanInterest: { total: number; active: number; settled: number };
  unread: {
    count: number;
    paymentCount: number;
    loanCount: number;
    lastReadAt: string;
    latest: {
      id: string;
      kind: "share" | "installment" | "loan" | "payout";
      username: string;
      amount: number;
      installmentNumber: number | null;
      createdAt: string;
    }[];
  };
};

const KIND_LABEL = {
  share: "پرداخت سهام",
  installment: "پرداخت قسط",
  loan: "درخواست تسهیلات",
  // جلسه ۳۷: ارسال شبا/کارت عضو برای واریز تسهیلات در زنگ ادمین
  payout: "ارسال حساب واریز تسهیلات",
} as const;

type TileVariant = "default" | "danger" | "warning";

/** رنگ لُه سفالی آیکون هر مربع بر اساس حالت */
const TILE_ICON_TONE: Record<TileVariant, ClayTone | undefined> = {
  default: undefined,
  danger: ["#FCA9A9", "#D95050"],
  warning: ["#FFE08E", "#E8A62B"],
};

type TileKey =
  | "unread"
  | "registrations"
  | "shareMonthlyDue"
  | "shareUnpaid"
  | "loanMonthlyDue"
  | "loanOverdue"
  | "loanRemaining"
  | "loanInterest"
  | "totalShares"
  | "totalInterest"
  | "members"
  | "miscTx";

/** جلسه ۷۰ (به درخواست کاربر) — انواع «متفرقه» برای مربع جدید خانهٔ ادمین دسکتاپ:
 *  همان تعریف مربع «تراکنش متفرقه»ٔ خانهٔ موبایل مدیر (ADMIN_MISC_TYPES در
 *  app/mobile/page.tsx، جلسه ۵۹) — همهٔ تراکنش‌های دفتری مدیر + سود خودکار وام */
const ADMIN_MISC_TYPES = new Set([
  "misc",
  "profit",
  "loan_interest",
  "withdraw_misc",
  "installment",
  "withdraw_share",
  "withdraw_installment",
  "withdraw_profit",
]);

/**
 * مربع‌های سه‌بعدی داشبورد ادمین — فقط آیکون و عنوان؛ هیچ عددی روی مربع‌ها
 * دیده نمی‌شود و اطلاعات هر مربع فقط بعد از لمس آن در کارت جزئیات نمایش
 * داده می‌شود (جلسه ۲۶ مرحله ۵).
 * جلسه ۷۰ (به درخواست کاربر): مربع یازدهم «تراکنش متفرقه» اضافه شد — مشابه
 * بقیه مربع‌ها با لمس، فهرست تراکنش‌های متفرقهٔ بانک (جمع واریز/برداشت +
 * ردیف‌ها) در کارت جزئیات زیر شبکه باز می‌شود — جایگزین سبک لمسی برای پنل
 * همیشگی متفرقهٔ دسکتاپ که جلسه ۶۵ حذف شده بود.
 */
const TILES: { key: TileKey; label: string; icon: ClayIconName; variant?: TileVariant }[] = [
  { key: "unread", label: "درخواست‌های خوانده‌نشده", icon: "bell" },
  // جلسهٔ ۸۴ — درخواست‌های ثبت‌نام عمومی؛ با پالس و عدد، ادمین را خبر می‌کند
  { key: "registrations", label: "ثبت‌نام‌ها", icon: "user", variant: "warning" },
  { key: "shareMonthlyDue", label: "تعهد ماهانه سهام", icon: "coins" },
  { key: "shareUnpaid", label: "تعهدات پرداخت‌نشده سهام", icon: "clock", variant: "danger" },
  { key: "loanMonthlyDue", label: "تعهدات ماهانه وام", icon: "calendar" },
  { key: "loanOverdue", label: "تعهدات باقی‌مانده وام", icon: "history", variant: "danger" },
  { key: "loanRemaining", label: "مانده اقساط وام‌ها", icon: "wallet" },
  { key: "loanInterest", label: "سود وام", icon: "banknote" },
  { key: "totalShares", label: "جمع سهم اعضا", icon: "deposit" },
  { key: "totalInterest", label: "سود ثبت‌شده", icon: "chart" },
  { key: "members", label: "اعضا", icon: "users" },
  { key: "miscTx", label: "تراکنش متفرقه", icon: "swap" },
];

/** مربع آماری سه‌بعدی — هم‌سبک با مربع‌های خانه پوسته یوزر (aspect-square + clay).
 *  جلسه ۳۳: تینت پاستلی هماهنگ با رنگ آیکون (مثل مربع‌های یوزر)؛ حالت‌های
 *  خطر/هشدار رنگ معنایی قرمز/کهربایی خودشان را نگه می‌دارند */
function StatTile({
  label,
  icon,
  variant = "default",
  active,
  pulse,
  badge,
  onClick,
}: {
  label: string;
  icon: ClayIconName;
  variant?: TileVariant;
  active: boolean;
  pulse?: boolean;
  /** عدد اعلان روی مربع (جلسهٔ ۸۴ — تعداد درخواست‌های ثبت‌نام در انتظار) */
  badge?: number;
  onClick: () => void;
}) {
  const tone =
    variant === "danger"
      ? "border-red-200/80 bg-red-50/80 dark:border-red-900 dark:bg-red-950/60"
      : variant === "warning"
        ? "border-amber-200/80 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/60"
        : "border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-950";
  const tint = variant === "default" ? toneForIcon(icon) : undefined;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={tint ? { backgroundImage: `linear-gradient(145deg, ${tint[0]}33 0%, ${tint[1]}1a 55%, transparent 100%)` } : undefined}
      className={`clay-press relative flex aspect-square flex-col items-center justify-center gap-2 rounded-3xl border p-2 shadow-sm transition hover:opacity-90 ${tone} ${
        active ? "border-primary-400 ring-2 ring-primary-500/60 dark:border-primary-600" : ""
      }`}
    >
      <ClayIcon name={icon} size={42} tone={TILE_ICON_TONE[variant]} />
      <span className="text-center text-[11px] font-semibold leading-4 text-zinc-700 dark:text-zinc-200">
        {label}
      </span>
      {pulse && (
        <span className="absolute left-2.5 top-2.5 size-2.5 animate-pulse rounded-full bg-red-500" />
      )}
      {/* جلسهٔ ۸۴ — عدد اعلان روی مربع (تعداد درخواست‌های ثبت‌نام در انتظار) */}
      {badge != null && badge > 0 && (
        <span className="absolute right-2.5 top-2.5 grid min-w-6 place-items-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
          {badge.toLocaleString("fa-IR")}
        </span>
      )}
    </button>
  );
}

/** جزئیات لمس‌شده هر مربع — مقدار، توضیح و لیست ردیف‌های متنی (اعلان‌ها/معوق‌ها) */
type DetailSpec = {
  title: string;
  icon: ClayIconName;
  variant: TileVariant;
  value: number | null;
  suffix: string;
  subtitle?: string;
  list?: string[];
  href?: string;
  hrefLabel?: string;
};

/** حاشیه/پس‌زمینه کارت جزئیات بر اساس حالت مربع لمس‌شده */
function detailTone(variant: TileVariant): string {
  return variant === "danger"
    ? "border-red-200/80 bg-red-50/80 dark:border-red-900 dark:bg-red-950/60"
    : variant === "warning"
      ? "border-amber-200/80 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/60"
      : "border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-950";
}

/**
 * جلسه ۳۸ — بنر اعلان مهلت‌ها در داشبورد ادمین:
 * - سهام: مهلت تا روز ۵ هر ماه؛ اگر گذشت و اعضایی پرداخت نکرده باشند قرمز می‌شود
 * - وام: اقساط سررسیدشدهٔ پرداخت‌نشده همیشه قرمز است
 * مشخصات هر مورد در ردیف‌های زیر بنر نمایش داده می‌شود (حداکثر ۶ ردیف + شمارنده).
 */
function DeadlineBanner({
  variant,
  title,
  subtitle,
  rows,
  more,
  href,
  hrefLabel,
  onClose,
}: {
  variant: "danger" | "warning";
  title: string;
  subtitle: string;
  rows?: string[];
  more?: number;
  href?: string;
  hrefLabel?: string;
  /** جلسه ۴۰: اگر داده شود دکمهٔ × در گوشهٔ بنر می‌آید و اعلان بسته می‌شود */
  onClose?: () => void;
}) {
  const tone =
    variant === "danger"
      ? "border-red-300/80 bg-red-50/90 dark:border-red-900 dark:bg-red-950/50"
      : "border-amber-300/80 bg-amber-50/90 dark:border-amber-900 dark:bg-amber-950/50";
  const textTone =
    variant === "danger"
      ? "text-red-800 dark:text-red-300"
      : "text-amber-800 dark:text-amber-300";
  const rowTone =
    variant === "danger"
      ? "bg-red-100/80 text-red-900 dark:bg-red-950/70 dark:text-red-200"
      : "bg-amber-100/80 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200";
  return (
    <div className={`relative max-w-2xl rounded-3xl border p-4 shadow-sm ${tone}`}>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن این اعلان"
          title="بستن — تا دورهٔ بعد نشان داده نمی‌شود"
          className={`absolute left-3 top-3 grid size-7 place-items-center rounded-full text-base leading-none opacity-60 transition hover:bg-black/10 hover:opacity-100 ${textTone}`}
        >
          ×
        </button>
      )}
      <div className="flex items-start gap-3">
        <ClayIcon
          name="bell"
          size={38}
          tone={variant === "danger" ? ["#FCA9A9", "#D95050"] : ["#FFE08E", "#E8A62B"]}
        />
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-bold leading-6 ${textTone}`}>{title}</p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">{subtitle}</p>
          {rows && rows.length > 0 && (
            <div className="mt-2.5 space-y-1.5">
              {rows.map((row, i) => (
                <p
                  key={i}
                  className={`rounded-2xl px-3 py-1.5 text-[11px] leading-5 ${rowTone}`}
                >
                  {row}
                </p>
              ))}
              {more && more > 0 && (
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  و {faMoney(more)} مورد دیگر…
                </p>
              )}
            </div>
          )}
          {href && hrefLabel && (
            <Link
              href={href}
              className="mt-3 inline-flex items-center gap-1.5 rounded-2xl bg-primary-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-primary-700"
            >
              {hrefLabel}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function detailValueTone(variant: TileVariant): string {
  return variant === "danger"
    ? "text-red-700 dark:text-red-300"
    : variant === "warning"
      ? "text-amber-700 dark:text-amber-300"
      : "text-primary-700 dark:text-primary-300";
}

/** جلسه ۶۲ — برچسب فارسی انواع تراکنش برای «آخرین تراکنش‌ها»
 *  داشبورد دسکتاپ (هماهنگ با خانهٔ موبایل مدیر) */
const DEPOSIT_LABELS: Record<string, string> = {
  share: "پرداخت سهام",
  misc: "واریز متفرقه",
  profit: "تقسیم سود",
  loan_interest: "سود بانک",
  installment: "پرداخت قسط",
  withdraw_misc: "برداشت متفرقه",
  withdraw_share: "برداشت سهام",
  withdraw_installment: "برداشت قسط",
  withdraw_profit: "برداشت سود بانک",
};

/** نام ماه‌های شمسی برای نمودار ماهانه */
const JALALI_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

/** فلش ↑ سبز واریز و ↓ قرمز برداشت — همان گلیف خانهٔ موبایل مدیر (جلسه ۶۲) */
function TxArrow({ up }: { up: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-3.5"
      aria-hidden
    >
      {up ? <path d="M12 19V5" /> : <path d="M12 5v14" />}
      {up ? <path d="M5 12l7-7 7 7" /> : <path d="M19 12l-7 7-7-7" />}
    </svg>
  );
}

/** جلسه ۶۲ — نمودار ستونی ماهانهٔ واریز/برداشت بانک برای داشبورد دسکتاپ
 *  (طبق طراحی PDF کاربر: نمودار زیر کارت‌های آماری) — SVG خالص بدون کتابخانه؛
 *  ستون سبز واریز و ستون قرمز برداشت برای شش ماه شمسی آخر */
function FundChart({ data }: { data: { label: string; inSum: number; outSum: number }[] }) {
  const max = Math.max(1, ...data.map((b) => Math.max(b.inSum, b.outSum)));
  const W = 340;
  const H = 152;
  const baseY = 116;
  const chartH = 92;
  const groupW = W / Math.max(1, data.length);
  const barW = Math.min(18, groupW * 0.28);
  const gap = 8;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 h-40 w-full"
      role="img"
      aria-label="نمودار ماهانهٔ واریز و برداشت بانک"
    >
      <defs>
        <linearGradient id="chartIn" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#54B854" />
          <stop offset="100%" stopColor="#B5EBA5" />
        </linearGradient>
        <linearGradient id="chartOut" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E06848" />
          <stop offset="100%" stopColor="#FFB8A8" />
        </linearGradient>
      </defs>
      <line x1={6} x2={W - 6} y1={baseY} y2={baseY} className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth={1.5} />
      {data.map((b, i) => {
        const cx = groupW * i + groupW / 2;
        const hIn = Math.round((b.inSum / max) * chartH);
        const hOut = Math.round((b.outSum / max) * chartH);
        return (
          <g key={i}>
            <rect x={cx - gap / 2 - barW} y={baseY - hIn} width={barW} height={hIn} rx={5} fill="url(#chartIn)" />
            <rect x={cx + gap / 2} y={baseY - hOut} width={barW} height={hOut} rx={5} fill="url(#chartOut)" />
            <text x={cx} y={baseY + 20} textAnchor="middle" fontSize={10.5} className="fill-zinc-500 dark:fill-zinc-400">
              {b.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * داشبورد ادمین — جلسه ۶۰: هیرو تصویری خوش‌آمدگویی طبق طراحی PDF + ۴ کارت آماری
 * (اعضا / موجودی بانک / واریزی‌ها / تسهیلات) + مربع‌های سه‌بعدی لمسی + اعلان‌ها.
 * جلسه ۶۲ (به درخواست کاربر): خانهٔ ادمین کامل‌تر شد — نمودار ماهانهٔ واریز/برداشت
 * بانک + پنل «آخرین تراکنش‌ها» کنار هم (جلسه ۶۴: پنل متفرقهٔ دسکتاپ به درخواست کاربر حذف شد).
 * جلسه ۷۰ (به درخواست کاربر): مربع «تراکنش متفرقه» مثل بقیه مربع‌های سه‌بعدی
 * اضافه شد — با لمس، تراکنش‌های متفرقهٔ بانک در کارت جزئیات دیده می‌شود.
 */
export default function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [storage, setStorage] = useState<"supabase" | "file" | "unknown">("unknown");
  /** جلسه ۶۰ — کارت‌های آماری خانهٔ مدیر: کل واریزی‌ها (جمع مبلغ همهٔ رکوردها)
   *  و کل تسهیلات پرداختی (جمع مبلغ پرداخت‌شده وام‌ها) */
  const [money, setMoney] = useState<{ deposits: number; loans: number } | null>(null);
  /** مربع لمس‌شده — جزئیاتش در کارت زیر شبکه مربع‌ها دیده می‌شود */
  const [openTile, setOpenTile] = useState<TileKey | null>(null);
  /** جلسهٔ ۸۴ — درخواست‌های ثبت‌نام عمومی برای مربع «ثبت‌نام‌ها» */
  const [regs, setRegs] = useState<{
    pending: RegistrationEntry[];
    reviewed: RegistrationEntry[];
  } | null>(null);
  /** جلسه ۶۲ — رکوردهای تراکنش برای پنل‌های جدید داشبورد دسکتاپ */
  const [deposits, setDeposits] = useState<BankDeposit[]>([]);

  /**
   * جلسهٔ ۸۶ — متن‌های تبریکی خانه و بالای صفحهٔ خدمات؛ ادمین از کارت
   * «متن‌های خانه و خدمات» همین صفحه می‌نویسد و با PUT تنظیمات ذخیره می‌کند
   */
  const [notices, setNotices] = useState<{ homeNotice: string; servicesNotice: string }>({
    homeNotice: "",
    servicesNotice: "",
  });
  const [noticesLoaded, setNoticesLoaded] = useState(false);
  const [noticesBusy, setNoticesBusy] = useState(false);
  const [noticesSaved, setNoticesSaved] = useState("");

  /**
   * جلسه ۴۰ — بستن اعلان‌های سررسید داشبورد (ذخیره در localStorage همین دستگاه؛
   * ماه شمسی از سرور در shareDeadline.ym می‌آید تا prerender به تاریخ نیفتد).
   * سهام: کلید ماهانه — با ماه جدید دوباره باز می‌شود. اقساط معوق: مجموعه‌ای —
   * قسط معوقِ جدید بنر را دوباره باز می‌کند، پرداخت بخشی بازنمایی نمی‌کند.
   */
  const shareBannerDismiss = useAlertDismissed(data ? `admin-share-${data.shareDeadline.ym}` : null);
  const loanOverdueDismiss = useAlertSetVisible(
    "admin-loanoverdue",
    data && data.loanOverdue.count > 0
      ? data.loanOverdue.details.map((d) => `${d.loanId}-${d.number}`)
      : null,
  );

  const load = useCallback(async () => {
    try {
      const [d, s, dep, lo] = await Promise.all([
        fetch("/api/admin/dashboard").then((r) => (r.ok ? r.json() : null)),
        fetch("/api/admin/storage-status").then((r) =>
          r.ok ? r.json() : { mode: "unknown" },
        ),
        // جلسه ۶۰ — واریزی‌ها و وام‌ها برای دو کارت «کل واریزی‌ها / کل تسهیلات»
        fetch("/api/bank/deposits").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/bank/loans").then((r) => (r.ok ? r.json() : [])),
      ]);
      if (d) setData(d as DashboardData);
      // جلسه ۶۲ — رکوردهای کامل تراکنش نگه داشته می‌شوند تا نمودار ماهانه و
      // «آخرین تراکنش‌ها» از همان یک fetch پر شوند
      const deposits: BankDeposit[] = Array.isArray(dep) ? dep : [];
      const loans: { disbursedAmount: number }[] = Array.isArray(lo) ? lo : [];
      setDeposits(deposits);
      setMoney({
        deposits: deposits.reduce((x, v) => x + (Number(v.amount) || 0), 0),
        loans: loans.reduce((x, v) => x + (Number(v.disbursedAmount) || 0), 0),
      });
      const mode = (s as { mode?: string }).mode;
      setStorage(mode === "supabase" || mode === "file" ? mode : "unknown");
    } catch {
      // نمایش داشبورد با مقادیر خالی بهتر از ریزش کامل است
    } finally {
      setLoaded(true);
    }
  }, []);

  /** جلسهٔ ۸۴ — بارگیری درخواست‌های ثبت‌نام؛ جدا از load تا پس از تایید/رد سبک refresh شود */
  const loadRegs = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/registrations");
      if (r.ok) {
        const d = (await r.json()) as {
          pending: RegistrationEntry[];
          reviewed: RegistrationEntry[];
        };
        setRegs({
          pending: Array.isArray(d.pending) ? d.pending : [],
          reviewed: Array.isArray(d.reviewed) ? d.reviewed : [],
        });
      }
    } catch {
      // بی‌صدا — مربع بدون عدد بالا می‌آید
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    const regsTimer = setTimeout(() => void loadRegs(), 0);
    return () => {
      clearTimeout(timer);
      clearTimeout(regsTimer);
    };
  }, [load, loadRegs]);

  /** جلسهٔ ۸۶ — دریافت متن‌های فعلی خانه/خدمات برای کارت ویرایش خانهٔ ادمین */
  useEffect(() => {
    let alive = true;
    fetch("/api/bank/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { homeNotice?: string; servicesNotice?: string } | null) => {
        if (!alive || !s) return;
        setNotices({
          homeNotice: s.homeNotice ?? "",
          servicesNotice: s.servicesNotice ?? "",
        });
        setNoticesLoaded(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  /** جلسهٔ ۸۶ — ذخیرهٔ متن‌ها؛ متن خالی یعنی حذف نمایش در اپ عضو */
  async function saveNotices() {
    setNoticesBusy(true);
    setNoticesSaved("");
    try {
      const r = await fetch("/api/bank/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homeNotice: notices.homeNotice,
          servicesNotice: notices.servicesNotice,
        }),
      });
      if (!r.ok) {
        const d = (await r.json().catch(() => ({}))) as { error?: string };
        setNoticesSaved(d.error || "ذخیرهٔ متن‌ها ناموفق بود.");
        return;
      }
      setNoticesSaved("متن‌ها ذخیره شد و در اپ عضو اعمال می‌شود.");
    } catch {
      setNoticesSaved("ارتباط با سرور ناموفق بود.");
    } finally {
      setNoticesBusy(false);
    }
  }

  const fund = data?.fund;
  const unread = data?.unread;

  function toggleTile(key: TileKey) {
    setOpenTile((cur) => (cur === key ? null : key));
  }

  /** جلسه ۶۲ — آخرین تراکنش‌ها برای پنل داشبورد دسکتاپ (۶ مورد آخر، همهٔ انواع) */
  const lastTx = useMemo(
    () =>
      [...deposits]
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
        .slice(0, 6),
    [deposits],
  );

  /** جلسه ۷۰ — ردیف‌های تراکنش متفرقهٔ بانک برای مربع «تراکنش متفرقه»ٔ خانهٔ
   *  ادمین دسکتاپ (همهٔ اعضا + بدون عضو) — تازه‌ترین اول */
  const miscTxRows = useMemo(
    () =>
      deposits
        .filter((d) => ADMIN_MISC_TYPES.has(d.type))
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")),
    [deposits],
  );
  /** جلسه ۷۰ — جمع واریز/برداشت متفرقه برای زیرعنوان کارت جزئیات مربع */
  const miscTxTotals = useMemo(() => {
    let inSum = 0;
    let outSum = 0;
    miscTxRows.forEach((d) => {
      if (isWithdrawType(d.type)) outSum += Number(d.amount) || 0;
      else inSum += Number(d.amount) || 0;
    });
    return { inSum, outSum };
  }, [miscTxRows]);

  /** جلسه ۶۲ — دادهٔ نمودار ماهانهٔ بانک: شش ماه شمسی آخر از امروز.
   *  «امروز» طبق الگوی پروژه (جلسه ۳۸: prerender به تاریخ نیفتد) در
   *  useEffect خوانده می‌شود — نه هنگام رندر سرور */
  const [nowYM, setNowYM] = useState<{ y: number; m: number } | null>(null);
  useEffect(() => {
    try {
      const p = jalaliParts(new Date());
      // جلسه ۶۴ — قانون جدید eslint-plugin-react-hooks، setState همگام در effect
      // را نشانه می‌گیرد؛ اینجا عمداً لازم است (الگوی جلسه ۳۸: خواندن «امروز»
      // فقط سمت کلاینت تا prerender به تاریخ نیفتد) — پس بی‌خطر است
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNowYM({ y: p.year, m: p.month });
    } catch {
      // بی‌خطر — نمودار بدون ماه جاری خالی می‌ماند
    }
  }, []);

  const monthlyChart = useMemo(() => {
    if (!nowYM) return [];
    const { y, m } = nowYM;
    const keys: string[] = [];
    const buckets: { label: string; inSum: number; outSum: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      let mm = m - i;
      let yy = y;
      while (mm <= 0) {
        mm += 12;
        yy -= 1;
      }
      keys.push(`${yy}-${mm}`);
      buckets.push({ label: JALALI_MONTHS[mm - 1] ?? "", inSum: 0, outSum: 0 });
    }
    deposits.forEach((d) => {
      if (!d.createdAt) return;
      let p;
      try {
        p = jalaliParts(new Date(d.createdAt));
      } catch {
        return;
      }
      const idx = keys.indexOf(`${p.year}-${p.month}`);
      if (idx === -1) return;
      if (isWithdrawType(d.type)) buckets[idx].outSum += Number(d.amount) || 0;
      else buckets[idx].inSum += Number(d.amount) || 0;
    });
    return buckets;
  }, [deposits, nowYM]);

  /** ساخت جزئیات مربع لمس‌شده از داده واقعی داشبورد — value = null یعنی در حال بارگذاری */
  const detail: DetailSpec | null = (() => {
    if (!openTile) return null;
    switch (openTile) {
      case "registrations":
        // جلسهٔ ۸۴ — ثبت‌نام‌ها کارت تعاملی خودش را دارد (تایید/رد)؛ از کارت
        // متنی DetailSpec استفاده نمی‌کند و پایین‌تر جدا رندر می‌شود
        return null;
      case "unread": {
        const has = !!unread && unread.count > 0;
        return {
          title: "درخواست‌های خوانده‌نشده",
          icon: "bell",
          variant: has ? "warning" : "default",
          value: loaded ? (unread ? unread.count : 0) : null,
          suffix: "درخواست",
          subtitle: has
            ? undefined
            : "درخواست جدیدی برای بررسی وجود ندارد؛ درخواست‌های جدید اعضا با اعلان همین مربع مشخص می‌شوند.",
          list: has
            ? unread!.latest.map(
                (item) =>
                  `${KIND_LABEL[item.kind]}${
                    item.kind === "installment" && item.installmentNumber
                      ? ` ${faMoney(item.installmentNumber)}`
                      : ""
                  } — ${faMoney(item.amount)} تومان — ${item.username}`,
              )
            : undefined,
          href: has ? "/admin/requests" : undefined,
          hrefLabel: "بررسی درخواست‌ها",
        };
      }
      case "shareMonthlyDue":
        return {
          title: "تعهد ماهانه سهام",
          icon: "coins",
          variant: "default",
          value: loaded && data ? data.shareMonthlyDue : null,
          suffix: "تومان",
          subtitle:
            fund && fund.members > 0
              ? `جمع سهم ${faMoney(fund.members)} عضو × مبلغ هر سهم ${faMoney(fund.amountPerShare)} تومان`
              : "جمع سهم اعضا × مبلغ هر سهم",
        };
      case "shareUnpaid": {
        const has = !!data && data.shareUnpaid.members > 0;
        const past = !!data && data.shareDeadline.past;
        return {
          title: "تعهدات پرداخت‌نشده سهام",
          icon: "clock",
          variant: "danger",
          value: loaded && data ? data.shareUnpaid.amount : null,
          suffix: "تومان",
          subtitle:
            data && has
              ? `${faMoney(data.shareUnpaid.members)} عضو تعهد این ماه را کامل نپرداخته‌اند — مهلت تا روز ۵ ماه${past ? " (گذشته است)" : data.shareDeadline.daysLeft === 0 ? " — امروز آخرین روز" : ` — ${faMoney(data.shareDeadline.daysLeft)} روز مانده`}`
              : "همه اعضا تعهد سهام این ماه را پرداخته‌اند",
          list: has
            ? data!.shareUnpaid.details.slice(0, 8).map((d) =>
                `${d.name} — ${faMoney(d.shares)} سهم — مانده ${faMoney(d.left)} تومان`,
              )
            : undefined,
          href: has ? "/bank" : undefined,
          hrefLabel: "مدیریت سهام اعضا",
        };
      }
      case "loanMonthlyDue":
        return {
          title: "تعهدات ماهانه وام",
          icon: "calendar",
          variant: "default",
          value: loaded && data ? data.loanMonthlyDue.amount : null,
          suffix: "تومان",
          subtitle:
            data && data.loanMonthlyDue.count > 0
              ? `${faMoney(data.loanMonthlyDue.count)} قسط سررسید این ماه دارد — پرداخت‌شده: ${faMoney(data.loanMonthlyDue.paid)} تومان، پرداخت‌نشده: ${faMoney(data.loanMonthlyDue.unpaid)} تومان`
              : "هیچ قسطی سررسید این ماه ندارد",
        };
      case "loanOverdue": {
        const has = !!data && data.loanOverdue.count > 0;
        return {
          title: "تعهدات باقی‌مانده وام",
          icon: "history",
          variant: "danger",
          value: loaded && data ? data.loanOverdue.amount : null,
          suffix: "تومان",
          subtitle: data
            ? has
              ? `${faMoney(data.loanOverdue.count)} قسط از ${faMoney(data.loanOverdue.loans)} وام سررسیدشده و پرداخت‌نشده است — مشخصات هر قسط در ادامه`
              : "هیچ قسط سررسیدشده پرداخت‌نشده‌ای وجود ندارد"
            : undefined,
          list: has
            ? data!.loanOverdue.details.slice(0, 8).map((d) =>
                `${d.memberName} — وام ${faMoney(d.principal)} تومانی — قسط ${faMoney(d.number)} — ${faMoney(d.amount)} تومان — سررسید ${faDate(d.dueAt)}`,
              )
            : undefined,
          href: has ? "/bank" : undefined,
          hrefLabel: "مدیریت وام‌ها",
        };
      }
      case "loanRemaining":
        return {
          title: "مانده اقساط وام‌ها",
          icon: "wallet",
          variant: "default",
          value: loaded && data ? data.loanRemaining.amount : null,
          suffix: "تومان",
          subtitle: data
            ? `جمع اقساط پرداخت‌نشده همه وام‌ها — وام در جریان: ${faMoney(data.loanRemaining.loans)}`
            : undefined,
        };
      case "loanInterest":
        return {
          title: "سود وام",
          icon: "banknote",
          variant: "default",
          value: loaded && data ? data.loanInterest.total : null,
          suffix: "تومان",
          subtitle: data
            ? `در جریان: ${faMoney(data.loanInterest.active)} تومان — تسویه‌شده: ${faMoney(data.loanInterest.settled)} تومان`
            : undefined,
        };
      case "totalShares":
        return {
          title: "جمع سهم اعضا",
          icon: "deposit",
          variant: "default",
          value: loaded && fund ? fund.totalShares : null,
          suffix: "سهم",
          subtitle: "جمع تعداد سهم همه اعضای ثبت‌شده در بانک",
        };
      case "totalInterest":
        return {
          title: "سود ثبت‌شده",
          icon: "chart",
          variant: "default",
          value: loaded && fund ? fund.totalInterest : null,
          suffix: "تومان",
          subtitle: "سود وام‌های تسویه‌شده + واریزی‌های سود ثبت‌شده اعضا",
        };
      case "members":
        return {
          title: "اعضا",
          icon: "users",
          variant: "default",
          value: loaded && fund ? fund.members : null,
          suffix: "نفر",
          subtitle: "تعداد اعضای ثبت‌شده در بانک",
        };
      // جلسه ۷۰ — مربع «تراکنش متفرقه»: تعداد + جمع واریز/برداشت متفرقه +
      // ردیف‌های تازه‌ترین تراکنش‌های متفرقه (همان قالب کارت جزئیات بقیه مربع‌ها)
      case "miscTx": {
        const has = miscTxRows.length > 0;
        return {
          title: "تراکنش‌های متفرقه",
          icon: "swap",
          variant: "default",
          value: loaded ? miscTxRows.length : null,
          suffix: "مورد",
          subtitle: has
            ? `جمع واریز متفرقه ${faMoney(miscTxTotals.inSum)} تومان — جمع برداشت متفرقه ${faMoney(miscTxTotals.outSum)} تومان`
            : "هنوز تراکنش متفرقه‌ای ثبت نشده است؛ از «ثبت تراکنش» در بانک شروع کنید.",
          list: has
            ? miscTxRows.slice(0, 8).map((d) => {
                const out = isWithdrawType(d.type);
                return `${DEPOSIT_LABELS[d.type] ?? "تراکنش"} — ${out ? "−" : "+"}${faMoney(d.amount)} تومان — ${d.memberName || "بدون عضو"} — ${faDate(d.createdAt)}`;
              })
            : undefined,
          href: has ? "/bank/transactions" : undefined,
          hrefLabel: "گردش کامل حساب",
        };
      }
    }
  })();

  return (
    <AdminShell>
      <div className="space-y-6">
        {/* جلسه ۷۴ (به درخواست کاربر — «دکمه سرچ کلی بالای سر صفحه اول حتما
            گذاشته شود») — نوار جستجوی کلی بالای هیرو، اولین عنصر صفحهٔ اول */}
        <GlobalSearch variant="bar" />

        {/* جلسه ۶۰ — هیرو خوش‌آمدگویی با تصویر سه‌بعدی طبق طراحی PDF کاربر:
            «سلام مدیر عزیز / به سامانه فم بانک خوش آمدید» + موجودی بانک */}
        <div className="relative overflow-hidden rounded-3xl shadow-lg shadow-primary-900/20">
          <img src="/hero-banner.png" alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-l from-primary-950/80 via-primary-900/35 to-transparent" />
          <div className="relative px-5 py-7 text-white">
            <p className="text-lg font-bold drop-shadow-sm">سلام مدیر عزیز</p>
            <p className="mt-1 text-xs text-white/85">به سامانه فم بانک خوش آمدید</p>
            <p className="mt-4 text-[11px] text-white/80">موجودی کلی بانک</p>
            <p className="mt-1 text-2xl font-black leading-8 tracking-tight drop-shadow-sm">
              {loaded && fund ? (
                <>
                  {faMoney(fund.balance)} <span className="text-base font-bold text-white/80">تومان</span>
                </>
              ) : (
                "…"
              )}
            </p>
          </div>
        </div>

        {/* جلسه ۶۰ — چهار کارت آماری خانهٔ مدیر طبق PDF (رنگ‌های بنفش/سبز/آبی/نارنجی):
            تعداد اعضا / موجودی کل بانک / کل واریزی‌ها / کل تسهیلات پرداختی */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-3xl border border-zinc-200/70 bg-white p-4 shadow-md shadow-primary-900/5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2">
              <ClayIcon name="users" size={34} />
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">تعداد اعضا</p>
            </div>
            <p className="mt-2.5 text-lg font-black text-zinc-800 dark:text-zinc-100">
              {loaded && fund ? faMoney(fund.members) : "…"}
              <span className="mr-1 text-[11px] font-normal text-zinc-400">نفر</span>
            </p>
          </div>
          <div className="rounded-3xl border border-zinc-200/70 bg-white p-4 shadow-md shadow-primary-900/5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2">
              <ClayIcon name="wallet" size={34} />
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">موجودی کل بانک</p>
            </div>
            <p className="mt-2.5 text-lg font-black text-zinc-800 dark:text-zinc-100">
              {loaded && fund ? faMoney(fund.balance) : "…"}
              <span className="mr-1 text-[11px] font-normal text-zinc-400">تومان</span>
            </p>
          </div>
          <div className="rounded-3xl border border-zinc-200/70 bg-white p-4 shadow-md shadow-primary-900/5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2">
              <ClayIcon name="deposit" size={34} />
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">کل واریزی‌ها</p>
            </div>
            <p className="mt-2.5 text-lg font-black text-zinc-800 dark:text-zinc-100">
              {money ? faMoney(money.deposits) : "…"}
              <span className="mr-1 text-[11px] font-normal text-zinc-400">تومان</span>
            </p>
          </div>
          <div className="rounded-3xl border border-zinc-200/70 bg-white p-4 shadow-md shadow-primary-900/5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2">
              <ClayIcon name="banknote" size={34} />
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">کل تسهیلات پرداختی</p>
            </div>
            <p className="mt-2.5 text-lg font-black text-zinc-800 dark:text-zinc-100">
              {money ? faMoney(money.loans) : "…"}
              <span className="mr-1 text-[11px] font-normal text-zinc-400">تومان</span>
            </p>
          </div>
        </div>

        {/* جلسه ۶۲ (به درخواست کاربر) — داشبورد کامل‌تر طبق طراحی PDF:
            نمودار ماهانهٔ واریز/برداشت بانک + «آخرین تراکنش‌ها» کنار هم */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* نمودار ماهانهٔ بانک — ستون سبز واریز، ستون قرمز برداشت (۶ ماه شمسی آخر) */}
          <div className="rounded-3xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClayIcon name="chart" size={26} />
                <h3 className="text-sm font-bold">نمودار واریز و برداشت بانک</h3>
              </div>
              <div className="flex items-center gap-3 text-[10.5px] text-zinc-500 dark:text-zinc-400">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[#54B854]" />
                  واریز
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[#E06848]" />
                  برداشت
                </span>
              </div>
            </div>
            <FundChart data={monthlyChart} />
            <p className="text-center text-[10.5px] leading-5 text-zinc-400">
              شش ماه شمسی اخیر — جمع واریز و برداشت هر ماه (تومان)
            </p>
          </div>

          {/* آخرین تراکنش‌ها — ۶ مورد آخر با فلش سبز/قرمز طبق طراحی PDF */}
          <div className="rounded-3xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2">
              <ClayIcon name="clock" size={26} />
              <h3 className="text-sm font-bold">آخرین تراکنش‌ها</h3>
            </div>
            <div className="mt-3 space-y-2">
              {lastTx.length === 0 && (
                <p className="rounded-2xl border border-zinc-200 px-4 py-5 text-center text-xs leading-6 text-zinc-500 dark:border-zinc-800">
                  هنوز تراکنشی ثبت نشده است؛ از «ثبت تراکنش» در بانک شروع کنید.
                </p>
              )}
              {lastTx.map((d) => {
                const isUp = !isWithdrawType(d.type);
                return (
                  <div key={d.id} className="flex items-center gap-2.5">
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full ${
                        isUp
                          ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400"
                          : "bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400"
                      }`}
                    >
                      <TxArrow up={isUp} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100">
                        {DEPOSIT_LABELS[d.type] ?? "تراکنش"}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                        {[d.memberName || "بدون عضو", faDate(d.createdAt)].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <p
                      className={`shrink-0 text-[12.5px] font-black ${
                        isUp ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"
                      }`}
                    >
                      {isUp ? "+" : "−"}
                      {faMoney(d.amount)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* اعلان‌های مهلت — جلسه ۳۸: سهام تا روز ۵ ماه؛ اقساط معوق همیشه قرمز؛
            جلسه ۴۰: هر دو قابل بسته شدن (تا دورهٔ بعد) */}
        {data && data.shareUnpaid.members > 0 && !shareBannerDismiss.dismissed && (
          <DeadlineBanner
            variant={data.shareDeadline.past ? "danger" : "warning"}
            title={
              data.shareDeadline.past
                ? "مهلت پرداخت سهام (تا روز ۵ ماه) گذشته است"
                : data.shareDeadline.daysLeft === 0
                  ? "امروز روز ۵ ماه است — آخرین مهلت پرداخت سهام"
                  : `مهلت پرداخت سهام تا روز ۵ ماه — ${faMoney(data.shareDeadline.daysLeft)} روز مانده`
            }
            subtitle={`${faMoney(data.shareUnpaid.members)} عضو تعهد سهام این ماه را کامل نپرداخته‌اند — جمع مانده: ${faMoney(data.shareUnpaid.amount)} تومان`}
            rows={data.shareUnpaid.details.slice(0, 6).map(
              (d) => `${d.name} — ${faMoney(d.shares)} سهم — مانده ${faMoney(d.left)} تومان`,
            )}
            more={Math.max(0, data.shareUnpaid.details.length - 6)}
            href="/bank"
            hrefLabel="مدیریت سهام اعضا"
            onClose={shareBannerDismiss.close}
          />
        )}
        {data && loanOverdueDismiss.visible && (
          <DeadlineBanner
            variant="danger"
            title="اقساط سررسیدشده و پرداخت‌نشده — تعهدات باقی‌مانده وام"
            subtitle={`${faMoney(data.loanOverdue.count)} قسط از ${faMoney(data.loanOverdue.loans)} وام سررسیدشده و پرداخت‌نشده است — جمع: ${faMoney(data.loanOverdue.amount)} تومان`}
            rows={data.loanOverdue.details.slice(0, 6).map(
              (d) => `${d.memberName} — وام ${faMoney(d.principal)} تومانی — قسط ${faMoney(d.number)} — ${faMoney(d.amount)} تومان — سررسید ${faDate(d.dueAt)}`,
            )}
            more={Math.max(0, data.loanOverdue.details.length - 6)}
            href="/bank"
            hrefLabel="مدیریت وام‌ها"
            onClose={loanOverdueDismiss.close}
          />
        )}

        {storage === "file" && (
          <div className="max-w-3xl rounded-3xl border border-red-200/80 bg-red-50/80 p-4 text-sm leading-7 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            <strong>هشدار مهم: ذخیره‌سازی دائمی فعال نیست.</strong> داده‌ها الان در
            فایل موقت سرور نگه‌داری می‌شود؛ هر بار که سرور ورکل سرد شود همه اعضا،
            کاربران و اطلاعات ثبت‌شده پاک می‌شوند و اعضا نمی‌توانند وارد شوند. برای
            رفع: دو متغیر محیطی <strong>NEXT_PUBLIC_SUPABASE_URL</strong> و
            <strong> NEXT_PUBLIC_SUPABASE_ANON_KEY</strong> را در تنظیمات پروژه
            Vercel (تب Environment Variables) بگذارید و یک بار
            <strong> Redeploy </strong>بزنید.
          </div>
        )}
        {/* جلسه ۴۱: جعبه سبز «ذخیره‌سازی دائمی فعال است» حذف شد — توضیح
            ذخیره‌سازی داده به بخش «راهنمای سیستم» در تنظیمات منتقل شد
            (به درخواست کاربر: توضیح‌ها یک‌جا در راهنما باشند). هشدار قرمزِ
            فعال‌نبودن ذخیره‌سازی دائمی باقی می‌ماند چون هشدار است نه توضیح. */}

        {/* مربع‌های سه‌بعدی آماری — بدون عدد؛ اطلاعات هر مربع فقط با لمس آن */}
        <section className="max-w-2xl space-y-3">
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {TILES.map((t) => (
              <StatTile
                key={t.key}
                label={t.label}
                icon={t.icon}
                variant={t.variant}
                active={openTile === t.key}
                pulse={
                  (t.key === "unread" && !!unread && unread.count > 0) ||
                  // جلسهٔ ۸۴ — اعلان ثبت‌نام جدید برای ادمین
                  (t.key === "registrations" && !!regs && regs.pending.length > 0) ||
                  // جلسه ۳۸: اعلان پالس روی مربع معوق‌ها — سهام تا روز ۵ / اقساط سررسیدشده
                  (t.key === "shareUnpaid" && !!data && data.shareUnpaid.members > 0) ||
                  (t.key === "loanOverdue" && !!data && data.loanOverdue.count > 0)
                }
                badge={t.key === "registrations" ? regs?.pending.length : undefined}
                onClick={() => toggleTile(t.key)}
              />
            ))}
          </div>
          <p className="text-center text-[11px] leading-6 text-zinc-400">
            برای دیدن اطلاعات هر مربع، آن را لمس کنید.
          </p>
        </section>

        {/* کارت جزئیات — فقط بعد از لمس مربع مربوطه */}
        {detail && (
          <div className={`max-w-2xl rounded-3xl border p-4 shadow-sm ${detailTone(detail.variant)}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <ClayIcon name={detail.icon} size={40} tone={TILE_ICON_TONE[detail.variant]} />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{detail.title}</p>
                  <p className={`mt-1 text-xl font-bold ${detailValueTone(detail.variant)}`}>
                    {detail.value === null ? "…" : faMoney(detail.value)}
                    {detail.value === null ? "" : (
                      <span className="mr-1 text-xs font-normal opacity-70">{detail.suffix}</span>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenTile(null)}
                className="rounded-full px-3 py-1.5 text-[11px] font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                بستن
              </button>
            </div>
            {detail.subtitle && (
              <p className="mt-2 text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">{detail.subtitle}</p>
            )}
            {detail.list && detail.list.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {detail.list.map((row, i) => (
                  <p
                    key={i}
                    className="truncate rounded-2xl bg-amber-100/70 px-3 py-1.5 text-[11px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
                  >
                    {row}
                  </p>
                ))}
              </div>
            )}
            {detail.href && (
              <Link
                href={detail.href}
                className="mt-3 inline-flex items-center gap-1.5 rounded-2xl bg-primary-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-primary-700"
              >
                {detail.hrefLabel}
              </Link>
            )}
          </div>
        )}

        {/* جلسهٔ ۸۴ — کارت تعاملی «ثبت‌نام‌ها»: فهرست درخواست‌های ثبت‌نام با تایید/رد */}
        {openTile === "registrations" && (
          <RegistrationsPanel
            pending={regs?.pending ?? []}
            reviewed={regs?.reviewed ?? []}
            loaded={regs !== null}
            onRefresh={() => void loadRegs()}
            onClose={() => setOpenTile(null)}
          />
        )}

        {/* جلسهٔ ۸۶ — کارت «متن‌های خانه و خدمات»: ادمین متن تبریکی/اعلان خانهٔ
            عضو (پوستهٔ موبایل) و متن بالای صفحهٔ خدمات را همین‌جا می‌نویسد؛
            خالی گذاشتن متن یعنی حذف نمایش آن */}
        <section className="max-w-2xl rounded-3xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center gap-3">
            <ClayIcon name="note" size={40} />
            <div className="min-w-0">
              <p className="text-sm font-bold">متن‌های خانه و خدمات</p>
              <p className="mt-0.5 text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">
                تبریکی یا اعلان روی خانهٔ اپ (پوستهٔ موبایل) و متن بالای صفحهٔ خدمات؛
                اگر متن را خالی کنید نمایش داده نمی‌شود.
              </p>
            </div>
          </div>
          <div className="mt-3 space-y-3">
            <label className="block space-y-1 text-xs text-zinc-500">
              متن تبریکی خانه
              <textarea
                value={notices.homeNotice}
                onChange={(e) =>
                  setNotices((n) => ({ ...n, homeNotice: e.target.value }))
                }
                rows={3}
                maxLength={1000}
                placeholder="مثلاً: عید نوروز بر شما و خانواده محترمتان مبارک باد"
                className="w-full rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm leading-6 dark:border-zinc-800"
              />
            </label>
            <label className="block space-y-1 text-xs text-zinc-500">
              متن بالای صفحهٔ خدمات
              <textarea
                value={notices.servicesNotice}
                onChange={(e) =>
                  setNotices((n) => ({ ...n, servicesNotice: e.target.value }))
                }
                rows={3}
                maxLength={1000}
                placeholder="مثلاً: اطلاع‌رسانی مهم بانک دربارهٔ روزهای واریز سهام"
                className="w-full rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm leading-6 dark:border-zinc-800"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void saveNotices()}
                disabled={noticesBusy || !noticesLoaded}
                className="rounded-xl bg-primary-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-primary-700 disabled:opacity-50"
              >
                {noticesBusy ? "در حال ذخیره…" : "ذخیره متن‌ها"}
              </button>
              {noticesSaved && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  {noticesSaved}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* جلسه ۴۸: جعبه توضیح «برای اینکه عضو بتواند وارد شود» حذف شد — توضیح
            به بخش «راهنمای سیستم» در تنظیمات پنل مدیریت منتقل شد (به درخواست
            کاربر: همه توضیحات کارکرد سیستم یک‌جا در راهنما باشد). */}
      </div>
    </AdminShell>
  );
}
