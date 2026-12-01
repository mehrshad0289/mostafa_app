"use client";

/**
 * ویزارد استپ‌به‌استپ ثبت وام در پنل ادمین (جلسه ۸۲ — به درخواست کاربر).
 * ترتیب مراحل طبق درخواست: مبلغ → ماه → توضیحات → (نهایی شدن) → ثبت واریز.
 * آیکون هر مرحله در نوار StepStepper «بالای» برچسبش می‌نشیند.
 * استپ «ثبت واریز» روز واریز، فایل/متن واریز (پیوست عکس با هر فرمت یا متن)،
 * تاریخ اولین قسط و جدول کامل بقیهٔ اقساط را ثبت می‌کند و در پایان با یک POST
 * وام + اقساط + رکورد واریز یکجا ذخیره می‌شود.
 */
import { useState } from "react";
import {
  interpretStoredDate,
  jalaliParts,
  jalaliToDate,
  loanTotals,
  makeSchedule,
  normalizeDigits,
  parseAmount,
} from "@/lib/bank";
import { amountToPersianWords } from "@/lib/amount-words";
import type { BankMember } from "@/lib/db";
import AmountInput from "./AmountInput";
import JalaliCalendar from "./JalaliCalendar";
import StepStepper, { type WizardStep } from "./StepStepper";
import { pickReceipt } from "./receiptClient";

/** فیلدهای استپ «ثبت واریز» — هم در ویزارد و هم در مودال «ویرایش واریز» کارت وام */
export type DepositState = {
  day: string;
  kind: "none" | "image" | "text";
  image: string;
  imageName: string;
  text: string;
  note: string;
};

export const EMPTY_DEPOSIT: DepositState = {
  day: "",
  kind: "none",
  image: "",
  imageName: "",
  text: "",
  note: "",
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

/** تبدیل ISO تقویم به شمسی ۱۴۰۵/۰۸/۲۷ برای ورودی فرم */
function isoToJalaliText(iso: string): string {
  const parts = jalaliParts(new Date(iso));
  if (!parts.year) return "";
  return `${parts.year}/${String(parts.month).padStart(2, "0")}/${String(parts.day).padStart(2, "0")}`;
}

/** مبلغ‌های جدول اقساط دستی — همان پارس makeSchedule؛ برای خط جمع/به‌حروف زیر فیلد */
function manualAmounts(text: string): number[] {
  return normalizeDigits(text)
    .split(/[\n,،]+/)
    .map((x) => Number(x.replace(/[\u066c\u060c\s]/g, "").trim()))
    .filter((x) => Number.isFinite(x) && x > 0);
}

export const WIZARD_STEPS: WizardStep[] = [
  { icon: "💵", label: "مبلغ" },
  { icon: "🗓️", label: "ماه" },
  { icon: "📝", label: "توضیحات" },
  { icon: "🏦", label: "ثبت واریز" },
];

const ATTACH_OPTIONS: { value: DepositState["kind"]; label: string }[] = [
  { value: "none", label: "بدون پیوست" },
  { value: "image", label: "عکس (هر فرمت)" },
  { value: "text", label: "متن" },
];

/**
 * فیلدهای رکورد واریز — به‌صورت مشترک بین ویزارد ثبت وام و مودال ویرایش واریز.
 * value/onChange کنترل‌شده است تا هر دو محل رفتار یکسان داشته باشند.
 */
export function DepositFields({
  value,
  onChange,
  onError,
  inputClass,
}: {
  value: DepositState;
  onChange: (next: DepositState) => void;
  onError: (message: string) => void;
  inputClass: string;
}) {
  return (
    <div className="space-y-3">
      <div className="space-y-1 text-xs text-zinc-500">
        روز واریز (شمسی) *
        <input
          value={value.day}
          onChange={(e) => onChange({ ...value, day: e.target.value })}
          placeholder="۱۴۰۵/۰۹/۰۵"
          dir="ltr"
          className={`${inputClass} w-full text-left`}
        />
        <JalaliCalendar
          value={value.day}
          onChange={(iso) => onChange({ ...value, day: isoToJalaliText(iso) })}
        />
      </div>
      <div className="space-y-1 text-xs text-zinc-500">
        فایل واریز — عکس با هر فرمت یا متن
        <div className="flex gap-2">
          {ATTACH_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange({ ...value, kind: opt.value })}
              className={`rounded-xl border px-3 py-1.5 text-[11px] transition-colors ${
                value.kind === opt.value
                  ? "border-primary-400 bg-primary-50 font-medium text-primary-700 dark:border-primary-600 dark:bg-primary-950/50 dark:text-primary-300"
                  : "border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {value.kind === "image" && (
          <div className="space-y-2 pt-1">
            <input
              type="file"
              accept="image/*"
              onChange={(e) =>
                void pickReceipt(
                  e.target.files?.[0],
                  (dataUrl) =>
                    onChange({
                      ...value,
                      image: dataUrl,
                      imageName: e.target.files?.[0]?.name ?? "",
                    }),
                  onError,
                )
              }
              className={`${inputClass} w-full bg-white dark:bg-zinc-950`}
            />
            {value.image && (
              <div className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={value.image}
                  alt="پیش‌نمایش فایل واریز"
                  className="max-h-40 rounded-xl border border-zinc-200 dark:border-zinc-800"
                />
                <button
                  type="button"
                  onClick={() => onChange({ ...value, image: "", imageName: "" })}
                  className="rounded-lg border border-red-200 px-2 py-1 text-[11px] text-red-600 dark:border-red-900 dark:text-red-400"
                >
                  حذف عکس
                </button>
              </div>
            )}
          </div>
        )}
        {value.kind === "text" && (
          <textarea
            rows={3}
            value={value.text}
            onChange={(e) => onChange({ ...value, text: e.target.value })}
            placeholder="متن فایل واریز — شماره پیگیری، شرح واریز و…"
            className={`${inputClass} w-full`}
          />
        )}
      </div>
      <label className="block space-y-1 text-xs text-zinc-500">
        یادداشت واریز
        <input
          value={value.note}
          onChange={(e) => onChange({ ...value, note: e.target.value })}
          className={`${inputClass} w-full`}
        />
      </label>
    </div>
  );
}

type LoanWizardProps = {
  members: BankMember[];
  onDone: () => void;
  onCancel: () => void;
  /**
   * جلسهٔ ۱۱۱ — ثبت وام از پروندهٔ عضو (پنل اعضا): با این prop عضو ثابت است،
   * استپ اول به‌جای انتخاب‌گر عضو فقط نام او را نشان می‌دهد و وام همان‌جا برای
   * همان عضو ثبت می‌شود؛ بقیهٔ مراحل (مبلغ، ماه، توضیحات، ثبت واریز) بدون تغییر.
   */
  fixedMember?: BankMember;
};

export default function LoanWizard({ members, onDone, onCancel, fixedMember }: LoanWizardProps) {
  const inputClass =
    "rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm dark:border-zinc-800";
  const [step, setStep] = useState(0);
  /** پس از «نهایی شدن» توضیحات، استپ ثبت واریز باز می‌شود؛ تغییر مراحل قبل قفل را دوباره می‌بندد */
  const [finalized, setFinalized] = useState(false);
  // جلسهٔ ۱۱۱ — عضو ثابت پرونده: memberId از همان ابتدا پر است و در UI قابل تغییر نیست
  const [memberId, setMemberId] = useState(fixedMember?.id ?? "");
  const [principal, setPrincipal] = useState("");
  const [interestAmount, setInterestAmount] = useState("");
  const [interestMode, setInterestMode] = useState<"beginning" | "end">("end");
  const [months, setMonths] = useState("");
  const [note, setNote] = useState("");
  const [deposit, setDeposit] = useState<DepositState>(EMPTY_DEPOSIT);
  const [firstDue, setFirstDue] = useState("");
  const [scheduleMode, setScheduleMode] = useState<"auto" | "manual">("auto");
  const [manualText, setManualText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const principalNum = principal ? parseAmount(principal) : 0;
  const interestNum = interestAmount === "" ? 0 : parseAmount(interestAmount);
  const monthsNum = Math.floor(months ? parseAmount(months) : 0);
  const totals = loanTotals(principalNum, interestNum, interestMode);

  /**
   * پیش‌نمایش زنده جدول کامل اقساط — استپ «ثبت واریز».
   * بدون useMemo: جدول کوچک است و محاسبهٔ هر رندر بی‌هزینه است؛ این‌طور قواعد
   * کامپایلر React (حفظ memoization دستی) هم بی‌دردسر رعایت می‌شود.
   */
  function schedulePreview():
    | { schedule: ReturnType<typeof makeSchedule>; error: "" }
    | { schedule: null; error: string }
    | null {
    if (monthsNum <= 0 || !firstDue.trim()) return null;
    const total = loanTotals(principalNum, interestNum, interestMode).totalAmount;
    try {
      return {
        schedule: makeSchedule({
          total,
          months: monthsNum,
          firstDue,
          mode: scheduleMode,
          manualText,
        }),
        error: "",
      };
    } catch (err) {
      return {
        schedule: null,
        error: err instanceof Error ? err.message : "پیش‌نمایش اقساط ناموفق بود.",
      };
    }
  }
  const preview = schedulePreview();

  /** تغییر مراحل ۱ و ۲ پس از نهایی‌شدن، گلهٔ استپ واریز را دوباره می‌بندد */
  function updateBeforeFinalize<T>(setter: (v: T) => void, value: T) {
    setter(value);
    if (finalized) setFinalized(false);
  }

  function finalizeTerms() {
    setError("");
    if (!memberId) {
      setError("ابتدا عضو را انتخاب کنید.");
      return;
    }
    if (!(principalNum > 0)) {
      setError("اصل وام باید عددی بزرگ‌تر از صفر باشد.");
      return;
    }
    if (!(monthsNum > 0)) {
      setError("تعداد اقساط (ماه) باید عددی بزرگ‌تر از صفر باشد.");
      return;
    }
    setFinalized(true);
    setStep(3);
  }

  async function submitFinal() {
    setError("");
    if (!finalized) {
      setError("ابتدا شرایط وام را در مرحلهٔ توضیحات نهایی کنید.");
      return;
    }
    if (!deposit.day.trim() || !jalaliToDate(deposit.day.trim())) {
      setError("روز واریز را شمسی و به شکل ۱۴۰۵/۰۹/۰۵ وارد کنید.");
      return;
    }
    if (!firstDue.trim()) {
      setError("تاریخ اولین قسط الزامی است.");
      return;
    }
    setBusy(true);
    try {
      const attachment =
        deposit.kind === "image" && deposit.image
          ? { kind: "image" as const, data: deposit.image, name: deposit.imageName }
          : deposit.kind === "text" && deposit.text.trim()
            ? { kind: "text" as const, data: deposit.text }
            : undefined;
      const response = await fetch("/api/bank/loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // جلسهٔ ۱۱۱ — با fixedMember وام همیشه برای همان عضو ثبت می‌شود
          memberId: fixedMember ? fixedMember.id : memberId,
          principal: principalNum,
          interestAmount: interestNum,
          interestMode,
          installmentCount: monthsNum,
          firstDue: firstDue.trim(),
          scheduleMode,
          manualText,
          note: note.trim(),
          deposit: {
            day: deposit.day.trim(),
            attachment,
            note: deposit.note.trim(),
          },
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "ثبت وام ناموفق بود.");
        return;
      }
      onDone();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  const stepTitles = [
    { icon: "💵", title: "مبلغ وام" },
    { icon: "🗓️", title: "مدت بازپرداخت (ماه)" },
    { icon: "📝", title: "توضیحات و نهایی کردن شرایط" },
    { icon: "🏦", title: "ثبت واریز و جدول اقساط" },
  ];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 3) void submitFinal();
      }}
      className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950"
    >
      {/* آیکون هر استپ بالای برچسبش — نوار استپ بالای محتوا */}
      <StepStepper
        steps={WIZARD_STEPS}
        current={step}
        onStepClick={(i) => {
          setError("");
          // استپ ثبت واریز فقط پس از نهایی شدن شرایط باز می‌شود
          if (i <= 2 || finalized) setStep(i);
        }}
      />

      <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
        <h3 className="text-sm font-medium">
          <span className="mr-1">{stepTitles[step].icon}</span>
          {stepTitles[step].title}
          {!finalized && step === 3 && (
            <span className="mr-2 rounded-lg border border-amber-200 px-2 py-0.5 text-[11px] font-normal text-amber-700 dark:border-amber-900 dark:text-amber-400">
              شرایط نهایی نشده — از مرحلهٔ توضیحات «نهایی کردن» را بزنید
            </span>
          )}
        </h3>

        {step === 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {fixedMember ? (
              /* جلسهٔ ۱۱۱ — از پروندهٔ عضو: انتخاب‌گر جای خود را به نمایش نام عضو می‌دهد */
              <div className="space-y-1 text-xs text-zinc-500">
                عضو
                <div
                  className={`${inputClass} w-full bg-zinc-50 font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-200`}
                >
                  {fixedMember.name}
                </div>
              </div>
            ) : (
              <label className="space-y-1 text-xs text-zinc-500">
                عضو *
                <select
                  value={memberId}
                  onChange={(e) => updateBeforeFinalize(setMemberId, e.target.value)}
                  required
                  className={`${inputClass} w-full`}
                >
                  <option value="">انتخاب عضو…</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="space-y-1 text-xs text-zinc-500">
              اصل وام (تومان) *
              <AmountInput
                value={principal}
                onChange={(next) => updateBeforeFinalize(setPrincipal, next)}
                inputClass={`${inputClass} w-full`}
                placeholder="۱۰٬۰۰۰٬۰۰۰"
                required
              />
            </label>
            <label className="space-y-1 text-xs text-zinc-500">
              سود وام (تومان)
              <AmountInput
                value={interestAmount}
                onChange={(next) => updateBeforeFinalize(setInterestAmount, next)}
                inputClass={`${inputClass} w-full`}
                placeholder="۰ = بدون سود"
              />
            </label>
            <label className="space-y-1 text-xs text-zinc-500">
              حالت سود
              <select
                value={interestMode}
                onChange={(e) =>
                  updateBeforeFinalize(
                    setInterestMode,
                    e.target.value as "beginning" | "end",
                  )
                }
                className={`${inputClass} w-full`}
              >
                <option value="end">اضافه به انتها (به کل بدهی اضافه می‌شود)</option>
                <option value="beginning">کسر از ابتدا (از اصل وام کسر می‌شود)</option>
              </select>
            </label>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-3">
            <label className="block space-y-1 text-xs text-zinc-500">
              تعداد اقساط (ماه) *
              <input
                type="number"
                min={1}
                step={1}
                value={months}
                onChange={(e) => updateBeforeFinalize(setMonths, e.target.value)}
                required
                className={`${inputClass} w-full sm:w-1/2`}
              />
            </label>
            {monthsNum > 0 && principalNum > 0 && (
              <p className="rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                قسط ماهانه ≈ {toMoney(Math.round(totals.totalAmount / monthsNum))} · کل
                بازپرداخت {toMoney(totals.totalAmount)} · پرداختی به عضو{" "}
                {toMoney(totals.disbursedAmount)}
              </p>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <label className="block space-y-1 text-xs text-zinc-500">
              توضیحات وام
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="شرح وام، توافق‌ها و نکات مدیر…"
                className={`${inputClass} w-full`}
              />
            </label>
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              <h4 className="mb-1 font-medium text-zinc-600 dark:text-zinc-300">
                خلاصهٔ شرایط برای نهایی شدن
              </h4>
              <p>
                عضو: {members.find((m) => m.id === memberId)?.name ?? "—"} · اصل{" "}
                {toMoney(principalNum)} · سود {toMoney(interestNum)} (
                {interestMode === "beginning" ? "کسر از ابتدا" : "اضافه به انتها"}) ·{" "}
                {monthsNum > 0 ? `${faNum(monthsNum)} قسط ماهانه` : "تعداد اقساط ناقص"} · کل
                بازپرداخت {toMoney(totals.totalAmount)}
              </p>
            </div>
            <button
              type="button"
              onClick={finalizeTerms}
              disabled={busy}
              className="rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500 dark:text-white"
            >
              {finalized ? "شرایط نهایی شد ✓ — رفتن به ثبت واریز" : "نهایی کردن شرایط وام"}
            </button>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <DepositFields
              value={deposit}
              onChange={(next) => setDeposit(next)}
              onError={setError}
              inputClass={inputClass}
            />
            <label className="block space-y-1 text-xs text-zinc-500">
              تاریخ اولین قسط شمسی *
              <input
                value={firstDue}
                onChange={(e) => setFirstDue(e.target.value)}
                placeholder="۱۴۰۵/۰۸/۲۷"
                dir="ltr"
                required
                className={`${inputClass} w-full text-left`}
              />
            </label>
            <div className="space-y-1 text-xs text-zinc-500">
              تقویم شمسی — انتخاب تاریخ اولین قسط
              <JalaliCalendar
                value={firstDue}
                onChange={(iso) => setFirstDue(isoToJalaliText(iso))}
              />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                ثبت بقیهٔ اقساط
              </p>
              <label className="block space-y-1 text-xs text-zinc-500">
                حالت جدول اقساط
                <select
                  value={scheduleMode}
                  onChange={(e) =>
                    setScheduleMode(e.target.value as "auto" | "manual")
                  }
                  className={`${inputClass} w-full sm:w-1/2`}
                >
                  <option value="auto">خودکار (اقساط مساوی، قسط آخر مابقی)</option>
                  <option value="manual">دستی (مبلغ‌ها را خودم می‌دهم)</option>
                </select>
              </label>
              {scheduleMode === "manual" && (
                <label className="block space-y-1 text-xs text-zinc-500">
                  مبلغ اقساط دستی (با کاما یا خط جدید — جمع باید دقیقاً کل بدهی شود)
                  <textarea
                    rows={3}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    placeholder="۲٬۰۰۰٬۰۰۰، ۲٬۰۰۰٬۰۰۰، ۲٬۰۰۰٬۰۰۰…"
                    className={`${inputClass} w-full`}
                  />
                  {manualAmounts(manualText).length > 0 && (
                    <span className="block text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
                      جمع مبلغ‌ها: {toMoney(manualAmounts(manualText).reduce((a, b) => a + b, 0))} (
                      {faNum(manualAmounts(manualText).length)} قسط) — به حروف:{" "}
                      {amountToPersianWords(manualAmounts(manualText).reduce((a, b) => a + b, 0))}{" "}
                      تومان
                    </span>
                  )}
                </label>
              )}
            </div>
            {preview && (
              <div className="space-y-1 rounded-2xl border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
                <h4 className="text-xs font-medium text-zinc-500">
                  جدول کامل اقساط ({preview.schedule ? faNum(preview.schedule.length) : "—"} قسط)
                </h4>
                {preview.error ? (
                  <p className="text-xs text-red-600 dark:text-red-400">{preview.error}</p>
                ) : preview.schedule ? (
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-right text-xs">
                      <thead className="sticky top-0 bg-zinc-100 text-zinc-500 dark:bg-zinc-800">
                        <tr>
                          <th className="px-2 py-1.5 font-medium">قسط</th>
                          <th className="px-2 py-1.5 font-medium">مبلغ</th>
                          <th className="px-2 py-1.5 font-medium">سررسید</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.schedule.map((inst) => (
                          <tr key={inst.id} className="border-t border-zinc-200 dark:border-zinc-800">
                            <td className="px-2 py-1.5">{faNum(inst.number)}</td>
                            <td className="px-2 py-1.5">{toMoney(inst.amount)}</td>
                            <td className="px-2 py-1.5">{faDate(inst.dueAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">
                    تعداد اقساط و تاریخ اولین قسط را کامل کنید تا همهٔ سررسیدها ساخته شود.
                  </p>
                )}
              </div>
            )}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
              ثبت نهایی یعنی: وام + رکورد واریز + همهٔ اقساط با سررسیدها یکجا ذخیره
              می‌شود. کل بازپرداخت {toMoney(totals.totalAmount)} — روز واریز{" "}
              {deposit.day || "—"}
            </div>
          </div>
        )}

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex flex-wrap gap-2">
          {step > 0 && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setStep(step - 1);
              }}
              className="rounded-xl border border-zinc-200 px-4 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:text-zinc-300"
            >
              مرحلهٔ قبل
            </button>
          )}
          {step < 2 && (
            <button
              type="button"
              onClick={() => {
                setError("");
                if (step === 0 && !(principalNum > 0)) {
                  setError("اصل وام باید عددی بزرگ‌تر از صفر باشد.");
                  return;
                }
                if (step === 1 && !(monthsNum > 0)) {
                  setError("تعداد اقساط (ماه) باید عددی بزرگ‌تر از صفر باشد.");
                  return;
                }
                setStep(step + 1);
              }}
              className="rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-sm text-white dark:bg-primary-500 dark:text-white"
            >
              مرحلهٔ بعد
            </button>
          )}
          {step === 3 && (
            <button
              type="submit"
              disabled={busy || !finalized}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {busy ? "در حال ثبت…" : "ثبت نهایی وام و اقساط"}
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-zinc-200 px-4 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:text-zinc-300"
          >
            بستن
          </button>
        </div>
      </div>
    </form>
  );
}
