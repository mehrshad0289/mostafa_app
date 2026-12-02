import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getBank, normalizeBankLoanSchedules } from "@/lib/db";
import { jalaliParts, normalizeLoanSchedule } from "@/lib/bank";

/**
 * جلسهٔ ۱۱۵ — نرمال‌سازی سررسیدهای شمسی وام‌ها (به درخواست کاربر: «تاریخ سررسیدهای
 * دقیق بر اساس تقویم شمسی باشد روز مشخصی از ماه»). وام‌های قدیمی با گامِ میلادیِ
 * قبلی ساخته شده بودند و روز سررسیدشان هر ماه جلو می‌رفت (۹ مهر → ۱۰ آبان → ۱۱ دی).
 * این نقطه فقط روزِ قسط‌های پرداخت‌نشده را روی روزِ لنگر شمسی هر وام (روزِ قسط اول)
 * می‌گذارد — سال/ماه شمسی، مبالغ، شمارهٔ قسط و اقساط پرداخت‌شده دست‌نخورده می‌مانند.
 * idempotent است؛ اجرای دوم صفر تغییر می‌دهد.
 *
 * POST body: { dryRun?: boolean }
 *  - dryRun=true: فقط پیش‌نمایش تغییرات بدون نوشتن
 *  - پیش‌فرض (dryRun=false): اجرای واقعی با یک رکورد audit
 */
export async function POST(request: Request) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;

  let dryRun = false;
  try {
    const body = (await request.json()) as { dryRun?: boolean };
    dryRun = body?.dryRun === true;
  } catch {
    // بدنهٔ خالی = اجرای واقعی
  }

  const toJalali = (iso: string): string => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    const p = jalaliParts(date);
    return `${p.year}/${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}`;
  };

  if (dryRun) {
    const bank = await getBank();
    const details: {
      loanId: string;
      memberName: string;
      status: string;
      changes: { number: number; from: string; fromJalali: string; to: string; toJalali: string }[];
    }[] = [];
    let installmentsChanged = 0;
    for (const loan of bank.loans) {
      if (loan.status === "cancelled") continue;
      const res = normalizeLoanSchedule(loan);
      if (!res) continue;
      installmentsChanged += res.changes.length;
      details.push({
        loanId: loan.id,
        memberName: loan.memberName,
        status: loan.status,
        changes: res.changes.map((c) => ({
          number: c.number,
          from: c.from,
          fromJalali: toJalali(c.from),
          to: c.to,
          toJalali: toJalali(c.to),
        })),
      });
    }
    return NextResponse.json({
      dryRun: true,
      loansChecked: bank.loans.length,
      loansChanged: details.length,
      installmentsChanged,
      details,
    });
  }

  const result = await normalizeBankLoanSchedules();
  return NextResponse.json({
    dryRun: false,
    loansChecked: result.loansChecked,
    loansChanged: result.loansChanged,
    installmentsChanged: result.installmentsChanged,
    details: result.details.map((d) => ({
      loanId: d.loanId,
      memberName: d.memberName,
      changes: d.changes.map((c) => ({
        number: c.number,
        from: c.from,
        fromJalali: toJalali(c.from),
        to: c.to,
        toJalali: toJalali(c.to),
      })),
    })),
  });
}
