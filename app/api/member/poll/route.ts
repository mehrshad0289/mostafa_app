import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import {
  getMemberEventsForPoll,
  getMemberMessages,
  getMemberNotifications,
} from "@/lib/db";

/**
 * GET /api/member/poll?since=ISO — نقطهٔ سبک اعلان برای اپ اندروید (جلسهٔ ۱۱۲).
 *
 * پوستهٔ APK (PollReceiver) هر چند دقیقه یک‌بار با کوکی نشستِ همین اپ این نقطه
 * را صدا می‌زند؛ اگر مورد جدیدی بعد از since باشد، اپ اعلان سیستم روی صفحهٔ
 * اصلی گوشی می‌سازد («امکان امدن اعلان‌های برنامه بر روی صفحه اصلی گوشی»).
 *
 * سه منبع تجمیع می‌شود:
 *  ۱) نتیجهٔ بررسی درخواست‌های عضو (تأیید/رد تسهیلات، سهام، قسط)
 *  ۲) پیام خوانده‌نشدهٔ مدیر خطاب به عضو
 *  ۳) اعلان‌های رویدادی (ثبت مستقیم وام/پرداخت سهام از پنل مدیر — memberEvents)
 *
 * کاملاً stateless است: هیچ نشانگری سمت سرور ثبت نمی‌شود؛ since را اپ خودش در
 * SharedPreferences نگه می‌دارد. مسیر خواندنِ درون‌اپ همین مانیفستِ داده از
 * پنل زنگوله می‌آید، پس این نقطه هیچ چیز را «خوانده‌شده» علامت نمی‌زند.
 */

const KIND_LABELS: Record<string, string> = {
  loan: "تسهیلات",
  share: "پرداخت سهام",
  installment: "پرداخت قسط",
};

type Candidate = { title: string; body: string; at: string };

export async function GET(request: Request) {
  const guard = await requireUser();
  if ("error" in guard) return guard.error;
  if (guard.user.role !== "member") {
    return NextResponse.json({ error: "این بخش فقط برای کاربران عضو است." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const sinceRaw = searchParams.get("since") ?? "";
  const parsed = Date.parse(sinceRaw);
  const since = Number.isNaN(parsed) ? "" : new Date(parsed).toISOString();
  const now = new Date().toISOString();

  const candidates: Candidate[] = [];

  // ۱) نتیجهٔ بررسی درخواست‌ها (فقط موارد تازهٔ بعد از since برای اعلان سیستم)
  const notifs = await getMemberNotifications(guard.user);
  for (const n of notifs.items) {
    if (since && n.reviewedAt <= since) continue;
    candidates.push({
      title: n.status === "approved" ? "درخواست شما تأیید شد" : "درخواست شما رد شد",
      body: `${KIND_LABELS[n.kind] ?? "درخواست"} — مبلغ ${n.amount.toLocaleString("fa-IR")} تومان`,
      at: n.reviewedAt,
    });
  }

  // ۲) پیام خوانده‌نشدهٔ مدیر خطاب به این عضو
  const messages = await getMemberMessages(guard.user);
  for (const m of messages.fromAdmin) {
    if (m.readBy[guard.user.id]) continue;
    if (since && m.createdAt <= since) continue;
    const text = m.text.trim();
    candidates.push({
      title: "پیام جدید از مدیر",
      body: text.length > 120 ? `${text.slice(0, 120)}…` : text,
      at: m.createdAt,
    });
  }

  // ۳) اعلان‌های رویدادی (وام جدید/پرداخت سهام ثبت‌شدهٔ مستقیم مدیر)
  const events = await getMemberEventsForPoll(guard.user.id, since);
  for (const e of events) {
    candidates.push({ title: e.title, body: e.body, at: e.at });
  }

  candidates.sort((a, b) => (a.at < b.at ? 1 : -1));
  return NextResponse.json({
    serverTime: now,
    count: candidates.length,
    newest: candidates[0] ?? null,
  });
}
