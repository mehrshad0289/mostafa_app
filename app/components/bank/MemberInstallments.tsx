"use client";

/**
 * جلسهٔ ۱۱۴ — بخش «اقساط و سررسیدهای وام» داخل پروندهٔ مالی هر عضو (پنل ادمین
 * ← اعضا ← پرونده) به درخواست کاربر: «در پنل ادمین در پنل اعضا امکان انجام هر
 * کاری در مورد اعضا باشد / در بخش پرداخت وام اعضا بشه سررسید دید و پرداخت کرد
 * در واقع یک پرونده مالی کامل باشه».
 *
 * همان سه مسیر پرداخت «وام‌ها و اقساط» (جلسهٔ ۱۰۳) عیناً اینجا هم هست:
 *  ۱) پرداخت فوری یک قسط با یک کلیک (دکمهٔ «پرداخت قسط» یا لمس خود سررسید)
 *  ۲) پرداخت گروهی قسط‌های تیک‌خورده در یک POST واحد با یادداشت خودکار
 *  ۳) «پرداخت با جزئیات»: تعداد قسط/مبلغ دلخواه/تاریخ شمسی/یادداشت/رسید عکس یا متن
 * API همان POST /api/bank/loans/:id/payments است — پرداخت بر مبلغ است و
 * تخصیص به اقساط در installmentStatuses نمایشی/FIFO انجام می‌شود.
 */
import { useMemo, useState } from "react";
import {
  installmentStatuses,
  interpretStoredDate,
  jalaliParts,
  loanRemaining,
  parseAmount,
} from "@/lib/bank";
import type { BankLoan } from "@/lib/db";
import AmountInput from "./AmountInput";
import JalaliCalendar from "./JalaliCalendar";
import { useHydrated } from "./useHydrated";
import { pickReceipt } from "./receiptClient";

type MemberInstallmentsProps = {
  /** همهٔ وام‌های همین عضو (هر وضعیتی) */
  loans: BankLoan[];
  onRefresh: () => void;
};

const STATUS_CHIP: Record<BankLoan["status"], string> = {
  active: "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300",
  paid: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
  cancelled: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
};

const STATUS_LABEL: Record<BankLoan["status"], string> = {
  active: "جاری",
  paid: "تسویه‌شده",
  cancelled: "لغو‌شده",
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

type PaymentFormState = {
  loanId: string;
  count: string;
  amount: string;
  paidAt: string;
  note: string;
  receipt: string;
  receiptKind: "none" | "image" | "text";
  receiptText: string;
  start: number;
  custom: boolean;
};

const RECEIPT_KIND_OPTIONS: { value: PaymentFormState["receiptKind"]; label: string }[] = [
  { value: "none", label: "بدون پیوست" },
  { value: "image", label: "عکس رسید (هر فرمت)" },
  { value: "text", label: "متن رسید" },
];

/** بازهٔ قسط‌های پوشش داده‌شده بر اساس شروع و تعداد (همان الگوی LoansTab) */
function coveredRange(
  unpaid: { number: number; amount: number }[],
  start: number,
  count: number,
) {
  const startIdx =
    start > 0
      ? Math.max(0, unpaid.findIndex((inst) => inst.number >= start))
      : 0;
  return unpaid.slice(startIdx, startIdx + Math.max(1, count));
}

export default function MemberInstallments({ loans, onRefresh }: MemberInstallmentsProps) {
  const hydrated = useHydrated();
  const inputClass =
    "rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm dark:border-zinc-800";
  /** تیک قسط‌ها برای پرداخت گروهی — کلید هر وام جدا نگه داشته می‌شود */
  const [selectedByLoan, setSelectedByLoan] = useState<Record<string, number[]>>({});
  const [paymentForm, setPaymentForm] = useState<PaymentFormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  /** ترتیب: جاری اول، بعد تسویه‌شده، آخر لغوشده؛ داخل گروه جدیدترین اول */
  const ordered = useMemo(() => {
    const rank = (l: BankLoan) => (l.status === "active" ? 0 : l.status === "paid" ? 1 : 2);
    return [...loans].sort(
      (a, b) =>
        rank(a) - rank(b) || (a.createdAt < b.createdAt ? 1 : -1),
    );
  }, [loans]);

  /** وضعیت تک‌تک اقساط هر وام یک‌بار برای کل رندر */
  const statusesByLoan = useMemo(() => {
    const map = new Map<string, ReturnType<typeof installmentStatuses>>();
    for (const loan of loans) map.set(loan.id, installmentStatuses(loan));
    return map;
  }, [loans]);

  function toggleSelected(loanId: string, number: number) {
    setSelectedByLoan((prev) => {
      const cur = prev[loanId] ?? [];
      return {
        ...prev,
        [loanId]: cur.includes(number)
          ? cur.filter((n) => n !== number)
          : [...cur, number],
      };
    });
  }

  /** ۱) پرداخت فوری یک قسط — مبلغ خود قسط یا باقی‌مانده‌اش، تاریخ امروز، یادداشت خودکار */
  async function quickPay(
    loan: BankLoan,
    inst: { number: number; amount: number; remaining: number },
  ) {
    if (!(inst.remaining > 0)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/bank/loans/${loan.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: inst.remaining,
          note: `پرداخت قسط ${faNum(inst.number)}`,
        }),
      });
      const data = (await response.json()) as { error?: string; status?: string };
      if (!response.ok) {
        setError(data.error || "ثبت پرداخت ناموفق بود.");
        return;
      }
      setSelectedByLoan((prev) => ({
        ...prev,
        [loan.id]: (prev[loan.id] ?? []).filter((n) => n !== inst.number),
      }));
      if (data.status === "paid") {
        setNotice(
          `قسط ${faNum(inst.number)} پرداخت شد؛ وام تسویه شد و وضعیتش «تسویه‌شده» شد.`,
        );
      } else {
        setNotice(`قسط ${faNum(inst.number)} پرداخت شد.`);
      }
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** ۲) پرداخت گروهی قسط‌های تیک‌خورده در یک پرداخت — جمع مبالغ + یادداشت خودکار */
  async function quickPaySelected(loan: BankLoan) {
    const selected = selectedByLoan[loan.id] ?? [];
    const chosen = (statusesByLoan.get(loan.id) ?? []).filter(
      (inst) => !inst.paid && selected.includes(inst.number),
    );
    if (!chosen.length) {
      setSelectedByLoan((prev) => ({ ...prev, [loan.id]: [] }));
      return;
    }
    const sum = chosen.reduce((acc, inst) => acc + inst.remaining, 0);
    const nums = chosen.map((inst) => inst.number).sort((a, b) => a - b);
    const consecutive = nums[nums.length - 1] - nums[0] + 1 === nums.length;
    const note =
      nums.length === 1
        ? `پرداخت قسط ${faNum(nums[0])}`
        : consecutive
          ? `پرداخت قسط ${faNum(nums[0])} تا ${faNum(nums[nums.length - 1])}`
          : `پرداخت قسط ${nums.map(faNum).join(" و ")}`;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/bank/loans/${loan.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: sum, note }),
      });
      const data = (await response.json()) as { error?: string; status?: string };
      if (!response.ok) {
        setError(data.error || "ثبت پرداخت ناموفق بود.");
        return;
      }
      setSelectedByLoan((prev) => ({ ...prev, [loan.id]: [] }));
      if (data.status === "paid") {
        setNotice(`${note} ثبت شد؛ وام تسویه شد و وضعیتش «تسویه‌شده» شد.`);
      } else {
        setNotice(`${note} ثبت شد (جمع ${toMoney(sum)}).`);
      }
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** ۳) باز کردن فرم پرداخت با جزئیات — پیش‌فرض یک قسط، مبلغ جمع قسط انتخابی */
  function openPayment(loan: BankLoan, startNumber = 0) {
    const unpaid = (statusesByLoan.get(loan.id) ?? []).filter((inst) => !inst.paid);
    const startIdx =
      startNumber > 0
        ? Math.max(0, unpaid.findIndex((inst) => inst.number >= startNumber))
        : 0;
    const covered = unpaid.slice(startIdx, startIdx + 1);
    const sum = covered.reduce((acc, inst) => acc + inst.amount, 0);
    setPaymentForm({
      loanId: loan.id,
      count: "1",
      amount: sum > 0 ? String(sum) : "",
      paidAt: "",
      note: covered.length === 1 ? `پرداخت قسط ${faNum(covered[0].number)}` : "",
      receipt: "",
      receiptKind: "none",
      receiptText: "",
      start: startNumber,
      custom: false,
    });
  }

  async function submitPayment(loan: BankLoan) {
    if (!paymentForm) return;
    setBusy(true);
    setError("");
    try {
      const count = Math.max(1, Math.floor(parseAmount(paymentForm.count || "1")));
      const covered = coveredRange(
        (statusesByLoan.get(loan.id) ?? []).filter((inst) => !inst.paid),
        paymentForm.start,
        count,
      );
      const note = paymentForm.note.trim()
        ? paymentForm.note.trim()
        : covered.length > 1
          ? `پرداخت قسط ${faNum(covered[0].number)} تا ${faNum(covered[covered.length - 1].number)}`
          : "";
      const response = await fetch(`/api/bank/loans/${loan.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parseAmount(paymentForm.amount),
          paidAt: paymentForm.paidAt.trim(),
          note,
          receipt: paymentForm.receiptKind === "image" ? paymentForm.receipt : "",
          receiptText: paymentForm.receiptKind === "text" ? paymentForm.receiptText : "",
        }),
      });
      const data = (await response.json()) as { error?: string; status?: string };
      if (!response.ok) {
        setError(data.error || "ثبت پرداخت ناموفق بود.");
        return;
      }
      setPaymentForm(null);
      if (data.status === "paid") {
        setNotice("پرداخت ثبت شد؛ وام تسویه شد و وضعیتش «تسویه‌شده» شد.");
      } else {
        setNotice("پرداخت با جزئیات ثبت شد.");
      }
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  if (loans.length === 0) {
    return (
      <p className="rounded-2xl bg-zinc-50 px-4 py-3 text-xs leading-6 text-zinc-500 dark:bg-zinc-900/60">
        این عضو وامی ندارد؛ برای ثبت وام از دکمهٔ «ثبت وام» بالای پرونده استفاده کنید.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {notice && !error && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </p>
      )}

      {ordered.map((loan) => {
        const statuses = statusesByLoan.get(loan.id) ?? [];
        const unpaid = statuses.filter((inst) => !inst.paid);
        const selected = selectedByLoan[loan.id] ?? [];
        const bulkChosen = unpaid.filter((inst) => selected.includes(inst.number));
        const bulkSum = bulkChosen.reduce((sum, inst) => sum + inst.remaining, 0);
        const active = loan.status === "active";
        const remaining = loanRemaining(loan);
        const selectedCount =
          paymentForm?.loanId === loan.id
            ? Math.max(1, Math.floor(parseAmount(paymentForm.count || "1")))
            : 1;
        const coveredInstallments =
          paymentForm?.loanId === loan.id
            ? coveredRange(unpaid, paymentForm.start, selectedCount)
            : [];
        const coveredSum = coveredInstallments.reduce((sum, inst) => sum + inst.amount, 0);
        const coveredLabel = coveredInstallments.length
          ? coveredInstallments.length === 1
            ? `قسط ${faNum(coveredInstallments[0].number)}`
            : `قسط ${faNum(coveredInstallments[0].number)} تا ${faNum(
                coveredInstallments[coveredInstallments.length - 1].number,
              )}`
          : "";
        return (
          <div
            key={loan.id}
            className="space-y-2 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800"
          >
            {/* سرصفحهٔ وام: وضعیت + اصل + مانده + دکمهٔ پرداخت با جزئیات */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-medium ${STATUS_CHIP[loan.status]}`}
                >
                  {STATUS_LABEL[loan.status]}
                </span>
                <span className="font-bold">
                  اصل {toMoney(Number(loan.principal || 0))}
                </span>
                <span className="text-zinc-500">
                  مانده {toMoney(remaining)}
                </span>
                <span className="text-zinc-400">
                  {faNum(loan.installmentCount || loan.schedule?.length || 0)} قسط
                </span>
              </div>
              {active && unpaid.length > 0 && (
                <button
                  type="button"
                  onClick={() => openPayment(loan)}
                  className="rounded-xl border border-emerald-300 px-3 py-1.5 text-[11px] text-emerald-700 transition-colors hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                >
                  پرداخت با جزئیات
                </button>
              )}
            </div>

            {loan.status === "cancelled" ? (
              <p className="text-[11px] leading-6 text-zinc-500 dark:text-zinc-400">
                این وام لغو شده است؛ جدول اقساط فقط برای پیشینه نمایش داده می‌شود.
              </p>
            ) : statuses.length === 0 ? (
              <p className="text-[11px] leading-6 text-zinc-500 dark:text-zinc-400">
                برای این وام جدول اقساطی ثبت نشده است.
              </p>
            ) : (
              <>
                {/* نوار پرداخت گروهی */}
                {bulkChosen.length > 0 && active && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-800 dark:bg-emerald-950/40">
                    <span className="font-medium text-emerald-800 dark:text-emerald-300">
                      {faNum(bulkChosen.length)} قسط انتخاب شده — جمع: {toMoney(bulkSum)}
                    </span>
                    <span className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void quickPaySelected(loan)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                      >
                        پرداخت قسط‌های انتخاب‌شده
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedByLoan((prev) => ({ ...prev, [loan.id]: [] }))
                        }
                        className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[11px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"
                      >
                        لغو انتخاب
                      </button>
                    </span>
                  </div>
                )}

                {/* جدول اقساط — همان ستون‌ها و رفتار «وام‌ها و اقساط» */}
                <div className="max-h-72 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-right text-xs">
                    <thead className="sticky top-0 bg-zinc-100 text-zinc-500 dark:bg-zinc-800">
                      <tr>
                        <th className="w-8 px-2 py-1.5 font-medium">انتخاب</th>
                        <th className="px-2 py-1.5 font-medium">قسط</th>
                        <th className="px-2 py-1.5 font-medium">مبلغ</th>
                        <th className="px-2 py-1.5 font-medium">سررسید</th>
                        <th className="px-2 py-1.5 font-medium">وضعیت</th>
                        <th className="px-2 py-1.5 font-medium">عملیات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statuses.map((inst) => {
                        const due = interpretStoredDate(inst.dueAt);
                        const overdue =
                          hydrated &&
                          !inst.paid &&
                          due !== null &&
                          due.getTime() < Date.now();
                        const clickable = !inst.paid && active;
                        const isSelected = selected.includes(inst.number);
                        return (
                          <tr
                            key={inst.number}
                            className="border-t border-zinc-200 dark:border-zinc-800"
                          >
                            <td className="px-2 py-1.5">
                              {clickable ? (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSelected(loan.id, inst.number)}
                                  aria-label={`انتخاب قسط ${faNum(inst.number)} برای پرداخت گروهی`}
                                  className="size-4 accent-emerald-600"
                                />
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="px-2 py-1.5">{faNum(inst.number)}</td>
                            <td className="px-2 py-1.5">
                              {toMoney(inst.amount)}
                              {inst.partial && (
                                <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                  پرداخت‌شده: {toMoney(inst.paidAmount)}
                                </p>
                              )}
                            </td>
                            <td className="px-2 py-1.5">
                              {clickable ? (
                                <button
                                  type="button"
                                  onClick={() => void quickPay(loan, inst)}
                                  title="پرداخت فوری این قسط با یک کلیک (بدون فرم)"
                                  className="underline decoration-dotted underline-offset-4 transition-colors hover:text-emerald-700 dark:hover:text-emerald-400"
                                >
                                  {faDate(inst.dueAt)}
                                </button>
                              ) : (
                                faDate(inst.dueAt)
                              )}
                            </td>
                            <td className="px-2 py-1.5">
                              {inst.paid ? (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  پرداخت‌شده ✓
                                </span>
                              ) : inst.partial ? (
                                <span className="flex flex-col">
                                  <span className="font-medium text-amber-700 dark:text-amber-400">
                                    ناقص
                                  </span>
                                  <span className="text-[10px] text-amber-600 dark:text-amber-400/80">
                                    باقی‌مانده: {toMoney(inst.remaining)}
                                  </span>
                                </span>
                              ) : overdue ? (
                                <span className="text-red-600 dark:text-red-400">
                                  سررسید گذشته
                                </span>
                              ) : (
                                <span className="text-zinc-500">در انتظار پرداخت</span>
                              )}
                            </td>
                            <td className="px-2 py-1.5">
                              {clickable ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void quickPay(loan, inst)}
                                  title="پرداخت فوری بدون فرم؛ برای مبلغ/تاریخ دلخواه «پرداخت با جزئیات»"
                                  className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                                >
                                  پرداخت قسط
                                </button>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {/* فرم پرداخت با جزئیات — تعداد قسط / مبلغ دلخواه / تاریخ شمسی / یادداشت / رسید */}
            {paymentForm?.loanId === loan.id && (
              <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-medium">ثبت پرداخت قسط</h4>
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentForm((prev) => {
                        if (!prev) return prev;
                        if (!prev.custom) return { ...prev, custom: true };
                        const covered = coveredRange(
                          unpaid,
                          prev.start,
                          Math.max(1, Math.floor(parseAmount(prev.count || "1"))),
                        );
                        const sum = covered.reduce((acc, inst) => acc + inst.amount, 0);
                        return {
                          ...prev,
                          custom: false,
                          amount: sum > 0 ? String(sum) : prev.amount,
                        };
                      })
                    }
                    aria-expanded={paymentForm.custom}
                    className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] transition-colors ${
                      paymentForm.custom
                        ? "border-emerald-400 bg-emerald-50 font-medium text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                        : "border-zinc-200 text-zinc-500 hover:border-emerald-300 hover:text-emerald-700 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-emerald-800 dark:hover:text-emerald-400"
                    }`}
                  >
                    {paymentForm.custom ? "بستن مبلغ دلخواه" : "مبلغ دلخواه"}
                  </button>
                </div>
                <div className={`grid gap-2 ${paymentForm.custom ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                  <label className="space-y-1 text-xs text-zinc-500">
                    تعداد قسط
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={paymentForm.count}
                      onChange={(e) => {
                        const nextCount = Math.max(
                          1,
                          Math.floor(parseAmount(e.target.value) || 1),
                        );
                        setPaymentForm((prev) => {
                          if (!prev) return prev;
                          const covered = coveredRange(unpaid, prev.start, nextCount);
                          const sum = covered.reduce((acc, inst) => acc + inst.amount, 0);
                          return {
                            ...prev,
                            count: String(nextCount),
                            amount: sum > 0 ? String(sum) : prev.amount,
                          };
                        });
                      }}
                      className={`${inputClass} w-full`}
                    />
                  </label>
                  {paymentForm.custom && (
                    <label className="space-y-1 text-xs text-zinc-500">
                      مبلغ دلخواه (تومان)
                      <AmountInput
                        value={paymentForm.amount}
                        onChange={(next) => setPaymentForm({ ...paymentForm, amount: next })}
                        inputClass={`${inputClass} w-full`}
                        placeholder="جمع قسط‌های انتخابی؛ قابل ویرایش"
                      />
                    </label>
                  )}
                  <label className="space-y-1 text-xs text-zinc-500">
                    تاریخ پرداخت شمسی
                    <input
                      value={paymentForm.paidAt}
                      onChange={(e) =>
                        setPaymentForm({ ...paymentForm, paidAt: e.target.value })
                      }
                      placeholder="۱۴۰۵/۰۹/۰۵ (خالی = امروز)"
                      dir="ltr"
                      className={`${inputClass} w-full text-left`}
                    />
                  </label>
                </div>
                {unpaid.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    همهٔ اقساط این وام پرداخت شده است؛ مبلغ را دستی وارد کنید.
                  </p>
                ) : (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {coveredLabel} از {faNum(loan.schedule?.length || 0)} قسط — جمع:{" "}
                    {toMoney(coveredSum)}
                    {selectedCount > coveredInstallments.length
                      ? ` (فقط ${faNum(coveredInstallments.length)} قسط پرداخت‌نشده مانده)`
                      : " — مبلغ با تغییر تعداد قسط خودکار پر می‌شود و قابل ویرایش است"}
                  </p>
                )}
                {!paymentForm.custom && unpaid.length > 0 && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    بدون مبلغ دلخواه، «ثبت پرداخت» همان جمع اقساط انتخابی را طبق سررسید
                    ثبت می‌کند؛ برای مبلغ متفاوت «مبلغ دلخواه» را باز کنید.
                  </p>
                )}
                <JalaliCalendar
                  value={paymentForm.paidAt}
                  onChange={(iso) =>
                    setPaymentForm({
                      ...paymentForm,
                      paidAt: isoToJalaliText(iso),
                    })
                  }
                />
                <label className="block space-y-1 text-xs text-zinc-500">
                  یادداشت پرداخت
                  <input
                    value={paymentForm.note}
                    onChange={(e) => setPaymentForm({ ...paymentForm, note: e.target.value })}
                    placeholder="خالی بماند برای چند قسط خودکار می‌شود «پرداخت قسط ۳ تا ۵»"
                    className={`${inputClass} w-full`}
                  />
                </label>
                <div className="space-y-1 text-xs text-zinc-500">
                  پیوست رسید
                  <div className="flex gap-2">
                    {RECEIPT_KIND_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setPaymentForm({ ...paymentForm, receiptKind: opt.value })
                        }
                        className={`rounded-xl border px-3 py-1.5 text-[11px] transition-colors ${
                          paymentForm.receiptKind === opt.value
                            ? "border-emerald-400 bg-emerald-50 font-medium text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                            : "border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {paymentForm.receiptKind === "image" && (
                    <div className="space-y-2 pt-1">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) =>
                          void pickReceipt(
                            e.target.files?.[0],
                            (v) =>
                              setPaymentForm((prev) =>
                                prev ? { ...prev, receipt: v } : prev,
                              ),
                            setError,
                          )
                        }
                        className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
                      />
                      {paymentForm.receipt && (
                        <div className="space-y-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={paymentForm.receipt}
                            alt="پیش‌نمایش رسید"
                            className="max-h-40 rounded-xl border border-zinc-200 dark:border-zinc-800"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setPaymentForm((prev) =>
                                prev ? { ...prev, receipt: "" } : prev,
                              )
                            }
                            className="rounded-lg border border-red-200 px-2 py-1 text-[11px] text-red-600 dark:border-red-900 dark:text-red-400"
                          >
                            حذف عکس رسید
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {paymentForm.receiptKind === "text" && (
                    <textarea
                      rows={3}
                      value={paymentForm.receiptText}
                      onChange={(e) =>
                        setPaymentForm({
                          ...paymentForm,
                          receiptText: e.target.value,
                        })
                      }
                      placeholder="متن رسید — شماره پیگیری، شرح پرداخت و…"
                      className={`${inputClass} w-full`}
                    />
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void submitPayment(loan)}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    ثبت پرداخت
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentForm(null)}
                    className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}

            {/* فهرست پرداخت‌های انجام‌شدهٔ این وام (فقط نمایش؛ حذف در تب وام‌ها) */}
            {(loan.payments?.length ?? 0) > 0 && (
              <div className="space-y-1">
                <h4 className="text-xs font-medium text-zinc-500">
                  پرداخت‌ها ({faNum(loan.payments.length)})
                </h4>
                <ul className="space-y-1">
                  {[...loan.payments]
                    .sort((a, b) => (a.paidAt < b.paidAt ? 1 : -1))
                    .slice(0, 8)
                    .map((p) => (
                      <li
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs dark:border-zinc-800"
                      >
                        <span className="font-medium">{toMoney(Number(p.amount || 0))}</span>
                        <span className="text-zinc-500">{faDate(p.paidAt)}</span>
                        <span className="text-zinc-500">{p.note || "—"}</span>
                      </li>
                    ))}
                </ul>
                {loan.payments.length > 8 && (
                  <p className="text-[10px] text-zinc-400">
                    ۸ پرداخت آخر؛ فهرست کامل و حذف پرداخت در تب «وام‌ها و اقساط» است.
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
