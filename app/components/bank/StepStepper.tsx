"use client";

/**
 * نشانگر استپ‌به‌استپ مشترک ویزاردها — آیکون هر مرحله «بالای» برچسب آن رندر
 * می‌شود و نوار کامل بالای محتوای مرحلهٔ جاری می‌نشیند (جلسه ۸۲).
 * راست‌به‌چپ: مرحلهٔ ۱ راست‌ترین آیتم است. مراحل کامل‌شده با ✓ و قابل
 * کلیک برای بازگشت هستند؛ مراحل جلویی فقط پس از نهایی‌شدن قفل‌گشا می‌شوند.
 */
export type WizardStep = {
  /** آیکون مرحله (ایموجی) که بالای برچسب نمایش داده می‌شود */
  icon: string;
  label: string;
};

type StepStepperProps = {
  steps: WizardStep[];
  /** ایندکس مرحلهٔ فعلی از صفر */
  current: number;
  /** مراحل کامل‌شده با کلیک باز می‌شوند؛ بدون این prop فقط نمایش است */
  onStepClick?: (index: number) => void;
};

export default function StepStepper({ steps, current, onStepClick }: StepStepperProps) {
  return (
    <div className="flex items-start">
      {steps.map((step, i) => {
        const done = i < current;
        const active = i === current;
        const clickable = Boolean(onStepClick) && done;
        return (
          <div key={step.label} className="flex flex-1 items-start last:flex-none">
            {i > 0 && (
              <span
                aria-hidden
                className={`mt-5 h-0.5 w-6 shrink-0 rounded-full sm:w-10 ${
                  done || active ? "bg-primary-400" : "bg-zinc-200 dark:bg-zinc-800"
                }`}
              />
            )}
            <button
              type="button"
              disabled={!clickable}
              onClick={() => onStepClick?.(i)}
              className={`flex flex-1 flex-col items-center gap-1 rounded-2xl px-1 py-2 transition-colors ${
                active
                  ? "bg-primary-50 shadow-sm ring-1 ring-primary-200 dark:bg-primary-950/40 dark:ring-primary-900"
                  : ""
              } ${clickable ? "cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900" : "cursor-default"}`}
            >
              <span
                className={`flex size-10 items-center justify-center rounded-full text-lg shadow-sm ${
                  done
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                    : active
                      ? "bg-primary-100 text-primary-700 ring-2 ring-primary-300 dark:bg-primary-900 dark:text-primary-200 dark:ring-primary-600"
                      : "bg-zinc-100 text-zinc-400 dark:bg-zinc-900 dark:text-zinc-600"
                }`}
              >
                {done ? "✓" : step.icon}
              </span>
              <span
                className={`text-center text-[10.5px] font-medium leading-4 sm:text-xs ${
                  active
                    ? "text-primary-700 dark:text-primary-300"
                    : done
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-zinc-400 dark:text-zinc-500"
                }`}
              >
                {step.label}
                <span className="block text-[9px] font-normal text-zinc-400 dark:text-zinc-500">
                  مرحله {i + 1} از {steps.length}
                </span>
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
