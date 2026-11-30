"use client";

/**
 * فیلد مبلغ مشترک پروژه (جلسهٔ ۸۳ — به درخواست کاربر: «در تمامی محل هر جا مبلغ
 * واریز شود به طور خودکار جدایی صفر ها انجام شود و به حروف نیز زیرش نوشته شود
 * به تومان»): هنگام تایپ، رقم‌ها با جداکنندهٔ هزارگان فارسی جدا می‌شوند و
 * زیر فیلد، معادل حروفی مبلغ با پسوند «تومان» زنده نوشته می‌شود.
 * قرارداد: والد همان رشتهٔ خام رقم‌ها را نگه می‌دارد (بدون جداکننده) تا
 * parseAmount و منطق قبلی همه‌جا بدون تغییر کار کند؛ نمایش فقط در همین فیلد است.
 */
import { amountToPersianWords } from "@/lib/amount-words";
import { normalizeDigits } from "@/lib/bank";

/** فقط رقم‌ها — ارقام فارسی/عربی نرمال، جداکننده‌ها و فاصله‌ها حذف، صفرهای پیش‌هاید */
function rawDigits(input: string): string {
  return normalizeDigits(input)
    .replace(/[^0-9]/g, "")
    .replace(/^0+(?=\d)/, "");
}

type AmountInputProps = {
  /** رشتهٔ خام رقم‌ها (بدون جداکننده) — همان مقداری که والد در state نگه می‌دارد */
  value: string;
  onChange: (next: string) => void;
  /** کلاس‌های مشترک فیلد پروژه (inputClass هر صفحه) */
  inputClass: string;
  /** کلاس عرض/چیدمان — مثل w-full یا w-48 */
  className?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  name?: string;
};

export default function AmountInput({
  value,
  onChange,
  inputClass,
  className,
  placeholder,
  required,
  disabled,
  name,
}: AmountInputProps) {
  const raw = rawDigits(value);
  const amount = raw ? Number(raw) : 0;
  const display = amount > 0 ? amount.toLocaleString("fa-IR") : "";
  return (
    <span className={`block ${className ?? ""}`}>
      <input
        name={name}
        inputMode="numeric"
        value={display}
        onChange={(e) => onChange(rawDigits(e.target.value))}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        className={inputClass}
      />
      {amount > 0 && (
        <span className="mt-1 block text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
          {amountToPersianWords(amount)} تومان
        </span>
      )}
    </span>
  );
}
