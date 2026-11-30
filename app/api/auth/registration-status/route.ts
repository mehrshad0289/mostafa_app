import { NextResponse } from "next/server";
import { getRegistrationStatusByUsername } from "@/lib/db";

/**
 * جلسهٔ ۹۰ — وضعیت ثبت‌نام عمومی برای جعبهٔ «وضعیت ثبت‌نام» پایین صفحهٔ ورود:
 * وقتی ادمین درخواست ثبت‌نام را تأیید یا رد می‌کند، خودِ عضو بدون احراز هویت
 * می‌تواند با نام کاربری‌اش نتیجه را ببیند (در انتظار / تأییدشده / ردشده).
 * GET ?username=... → { status: "pending" | "approved" | "rejected" | "unknown" }
 * هیچ دادهٔ دیگری (نام، تلفن، وضعیت حساب) برگردانده نمی‌شود؛ برای نام کاربری
 * ناموجود یا حساب‌های خارج از چرخهٔ ثبت‌نام عمومی هم فقط «unknown» می‌آید.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const username = url.searchParams.get("username") ?? "";
  if (typeof username !== "string" || !username.trim()) {
    return NextResponse.json(
      { error: "نام کاربری لازم است." },
      { status: 400 },
    );
  }
  const status = await getRegistrationStatusByUsername(username);
  return NextResponse.json({
    status:
      status === "pending" || status === "approved" || status === "rejected"
        ? status
        : "unknown",
  });
}
