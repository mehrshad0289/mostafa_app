import { requireAdmin } from "@/lib/auth";
import { addMemberHistoryEntry, deleteMemberHistoryEntry } from "@/lib/db";
import { parseAmount } from "@/lib/bank";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** ثبت رکورد سوابق دستی برای عضو — فقط مدیر (جلسه ۷۹) */
export async function POST(request: Request, context: RouteContext) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { id } = await context.params;
  let body: {
    at?: unknown;
    category?: unknown;
    title?: unknown;
    amount?: unknown;
    note?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "ورودی نامعتبر است." }, { status: 400 });
  }

  const category =
    body.category === "loan" ||
    body.category === "settlement" ||
    body.category === "other"
      ? body.category
      : "share";

  // مبلغ اختیاری است — رشتهٔ فارسی‌رقم هم با parseAmount پذیرفته می‌شود
  const amount =
    body.amount === undefined || body.amount === null || body.amount === ""
      ? null
      : parseAmount(body.amount as string | number);

  try {
    const entry = await addMemberHistoryEntry(id, {
      at: typeof body.at === "string" ? body.at : "",
      category,
      title: typeof body.title === "string" ? body.title : "",
      amount,
      note: typeof body.note === "string" ? body.note : "",
    });
    return Response.json({ entry }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "ثبت سوابق ناموفق بود." },
      { status: 400 },
    );
  }
}

/** حذف یک رکورد سوابق عضو — فقط مدیر (جلسه ۷۹) */
export async function DELETE(request: Request, context: RouteContext) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const entryId = searchParams.get("entryId")?.trim() ?? "";
  if (!entryId) {
    return Response.json(
      { error: "شناسه رکورد سوابق (entryId) لازم است." },
      { status: 400 },
    );
  }
  const ok = await deleteMemberHistoryEntry(id, entryId);
  if (!ok) {
    return Response.json({ error: "رکورد سوابق پیدا نشد." }, { status: 404 });
  }
  return Response.json({ ok: true });
}
