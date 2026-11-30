import { requireAdmin } from "@/lib/auth";
import { addBankLoanPayment, deleteBankLoanPayment } from "@/lib/db";
import { jalaliToDate, loanRemaining } from "@/lib/bank";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { id } = await context.params;
  const body = (await request.json()) as {
    amount?: number;
    paidAt?: string;
    note?: string;
    receipt?: string;
    receiptText?: string;
  };

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return Response.json(
      { error: "مبلغ پرداخت باید عددی بزرگ‌تر از صفر باشد." },
      { status: 400 },
    );
  }

  // جلسه ۷۹ — رسید عکس‌دار اختیاری برای پرداخت مستقیم مدیر (data URL با سقف حدود ۲ مگابایت)
  const receipt = typeof body.receipt === "string" ? body.receipt : "";
  // جلسه ۸۲ — پیوست متنی اختیاری (متن رسید تا ۴۰۰۰ نویسه)؛ کنار یا به‌جای عکس
  const receiptText = typeof body.receiptText === "string" ? body.receiptText : "";

  let paidAt = new Date().toISOString();
  if (body.paidAt?.trim()) {
    // جلسه ۷۸ — اول شمسی پارس می‌شود: new Date متن شمسی لاتین‌رقم (مثل 1405/09/05) را
    // به‌اشتباه میلادیِ سال ۱۴۰۵ می‌پارسد و تاریخ ذخیره‌شده خرج می‌شود. jalaliToDate فقط
    // الگوی عددی خالص با سال ۱۳۰۰..۱۵۰۰ را می‌گیرد؛ ISO میلادی (دارای T یا سال 20xx)
    // به آن نمی‌خورد و مسیر new Date می‌رود.
    const jalali = jalaliToDate(body.paidAt.trim());
    if (jalali) {
      paidAt = jalali.toISOString();
    } else {
      const direct = new Date(body.paidAt.trim());
      if (!Number.isNaN(direct.getTime())) {
        paidAt = direct.toISOString();
      } else {
        return Response.json(
          { error: "تاریخ پرداخت معتبر نیست (میلادی ISO یا شمسی ۱۴۰۵/۰۸/۲۷)." },
          { status: 400 },
        );
      }
    }
  }

  // جلسه ۷۹ — رسید نامعتبر و سایر خطاهای اعتبارسنجی به‌صورت ۴۰۰ با پیام واضح برمی‌گردند
  let result;
  try {
    result = await addBankLoanPayment(id, {
      amount,
      paidAt,
      note: body.note,
      receipt,
      receiptText,
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "ثبت پرداخت ناموفق بود." },
      { status: 400 },
    );
  }
  if (!result) {
    return Response.json({ error: "وام پیدا نشد." }, { status: 404 });
  }

  return Response.json({
    payment: result.payment,
    loan: result.loan,
    status: result.loan.status,
    remaining: loanRemaining(result.loan),
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const paymentId = searchParams.get("paymentId")?.trim() ?? "";
  if (!paymentId) {
    return Response.json(
      { error: "شناسه پرداخت (paymentId) لازم است." },
      { status: 400 },
    );
  }

  const result = await deleteBankLoanPayment(id, paymentId);
  if (!result) {
    return Response.json({ error: "پرداخت پیدا نشد." }, { status: 404 });
  }

  return Response.json({
    ok: true,
    status: result.loan.status,
    remaining: loanRemaining(result.loan),
  });
}
