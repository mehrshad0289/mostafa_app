// تست جلسهٔ ۱۱۴ — «پروندهٔ مالی کامل در پنل اعضا»: سررسید و پرداخت قسط از پروفایل عضو
// + ستون تعداد وام‌های جاری/تسویه‌شدهٔ هر عضو در فهرست اعضا.
// سطح سرور: MemberInstallments از همان POST /api/bank/loans/:id/payments استفاده
// می‌کند که LoansTab به‌کار می‌برد — این تست هر سه مسیر پرداخت را همان‌طور که
// کامپوننت صدا می‌زند ورودی می‌دهد:
//   ۱) پرداخت فوری قسط: { amount: inst.remaining, note: "پرداخت قسط N" }
//   ۲) پرداخت گروهی:   { amount: جمع باقی‌مانده‌ها, note: "پرداخت قسط ۲ تا ۳" }
//   ۳) با جزئیات:      { amount, paidAt: "1405/10/15", note } → قسط ناقص
// و در انتها شمارش وام‌های جاری/تسویه‌شدهٔ عضو (منطق ستون تازهٔ MembersTab).
// اجرا:
//   npm run build && npx next start -p 3122 &   سپس:   node scripts/test_session_114.mjs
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

/** بازتولید installmentStatuses lib/bank.ts برای اعتبارسنجی سمت تست */
function statusesOf(loan) {
  const totalPaid = (loan.payments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  let cumulative = 0;
  return (loan.schedule ?? []).map((installment) => {
    const amount = Number(installment.amount || 0);
    cumulative += amount;
    const paidAmount = Math.max(0, Math.min(amount, totalPaid - (cumulative - amount)));
    return {
      number: Number(installment.number),
      amount,
      paid: totalPaid >= cumulative,
      paidAmount,
      remaining: amount - paidAmount,
      partial: totalPaid < cumulative && paidAmount > 0,
    };
  });
}

async function main() {
  console.log("== تست سرور جلسهٔ ۱۱۴ (پروندهٔ مالی کامل: اقساط/پرداخت در پروفایل) ==");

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

  // عضو تازهٔ ایزوله (سهم ۱ برای رد شدن از گارد اعتبارسنجی؛ انتهای تست برگشت داده)
  const member = await api(
    "/api/bank/members",
    {
      method: "POST",
      body: JSON.stringify({ name: "تست جلسهٔ ۱۱۴", shares: 1, phone: "091200011414" }),
    },
    adminCookie,
  );
  chk("POST عضو تازه ۲۰۱", member.status === 201, JSON.stringify(member.body));
  const memberId = member.body?.id;
  chk("شناسهٔ عضو تازه موجود", typeof memberId === "string" && !!memberId);

  // وام ۱ — سه قسط یک‌میلیونی (بدون سود)
  const loan1 = await api(
    "/api/bank/loans",
    {
      method: "POST",
      body: JSON.stringify({
        memberId,
        principal: 3_000_000,
        interestAmount: 0,
        installmentCount: 3,
        firstDue: "1405/10/01",
        scheduleMode: "auto",
        note: "تست اقساط ۱۱۴ — وام یک",
      }),
    },
    adminCookie,
  );
  chk("POST وام ۱ (سه قسط) ۲۰۱", loan1.status === 201, JSON.stringify(loan1.body));
  const loan1Id = loan1.body?.id;
  chk("جدول اقساط وام ۱ سه ردیف دارد", (loan1.body?.schedule ?? []).length === 3);
  chk("مبلغ هر قسط وام ۱ یک میلیون", (loan1.body?.schedule ?? [])[0]?.amount === 1_000_000);

  // مسیر ۱ — پرداخت فوری قسط ۱ (همان بدنهٔ quickPay کامپوننت)
  const quick = await api(
    `/api/bank/loans/${loan1Id}/payments`,
    {
      method: "POST",
      body: JSON.stringify({ amount: 1_000_000, note: "پرداخت قسط ۱" }),
    },
    adminCookie,
  );
  chk("پرداخت فوری قسط ۱ — ۲۰۰", quick.status === 200, JSON.stringify(quick.body));
  chk("بعد از پرداخت فوری: وضعیت active و مانده ۲ میلیون", quick.body?.status === "active" && quick.body?.remaining === 2_000_000);

  const afterQuick = (await api("/api/bank/loans", {}, adminCookie)).body?.loans ??
    (await api("/api/bank/loans", {}, adminCookie)).body ?? [];
  const loansNow1 = Array.isArray(afterQuick) ? afterQuick : afterQuick.loans ?? [];
  const fresh1 = loansNow1.find((l) => l.id === loan1Id);
  const st1 = statusesOf(fresh1);
  chk("قسط ۱ پرداخت‌شده ✓", st1[0]?.paid === true, JSON.stringify(st1[0]));
  chk("قسط ۲ و ۳ هنوز پرداخت نشده", st1[1]?.paid === false && st1[2]?.paid === false);

  // مسیر ۲ — پرداخت گروهی قسط ۲ و ۳ (جمع باقی‌مانده‌ها + یادداشت خودکار)
  const batch = await api(
    `/api/bank/loans/${loan1Id}/payments`,
    {
      method: "POST",
      body: JSON.stringify({ amount: 2_000_000, note: "پرداخت قسط ۲ تا ۳" }),
    },
    adminCookie,
  );
  chk("پرداخت گروهی قسط ۲ تا ۳ — ۲۰۰", batch.status === 200, JSON.stringify(batch.body));
  chk("بعد از پرداخت گروهی: وام تسویه شد (status=paid و مانده صفر)", batch.body?.status === "paid" && batch.body?.remaining === 0);

  // مسیر ۳ — پرداخت با جزئیات: قسط ناقص با تاریخ شمسی
  const loan2 = await api(
    "/api/bank/loans",
    {
      method: "POST",
      body: JSON.stringify({
        memberId,
        principal: 2_000_000,
        interestAmount: 0,
        installmentCount: 2,
        firstDue: "1405/10/01",
        scheduleMode: "auto",
        note: "تست اقساط ۱۱۴ — وام دو",
      }),
    },
    adminCookie,
  );
  chk("POST وام ۲ (دو قسط) ۲۰۱", loan2.status === 201, JSON.stringify(loan2.body));
  const loan2Id = loan2.body?.id;
  const partial = await api(
    `/api/bank/loans/${loan2Id}/payments`,
    {
      method: "POST",
      body: JSON.stringify({
        amount: 500_000,
        paidAt: "1405/10/15",
        note: "قسط اول ناقص تست ۱۱۴",
      }),
    },
    adminCookie,
  );
  chk("پرداخت با جزئیات (نیم‌قسط + تاریخ شمسی) — ۲۰۰", partial.status === 200, JSON.stringify(partial.body));
  chk("بعد از پرداخت جزئی: وام ۲ همچنان active با مانده ۱٫۵ میلیون", partial.body?.status === "active" && partial.body?.remaining === 1_500_000);

  const loansRes2 = await api("/api/bank/loans", {}, adminCookie);
  const loansNow2 = Array.isArray(loansRes2.body) ? loansRes2.body : loansRes2.body?.loans ?? [];
  const fresh2 = loansNow2.find((l) => l.id === loan2Id);
  const st2 = statusesOf(fresh2);
  chk("قسط ۱ وام ۲ «ناقص» است: پرداخت‌شده ۵۰۰هزار، باقی ۵۰۰هزار", st2[0]?.partial === true && st2[0]?.paidAmount === 500_000 && st2[0]?.remaining === 500_000, JSON.stringify(st2[0]));
  chk("قسط ۲ وام ۲ پرداخت نشده", st2[1]?.paid === false && st2[1]?.partial === false);
  chk("فهرست پرداخت‌های وام ۲ یک ردیف با یادداشت و paidAt ذخیره‌شده", (fresh2?.payments ?? []).length === 1 && String(fresh2.payments[0].note ?? "").includes("ناقص") && !!fresh2.payments[0].paidAt, JSON.stringify(fresh2?.payments ?? []));

  // منطق ستون تازهٔ فهرست اعضا (جلسهٔ ۱۱۴): تعداد جاری/تسویه‌شدهٔ عضو
  const memberLoans = loansNow2.filter((l) => l.memberId === memberId);
  const counts = {
    active: memberLoans.filter((l) => l.status === "active").length,
    paid: memberLoans.filter((l) => l.status === "paid").length,
  };
  chk("شمارش وام‌های عضو: ۱ جاری و ۱ تسویه‌شده", counts.active === 1 && counts.paid === 1, JSON.stringify({ counts, n: memberLoans.length }));

  // پاکسازی: حذف وام‌ها و عضو تست
  const del1 = await api(`/api/bank/loans/${loan1Id}`, { method: "DELETE" }, adminCookie);
  const del2 = await api(`/api/bank/loans/${loan2Id}`, { method: "DELETE" }, adminCookie);
  chk("حذف وام‌های تست موفق", del1.status === 200 && del2.status === 200, JSON.stringify([del1.status, del2.status]));
  const delMember = await api(`/api/bank/members/${memberId}`, { method: "DELETE" }, adminCookie);
  chk("حذف عضو تست موفق", delMember.status === 200 || delMember.status === 204, JSON.stringify({ status: delMember.status }));

  console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
  if (FAIL.n > 0) process.exitCode = 1;
}

try {
  await main();
} finally {
  writeFileSync(DATA_FILE, ORIGINAL, "utf8");
  console.log("data/db.json به حالت اول برگشت");
}
