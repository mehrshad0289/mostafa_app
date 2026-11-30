import { requireAdmin, requireUser } from "@/lib/auth";
import { createBankLoan, getBank } from "@/lib/db";
import type { BankLoan } from "@/lib/db";

const LOAN_STATUSES: BankLoan["status"][] = ["active", "paid", "cancelled"];

export async function GET(request: Request) {
  const guard = await requireUser();
  if ("error" in guard) return guard.error;
  const { searchParams } = new URL(request.url);
  const memberId = searchParams.get("memberId");
  const status = searchParams.get("status") as BankLoan["status"] | null;
  const bank = await getBank();
  let loans = bank.loans;
  // عضو عادی فقط وام‌های خودش را می‌بیند؛ memberId کوئری نادیده گرفته می‌شود
  if (guard.user.role === "member") {
    const scopeId = guard.user.memberId ?? "__none__";
    loans = loans.filter((l) => l.memberId === scopeId);
  } else if (memberId) {
    loans = loans.filter((l) => l.memberId === memberId);
  }
  if (status && LOAN_STATUSES.includes(status)) {
    loans = loans.filter((l) => l.status === status);
  }
  return Response.json(loans);
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const body = (await request.json()) as {
    memberId?: string;
    principal?: number;
    interestAmount?: number | string;
    interestMode?: string;
    installmentCount?: number;
    firstDue?: string;
    scheduleMode?: string;
    manualText?: string;
    note?: string;
    deposit?: {
      day?: string;
      attachment?: { kind?: string; data?: string; name?: string };
      note?: string;
    };
  };

  const memberId = body.memberId?.trim() ?? "";
  if (!memberId) {
    return Response.json({ error: "برای ثبت وام باید عضو انتخاب شود." }, { status: 400 });
  }
  const bank = await getBank();
  if (!bank.members.some((m) => m.id === memberId)) {
    return Response.json({ error: "عضو انتخاب‌شده پیدا نشد." }, { status: 400 });
  }
  const principal = Number(body.principal);
  if (!Number.isFinite(principal) || principal <= 0) {
    return Response.json(
      { error: "اصل وام باید عددی بزرگ‌تر از صفر باشد." },
      { status: 400 },
    );
  }
  const interestAmount =
    body.interestAmount === undefined || body.interestAmount === ""
      ? 0
      : Number(body.interestAmount);
  if (!Number.isFinite(interestAmount) || interestAmount < 0) {
    return Response.json(
      { error: "سود وام باید عددی بزرگ‌تر یا مساوی صفر باشد." },
      { status: 400 },
    );
  }
  if (
    body.interestMode !== undefined &&
    body.interestMode !== "beginning" &&
    body.interestMode !== "end"
  ) {
    return Response.json(
      { error: "حالت سود باید یکی از مقادیر beginning یا end باشد." },
      { status: 400 },
    );
  }
  const installmentCount = Math.floor(Number(body.installmentCount));
  if (!Number.isFinite(installmentCount) || installmentCount <= 0) {
    return Response.json(
      { error: "تعداد اقساط باید عددی بزرگ‌تر از صفر باشد." },
      { status: 400 },
    );
  }
  if (!body.firstDue?.trim()) {
    return Response.json(
      { error: "تاریخ اولین قسط الزامی است." },
      { status: 400 },
    );
  }

  try {
    // جلسه ۸۲ — پیوست واریز: عکس (هر فرمت image/*) یا متن؛ فقط وقتی معتبر پاس می‌شود
    let deposit: Parameters<typeof createBankLoan>[0]["deposit"];
    const rawDeposit = body.deposit;
    if (rawDeposit && typeof rawDeposit === "object" && rawDeposit.day?.trim()) {
      const rawAtt = rawDeposit.attachment;
      let attachment: NonNullable<typeof deposit>["attachment"];
      if (rawAtt && typeof rawAtt === "object" && typeof rawAtt.data === "string" && rawAtt.data.trim()) {
        if (rawAtt.kind === "text") {
          attachment = { kind: "text", data: rawAtt.data };
        } else if (rawAtt.data.startsWith("data:image/")) {
          attachment = { kind: "image", data: rawAtt.data, name: rawAtt.name };
        } else {
          return Response.json(
            { error: "فایل واریز معتبر نیست؛ عکس (هر فرمت) یا متن قابل ثبت است." },
            { status: 400 },
          );
        }
      }
      deposit = {
        day: rawDeposit.day.trim(),
        attachment,
        note: rawDeposit.note,
      };
    }
    const loan = await createBankLoan({
      memberId,
      principal,
      interestAmount,
      interestMode: body.interestMode === "beginning" ? "beginning" : "end",
      installmentCount,
      firstDue: body.firstDue.trim(),
      scheduleMode: body.scheduleMode === "manual" ? "manual" : "auto",
      manualText: body.manualText,
      note: body.note,
      deposit,
    });
    return Response.json(loan, { status: 201 });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "ثبت وام ناموفق بود." },
      { status: 400 },
    );
  }
}
