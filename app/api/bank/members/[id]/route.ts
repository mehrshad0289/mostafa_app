import { requireAdmin } from "@/lib/auth";
import { deleteBankMember, updateBankMember } from "@/lib/db";
import type { BankMember } from "@/lib/db";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { id } = await context.params;
  const body = (await request.json()) as {
    name?: string;
    shares?: number;
    phone?: string;
    gender?: string;
    note?: string;
    createdAt?: string;
    shareDueExempt?: boolean;
  };

  const patch: Partial<
    Pick<
      BankMember,
      "name" | "shares" | "phone" | "gender" | "note" | "createdAt" | "shareDueExempt"
    >
  > = {};
  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) {
      return Response.json({ error: "نام عضو الزامی است." }, { status: 400 });
    }
    patch.name = name;
  }
  if (body.shares !== undefined) {
    const shares = Number(body.shares);
    if (!Number.isFinite(shares) || shares <= 0) {
      return Response.json(
        { error: "تعداد سهم باید عددی بزرگ‌تر از صفر باشد." },
        { status: 400 },
      );
    }
    patch.shares = shares;
  }
  if (body.gender !== undefined) {
    if (body.gender !== "male" && body.gender !== "female") {
      return Response.json(
        { error: "جنسیت باید یکی از مقادیر male یا female باشد." },
        { status: 400 },
      );
    }
    patch.gender = body.gender;
  }
  if (body.phone !== undefined) {
    patch.phone = body.phone;
  }
  if (body.note !== undefined) {
    patch.note = body.note;
  }
  // جلسهٔ ۹۹ — ویرایش دستی تاریخ عضویت: باید ISO معتبر باشد و در آینده نباشد
  if (body.createdAt !== undefined) {
    const date = new Date(body.createdAt);
    if (Number.isNaN(date.getTime())) {
      return Response.json(
        { error: "تاریخ عضویت نامعتبر است." },
        { status: 400 },
      );
    }
    if (date.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
      return Response.json(
        { error: "تاریخ عضویت نمی‌تواند در آینده باشد." },
        { status: 400 },
      );
    }
    patch.createdAt = date.toISOString();
  }
  // جلسهٔ ۱۰۰ — معافیت از قاعدهٔ «مبلغ ثابت ماهانهٔ سهام» (بولی اختیاری)
  if (body.shareDueExempt !== undefined) {
    if (typeof body.shareDueExempt !== "boolean") {
      return Response.json(
        { error: "مقدار معافیت پرداخت ثابت باید true یا false باشد." },
        { status: 400 },
      );
    }
    patch.shareDueExempt = body.shareDueExempt;
  }

  const member = await updateBankMember(id, patch);
  if (!member) {
    return Response.json({ error: "عضو پیدا نشد." }, { status: 404 });
  }

  return Response.json(member);
}

export async function DELETE(_request: Request, context: RouteContext) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { id } = await context.params;
  const removed = await deleteBankMember(id);

  if (!removed) {
    return Response.json({ error: "عضو پیدا نشد." }, { status: 404 });
  }

  return Response.json({ ok: true });
}
