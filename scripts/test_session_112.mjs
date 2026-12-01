// تست جلسهٔ ۱۱۲ — «اعلان‌های برنامه روی صفحهٔ اصلی گوشی + کارت مبلغ وام خانهٔ یوزر»
// سطح سرور: نقطهٔ سبک /api/member/poll سه منبع (بررسی درخواست‌ها، پیام مدیر،
// اعلان‌های رویدادی ثبت مستقیم وام/پرداخت سهام) را تجمیع می‌کند و stateless است؛
// ثبت مستقیم وام و پرداخت سهام از پنل ادمین برای کاربرِ همان عضو اعلان رویدادی
// می‌سازد (memberEvents در jsonb تنظیمات — بدون مایگریشن)؛ POST زنگوله همهٔ
// اعلان‌ها را خوانده‌شده می‌کند و count صفر می‌شود؛ poll برای ادمین ۴۰۳ می‌دهد.
// اجرا:
//   npm run build && npx next start -p 3122 &   سپس:   node scripts/test_session_112.mjs
// انتهای تست data/db.json به حالت اول برمی‌گردد (تست آلوده‌ای باقی نمی‌ماند).
import { readFileSync, writeFileSync } from "node:fs";

const PASS = { n: 0 };
const FAIL = { n: 0 };
function chk(name, cond, extra = "") {
  if (cond) {
    PASS.n++;
    console.log(`PASS  ${name}`);
  } else {
    FAIL.n++;
    console.log(`FAIL  ${name}  ${extra}`);
  }
}

const BASE = process.env.BASE_URL ?? "http://localhost:3122";
const DATA_FILE = process.env.FAMBANK_DATA ?? `${process.cwd()}/data/db.json`;
const ORIGINAL = readFileSync(DATA_FILE, "utf8");

async function api(path, init = {}, cookie = null) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  return { status: res.status, body, headers: res.headers };
}

function cookieOf(res) {
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function main() {
  console.log("== تست سرور جلسهٔ ۱۱۲ (اعلان‌های APK + memberEvents) ==");

  // ورود ادمین
  let adminCookie = "";
  for (const password of ["", "Admin@12345"]) {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password }),
    });
    adminCookie = cookieOf(login);
    if (login.status === 200 && adminCookie) break;
  }
  chk("ورود ادمین موفق", !!adminCookie);

  // ثبت‌نام عمومی یک کاربر تازه + تایید ادمین (بدون دست‌زدن به اعضای واقعی)
  const stamp = Date.now().toString(36);
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username: `${stamp}a`,
      password: "Test@123",
      fullName: "کاربر تست جلسه ۱۱۲",
      phone: "091200011292",
    }),
  });
  chk("ثبت‌نام عمومی ۲۰۱", reg.status === 201, JSON.stringify(reg.body));
  const regs = await api("/api/admin/registrations", {}, adminCookie);
  const entry = (regs.body?.pending ?? []).find((e) => e.username === `${stamp}a`);
  chk("درخواست ثبت‌نام در انتظار است", !!entry);
  const approve = await api(
    "/api/admin/registrations",
    { method: "POST", body: JSON.stringify({ userId: entry.userId, action: "approve" }) },
    adminCookie,
  );
  chk("تایید ثبت‌نام ۲۰۰", approve.status === 200, JSON.stringify(approve.body));
  const users1 = (await api("/api/admin/users", {}, adminCookie)).body?.users ?? [];
  const user = users1.find((u) => u.username === `${stamp}a`);
  chk("کاربر تازه فعال با memberId", !!user?.active && typeof user?.memberId === "string" && !!user.memberId);

  // ورود عضو
  const mLogin = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: `${stamp}a`, password: "Test@123" }),
  });
  const memberCookie = cookieOf(mLogin);
  chk("ورود عضو موفق", mLogin.status === 200 && !!memberCookie);

  // poll قبل از هر رویدادی — صفر
  const poll0 = await api("/api/member/poll?since=2020-01-01T00:00:00.000Z", {}, memberCookie);
  chk("poll خالی اولیه: count=0 و newest=null", poll0.status === 200 && poll0.body.count === 0 && poll0.body.newest === null, JSON.stringify(poll0.body));
  chk("poll serverTime دارد", typeof poll0.body.serverTime === "string" && poll0.body.serverTime.length > 0);

  // poll برای ادمین ممنوع است
  const pollAdmin = await api("/api/member/poll?since=2020-01-01T00:00:00.000Z", {}, adminCookie);
  chk("poll برای ادمین ۴۰۳", pollAdmin.status === 403);

  // ۱) ثبت مستقیم وام از پنل ادمین → اعلان رویدادی «وام جدید»
  const t0 = new Date().toISOString();
  const loan = await api(
    "/api/bank/loans",
    {
      method: "POST",
      body: JSON.stringify({
        memberId: user.memberId,
        principal: 5_000_000,
        interestAmount: 0,
        installmentCount: 4,
        firstDue: "1405/10/15",
        scheduleMode: "auto",
        note: "تست جلسه ۱۱۲",
      }),
    },
    adminCookie,
  );
  chk("POST وام ادمین ۲۰۱", loan.status === 201, JSON.stringify(loan.body));
  const poll1 = await api(`/api/member/poll?since=${encodeURIComponent(t0)}`, {}, memberCookie);
  chk(
    "poll بعد از وام: newest=«وام جدید برای شما ثبت شد»",
    poll1.status === 200 &&
      poll1.body.count >= 1 &&
      poll1.body.newest?.title === "وام جدید برای شما ثبت شد" &&
      String(poll1.body.newest?.body ?? "").includes("تومان"),
    JSON.stringify(poll1.body),
  );
  const notif1 = await api("/api/member/notifications", {}, memberCookie);
  const ev = notif1.body?.events ?? [];
  chk(
    "زنگوله: events شامل وام با kind=loan و count شامل آن",
    notif1.status === 200 && ev.length >= 1 && ev[0].kind === "loan" && notif1.body.count >= 1,
    JSON.stringify({ count: notif1.body?.count, events: ev.slice(0, 2) }),
  );

  // ۲) ثبت مستقیم پرداخت سهام → اعلان «پرداخت سهام شما ثبت شد»
  const t1 = new Date().toISOString();
  const dep = await api(
    "/api/bank/deposits",
    {
      method: "POST",
      body: JSON.stringify({
        type: "share",
        memberId: user.memberId,
        amount: 400_000,
        periodKey: "1405/09",
        title: "پرداخت سهام تست ۱۱۲",
      }),
    },
    adminCookie,
  );
  chk("POST پرداخت سهام ادمین ۲۰۱", dep.status === 201, JSON.stringify(dep.body));
  const poll2 = await api(`/api/member/poll?since=${encodeURIComponent(t1)}`, {}, memberCookie);
  chk(
    "poll بعد از سهام: newest=«پرداخت سهام شما ثبت شد»",
    poll2.status === 200 && poll2.body.count >= 1 && poll2.body.newest?.title === "پرداخت سهام شما ثبت شد",
    JSON.stringify(poll2.body),
  );

  // ۳) پیام مدیر → «پیام جدید از مدیر»
  const t2 = new Date().toISOString();
  const msg = await api(
    "/api/admin/messages",
    { method: "POST", body: JSON.stringify({ text: "پیام تست اعلان جلسه ۱۱۲", recipients: "all" }) },
    adminCookie,
  );
  chk("POST پیام مدیر ۲۰۱", msg.status === 201, JSON.stringify(msg.body));
  const poll3 = await api(`/api/member/poll?since=${encodeURIComponent(t2)}`, {}, memberCookie);
  chk(
    "poll بعد از پیام: newest=«پیام جدید از مدیر»",
    poll3.status === 200 && poll3.body.newest?.title === "پیام جدید از مدیر",
    JSON.stringify(poll3.body),
  );

  // ۴) poll stateless است — since بعد از همه → صفر
  const tAfter = new Date(Date.now() + 1000).toISOString();
  const poll4 = await api(`/api/member/poll?since=${encodeURIComponent(tAfter)}`, {}, memberCookie);
  chk("poll stateless: since تازه → count=0", poll4.status === 200 && poll4.body.count === 0);

  // ۵) باز کردن زنگوله (POST) → همهٔ اعلان‌ها خوانده‌شده
  const seen = await api("/api/member/notifications", { method: "POST" }, memberCookie);
  chk("POST بازدید زنگوله ۲۰۰", seen.status === 200, JSON.stringify(seen.body));
  const notif2 = await api("/api/member/notifications", {}, memberCookie);
  chk(
    "بعد از بازدید: count=0 و events خالی",
    notif2.status === 200 && notif2.body.count === 0 && (notif2.body.events ?? []).length === 0,
    JSON.stringify(notif2.body),
  );

  console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
  if (FAIL.n > 0) process.exitCode = 1;
}

try {
  await main();
} finally {
  writeFileSync(DATA_FILE, ORIGINAL, "utf8");
  console.log("data/db.json به حالت اول برگشت");
}
