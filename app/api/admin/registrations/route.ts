import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listRegistrations, reviewRegistration } from "@/lib/db";

/**
 * جلسهٔ ۸۴ — درخواست‌های ثبت‌نام عمومی برای ادمین:
 * GET  → { pending, reviewed } فهرست در انتظار تأیید + بررسی‌شده‌ها
 * POST → { userId, action: "approve" | "reject" } تایید یا رد؛ پس از تایید
 *        کاربر می‌تواند وارد شود و پس از رد، ورودش با پیام «رد شده» بسته است.
 */
export async function GET() {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { pending, reviewed } = await listRegistrations();
  return NextResponse.json({ pending, reviewed });
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  let body: { userId?: unknown; action?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "ورودی نامعتبر است." }, { status: 400 });
  }
  if (typeof body.userId !== "string" || !body.userId) {
    return NextResponse.json({ error: "شناسه کاربر لازم است." }, { status: 400 });
  }
  if (body.action !== "approve" && body.action !== "reject") {
    return NextResponse.json(
      { error: "action باید approve یا reject باشد." },
      { status: 400 },
    );
  }
  try {
    // جلسهٔ ۱۱۸ — اگر عضوِ هم‌نامِ موجود از قبل بود، حساب به همان وصل می‌شود و رکورد
    // تکراری ساخته نمی‌شود؛ پیام هم باید همین را بگوید.
    const { user, createdMember, linkedExisting } = await reviewRegistration(body.userId, body.action);
    const message =
      body.action === "approve"
        ? createdMember
          ? linkedExisting
            ? `ثبت‌نام «${user.fullName || user.username}» تأیید شد — حساب فعال است و می‌تواند وارد شود؛ به عضوِ موجود «${createdMember.name}» وصل شد و رکورد تکراری ساخته نشد.`
            : `ثبت‌نام «${user.fullName || user.username}» تأیید شد — حساب فعال است و می‌تواند وارد شود؛ رکورد عضو «${createdMember.name}» به فهرست اعضا اضافه شد.`
          : `ثبت‌نام «${user.fullName || user.username}» تأیید شد — حساب فعال است و می‌تواند وارد شود.`
        : `درخواست ثبت‌نام «${user.fullName || user.username}» رد شد.`;
    const { pending, reviewed } = await listRegistrations();
    return NextResponse.json({ ok: true, message, pending, reviewed });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "بررسی درخواست ناموفق بود." },
      { status: 400 },
    );
  }
}
