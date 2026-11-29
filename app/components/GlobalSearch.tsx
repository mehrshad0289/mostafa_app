"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ClayIcon, { type ClayIconName, type ClayTone } from "@/app/components/mobile/ClayIcon";
import { jalaliParts } from "@/lib/bank";
import { isWithdrawType } from "@/lib/deposit-types";
import { useBackHandler } from "@/app/components/mobile/backGuard";
import type { BankDeposit, BankLoan, BankMember, PublicUser } from "@/lib/db";

/**
 * سرچ کلی فَم بانک — جلسه ۷۴ (به درخواست کاربر):
 * «در پنل ادمین دکمه سرچ کلی بالای سر صفحه اول حتما گذاشته شود؛
 *   در پنل یوزر همه کلمه حساب کاربری حذف شود بجای آن دکمه سرچ کلی قرار گیرد»
 *
 * یک دکمه + یک مودال جستجوی مشترک برای هر دو نقش:
 *  - variant="bar"  → نوار «جستجو در فَم بانک…» بالای صفحهٔ اول ادمین
 *    (دسکتاپ /admin و خانهٔ موبایل مدیر).
 *  - variant="hero" → دکمهٔ قرصی‌شکل وسط هیروی خانهٔ یوزر، به‌جای برچسب
 *    حذف‌شدهٔ «حساب کاربری» (جلسهٔ ۶۷).
 *
 * جستجو سمت مرورگر روی همان APIهای نقش‌محور اپ است — امنیت دسترسی سمت سرور
 * می‌ماند: عضو فقط تراکنش‌ها/وام‌های خودش را می‌بیند (فیلتر سرور) و فهرست
 * کاربران فقط برای مدیر خوانده می‌شود. گروه‌های نتیجه: تراکنش‌ها، وام‌ها،
 * اعضا (مدیر) و کاربران ورود (مدیر). جستجو با نرمال‌سازی فارسی کار می‌کند:
 * ي/ی، ك/ک، أ/إ/آ/ا یکی می‌شوند، نیم‌فاصله = فاصله و ارقام فارسی/عربی/لاتین
 * هم‌ارزند (مبلغ «۵۰۰٬۰۰۰» با «500000» هم پیدا می‌شود) و تاریخ شمسی با
 * «۱۴۰۴/۰۹» یا «14040905».
 */

/** برچسب فارسی انواع تراکنش — همان wording ادمین دسکتاپ/موبایل (جلسه ۶۲/۵۹) */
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

/** برچسب وضعیت وام */
const LOAN_STATUS_LABELS: Record<BankLoan["status"], string> = {
  active: "در جریان",
  paid: "تسویه‌شده",
  cancelled: "لغوشده",
};

/** سقف نتایج هر گروه — مودال کوچک می‌ماند و جمع هر گروه سرِ گروه نوشته می‌شود */
const MAX_TX = 15;
const MAX_LOANS = 12;
const MAX_MEMBERS = 12;
const MAX_USERS = 12;

const GOLD_TONE: ClayTone = ["#FFD98E", "#F0A32B"];

/** نرمال‌سازی متن برای جستجوی فارسی (شرح بالا) */
function norm(value: string): string {
  return (value || "")
    .toLowerCase()
    .replace(/\u064A/g, "\u06CC") // ي → ی
    .replace(/\u0643/g, "\u06A9") // ك → ک
    .replace(/[أإآٱ]/g, "ا")
    .replace(/\u0629/g, "ه") // ة → ه
    .replace(/\u0640/g, "") // کشیده ـ
    .replace(/\u200c/g, " ") // نیم‌فاصله → فاصله
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٬،,]/g, " ") // جداکنندهٔ هزارگان → فاصله
    .replace(/\s+/g, " ")
    .trim();
}

function faMoney(value: number): string {
  return Number(value || 0).toLocaleString("fa-IR");
}

/** تاریخ شمسی کوتاه (همهٔ صفحه‌های اپ از همین قالب استفاده می‌کنند) */
function faDate(iso: string): string {
  try {
    const p = jalaliParts(new Date(iso));
    return `${p.year}/${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}`;
  } catch {
    return "—";
  }
}

type SearchData = {
  deposits: BankDeposit[];
  loans: BankLoan[];
  members: BankMember[];
  users: PublicUser[];
};

const EMPTY_DATA: SearchData = { deposits: [], loans: [], members: [], users: [] };

/** یک ردیف نتیجه با آیکون لُه‌ای، عنوان، زیرعنوان و مقدار سمت چپ */
function ResultRow({
  icon,
  iconTone,
  title,
  subtitle,
  trailing,
  trailingClass = "",
}: {
  icon: ClayIconName;
  iconTone?: ClayTone;
  title: string;
  subtitle: string;
  /** متن ساده یا المان (مثل نشان وضعیت) سمت چپ ردیف */
  trailing?: React.ReactNode;
  trailingClass?: string;
}) {
  return (
    <div className="flex items-center gap-2.5 px-2.5 py-2">
      <ClayIcon name={icon} size={34} tone={iconTone} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-semibold">{title}</p>
        <p className="mt-0.5 truncate text-[10.5px] text-zinc-500 dark:text-zinc-400">{subtitle}</p>
      </div>
      {trailing && (
        <p className={`shrink-0 text-[12px] font-black ${trailingClass}`}>{trailing}</p>
      )}
    </div>
  );
}

/** سرگروه نتیجه: آیکون + برچسب + تعداد کل گروه (حتی وقتی سقف نمایش کمتر است) */
function GroupHeader({ icon, label, count }: { icon: ClayIconName; label: string; count: number }) {
  return (
    <p className="flex items-center gap-2 px-1 pb-1 pt-2 text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
      <ClayIcon name={icon} size={22} />
      {label}
      <span className="rounded-lg bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
        {count.toLocaleString("fa-IR")}
      </span>
    </p>
  );
}

export default function GlobalSearch({
  variant = "bar",
}: {
  /** bar = نوار تمام‌عرض بالای صفحهٔ اول ادمین؛ hero = دکمهٔ قرصی وسط هیروی یوزر */
  variant?: "bar" | "hero";
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SearchData | null>(null);
  /** نقش کاربر — فقط برای نشان دادن/پنهان‌کردن گروه‌های مدیر است؛ امنیت سمت سرور */
  const [isAdmin, setIsAdmin] = useState(false);
  const [query, setQuery] = useState("");
  /** گارد پاسخ‌های کهنه اگر مودال سریع بسته/باز شود */
  const seq = useRef(0);

  /** دکمهٔ برگشت گوشی مودال بازِ سرچ را می‌بندد (اولویت بالاتر از زنگوله/خانه) */
  useBackHandler(() => {
    if (open) {
      setOpen(false);
      return true;
    }
    return false;
  }, 3);

  /** بستن با Esc روی دسکتاپ */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  /** بارگیری داده هنگام باز شدن — از همان APIهای نقش‌محور اپ (بدون اندپوینت جدید) */
  async function loadData() {
    const id = ++seq.current;
    setLoading(true);
    setQuery("");
    try {
      const meRes = await fetch("/api/auth/me");
      const meData = meRes.ok ? ((await meRes.json()) as { user: PublicUser | null }) : { user: null };
      if (seq.current !== id) return;
      const admin = meData.user?.role === "admin";
      setIsAdmin(admin);
      const [d, l, m, u] = await Promise.all([
        fetch("/api/bank/deposits").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/bank/loans").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/bank/members").then((r) => (r.ok ? r.json() : [])),
        admin
          ? fetch("/api/admin/users").then((r) => (r.ok ? r.json() : { users: [] }))
          : Promise.resolve({ users: [] }),
      ]);
      if (seq.current !== id) return;
      setData({
        deposits: Array.isArray(d) ? (d as BankDeposit[]) : [],
        loans: Array.isArray(l) ? (l as BankLoan[]) : [],
        members: Array.isArray(m) ? (m as BankMember[]) : [],
        users: Array.isArray((u as { users?: PublicUser[] })?.users) ? (u as { users: PublicUser[] }).users : [],
      });
    } catch {
      if (seq.current === id) setData(EMPTY_DATA);
    } finally {
      if (seq.current === id) setLoading(false);
    }
  }

  function openPanel() {
    setOpen(true);
    void loadData();
  }

  /** انبارش نرمال‌شدهٔ هر موجودیت — یک‌بار در هر باز شدن مودال ساخته می‌شود */
  const hay = useMemo(() => {
    const deposits = (data?.deposits ?? []).map((d) => ({
      d,
      text: norm(
        [
          d.memberName || "بدون عضو",
          d.title || "",
          DEPOSIT_LABELS[d.type] ?? "تراکنش",
          String(d.amount || 0),
          faDate(d.createdAt),
          faDate(d.createdAt).replaceAll("/", ""),
          d.periodKey || "",
        ].join(" "),
      ),
    }));
    const loans = (data?.loans ?? []).map((l) => ({
      l,
      text: norm(
        [
          l.memberName || "",
          LOAN_STATUS_LABELS[l.status],
          l.note || "",
          "وام تسهیلات",
          String(l.principal || 0),
          String(l.totalAmount || 0),
          String(l.interestAmount || 0),
          String(l.disbursedAmount || 0),
          String(l.installmentCount || 0),
          faDate(l.createdAt),
        ].join(" "),
      ),
    }));
    const members = (data?.members ?? []).map((m) => ({
      m,
      text: norm(
        [
          m.name,
          m.phone,
          m.note || "",
          "عضو",
          String(m.shares || 0),
          String(m.totalDeposited || 0),
          m.settled ? "تسویه شده" : "",
          faDate(m.createdAt),
        ].join(" "),
      ),
    }));
    const users = (data?.users ?? []).map((u) => ({
      u,
      text: norm(
        [
          u.username,
          u.fullName || "",
          u.phone || "",
          u.role === "admin" ? "مدیر" : "عضو",
          u.active ? "فعال" : "غیرفعال",
        ].join(" "),
      ),
    }));
    return { deposits, loans, members, users };
  }, [data]);

  /** فیلتر زنده — با کوئری خالی «آخرین تراکنش‌ها» پیش‌نمایش داده می‌شود */
  const results = useMemo(() => {
    const q = norm(query);
    const byNew = (a: { createdAt?: string }, b: { createdAt?: string }) =>
      (b.createdAt || "").localeCompare(a.createdAt || "");
    if (!q) return null;
    const tx = hay.deposits
      .filter((x) => x.text.includes(q))
      .sort((a, b) => byNew(a.d, b.d))
      .slice(0, MAX_TX);
    const loans = hay.loans
      .filter((x) => x.text.includes(q))
      .sort((a, b) => byNew(a.l, b.l))
      .slice(0, MAX_LOANS);
    const members = isAdmin
      ? hay.members.filter((x) => x.text.includes(q)).slice(0, MAX_MEMBERS)
      : [];
    const users = isAdmin
      ? hay.users.filter((x) => x.text.includes(q)).slice(0, MAX_USERS)
      : [];
    return { tx, loans, members, users, total: tx.length + loans.length + members.length + users.length };
  }, [query, hay, isAdmin]);

  /** پیش‌نمایش کوئری خالی: ۵ تراکنش آخر */
  const previewTx = useMemo(
    () => [...(data?.deposits ?? [])].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 5),
    [data],
  );

  const txRow = (d: BankDeposit) => {
    const up = !isWithdrawType(d.type);
    return (
      <ResultRow
        key={d.id}
        icon={up ? "deposit" : "withdraw"}
        title={`${DEPOSIT_LABELS[d.type] ?? "تراکنش"} — ${d.memberName || "بدون عضو"}`}
        subtitle={`${d.title ? `${d.title} · ` : ""}${faDate(d.createdAt)}`}
        trailing={`${up ? "+" : "−"}${faMoney(d.amount)}`}
        trailingClass={up ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}
      />
    );
  };

  const loanRow = (l: BankLoan) => (
    <ResultRow
      key={l.id}
      icon="banknote"
      title={`وام ${faMoney(l.principal)} تومانی — ${l.memberName || "بدون عضو"}`}
      subtitle={`${LOAN_STATUS_LABELS[l.status]} · ${l.installmentCount.toLocaleString("fa-IR")} قسط · ${faDate(l.createdAt)}`}
      trailing={faMoney(l.disbursedAmount)}
      trailingClass="text-zinc-700 dark:text-zinc-200"
    />
  );

  return (
    <>
      {/* دکمهٔ بازکننده — دو شکل بسته به جای قرارگیری */}
      {variant === "bar" ? (
        <button
          type="button"
          onClick={openPanel}
          aria-label="جستجوی کلی"
          title="جستجوی کلی در اعضا، کاربران، تراکنش‌ها و وام‌ها"
          className="clay-press flex w-full items-center gap-2.5 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-right shadow-md shadow-primary-900/5 transition hover:border-primary-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-primary-700"
        >
          <ClayIcon name="search" size={26} />
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-zinc-400 dark:text-zinc-500">
            جستجو در فَم بانک… (نام، مبلغ، نوع تراکنش، تاریخ)
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={openPanel}
          aria-label="جستجوی کلی"
          title="جستجوی کلی در تراکنش‌ها و وام‌های شما"
          className="clay-press mx-1 flex min-w-0 flex-1 items-center justify-center gap-1.5 self-center rounded-full border border-white/40 bg-white/20 px-3 py-1.5 text-white backdrop-blur-sm transition hover:bg-white/30"
        >
          <ClayIcon name="search" size={22} ghost ghostColor="#ffffff" />
          <span className="text-[12px] font-bold leading-5">جستجو</span>
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          {/* هم‌قامت مودال‌های یوزر (جلسه ۷۲: max-h-85vh/rounded-3xl/max-w-md)؛
              روی دسکتاپ مدیر کمی عریض‌تر (sm:max-w-xl) تا ردیف‌ها جا شوند */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label="جستجوی کلی"
            className="max-h-[85vh] flex w-full max-w-md flex-col overflow-hidden rounded-3xl border border-zinc-200 bg-white text-zinc-800 shadow-xl dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 sm:max-w-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 pb-3 pt-4 dark:border-zinc-900">
              <div className="flex items-center gap-2.5">
                <ClayIcon name="search" size={34} />
                <h3 className="text-sm font-bold">جستجوی کلی</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="بستن"
                className="grid size-8 place-items-center rounded-full bg-zinc-100 text-zinc-400 transition hover:bg-zinc-200 hover:text-zinc-600 dark:bg-zinc-900 dark:hover:bg-zinc-800"
              >
                ×
              </button>
            </div>

            <div className="px-5 pb-2 pt-3">
              <input
                /* جلسه ۷۴ — با Esc بسته می‌شود؛ فوکوس خودکار هنگام باز شدن */
                data-testid="global-search-input"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setOpen(false);
                }}
                placeholder="نام عضو، نام کاربری، مبلغ، نوع تراکنش یا تاریخ…"
                className="w-full rounded-2xl border border-zinc-200 bg-white px-4 py-2.5 text-[13px] outline-none transition focus:border-primary-400 dark:border-zinc-800 dark:bg-zinc-950 dark:focus:border-primary-600"
              />
              <p className="mt-2 text-[10px] leading-5 text-zinc-400">
                ارقام فارسی و لاتین یکی‌اند — مبلغ را با «۵۰۰٬۰۰۰» یا «500000» بنویسید؛ تاریخ شمسی مثل «1404/09».
              </p>
            </div>

            <div data-testid="global-search-results" className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
              {loading ? (
                <p className="py-8 text-center text-xs text-zinc-500">در حال باز کردن داده‌ها…</p>
              ) : !data ? (
                <p className="py-8 text-center text-xs text-zinc-500">دریافت داده ناموفق بود؛ مودال را ببندید و دوباره باز کنید.</p>
              ) : results === null ? (
                <>
                  <div className="rounded-2xl border border-primary-100 bg-primary-50/60 p-3 text-[11px] leading-6 text-zinc-600 dark:border-primary-900 dark:bg-primary-950/40 dark:text-zinc-300">
                    {isAdmin
                      ? "چه چیزی را جستجو کنیم؟ نام/تلفن عضو، نام کاربری، مبلغ، نوع تراکنش (مثل «واریز متفرقه») یا تاریخ شمسی."
                      : "چه چیزی را جستجو کنیم؟ مبلغ، نوع تراکنش (مثل «پرداخت سهام») یا تاریخ شمسی."}
                  </div>
                  {previewTx.length > 0 && (
                    <div className="mt-3 rounded-2xl border border-zinc-100 py-1 dark:border-zinc-900">
                      <GroupHeader icon="clock" label="آخرین تراکنش‌ها" count={previewTx.length} />
                      {previewTx.map(txRow)}
                    </div>
                  )}
                </>
              ) : results.total === 0 ? (
                <div className="py-8 text-center">
                  <ClayIcon name="search" size={44} className="mx-auto opacity-70" />
                  <p className="mt-3 text-xs leading-6 text-zinc-500">
                    نتیجه‌ای برای «{query}» پیدا نشد؛ کوتاه‌تر یا بخشی از کلمه را امتحان کنید.
                  </p>
                </div>
              ) : (
                <>
                  {results.tx.length > 0 && (
                    <div className="rounded-2xl border border-zinc-100 py-1 dark:border-zinc-900">
                      <GroupHeader icon="swap" label="تراکنش‌ها" count={results.tx.length} />
                      {results.tx.map((x) => txRow(x.d))}
                    </div>
                  )}
                  {results.loans.length > 0 && (
                    <div className="mt-2 rounded-2xl border border-zinc-100 py-1 dark:border-zinc-900">
                      <GroupHeader icon="banknote" label="وام‌ها" count={results.loans.length} />
                      {results.loans.map((x) => loanRow(x.l))}
                    </div>
                  )}
                  {results.members.length > 0 && (
                    <div className="mt-2 rounded-2xl border border-zinc-100 py-1 dark:border-zinc-900">
                      <GroupHeader icon="users" label="اعضا" count={results.members.length} />
                      {results.members.map((x) => (
                        <ResultRow
                          key={x.m.id}
                          icon="user"
                          title={x.m.name}
                          subtitle={`${x.m.phone ? `${x.m.phone} · ` : ""}${Number(x.m.shares || 0).toLocaleString("fa-IR")} سهم`}
                          trailing={`${faMoney(x.m.totalDeposited)} تومان`}
                          trailingClass="text-zinc-700 dark:text-zinc-200"
                        />
                      ))}
                    </div>
                  )}
                  {results.users.length > 0 && (
                    <div className="mt-2 rounded-2xl border border-zinc-100 py-1 dark:border-zinc-900">
                      <GroupHeader icon="user" label="کاربران ورود" count={results.users.length} />
                      {results.users.map((x) => (
                        <ResultRow
                          key={x.u.id}
                          icon="user"
                          iconTone={x.u.role === "admin" ? GOLD_TONE : undefined}
                          title={x.u.fullName || x.u.username}
                          subtitle={`@${x.u.username} · ${x.u.role === "admin" ? "مدیر" : "عضو"}`}
                          trailing={
                            <span
                              className={`text-[11px] font-bold ${
                                x.u.active
                                  ? "text-emerald-700 dark:text-emerald-400"
                                  : "text-red-700 dark:text-red-400"
                              }`}
                            >
                              {x.u.active ? "فعال" : "غیرفعال"}
                            </span>
                          }
                        />
                      ))}
                    </div>
                  )}
                  <p className="mt-3 text-center text-[10px] text-zinc-400">
                    {results.total.toLocaleString("fa-IR")} نتیجه برای «{query}»
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
