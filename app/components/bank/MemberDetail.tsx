"use client";

import { Fragment, useMemo, useState } from "react";
import {
  interpretStoredDate,
  jalaliParts,
  loanPaid,
  loanRemaining,
  memberShareDue,
  parseAmount,
} from "@/lib/bank";
import type {
  BankDeposit,
  BankLoan,
  BankMember,
  BankMemberHistoryEntry,
} from "@/lib/db";
import { BANK_DEPOSIT_TYPES } from "@/lib/deposit-types";
import AmountInput from "./AmountInput";
import JalaliCalendar from "./JalaliCalendar";
import { useHydrated } from "./useHydrated";

type MemberDetailProps = {
  member: BankMember;
  deposits: BankDeposit[];
  loans: BankLoan[];
  amountPerShare: number;
  /** سوابق دستی ثبت‌شدهٔ این عضو توسط مدیر (جلسه ۷۹) */
  history: BankMemberHistoryEntry[];
  onBack: () => void;
  onRefresh: () => void;
  /**
   * جلسه ۸۵ — عملیات عضو از سر پروندهٔ مالی انجام می‌شود (فهرست اعضا فقط
   * جدول عنوانی است): ویرایش، حذف، حساب ورود و پرداخت سهم ماهانه. همه اختیاری‌اند.
   */
  hasAccount?: boolean;
  onEditMember?: () => void;
  onDeleteMember?: () => void;
  onOpenAccount?: () => void;
  onQuickPayShare?: (monthlyDue: number) => Promise<void> | void;
  quickPayBusy?: boolean;
};

const TYPE_LABELS: Record<BankDeposit["type"], string> = {
  share: "سهم ماهانه",
  loan_interest: "سود وام",
  profit: "واریزی سود",
  misc: "متفرقه",
  installment: "پرداخت قسط",
  withdraw_misc: "برداشت متفرقه",
  withdraw_share: "برداشت سهام",
  withdraw_installment: "برداشت قسط",
  withdraw_profit: "برداشت سود بانک",
};

const LOAN_STATUS_LABELS: Record<BankLoan["status"], string> = {
  active: "جاری",
  paid: "تسویه‌شده",
  cancelled: "لغو‌شده",
};

/** دستهٔ رکوردهای سوابق — سهام / وام / تسویه / سایر (جلسه ۷۹) */
const HISTORY_CATEGORY_LABELS: Record<BankMemberHistoryEntry["category"], string> = {
  share: "سهام",
  loan: "وام",
  settlement: "تسویه",
  other: "سایر",
};

function faNum(value: number): string {
  return value.toLocaleString("fa-IR");
}

function toMoney(value: number): string {
  return `${faNum(Math.round(value))} تومان`;
}

const jalaliDateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium",
});

function faDate(iso: string): string {
  // جلسه ۷۹ — تاریخ‌ها با interpretStoredDate بازتفسیر می‌شوند: رکوردهای قدیمیِ
  // خراب و متن شمسی (مثل «1405/09/05») هر دو درست نمایش داده می‌شوند
  const date = interpretStoredDate(iso);
  if (!date || Number.isNaN(date.getTime())) return "—";
  return jalaliDateFmt.format(date);
}

/** تبدیل ISO انتخاب‌شده از تقویم به رشته شمسی ۱۴۰۵/۰۸/۲۷ برای ورودی‌های فرم */
function isoToJalaliText(iso: string): string {
  const parts = jalaliParts(new Date(iso));
  if (!parts.year) return "";
  return `${parts.year}/${String(parts.month).padStart(2, "0")}/${String(
    parts.day,
  ).padStart(2, "0")}`;
}

type LoanEditState = {
  id: string;
  status: BankLoan["status"];
  note: string;
};

type DepositEditState = {
  id: string;
  title: string;
  amount: string;
  type: BankDeposit["type"];
  periodKey: string;
};

type HistoryFormState = {
  at: string;
  category: BankMemberHistoryEntry["category"];
  title: string;
  amount: string;
  note: string;
};

const EMPTY_HISTORY_FORM: HistoryFormState = {
  at: "",
  category: "share",
  title: "",
  amount: "",
  note: "",
};

export default function MemberDetail({
  member,
  deposits,
  loans,
  amountPerShare,
  history,
  onBack,
  onRefresh,
  hasAccount = false,
  onEditMember,
  onDeleteMember,
  onOpenAccount,
  onQuickPayShare,
  quickPayBusy = false,
}: MemberDetailProps) {
  const hydrated = useHydrated();
  /** فرم تسویه باز است (استپ ۱۴) */
  const [settleOpen, setSettleOpen] = useState(false);
  const [claim, setClaim] = useState("");
  const [debt, setDebt] = useState("");
  const [unsettleConfirm, setUnsettleConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [settleError, setSettleError] = useState("");
  // جلسه ۷۹ — ویرایش/حذف وام و واریزی و ثبت سوابق داخل پرونده
  const [loanEdit, setLoanEdit] = useState<LoanEditState | null>(null);
  const [deletingLoan, setDeletingLoan] = useState<BankLoan | null>(null);
  const [depositEdit, setDepositEdit] = useState<DepositEditState | null>(null);
  const [deletingDeposit, setDeletingDeposit] = useState<BankDeposit | null>(null);
  const [historyForm, setHistoryForm] = useState<HistoryFormState>(EMPTY_HISTORY_FORM);
  const [deletingHistory, setDeletingHistory] = useState<BankMemberHistoryEntry | null>(null);
  const [actionError, setActionError] = useState("");
  const [historyError, setHistoryError] = useState("");

  const detail = useMemo(() => {
    if (!hydrated) return null;
    const now = new Date();
    const due = memberShareDue(member, deposits, amountPerShare, now);
    const memberLoans = loans
      .filter((l) => l.memberId === member.id)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const memberDeposits = deposits
      .filter((d) => d.memberId === member.id)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const loansRemaining = memberLoans.reduce(
      (sum, l) => sum + loanRemaining(l),
      0,
    );
    const debt = loansRemaining + due.left;
    // جلسهٔ ۸۷ — تفکیک برای جدول‌های پرونده: واریزی‌های سهام / سایر واریزی‌ها /
    // برداشت‌ها (withdraw_* از موجودی کسر می‌شوند، پس جمع‌شان جدا حساب می‌شود)
    const shareDeposits = memberDeposits.filter(
      (d) => (d.type || "share") === "share",
    );
    const otherIn = memberDeposits.filter(
      (d) =>
        (d.type || "share") !== "share" &&
        !(d.type || "").startsWith("withdraw"),
    );
    const otherOut = memberDeposits.filter((d) =>
      (d.type || "").startsWith("withdraw"),
    );
    const shareSum = shareDeposits.reduce((s, d) => s + Number(d.amount || 0), 0);
    const otherInSum = otherIn.reduce((s, d) => s + Number(d.amount || 0), 0);
    const otherOutSum = otherOut.reduce((s, d) => s + Number(d.amount || 0), 0);
    return {
      due,
      memberLoans,
      memberDeposits,
      shareDeposits,
      otherIn,
      otherOut,
      shareSum,
      otherInSum,
      otherOutSum,
      loansRemaining,
      debt,
      net: due.credit - debt,
    };
  }, [hydrated, member, deposits, loans, amountPerShare]);

  const inputClass =
    "rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm dark:border-zinc-800";

  /** باز کردن فرم تسویه — پیش‌فرض طلب/بدهی از محاسبات پرونده (یا اعداد ثبت‌شده) */
  function openSettle(editRecorded: boolean) {
    setClaim(
      String(
        Math.round(
          editRecorded
            ? (member.settlementClaim ?? 0)
            : (detail?.due.credit ?? 0),
        ),
      ),
    );
    setDebt(
      String(
        Math.round(
          editRecorded ? (member.settlementDebt ?? 0) : (detail?.debt ?? 0),
        ),
      ),
    );
    setSettleOpen(true);
    setUnsettleConfirm(false);
    setSettleError("");
  }

  async function submitSettle(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setSettleError("");
    try {
      const response = await fetch(
        `/api/bank/members/${member.id}/settlement`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            claim: parseAmount(claim),
            debt: parseAmount(debt),
          }),
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setSettleError(data.error || "ثبت تسویه ناموفق بود.");
        return;
      }
      setSettleOpen(false);
      onRefresh();
    } catch {
      setSettleError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmUnsettle() {
    setBusy(true);
    setSettleError("");
    try {
      const response = await fetch(
        `/api/bank/members/${member.id}/settlement`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setSettleError(data.error || "لغو تسویه ناموفق بود.");
        return;
      }
      setUnsettleConfirm(false);
      onRefresh();
    } catch {
      setSettleError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** ویرایش وضعیت/یادداشت وام از داخل پرونده (جلسه ۷۹) */
  async function submitLoanEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!loanEdit) return;
    setBusy(true);
    setActionError("");
    try {
      const response = await fetch(`/api/bank/loans/${loanEdit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: loanEdit.status, note: loanEdit.note }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error || "ویرایش وام ناموفق بود.");
        return;
      }
      setLoanEdit(null);
      onRefresh();
    } catch {
      setActionError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteLoan() {
    if (!deletingLoan) return;
    setBusy(true);
    setActionError("");
    try {
      const response = await fetch(`/api/bank/loans/${deletingLoan.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error || "حذف وام ناموفق بود.");
        return;
      }
      setDeletingLoan(null);
      onRefresh();
    } catch {
      setActionError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** ویرایش واریزی (عنوان/مبلغ/نوع/دوره) از داخل پرونده (جلسه ۷۹) */
  async function submitDepositEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!depositEdit) return;
    setBusy(true);
    setActionError("");
    try {
      const response = await fetch(`/api/bank/deposits/${depositEdit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: depositEdit.title.trim(),
          amount: parseAmount(depositEdit.amount),
          type: depositEdit.type,
          ...(depositEdit.type === "share"
            ? { periodKey: depositEdit.periodKey.trim() }
            : {}),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error || "ویرایش واریزی ناموفق بود.");
        return;
      }
      setDepositEdit(null);
      onRefresh();
    } catch {
      setActionError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteDeposit() {
    if (!deletingDeposit) return;
    setBusy(true);
    setActionError("");
    try {
      const response = await fetch(`/api/bank/deposits/${deletingDeposit.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error || "حذف واریزی ناموفق بود.");
        return;
      }
      setDeletingDeposit(null);
      onRefresh();
    } catch {
      setActionError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** ثبت رکورد سوابق دستی عضو — تاریخ خالی یعنی امروز (جلسه ۷۹) */
  async function submitHistory(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setHistoryError("");
    try {
      const response = await fetch(`/api/bank/members/${member.id}/history`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          at: historyForm.at.trim() || isoToJalaliText(new Date().toISOString()),
          category: historyForm.category,
          title: historyForm.title,
          amount:
            historyForm.amount.trim() === ""
              ? null
              : parseAmount(historyForm.amount),
          note: historyForm.note,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setHistoryError(data.error || "ثبت سوابق ناموفق بود.");
        return;
      }
      setHistoryForm(EMPTY_HISTORY_FORM);
      onRefresh();
    } catch {
      setHistoryError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteHistory() {
    if (!deletingHistory) return;
    setBusy(true);
    setHistoryError("");
    try {
      const response = await fetch(
        `/api/bank/members/${member.id}/history?entryId=${encodeURIComponent(deletingHistory.id)}`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setHistoryError(data.error || "حذف رکورد سوابق ناموفق بود.");
        return;
      }
      setDeletingHistory(null);
      onRefresh();
    } catch {
      setHistoryError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** مانده خالص زنده فرم تسویه — مبالغ قابل ویرایش دستی */
  const liveNet = parseAmount(claim) - parseAmount(debt);

  return (
    <div className="space-y-6">
      {/* جلسهٔ ۸۷ — کارت پروفایل مرتب عضو: آواتار + نام + وضعیت، مشخصات با
          عنوان واضح هر مورد، و نوار عملیات در پانویس کارت */}
      <section className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-100 bg-gradient-to-bl from-primary-50/70 to-transparent px-5 py-5 dark:border-zinc-900 dark:from-primary-950/30 dark:to-transparent">
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-bl from-primary-700 to-primary-500 text-xl font-black text-white shadow-md shadow-primary-600/25">
              {(member.name || "؟").trim().charAt(0)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-bold leading-7">{member.name}</h2>
                {member.settled ? (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    تسویه‌شده
                  </span>
                ) : detail?.due.overdue ? (
                  <span className="rounded-full bg-red-100 px-2.5 py-1 text-[11px] font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300">
                    عقب‌افتاده
                  </span>
                ) : (
                  <span className="rounded-full bg-sky-100 px-2.5 py-1 text-[11px] font-medium text-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
                    در جریان
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-zinc-500">
                پروندهٔ مالی عضو فَم بانک
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBack}
            className={`${inputClass} bg-white dark:bg-zinc-950`}
          >
            بازگشت به فهرست
          </button>
        </div>
        {/* مشخصات عضو — هر مورد با عنوان و مقدار جدای خودش */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 px-5 py-4 sm:grid-cols-4">
          <div>
            <dt className="text-[11px] text-zinc-500">شماره تلفن</dt>
            <dd className="mt-1 text-sm font-medium" dir="ltr">
              {member.phone || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-zinc-500">تعداد سهم</dt>
            <dd className="mt-1 text-sm font-medium">
              {faNum(member.shares)} سهم
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-zinc-500">تاریخ عضویت</dt>
            <dd className="mt-1 text-sm font-medium">
              {member.createdAt ? faDate(member.createdAt) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-zinc-500">یادداشت</dt>
            <dd className="mt-1 truncate text-sm font-medium" title={member.note}>
              {member.note ? member.note : "—"}
            </dd>
          </div>
        </dl>
        {/* جلسه ۸۵ — نوار عملیات عضو: همهٔ کارها از سر پرونده انجام می‌شود */}
        {(onQuickPayShare || onEditMember || onDeleteMember || onOpenAccount) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-5 py-3.5 dark:border-zinc-900">
          {onQuickPayShare && (
            <button
              type="button"
              onClick={() => detail && void onQuickPayShare(detail.due.monthlyDue)}
              disabled={
                !detail ||
                member.settled ||
                (detail?.due.monthlyDue ?? 0) <= 0 ||
                quickPayBusy
              }
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white transition-colors hover:bg-emerald-500 disabled:opacity-40"
            >
              {quickPayBusy ? "در حال ثبت…" : "پرداخت سهم ماهانه"}
            </button>
          )}
          {onOpenAccount && (
            <button
              type="button"
              onClick={onOpenAccount}
              className={
                hasAccount
                  ? "rounded-xl border border-emerald-300 px-4 py-2 text-sm text-emerald-700 transition-colors hover:border-emerald-400 dark:border-emerald-800 dark:text-emerald-400"
                  : "rounded-xl border border-amber-300 px-4 py-2 text-sm text-amber-700 transition-colors hover:border-amber-400 dark:border-amber-800 dark:text-amber-400"
              }
            >
              حساب ورود{hasAccount ? " (دارد)" : " (ندارد)"}
            </button>
          )}
          {onEditMember && (
            <button
              type="button"
              onClick={onEditMember}
              className={`${inputClass} bg-white dark:bg-zinc-950`}
            >
              ویرایش عضو
            </button>
          )}
          {onDeleteMember && (
            <button
              type="button"
              onClick={onDeleteMember}
              className="rounded-xl border border-red-200 px-4 py-2 text-sm text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
            >
              حذف عضو
            </button>
          )}
          </div>
        )}
      </section>

      {!detail ? (
        <p className="text-sm text-zinc-500">در حال محاسبه…</p>
      ) : (
        <>
          {/* ۱ — خلاصهٔ مالی و تسویه — جلسهٔ ۸۷: سلول‌های مرتب با عنوان واضح */}
          <section className="rounded-3xl border border-primary-200 bg-primary-50/40 p-5 shadow-sm dark:border-primary-900 dark:bg-primary-950/30">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-600 text-xs font-bold text-white">
                ۱
              </span>
              <div>
                <h3 className="text-sm font-bold">خلاصهٔ مالی عضو</h3>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  اعتبار، بدهی و مانده‌ها — مبنای محاسبه: واریزی‌های سهام و وام‌های ثبت‌شده
                </p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">
                  اعتبار (جمع واریزی سهام)
                </dt>
                <dd className="mt-1 text-[15px] font-bold">
                  {toMoney(detail.due.credit)}
                </dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">طلب عضو</dt>
                <dd className="mt-1 text-[15px] font-bold">
                  {toMoney(detail.due.credit)}
                </dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">
                  بدهی عضو (مانده وام‌ها + مانده تعهد)
                </dt>
                <dd className="mt-1 text-[15px] font-bold">{toMoney(detail.debt)}</dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">مانده خالص</dt>
                <dd
                  className={`mt-1 text-[15px] font-bold ${
                    detail.net < 0
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-emerald-700 dark:text-emerald-400"
                  }`}
                >
                  {toMoney(detail.net)}
                </dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">
                  مانده وام‌ها ({faNum(detail.memberLoans.length)} وام)
                </dt>
                <dd className="mt-1 text-[15px] font-bold">
                  {toMoney(detail.loansRemaining)}
                </dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">
                  مانده تعهد ماه جاری
                </dt>
                <dd
                  className={`mt-1 text-[15px] font-bold ${
                    detail.due.left > 0
                      ? "text-red-600 dark:text-red-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {toMoney(detail.due.left)}
                  {detail.due.overdue && (
                    <span className="mr-1 text-xs font-medium text-red-600 dark:text-red-400">
                      · عقب‌افتاده
                    </span>
                  )}
                </dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">تعهد ماهانه</dt>
                <dd className="mt-1 text-[15px] font-bold">
                  {toMoney(detail.due.monthlyDue)}
                </dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">
                  موجودی نهایی (کل واریزی − کل تعهد)
                </dt>
                <dd className="mt-1 text-[15px] font-bold">
                  {toMoney(detail.due.balance)}
                </dd>
              </div>
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                <dt className="text-[11px] leading-5 text-zinc-500">وضعیت عضو</dt>
                <dd className="mt-1 text-[15px] font-bold">
                  {member.settled
                    ? `تسویه‌شده${member.settledAt ? ` در ${faDate(member.settledAt)}` : ""}`
                    : "در جریان"}
                </dd>
              </div>
            </dl>
            {member.settled &&
              member.settlementClaim != null &&
              member.settlementDebt != null &&
              member.settlementNet != null && (
                <p className="mt-3 text-xs text-zinc-500">
                  اعداد ثبت‌شده تسویه: طلب {toMoney(member.settlementClaim)} ·
                  بدهی {toMoney(member.settlementDebt)} · مانده خالص{" "}
                  {toMoney(member.settlementNet)}
                </p>
              )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {member.settled ? (
                <>
                  <button
                    type="button"
                    onClick={() => openSettle(true)}
                    className={`${inputClass} bg-white dark:bg-zinc-950`}
                  >
                    ویرایش اعداد تسویه
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnsettleConfirm(true);
                      setSettleError("");
                    }}
                    className="rounded-xl border border-red-200 px-4 py-2 text-sm text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
                  >
                    لغو تسویه
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => openSettle(false)}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white"
                >
                  تسویه نهایی عضو
                </button>
              )}
            </div>

            {settleError && (
              <p className="mt-2 text-sm text-red-600 dark:text-red-400">
                {settleError}
              </p>
            )}

            {unsettleConfirm && (
              <div className="mt-3 rounded-2xl border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/40">
                <p>وضعیت تسویه این عضو لغو شود؟ اعداد تسویه پاک می‌شوند.</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={confirmUnsettle}
                    disabled={busy}
                    className="rounded-xl bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    بله، لغو تسویه
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnsettleConfirm(false)}
                    className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}

            {settleOpen && (
              <form
                onSubmit={submitSettle}
                className="mt-3 space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30"
              >
                <h4 className="text-xs font-medium">
                  {member.settled ? "ویرایش تسویه" : "ثبت تسویه نهایی"}
                  <span className="mr-2 font-normal text-zinc-500">
                    پیش‌فرض‌ها از محاسبات پرونده‌اند و قابل ویرایش دستی‌اند.
                  </span>
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="space-y-1 text-xs text-zinc-500">
                    طلب عضو (تومان) — مبنای محاسبه: اعتبار (جمع واریزی سهام)
                    <AmountInput
                      value={claim}
                      onChange={(next) => setClaim(next)}
                      inputClass={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                    />
                  </label>
                  <label className="space-y-1 text-xs text-zinc-500">
                    بدهی عضو (تومان) — مبنای محاسبه: مانده وام‌ها + مانده تعهد
                    <AmountInput
                      value={debt}
                      onChange={(next) => setDebt(next)}
                      inputClass={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                    />
                  </label>
                </div>
                <p className="text-sm">
                  مانده خالص زنده:{" "}
                  <span
                    className={
                      liveNet < 0
                        ? "font-semibold text-amber-700 dark:text-amber-400"
                        : "font-semibold text-emerald-700 dark:text-emerald-400"
                    }
                    dir="ltr"
                  >
                    {toMoney(liveNet)}
                  </span>
                </p>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    {member.settled ? "به‌روزرسانی تسویه" : "ثبت تسویه"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettleOpen(false)}
                    className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    انصراف
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* ۲ — وام‌های عضو با ویرایش/حذف (جلسه ۷۹) — جلسهٔ ۸۷: کارت مرتب + جمع مانده */}
          <section className="space-y-3 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-600 text-xs font-bold text-white">
                ۲
              </span>
              <div>
                <h3 className="text-sm font-bold">
                  وام‌های عضو ({faNum(detail.memberLoans.length)})
                </h3>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  مانده جمع وام‌ها: {toMoney(detail.loansRemaining)}
                  {detail.memberLoans.length > 0 &&
                    ` — پرداخت‌شده جمع: ${toMoney(
                      detail.memberLoans.reduce((s, l) => s + loanPaid(l), 0),
                    )}`}
                </p>
              </div>
            </div>
            {actionError && (
              <p className="text-sm text-red-600 dark:text-red-400">{actionError}</p>
            )}
            {detail.memberLoans.length === 0 ? (
              <p className="text-sm text-zinc-500">وامی برای این عضو ثبت نشده است.</p>
            ) : (
              <ul className="space-y-2">
                {detail.memberLoans.map((loan) => (
                  <li
                    key={loan.id}
                    className="rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        وام {toMoney(loan.principal)}
                        <span className="mr-2 rounded-lg border border-zinc-200 px-2 py-0.5 text-[11px] font-normal text-zinc-500 dark:border-zinc-800">
                          {LOAN_STATUS_LABELS[loan.status]}
                        </span>
                        <span className="mr-2 text-[11px] font-normal text-zinc-500">
                          {loan.interestMode === "beginning"
                            ? `سود کسر از ابتدا: ${toMoney(loan.interestAmount)}`
                            : `سود اضافه به انتها: ${toMoney(loan.interestAmount)}`}
                        </span>
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setLoanEdit({
                              id: loan.id,
                              status: loan.status,
                              note: loan.note,
                            })
                          }
                          className="rounded-xl border border-primary-200 px-3 py-1.5 text-xs text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                        >
                          ویرایش
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingLoan(loan)}
                          className="rounded-xl border border-red-200 px-3 py-1.5 text-xs text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
                        >
                          حذف وام
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-zinc-500">
                      کل بدهی {toMoney(loan.totalAmount)} · پرداخت‌شده{" "}
                      {toMoney(loanPaid(loan))} · مانده {toMoney(loanRemaining(loan))} ·{" "}
                      {faNum(loan.installmentCount)} قسط ·{" "}
                      {faDate(loan.createdAt)}
                      {loan.note ? ` · ${loan.note}` : ""}
                    </p>
                    {loanEdit?.id === loan.id && (
                      <form
                        onSubmit={submitLoanEdit}
                        className="mt-3 space-y-2 rounded-2xl border border-primary-200 bg-primary-50/50 p-3 dark:border-primary-900 dark:bg-primary-950/30"
                      >
                        <div className="grid gap-2 sm:grid-cols-2">
                          <label className="space-y-1 text-xs text-zinc-500">
                            وضعیت وام
                            <select
                              value={loanEdit.status}
                              onChange={(e) =>
                                setLoanEdit({
                                  ...loanEdit,
                                  status: e.target.value as BankLoan["status"],
                                })
                              }
                              className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                            >
                              <option value="active">جاری</option>
                              <option value="paid">تسویه‌شده</option>
                              <option value="cancelled">لغو‌شده</option>
                            </select>
                          </label>
                          <label className="space-y-1 text-xs text-zinc-500">
                            یادداشت وام
                            <input
                              value={loanEdit.note}
                              onChange={(e) =>
                                setLoanEdit({ ...loanEdit, note: e.target.value })
                              }
                              className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                            />
                          </label>
                        </div>
                        <p className="text-[11px] text-zinc-500">
                          مبلغ‌ها و جدول اقساط از بخش «وام‌ها» ویرایش می‌شوند تا مانده و
                          اقساط همیشه با هم سازگار بمانند.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={busy}
                            className="rounded-xl bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500"
                          >
                            ذخیره
                          </button>
                          <button
                            type="button"
                            onClick={() => setLoanEdit(null)}
                            className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                          >
                            انصراف
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {deletingLoan && (
              <div className="rounded-2xl border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/40">
                <p>
                  وام {toMoney(deletingLoan.principal)} با تمام پرداخت‌هایش حذف شود؟
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={confirmDeleteLoan}
                    disabled={busy}
                    className="rounded-xl bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    بله، حذف
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingLoan(null)}
                    className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ۳ — واریزی‌ها و تراکنش‌های عضو — جلسهٔ ۸۷: جدول مرتب با جمع‌ها */}
          <section className="space-y-4 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-600 text-xs font-bold text-white">
                ۳
              </span>
              <div>
                <h3 className="text-sm font-bold">واریزی‌ها و تراکنش‌های عضو</h3>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  واریزی‌های سهام دوره‌به‌دوره با جمع کل؛ سایر تراکنش‌ها و برداشت‌ها در جدول دوم
                </p>
              </div>
            </div>
            {actionError && (
              <p className="text-sm text-red-600 dark:text-red-400">{actionError}</p>
            )}

            {/* جدول واریزی‌های سهام — هر ردیف یک دوره با مبلغ و تاریخ */}
            <div>
              <h4 className="mb-2 text-xs font-bold text-zinc-600 dark:text-zinc-300">
                واریزی‌های سهام ({faNum(detail.shareDeposits.length)} ردیف)
              </h4>
              {detail.shareDeposits.length === 0 ? (
                <p className="rounded-2xl bg-zinc-50 px-4 py-3 text-xs leading-6 text-zinc-500 dark:bg-zinc-900/60">
                  هنوز واریزی سهامی برای این عضو ثبت نشده است.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full min-w-[560px] text-right text-sm">
                    <thead className="bg-zinc-100/80 text-xs text-zinc-500 dark:bg-zinc-900">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">دوره</th>
                        <th className="px-4 py-2.5 font-medium">عنوان</th>
                        <th className="px-4 py-2.5 font-medium">مبلغ (تومان)</th>
                        <th className="px-4 py-2.5 font-medium">تاریخ</th>
                        <th className="px-4 py-2.5 font-medium">عملیات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.shareDeposits.map((d) => (
                        <Fragment key={d.id}>
                          <tr className="border-t border-zinc-200 dark:border-zinc-800">
                            <td className="px-4 py-2.5 text-xs font-medium">
                              {d.periodKey ? d.periodKey : "—"}
                            </td>
                            <td className="px-4 py-2.5 text-xs">{d.title}</td>
                            <td className="px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              {toMoney(Number(d.amount))}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-zinc-500">
                              {faDate(d.createdAt)}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDepositEdit({
                                      id: d.id,
                                      title: d.title,
                                      amount: String(d.amount),
                                      type: d.type || "share",
                                      periodKey: d.periodKey,
                                    })
                                  }
                                  className="rounded-xl border border-primary-200 px-3 py-1.5 text-xs text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                                >
                                  ویرایش
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingDeposit(d)}
                                  className="rounded-xl border border-red-200 px-3 py-1.5 text-xs text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
                                >
                                  حذف
                                </button>
                              </div>
                            </td>
                          </tr>
                          {depositEdit?.id === d.id && (
                            <tr className="border-t border-zinc-200 dark:border-zinc-800">
                              <td colSpan={5} className="bg-primary-50/60 px-4 py-4 dark:bg-primary-950/30">
                                <form
                                  onSubmit={submitDepositEdit}
                                  className="space-y-2"
                                >
                                  <div className="grid gap-2 sm:grid-cols-2">
                                    <label className="space-y-1 text-xs text-zinc-500">
                                      عنوان
                                      <input
                                        value={depositEdit.title}
                                        onChange={(e) =>
                                          setDepositEdit({ ...depositEdit, title: e.target.value })
                                        }
                                        className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                      />
                                    </label>
                                    <label className="space-y-1 text-xs text-zinc-500">
                                      مبلغ (تومان)
                                      <AmountInput
                                        value={depositEdit.amount}
                                        onChange={(next) =>
                                          setDepositEdit({ ...depositEdit, amount: next })
                                        }
                                        inputClass={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                      />
                                    </label>
                                    <label className="space-y-1 text-xs text-zinc-500">
                                      نوع تراکنش
                                      <select
                                        value={depositEdit.type}
                                        onChange={(e) =>
                                          setDepositEdit({
                                            ...depositEdit,
                                            type: e.target.value as BankDeposit["type"],
                                          })
                                        }
                                        className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                      >
                                        {BANK_DEPOSIT_TYPES.map((t) => (
                                          <option key={t} value={t}>
                                            {TYPE_LABELS[t]}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    {depositEdit.type === "share" && (
                                      <label className="space-y-1 text-xs text-zinc-500">
                                        دوره سهام (مثل ۱۴۰۵-۰۹)
                                        <input
                                          value={depositEdit.periodKey}
                                          onChange={(e) =>
                                            setDepositEdit({
                                              ...depositEdit,
                                              periodKey: e.target.value,
                                            })
                                          }
                                          className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                        />
                                      </label>
                                    )}
                                  </div>
                                  <div className="flex gap-2">
                                    <button
                                      type="submit"
                                      disabled={busy}
                                      className="rounded-xl bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500"
                                    >
                                      ذخیره
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDepositEdit(null)}
                                      className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                                    >
                                      انصراف
                                    </button>
                                  </div>
                                </form>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-zinc-300 bg-zinc-50 text-xs font-bold dark:border-zinc-700 dark:bg-zinc-900">
                        <td colSpan={2}>جمع واریزی سهام</td>
                        <td>{toMoney(detail.shareSum)}</td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* جدول سایر تراکنش‌ها — واریزی‌های غیرسهام + برداشت‌ها با جمع جدا */}
            {(() => {
              const otherRows = detail.memberDeposits.filter(
                (d) => (d.type || "share") !== "share",
              );
              return (
                <div>
                  <h4 className="mb-2 text-xs font-bold text-zinc-600 dark:text-zinc-300">
                    سایر تراکنش‌ها ({faNum(otherRows.length)} ردیف)
                  </h4>
                  {otherRows.length === 0 ? (
                    <p className="rounded-2xl bg-zinc-50 px-4 py-3 text-xs leading-6 text-zinc-500 dark:bg-zinc-900/60">
                      واریزی یا برداشت دیگری (سود، قسط، متفرقه و…) ثبت نشده است.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-zinc-200 dark:border-zinc-800">
                      <table className="w-full min-w-[560px] text-right text-sm">
                        <thead className="bg-zinc-100/80 text-xs text-zinc-500 dark:bg-zinc-900">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">عنوان</th>
                            <th className="px-4 py-2.5 font-medium">نوع</th>
                            <th className="px-4 py-2.5 font-medium">مبلغ (تومان)</th>
                            <th className="px-4 py-2.5 font-medium">تاریخ</th>
                            <th className="px-4 py-2.5 font-medium">عملیات</th>
                          </tr>
                        </thead>
                        <tbody>
                          {otherRows.map((d) => {
                            const out = (d.type || "").startsWith("withdraw");
                            return (
                              <Fragment key={d.id}>
                                <tr className="border-t border-zinc-200 dark:border-zinc-800">
                                  <td className="px-4 py-2.5 text-xs">{d.title}</td>
                                  <td className="px-4 py-2.5">
                                    <span className="rounded-lg border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-500 dark:border-zinc-800">
                                      {TYPE_LABELS[d.type || "share"]}
                                    </span>
                                  </td>
                                  <td
                                    className={`px-4 py-2.5 text-xs font-semibold ${
                                      out
                                        ? "text-red-600 dark:text-red-400"
                                        : "text-emerald-700 dark:text-emerald-400"
                                    }`}
                                  >
                                    {out ? "−" : ""}
                                    {toMoney(Number(d.amount))}
                                  </td>
                                  <td className="px-4 py-2.5 text-xs text-zinc-500">
                                    {faDate(d.createdAt)}
                                  </td>
                                  <td className="px-4 py-2.5">
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDepositEdit({
                                            id: d.id,
                                            title: d.title,
                                            amount: String(d.amount),
                                            type: d.type || "share",
                                            periodKey: d.periodKey,
                                          })
                                        }
                                        className="rounded-xl border border-primary-200 px-3 py-1.5 text-xs text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                                      >
                                        ویرایش
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeletingDeposit(d)}
                                        className="rounded-xl border border-red-200 px-3 py-1.5 text-xs text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
                                      >
                                        حذف
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                                {depositEdit?.id === d.id && (
                                  <tr className="border-t border-zinc-200 dark:border-zinc-800">
                                    <td colSpan={5} className="bg-primary-50/60 px-4 py-4 dark:bg-primary-950/30">
                                      <form
                                        onSubmit={submitDepositEdit}
                                        className="space-y-2"
                                      >
                                        <div className="grid gap-2 sm:grid-cols-2">
                                          <label className="space-y-1 text-xs text-zinc-500">
                                            عنوان
                                            <input
                                              value={depositEdit.title}
                                              onChange={(e) =>
                                                setDepositEdit({ ...depositEdit, title: e.target.value })
                                              }
                                              className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                            />
                                          </label>
                                          <label className="space-y-1 text-xs text-zinc-500">
                                            مبلغ (تومان)
                                            <AmountInput
                                              value={depositEdit.amount}
                                              onChange={(next) =>
                                                setDepositEdit({ ...depositEdit, amount: next })
                                              }
                                              inputClass={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                            />
                                          </label>
                                          <label className="space-y-1 text-xs text-zinc-500">
                                            نوع تراکنش
                                            <select
                                              value={depositEdit.type}
                                              onChange={(e) =>
                                                setDepositEdit({
                                                  ...depositEdit,
                                                  type: e.target.value as BankDeposit["type"],
                                                })
                                              }
                                              className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                            >
                                              {BANK_DEPOSIT_TYPES.map((t) => (
                                                <option key={t} value={t}>
                                                  {TYPE_LABELS[t]}
                                                </option>
                                              ))}
                                            </select>
                                          </label>
                                          {depositEdit.type === "share" && (
                                            <label className="space-y-1 text-xs text-zinc-500">
                                              دوره سهام (مثل ۱۴۰۵-۰۹)
                                              <input
                                                value={depositEdit.periodKey}
                                                onChange={(e) =>
                                                  setDepositEdit({
                                                    ...depositEdit,
                                                    periodKey: e.target.value,
                                                  })
                                                }
                                                className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                                              />
                                            </label>
                                          )}
                                        </div>
                                        <div className="flex gap-2">
                                          <button
                                            type="submit"
                                            disabled={busy}
                                            className="rounded-xl bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500"
                                          >
                                            ذخیره
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setDepositEdit(null)}
                                            className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                                          >
                                            انصراف
                                          </button>
                                        </div>
                                      </form>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                        </tbody>
                        <tfoot className="text-xs font-bold">
                          <tr className="border-t-2 border-zinc-300 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900">
                            <td colSpan={2}>جمع سایر واریزی‌ها</td>
                            <td className="text-emerald-700 dark:text-emerald-400">
                              {toMoney(detail.otherInSum)}
                            </td>
                            <td colSpan={2} />
                          </tr>
                          <tr className="border-t border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                            <td colSpan={2}>جمع برداشت‌ها</td>
                            <td className="text-red-600 dark:text-red-400">
                              −{toMoney(detail.otherOutSum)}
                            </td>
                            <td colSpan={2} />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}

            {deletingDeposit && (
              <div className="rounded-2xl border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/40">
                <p>
                  تراکنش «{deletingDeposit.title}» به مبلغ{" "}
                  {toMoney(Number(deletingDeposit.amount))} حذف شود؟
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={confirmDeleteDeposit}
                    disabled={busy}
                    className="rounded-xl bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    بله، حذف
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingDeposit(null)}
                    className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ۴ — سوابق ثبت‌شدهٔ عضو (جلسه ۷۹) — جلسهٔ ۸۷: کارت مرتب با عنوان واضح */}
          <section className="space-y-3 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-600 text-xs font-bold text-white">
                ۴
              </span>
              <div>
                <h3 className="text-sm font-bold">
                  سوابق ثبت‌شده ({faNum(history.length)})
                </h3>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  رکوردهای دستی مدیر — رویدادهای سهام، وام، تسویه و سایر؛
                  تراکنش‌های سیستمی در بخش‌های بالا دیده می‌شوند
                </p>
              </div>
            </div>
            {historyError && (
              <p className="text-sm text-red-600 dark:text-red-400">{historyError}</p>
            )}
            <form
              onSubmit={submitHistory}
              className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
            >
              <h4 className="text-xs font-medium">ثبت رکورد جدید</h4>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-zinc-500">
                  تاریخ رخداد شمسی *
                  <input
                    value={historyForm.at}
                    onChange={(e) =>
                      setHistoryForm({ ...historyForm, at: e.target.value })
                    }
                    placeholder="۱۴۰۵/۰۹/۰۵ (خالی = امروز)"
                    dir="ltr"
                    className={`${inputClass} w-full text-left`}
                  />
                </label>
                <label className="space-y-1 text-xs text-zinc-500">
                  زمینه *
                  <select
                    value={historyForm.category}
                    onChange={(e) =>
                      setHistoryForm({
                        ...historyForm,
                        category: e.target.value as BankMemberHistoryEntry["category"],
                      })
                    }
                    className={`${inputClass} w-full`}
                  >
                    <option value="share">سهام</option>
                    <option value="loan">وام</option>
                    <option value="settlement">تسویه</option>
                    <option value="other">سایر</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs text-zinc-500">
                  عنوان رکورد *
                  <input
                    value={historyForm.title}
                    onChange={(e) =>
                      setHistoryForm({ ...historyForm, title: e.target.value })
                    }
                    placeholder="مثلاً: توافق پرداخت قسط نقدی"
                    className={`${inputClass} w-full`}
                  />
                </label>
                <label className="space-y-1 text-xs text-zinc-500">
                  مبلغ (تومان) — اختیاری
                  <AmountInput
                    value={historyForm.amount}
                    onChange={(next) => setHistoryForm({ ...historyForm, amount: next })}
                    inputClass={`${inputClass} w-full`}
                    placeholder="خالی = بدون مبلغ"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs text-zinc-500">
                توضیح
                <textarea
                  rows={2}
                  value={historyForm.note}
                  onChange={(e) =>
                    setHistoryForm({ ...historyForm, note: e.target.value })
                  }
                  className={`${inputClass} w-full`}
                />
              </label>
              <div className="space-y-1 text-xs text-zinc-500">
                تقویم شمسی — انتخاب تاریخ رخداد
                <JalaliCalendar
                  value={historyForm.at ? String(historyForm.at) : ""}
                  onChange={(iso) =>
                    setHistoryForm((prev) => ({ ...prev, at: isoToJalaliText(iso) }))
                  }
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500"
              >
                ثبت رکورد سوابق
              </button>
            </form>
            {deletingHistory && (
              <div className="rounded-2xl border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/40">
                <p>رکورد سوابق «{deletingHistory.title}» حذف شود؟</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={confirmDeleteHistory}
                    disabled={busy}
                    className="rounded-xl bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    بله، حذف
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingHistory(null)}
                    className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}
            {history.length === 0 ? (
              <p className="text-sm text-zinc-500">
                هنوز رکورد سوابق دستی برای این عضو ثبت نشده است.
              </p>
            ) : (
              <ul className="space-y-2">
                {history.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-medium">
                        {entry.title}
                        <span className="mr-2 rounded-lg border border-zinc-200 px-2 py-0.5 text-[11px] font-normal text-zinc-500 dark:border-zinc-800">
                          {HISTORY_CATEGORY_LABELS[entry.category]}
                        </span>
                      </p>
                      <p className="text-xs text-zinc-500">
                        {faDate(entry.at)}
                        {entry.amount != null
                          ? ` · ${toMoney(entry.amount)}`
                          : ""}
                      </p>
                      {entry.note && (
                        <p className="text-xs text-zinc-500">{entry.note}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeletingHistory(entry)}
                      className="rounded-xl border border-red-200 px-3 py-1.5 text-xs text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
                    >
                      حذف
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
