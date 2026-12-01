"use client";

import { Fragment, useMemo, useState } from "react";
import {
  installmentStatuses,
  interpretStoredDate,
  jalaliParts,
  loanPaid,
  loanRemaining,
  normalizeSearchText,
  parseAmount,
} from "@/lib/bank";
import type { BankLoan, BankLoanDeposit, BankMember } from "@/lib/db";
import ClayIcon from "@/app/components/mobile/ClayIcon";
import AmountInput from "./AmountInput";
import JalaliCalendar from "./JalaliCalendar";
import { useHydrated } from "./useHydrated";
import { pickReceipt } from "./receiptClient";
import { downloadCsv } from "./csv";
import LoanWizard, {
  DepositFields,
  EMPTY_DEPOSIT,
  type DepositState,
} from "./LoanWizard";

type LoansTabProps = {
  members: BankMember[];
  loans: BankLoan[];
  /** رکورد واریز هر وام از تنظیمات بانک (جلسه ۸۲) */
  loanDeposits: Record<string, BankLoanDeposit>;
  onRefresh: () => void;
};

const LOAN_STATUS_LABELS: Record<BankLoan["status"], string> = {
  active: "جاری",
  paid: "تسویه‌شده",
  cancelled: "لغو‌شده",
};

const LOAN_STATUS_TONE: Record<BankLoan["status"], string> = {
  active: "border-zinc-200 text-zinc-500 dark:border-zinc-800",
  paid: "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  cancelled: "border-amber-200 text-amber-700 dark:border-amber-900 dark:text-amber-400",
};

/** جلسه ۹۱ — نام گروه‌های وام برای متن راهنما و کارت‌ها */
const GROUP_LABELS: Record<"active" | "settled" | "cancelled", string> = {
  active: "در جریان",
  settled: "تسویه‌شده",
  cancelled: "لغوشده",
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
  // جلسه ۷۸ — paidAtهای قدیمیِ خراب (میلادیِ سال ~۱۴۰۵) پیش از نمایش بازتفسیر شمسی می‌شوند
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
  /** تعداد قسطی که با هم ثبت می‌شود (جلسه ۷۸ — یک قسط، دو قسط یا هر چند قسط) */
  count: string;
  /** مبلغ دلخواه پرداخت — پیش‌فرض جمع قسط‌های انتخابی، قابل ویرایش */
  amount: string;
  paidAt: string;
  note: string;
  /** جلسه ۷۹ — عکس رسید اختیاری (data URL) */
  receipt: string;
  /** جلسه ۸۲ — نوع پیوست رسید: عکس یا متن */
  receiptKind: "none" | "image" | "text";
  /** جلسه ۸۲ — متن رسید وقتی نوع پیوست «متن» است */
  receiptText: string;
  /** جلسه ۷۹ — شمارهٔ قسط شروع (پرداخت از یک قسط مشخص؛ ۰ = از اولین قسط پرداخت‌نشده) */
  start: number;
  /** جلسهٔ ۹۳ — حالت «مبلغ دلخواه»: پیش‌فرض خاموش است (ثبت طبق سررسید با جمع اقساط
   *  انتخابی) و فقط با لمس آیکون «مبلغ دلخواه» ورودی مبلغ باز می‌شود */
  custom: boolean;
};

const RECEIPT_KIND_OPTIONS: { value: PaymentFormState["receiptKind"]; label: string }[] = [
  { value: "none", label: "بدون پیوست" },
  { value: "image", label: "عکس رسید (هر فرمت)" },
  { value: "text", label: "متن رسید" },
];

export default function LoansTab({
  members,
  loans,
  loanDeposits,
  onRefresh,
}: LoansTabProps) {
  const hydrated = useHydrated();
  const [query, setQuery] = useState("");
  /** جلسه ۸۲ — ثبت وام حالا با ویزارد استپ‌به‌استپ انجام می‌شود */
  const [wizardOpen, setWizardOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState<PaymentFormState | null>(null);
  const [deleting, setDeleting] = useState<BankLoan | null>(null);
  const [deletingPayment, setDeletingPayment] = useState<{
    loanId: string;
    paymentId: string;
    label: string;
  } | null>(null);
  /** جلسه ۸۲ — مودال ویرایش رکورد واریز وام موجود */
  const [depositEdit, setDepositEdit] = useState<{
    loan: BankLoan;
    deposit: DepositState;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  /** جلسه ۷۹ — نمایشگر عکس رسید پرداخت‌ها و واریز */
  const [viewingReceipt, setViewingReceipt] = useState<{
    src: string;
    label: string;
  } | null>(null);
  /** جلسه ۸۲ — نمایشگر متن رسید واریز/پرداخت */
  const [viewingText, setViewingText] = useState<{
    text: string;
    label: string;
  } | null>(null);
  /**
   * جلسه ۸۵ — وام باز شده؛ فهرست وام‌ها جدولی است و جزئیات هر وام (جدول اقساط،
   * پرداخت‌ها و دکمه‌ها) فقط با لمس ردیف آن باز می‌شود — هم‌زمان یک وام باز است
   */
  const [expandedId, setExpandedId] = useState<string | null>(null);

  /**
   * جلسه ۹۱ — گروه باز وام‌ها: «در جریان» (پیش‌فرض) یا «تسویه‌شده» یا «لغوشده».
   * کارت هر گروه لمس‌شدنی است: لمس کارت، فهرست وام‌های آن گروه را می‌آورد (سطح ۱)
   * و لمس هر وام در فهرست، اطلاعات کامل همان وام را باز می‌کند (سطح ۲).
   */
  const [groupOpen, setGroupOpen] = useState<
    "active" | "settled" | "cancelled"
  >("active");
  /** جلسهٔ ۱۰۳ — شمارهٔ قسط‌های تیک‌خورده برای پرداخت گروهی (فقط برای وام باز جدول اقساط) */
  const [selectedInst, setSelectedInst] = useState<number[]>([]);

  const sorted = useMemo(() => {
    if (!hydrated) return [];
    return [...loans].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [loans, hydrated]);

  const filtered = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return sorted;
    return sorted.filter((l) =>
      normalizeSearchText(
        `${l.memberName} ${l.note} ${l.principal} ${l.totalAmount}`,
      ).includes(q),
    );
  }, [sorted, query]);

  /** جلسه ۹۱ — تقسیم وام‌ها به سه گروه بر اساس وضعیت؛ وام‌هایی که تسویه می‌شوند
   *  (همهٔ اقساط پرداخت شود یا مدیر وضعیت را تسویه‌شده کند) خودکار به گروه
   *  «تسویه‌شده» می‌روند و آنجا با جزئیات کامل در دسترس‌اند */
  const activeLoans = useMemo(
    () => filtered.filter((l) => l.status === "active"),
    [filtered],
  );
  const settledLoans = useMemo(
    () => filtered.filter((l) => l.status === "paid"),
    [filtered],
  );
  const cancelledLoans = useMemo(
    () => filtered.filter((l) => l.status === "cancelled"),
    [filtered],
  );

  /** جلسه ۹۱ — باز کردن گروه؛ جابه‌جایی گروه، جزئیات وام باز را هم می‌بندد */
  function toggleGroup(group: "active" | "settled" | "cancelled") {
    setExpandedId(null);
    setPaymentForm(null);
    setSelectedInst([]);
    setGroupOpen(group);
  }

  /** باز کردن فرم پرداخت — جلسه ۷۹: از یک قسط مشخص (شمارهٔ قسط) یا از اولین قسط پرداخت‌نشده؛
   *  مبلغ جمع قسط‌های انتخابی خودکار پر می‌شود و همچنان به‌عنوان مبلغ دلخواه قابل ویرایش است */
  function openPayment(loan: BankLoan, startNumber = 0) {
    const unpaid = installmentStatuses(loan).filter((inst) => !inst.paid);
    const startIdx =
      startNumber > 0
        ? Math.max(
            0,
            unpaid.findIndex((inst) => inst.number >= startNumber),
          )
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

  /** بازهٔ قسط‌های پوشش داده‌شده بر اساس شروع و تعداد (جلسه ۷۸ + شروع مشخص جلسه ۷۹) */
  function coveredRange(
    unpaid: { number: number; amount: number }[],
    start: number,
    count: number,
  ) {
    const startIdx =
      start > 0
        ? Math.max(
            0,
            unpaid.findIndex((inst) => inst.number >= start),
          )
        : 0;
    return unpaid.slice(startIdx, startIdx + Math.max(1, count));
  }

  async function submitPayment(loan: BankLoan) {
    if (!paymentForm) return;
    setBusy(true);
    setError("");
    try {
      // جلسه ۷۸ — ثبت هم‌زمان چند قسط: تعداد انتخابی روی اقساط پرداخت‌نشده اعمال و
      // اگر یادداشت خالی باشد بازهٔ قسط‌ها در یادداشت پرداخت ثبت می‌شود
      const count = Math.max(1, Math.floor(parseAmount(paymentForm.count || "1")));
      const covered = coveredRange(
        installmentStatuses(loan).filter((inst) => !inst.paid),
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
          // جلسه ۷۹ — رسید عکس‌دار اختیاری
          receipt: paymentForm.receiptKind === "image" ? paymentForm.receipt : "",
          // جلسه ۸۲ — پیوست متنی اختیاری
          receiptText: paymentForm.receiptKind === "text" ? paymentForm.receiptText : "",
        }),
      });
      const data = (await response.json()) as { error?: string; status?: string };
      if (!response.ok) {
        setError(data.error || "ثبت پرداخت ناموفق بود.");
        return;
      }
      setPaymentForm(null);
      // جلسه ۹۱ — اگر با این پرداخت وام تسویه شد، به کاربر اطلاع داده می‌شود
      if (data.status === "paid") {
        setNotice("پرداخت ثبت شد؛ وام تسویه شد و به گروه «وام‌های تسویه‌شده» رفت.");
      }
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** جلسهٔ ۱۰۳ — پرداخت فوری یک قسط با یک کلیک (بدون فرم) به درخواست کاربر:
   *  «برای پرداخت با سررسید نیاز به پر کردن صفحه نباشد و خودکار با زدن دکمه پرداخت
   *  قسط پرداخت شود» — مبلغ = مبلغ خود قسط یا باقی‌مانده‌اش اگر ناقص است، تاریخ =
   *  امروز، یادداشت خودکار. برای مبلغ/تاریخ دلخواه از «پرداخت با جزئیات» استفاده می‌شود. */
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
      setSelectedInst((prev) => prev.filter((n) => n !== inst.number));
      if (data.status === "paid") {
        setNotice(
          `قسط ${faNum(inst.number)} پرداخت شد؛ وام تسویه شد و به گروه «وام‌های تسویه‌شده» رفت.`,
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

  /** جلسهٔ ۱۰۳ — پرداخت گروهی قسط‌های تیک‌خورده در یک پرداخت (به درخواست کاربر:
   *  «بتواند انتخاب کند یک یا چند قسط رو پرداخت کند») — جمع مبالغ، یادداشت خودکار */
  async function quickPaySelected(loan: BankLoan) {
    const chosen = installmentStatuses(loan).filter(
      (inst) => !inst.paid && selectedInst.includes(inst.number),
    );
    if (!chosen.length) {
      setSelectedInst([]);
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
      setSelectedInst([]);
      if (data.status === "paid") {
        setNotice(
          `${note} ثبت شد؛ وام تسویه شد و به گروه «وام‌های تسویه‌شده» رفت.`,
        );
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

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/bank/loans/${deleting.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        setError(data.error || "حذف وام ناموفق بود.");
        return;
      }
      setDeleting(null);
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeletePayment() {
    if (!deletingPayment) return;
    const wasSettledLoan =
      loans.find((l) => l.id === deletingPayment.loanId)?.status === "paid";
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/bank/loans/${deletingPayment.loanId}/payments?paymentId=${encodeURIComponent(
          deletingPayment.paymentId,
        )}`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as { error?: string; status?: string };
      if (!response.ok) {
        setError(data.error || "حذف پرداخت ناموفق بود.");
        return;
      }
      setDeletingPayment(null);
      // جلسه ۹۱ — اگر حذف پرداخت، وام تسویه‌شده را به «در جریان» برگرداند اطلاع داده می‌شود
      if (wasSettledLoan && data.status === "active") {
        setNotice("پرداخت حذف شد؛ وام از گروه «تسویه‌شده» به «در جریان» برگشت.");
      }
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** جلسه ۸۲ — ثبت/ویرایش رکورد واریز وام موجود از کارت وام */
  async function submitDepositEdit() {
    if (!depositEdit) return;
    setBusy(true);
    setError("");
    try {
      const { loan, deposit } = depositEdit;
      const attachment =
        deposit.kind === "image" && deposit.image
          ? { kind: "image" as const, data: deposit.image, name: deposit.imageName }
          : deposit.kind === "text" && deposit.text.trim()
            ? { kind: "text" as const, data: deposit.text }
            : undefined;
      const response = await fetch(`/api/bank/loans/${loan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deposit: {
            day: deposit.day.trim(),
            attachment,
            note: deposit.note.trim(),
          },
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "ثبت واریز ناموفق بود.");
        return;
      }
      setDepositEdit(null);
      setNotice("رکورد واریز وام ذخیره شد.");
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm dark:border-zinc-800";

  /** خلاصه وام‌ها: «کل وام‌های پرداختی» = جمع کل بدهی وام‌های تسویه‌نشده (جلسه ۷۸)،
   *  مانده بازپرداخت همان وام‌ها و جمع تسویه‌شده‌ها */
  const totals = useMemo(() => {
    let unsettledTotal = 0;
    let inProgressRemaining = 0;
    let inProgressCount = 0;
    let settledPaid = 0;
    let settledCount = 0;
    for (const loan of sorted) {
      if (loan.status === "cancelled") continue;
      if (loan.status === "paid") {
        settledPaid += loanPaid(loan);
        settledCount += 1;
      } else {
        unsettledTotal += Number(loan.totalAmount || 0);
        inProgressRemaining += loanRemaining(loan);
        inProgressCount += 1;
      }
    }
    return { unsettledTotal, inProgressRemaining, inProgressCount, settledPaid, settledCount };
  }, [sorted]);

  /** جلسه ۹۱ — وام‌های گروه باز برای جدول (سطح ۱: فهرست وام‌ها؛ سطح ۲: جزئیات با لمس ردیف) */
  const shownLoans =
    groupOpen === "active"
      ? activeLoans
      : groupOpen === "settled"
        ? settledLoans
        : cancelledLoans;

  /** پیام خالی بودن گروه باز — با توجه به جست‌وجوی فعال */
  const groupEmptyText = query.trim()
    ? "وامی مطابق جست‌وجو در این گروه پیدا نشد."
    : groupOpen === "active"
      ? "وام در جریانی وجود ندارد؛ وام‌هایی که همهٔ اقساطشان پرداخت شود به‌طور خودکار به گروه «تسویه‌شده» می‌روند."
      : groupOpen === "settled"
        ? "وام تسویه‌شده‌ای وجود ندارد؛ با پرداخت همهٔ اقساط، وام خودکار به این گروه می‌آید."
        : "وام لغوشده‌ای وجود ندارد.";

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => toggleGroup("active")}
          aria-expanded={groupOpen === "active"}
          className={`rounded-2xl border p-4 text-right shadow-sm transition-colors ${
            groupOpen === "active"
              ? "border-primary-500 bg-primary-50 dark:border-primary-600 dark:bg-primary-950/60"
              : "border-primary-200 bg-primary-50/60 hover:border-primary-400 dark:border-primary-900 dark:bg-primary-950/40"
          }`}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              وام‌های در جریان ({faNum(activeLoans.length)} وام)
            </span>
            <span
              aria-hidden
              className={`text-[10px] text-zinc-400 transition-transform ${
                groupOpen === "active" ? "rotate-180" : ""
              }`}
            >
              ▼
            </span>
          </span>
          <span className="mt-1 block text-lg font-bold text-primary-700 sm:text-xl dark:text-primary-300">
            {toMoney(totals.unsettledTotal)}
          </span>
          <span className="mt-1 block text-[11px] text-zinc-500 dark:text-zinc-400">
            کل وام‌های پرداختی — مانده بازپرداخت: {toMoney(totals.inProgressRemaining)}
          </span>
        </button>
        <button
          type="button"
          onClick={() => toggleGroup("settled")}
          aria-expanded={groupOpen === "settled"}
          className={`rounded-2xl border p-4 text-right shadow-sm transition-colors ${
            groupOpen === "settled"
              ? "border-emerald-500 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/60"
              : "border-emerald-200 bg-emerald-50/60 hover:border-emerald-400 dark:border-emerald-900 dark:bg-emerald-950/40"
          }`}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              وام‌های تسویه‌شده ({faNum(settledLoans.length)} وام)
            </span>
            <span
              aria-hidden
              className={`text-[10px] text-zinc-400 transition-transform ${
                groupOpen === "settled" ? "rotate-180" : ""
              }`}
            >
              ▼
            </span>
          </span>
          <span className="mt-1 block text-lg font-bold text-emerald-700 sm:text-xl dark:text-emerald-300">
            {toMoney(totals.settledPaid)}
          </span>
          <span className="mt-1 block text-[11px] text-zinc-500 dark:text-zinc-400">
            کل مبالغ تسویه‌شده — با لمس، اول فهرست هر وام و بعد جزئیات کاملش باز می‌شود
          </span>
        </button>
      </section>
      {cancelledLoans.length > 0 && (
        <button
          type="button"
          onClick={() => toggleGroup("cancelled")}
          aria-expanded={groupOpen === "cancelled"}
          className={`mt-3 flex w-full items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-right shadow-sm transition-colors ${
            groupOpen === "cancelled"
              ? "border-amber-500 bg-amber-50 dark:border-amber-600 dark:bg-amber-950/60"
              : "border-amber-200 bg-amber-50/60 hover:border-amber-400 dark:border-amber-900 dark:bg-amber-950/40"
          }`}
        >
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            وام‌های لغوشده ({faNum(cancelledLoans.length)} وام)
          </span>
          <span
            aria-hidden
            className={`text-[10px] text-zinc-400 transition-transform ${
              groupOpen === "cancelled" ? "rotate-180" : ""
            }`}
          >
            ▼
          </span>
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="جست‌وجوی نام، یادداشت، مبلغ…"
          className={`${inputClass} min-w-48 flex-1`}
        />
        <button
          type="button"
          onClick={() => {
            setWizardOpen(true);
            setError("");
            setNotice("");
          }}
          className="rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-sm text-white dark:bg-primary-500 dark:text-white"
        >
          ثبت وام (استپ‌به‌استپ)
        </button>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              "وام‌ها",
              [
                "عضو",
                "تاریخ ثبت",
                "اصل",
                "سود",
                "جمع وام",
                "پرداخت‌شده",
                "مانده",
                "اقساط",
                "وضعیت",
              ],
              filtered.map((l) => [
                l.memberName || "—",
                faDate(l.createdAt),
                l.principal,
                l.interestAmount,
                l.totalAmount,
                loanPaid(l),
                loanRemaining(l),
                `${l.payments.length}/${l.installmentCount}`,
                LOAN_STATUS_LABELS[l.status],
              ]),
            )
          }
          className="rounded-xl border border-zinc-200 px-4 py-2 text-sm text-zinc-700 transition-colors hover:border-primary-400 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-zinc-600"
        >
          خروجی CSV
        </button>
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {notice && !error && (
        <p className="text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>
      )}

      {wizardOpen && (
        <LoanWizard
          members={members}
          onDone={() => {
            setWizardOpen(false);
            setNotice("وام با تمام اقساط و رکورد واریز ثبت شد.");
            onRefresh();
          }}
          onCancel={() => setWizardOpen(false)}
        />
      )}

      {deleting && (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm dark:border-red-900 dark:bg-red-950/40">
          <p>
            وام {toMoney(deleting.principal)} برای «{deleting.memberName}» با تمام
            پرداخت‌هایش حذف شود؟
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={confirmDelete}
              disabled={busy}
              className="rounded-xl bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              بله، حذف
            </button>
            <button
              type="button"
              onClick={() => setDeleting(null)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      {deletingPayment && (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm dark:border-red-900 dark:bg-red-950/40">
          <p>
            پرداخت {deletingPayment.label} حذف شود؟ مانده وام و وضعیت آن به‌روز
            می‌شود.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={confirmDeletePayment}
              disabled={busy}
              className="rounded-xl bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              بله، حذف پرداخت
            </button>
            <button
              type="button"
              onClick={() => setDeletingPayment(null)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      {/* جلسه ۸۲ — مودال ویرایش رکورد واریز وام موجود (همان فیلدهای استپ ثبت واریز) */}
      {depositEdit && (
        <div className="space-y-3 rounded-2xl border border-primary-200 bg-white p-4 shadow-sm dark:border-primary-900 dark:bg-zinc-950">
          <h3 className="text-sm font-medium">
            🏦 ویرایش واریز وام — {depositEdit.loan.memberName}
          </h3>
          <DepositFields
            value={depositEdit.deposit}
            onChange={(next) =>
              setDepositEdit((prev) => (prev ? { ...prev, deposit: next } : prev))
            }
            onError={setError}
            inputClass={inputClass}
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submitDepositEdit}
              disabled={busy}
              className="rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500 dark:text-white"
            >
              ذخیره واریز
            </button>
            <button
              type="button"
              onClick={() => setDepositEdit(null)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-zinc-500">
        {faNum(shownLoans.length)} وام در گروه «{GROUP_LABELS[groupOpen]}» — با
        لمس هر وام، اطلاعات کامل و جدول اقساط باز می‌شود.
      </p>

      {loans.length === 0 ? (
        <p className="text-sm text-zinc-500">
          هنوز وامی ثبت نشده است؛ با «ثبت وام» شروع کنید.
        </p>
      ) : shownLoans.length === 0 ? (
        <p className="text-sm text-zinc-500">{groupEmptyText}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-zinc-200 shadow-sm dark:border-zinc-800">
          <table className="w-full min-w-[640px] text-right text-sm">
            <thead className="bg-zinc-100 text-xs text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="px-4 py-3 font-medium">عضو</th>
                <th className="px-4 py-3 font-medium">تاریخ ثبت</th>
                <th className="px-4 py-3 font-medium">اقساط</th>
                <th className="px-4 py-3 font-medium">
                  {groupOpen === "settled" ? "پرداخت‌شده" : "مانده"}
                </th>
                <th className="px-4 py-3 font-medium">وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {shownLoans.map((loan) => {
            const paid = loanPaid(loan);
            const remaining = loanRemaining(loan);
            // جلسه ۷۸ — اقساط پرداخت‌نشده برای ثبت هم‌زمان چند قسط
            const unpaidInstallments = installmentStatuses(loan).filter(
              (inst) => !inst.paid,
            );
            // جلسهٔ ۱۰۳ — قسط‌های تیک‌خورده و جمع‌شان برای پرداخت گروهی
            const bulkChosen = unpaidInstallments.filter((inst) =>
              selectedInst.includes(inst.number),
            );
            const bulkSum = bulkChosen.reduce(
              (sum, inst) => sum + inst.remaining,
              0,
            );
            const selectedCount = paymentForm?.loanId === loan.id
              ? Math.max(1, Math.floor(parseAmount(paymentForm.count || "1")))
              : 1;
            const coveredInstallments = paymentForm?.loanId === loan.id
              ? coveredRange(
                  unpaidInstallments,
                  paymentForm.start,
                  selectedCount,
                )
              : [];
            const coveredSum = coveredInstallments.reduce(
              (sum, inst) => sum + inst.amount,
              0,
            );
            const coveredLabel = coveredInstallments.length
              ? coveredInstallments.length === 1
                ? `قسط ${faNum(coveredInstallments[0].number)}`
                : `قسط ${faNum(coveredInstallments[0].number)} تا ${faNum(
                    coveredInstallments[coveredInstallments.length - 1].number,
                  )}`
              : "";
            // جلسه ۸۲ — رکورد واریز این وام (روز واریز + پیوست) برای نمایش کامل
            const depositInfo = loanDeposits[loan.id];
            // جلسه ۸۵ — جزئیات فقط برای وام لمس‌شده باز می‌شود
            const open = expandedId === loan.id;
            return (
              <Fragment key={loan.id}>
                <tr
                  onClick={() => {
                    setExpandedId(open ? null : loan.id);
                    setSelectedInst([]);
                  }}
                  className={`cursor-pointer border-t border-zinc-200 transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/60 ${
                    open ? "bg-primary-50/50 dark:bg-primary-950/30" : ""
                  }`}
                >
                  <td className="px-4 py-3">
                    <span className="text-base font-bold">{loan.memberName}</span>
                    {loan.note && (
                      <p className="mt-0.5 max-w-64 truncate text-[11px] text-zinc-500">
                        {loan.note}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-500">
                    {faDate(loan.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {faNum(loan.installmentCount - unpaidInstallments.length)} از{" "}
                    {faNum(loan.installmentCount)}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    {toMoney(groupOpen === "settled" ? paid : remaining)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-lg border px-2 py-0.5 text-[11px] ${LOAN_STATUS_TONE[loan.status]}`}
                    >
                      {LOAN_STATUS_LABELS[loan.status]}
                    </span>
                  </td>
                </tr>
                {open && (
                  <tr className="border-t border-zinc-200 dark:border-zinc-800">
                    <td colSpan={5} className="bg-zinc-50/60 p-4 dark:bg-zinc-900/40">
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-base font-bold">
                            وام {loan.memberName}
                            <span
                              className={`mr-2 rounded-lg border px-2 py-0.5 text-[11px] font-normal ${LOAN_STATUS_TONE[loan.status]}`}
                            >
                              {LOAN_STATUS_LABELS[loan.status]}
                            </span>
                          </h3>
                          <button
                            type="button"
                            onClick={() => setExpandedId(null)}
                            className="rounded-full px-3 py-1.5 text-[11px] font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                          >
                            بستن جزئیات
                          </button>
                        </div>

                        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-zinc-500">اصل وام</dt>
                    <dd className="font-semibold">{toMoney(loan.principal)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">
                      {loan.interestMode === "beginning" ? "سود (کسر از ابتدا)" : "سود (اضافه به انتها)"}
                    </dt>
                    <dd>{toMoney(loan.interestAmount)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">کل بدهی</dt>
                    <dd>{toMoney(loan.totalAmount)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">پرداختی به عضو</dt>
                    <dd>{toMoney(loan.disbursedAmount)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">پرداخت‌شده</dt>
                    <dd>{toMoney(paid)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">مانده بازپرداخت</dt>
                    <dd className="font-semibold">{toMoney(remaining)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">اقساط</dt>
                    <dd>
                      {faNum(loan.installmentCount)} قسط · هر قسط ≈{" "}
                      {toMoney(
                        loan.schedule[0]
                          ? Math.round(loan.totalAmount / loan.installmentCount)
                          : 0,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">تاریخ ثبت</dt>
                    <dd>{faDate(loan.createdAt)}</dd>
                  </div>
                </dl>

                {loan.note && (
                  <p className="text-xs leading-6 text-zinc-500">
                    یادداشت: {loan.note}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openPayment(loan)}
                    className="rounded-xl border border-emerald-200 px-3 py-1.5 text-xs text-emerald-700 transition-colors hover:border-emerald-400 dark:border-emerald-900 dark:text-emerald-400"
                  >
                    پرداخت با جزئیات (مبلغ/تاریخ دلخواه)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDepositEdit({
                        loan,
                        deposit: {
                          ...EMPTY_DEPOSIT,
                          ...(depositInfo
                            ? {
                                day: depositInfo.day,
                                note: depositInfo.note,
                                kind: depositInfo.attachment?.kind ?? "none",
                                image:
                                  depositInfo.attachment?.kind === "image"
                                    ? depositInfo.attachment.data
                                    : "",
                                imageName:
                                  depositInfo.attachment?.kind === "image"
                                    ? (depositInfo.attachment.name ?? "")
                                    : "",
                                text:
                                  depositInfo.attachment?.kind === "text"
                                    ? depositInfo.attachment.data
                                    : "",
                              }
                            : {}),
                        },
                      })
                    }
                    className="rounded-xl border border-primary-200 px-3 py-1.5 text-xs text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                  >
                    {depositInfo ? "ویرایش واریز" : "ثبت واریز"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(loan)}
                    className="rounded-xl border border-red-200 px-3 py-1.5 text-xs text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
                  >
                    حذف وام
                  </button>
                </div>

                {/* جلسه ۸۲ — نمایش کامل رکورد واریز وام (روز واریز + پیوست عکس/متن) */}
                {depositInfo && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary-100 bg-primary-50/50 px-3 py-2 text-xs dark:border-primary-900 dark:bg-primary-950/30">
                    <span className="font-medium text-primary-700 dark:text-primary-300">
                      واریز: روز {depositInfo.day}
                    </span>
                    {depositInfo.note && (
                      <span className="text-zinc-500">{depositInfo.note}</span>
                    )}
                    {depositInfo.attachment?.kind === "image" && (
                      <button
                        type="button"
                        onClick={() =>
                          setViewingReceipt({
                            src: depositInfo.attachment!.kind === "image"
                              ? depositInfo.attachment!.data
                              : "",
                            label: `فایل واریز وام ${loan.memberName}`,
                          })
                        }
                        className="rounded-lg border border-primary-200 px-2 py-1 text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                      >
                        عکس واریز
                      </button>
                    )}
                    {depositInfo.attachment?.kind === "text" && (
                      <button
                        type="button"
                        onClick={() =>
                          setViewingText({
                            text:
                              depositInfo.attachment!.kind === "text"
                                ? depositInfo.attachment!.data
                                : "",
                            label: `متن فایل واریز وام ${loan.memberName}`,
                          })
                        }
                        className="rounded-lg border border-primary-200 px-2 py-1 text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                      >
                        متن واریز
                      </button>
                    )}
                  </div>
                )}

                {/* جلسهٔ ۱۰۳ — جدول اقساط: تیک‌زدن یک یا چند قسط → «پرداخت قسط‌های
                    انتخاب‌شده» همه را در یک پرداخت ثبت می‌کند؛ دکمهٔ «پرداخت قسط» یا
                    لمس سررسید = پرداخت فوری همان قسط با یک کلیک بدون فرم (مبلغ خود
                    قسط یا باقی‌مانده‌اش اگر ناقص است، تاریخ امروز)؛ برای مبلغ/تاریخ
                    دلخواه دکمهٔ «پرداخت با جزئیات» در ردیف عملیات وام است */}
                <div className="space-y-2">
                  <h4 className="text-xs font-medium text-zinc-500">
                    جدول اقساط ({faNum(loan.schedule.length)})
                  </h4>
                  {bulkChosen.length > 0 && loan.status !== "cancelled" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-800 dark:bg-emerald-950/40">
                      <span className="font-medium text-emerald-800 dark:text-emerald-300">
                        {faNum(bulkChosen.length)} قسط انتخاب شده — جمع:{" "}
                        {toMoney(bulkSum)}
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
                          onClick={() => setSelectedInst([])}
                          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[11px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"
                        >
                          لغو انتخاب
                        </button>
                      </span>
                    </div>
                  )}
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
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
                        {installmentStatuses(loan).map((inst) => {
                          const due = interpretStoredDate(inst.dueAt);
                          const overdue =
                            !inst.paid && due !== null && due.getTime() < Date.now();
                          const clickable =
                            !inst.paid && loan.status !== "cancelled";
                          const isSelected = selectedInst.includes(inst.number);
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
                                    onChange={() =>
                                      setSelectedInst((prev) =>
                                        prev.includes(inst.number)
                                          ? prev.filter((n) => n !== inst.number)
                                          : [...prev, inst.number],
                                      )
                                    }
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
                                {/* جلسهٔ ۱۰۳ — قسط ناقص: بخش پرداخت‌شده زیر مبلغ */}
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
                                  /* جلسهٔ ۱۰۳ — قسط ناقص با باقی‌مانده (درخواست کاربر) */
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
                </div>

                {paymentForm?.loanId === loan.id && (
                  <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-medium">ثبت پرداخت قسط</h4>
                      {/* جلسهٔ ۹۳ (به درخواست کاربر) — پیش‌فرض ثبت طبق سررسید است (جمع اقساط
                          انتخابی خودکار ثبت می‌شود)؛ مبلغ دلخواه فقط با لمس آیکون باز می‌شود */}
                      <button
                        type="button"
                        onClick={() =>
                          setPaymentForm((prev) => {
                            if (!prev) return prev;
                            if (!prev.custom) return { ...prev, custom: true };
                            const covered = coveredRange(
                              unpaidInstallments,
                              prev.start,
                              Math.max(1, Math.floor(parseAmount(prev.count || "1"))),
                            );
                            const sum = covered.reduce(
                              (acc, inst) => acc + inst.amount,
                              0,
                            );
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
                        <ClayIcon name="banknote" size={15} />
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
                              const covered = coveredRange(
                                unpaidInstallments,
                                prev.start,
                                nextCount,
                              );
                              const sum = covered.reduce(
                                (acc, inst) => acc + inst.amount,
                                0,
                              );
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
                            onChange={(next) =>
                              setPaymentForm({ ...paymentForm, amount: next })
                            }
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
                    {unpaidInstallments.length === 0 ? (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        همهٔ اقساط این وام پرداخت شده است؛ مبلغ را دستی وارد کنید.
                      </p>
                    ) : (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {coveredLabel} از {faNum(loan.schedule.length)} قسط — جمع:{" "}
                        {toMoney(coveredSum)}
                        {selectedCount > coveredInstallments.length
                          ? ` (فقط ${faNum(coveredInstallments.length)} قسط پرداخت‌نشده مانده)`
                          : " — مبلغ با تغییر تعداد قسط خودکار پر می‌شود و قابل ویرایش است"}
                      </p>
                    )}
                    {!paymentForm.custom && unpaidInstallments.length > 0 && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        بدون مبلغ دلخواه، «ثبت پرداخت» همان جمع اقساط انتخابی را طبق
                        سررسید ثبت می‌کند؛ برای مبلغ متفاوت «مبلغ دلخواه» را باز کنید.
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
                        onChange={(e) =>
                          setPaymentForm({ ...paymentForm, note: e.target.value })
                        }
                        placeholder="خالی بماند برای چند قسط خودکار می‌شود «پرداخت قسط ۳ تا ۵»"
                        className={`${inputClass} w-full`}
                      />
                    </label>
                    {/* جلسه ۸۲ — پیوست رسید: عکس با هر فرمت یا متن */}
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

                {loan.payments.length > 0 && (
                  <div className="space-y-1">
                    <h4 className="text-xs font-medium text-zinc-500">
                      پرداخت‌ها ({faNum(loan.payments.length)})
                    </h4>
                    <ul className="space-y-1">
                      {[...loan.payments]
                        .sort((a, b) => (a.paidAt < b.paidAt ? 1 : -1))
                        .map((p) => (
                          <li
                            key={p.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-800"
                          >
                            <span>
                              {toMoney(p.amount)} · {faDate(p.paidAt)}
                              {p.note ? ` · ${p.note}` : ""}
                            </span>
                            <span className="flex items-center gap-2">
                              {/* جلسه ۷۹ — رسید عکس‌دار پرداخت (مدیر یا پرداخت تأییدشدهٔ عضو) */}
                              {p.receipt && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewingReceipt({
                                      src: p.receipt!,
                                      label: `رسید پرداخت ${toMoney(p.amount)} — ${loan.memberName}`,
                                    })
                                  }
                                  className="rounded-lg border border-primary-200 px-2 py-1 text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                                >
                                  عکس رسید
                                </button>
                              )}
                              {/* جلسه ۸۲ — پیوست متنی پرداخت */}
                              {p.receiptText && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewingText({
                                      text: p.receiptText!,
                                      label: `متن رسید پرداخت ${toMoney(p.amount)} — ${loan.memberName}`,
                                    })
                                  }
                                  className="rounded-lg border border-primary-200 px-2 py-1 text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-900 dark:text-primary-300"
                                >
                                  متن رسید
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setDeletingPayment({
                                    loanId: loan.id,
                                    paymentId: p.id,
                                    label: `${toMoney(p.amount)} از ${faDate(p.paidAt)}`,
                                  })
                                }
                                className="rounded-lg border border-red-200 px-2 py-1 text-red-600 transition-colors hover:border-red-400 dark:border-red-900 dark:text-red-400"
                              >
                                حذف پرداخت
                              </button>
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
            );
          })}
            </tbody>
          </table>
        </div>
      )}

      {/* جلسه ۷۹ — نمایشگر تمام‌صفحهٔ عکس رسید */}
      {viewingReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setViewingReceipt(null)}
        >
          <div
            className="max-h-[88vh] max-w-xl overflow-auto rounded-2xl bg-white p-3 shadow-lg dark:bg-zinc-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-xs font-medium">{viewingReceipt.label}</p>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                className="rounded-lg border border-zinc-300 px-3 py-1 text-xs dark:border-zinc-700"
              >
                بستن
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={viewingReceipt.src}
              alt="عکس رسید پرداخت"
              className="max-h-[72vh] w-auto rounded-xl border border-zinc-200 dark:border-zinc-800"
            />
          </div>
        </div>
      )}

      {/* جلسه ۸۲ — نمایشگر متن رسید */}
      {viewingText && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setViewingText(null)}
        >
          <div
            className="max-h-[88vh] w-full max-w-xl overflow-auto rounded-2xl bg-white p-4 shadow-lg dark:bg-zinc-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-xs font-medium">{viewingText.label}</p>
              <button
                type="button"
                onClick={() => setViewingText(null)}
                className="rounded-lg border border-zinc-300 px-3 py-1 text-xs dark:border-zinc-700"
              >
                بستن
              </button>
            </div>
            <p className="whitespace-pre-wrap rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm leading-7 dark:border-zinc-800 dark:bg-zinc-900">
              {viewingText.text}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
