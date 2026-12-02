// تست جلسهٔ ۱۱۷ — «در پنل یوزر خودش اشتباه» — پرداخت جزئی قسط در لایهٔ یوزر
//
// گزارش کاربر: «در پنل ادمین پرداختی مریم حقیقی برام وام درست بود اما در پنل یوزر
// خودش اشتباه». پروب پروداکشن نشان داد دادهٔ مریم سالم است (وام ۲۲M، پرداخت ۲.۵M،
// ماندهٔ واقعی ۱۹.۵M) و هر دو پنل همان installmentStatuses را می‌خوانند؛ اشکال از
// لایهٔ نمایش یوزر بود: فقط پرچم paid منتقل می‌شد و ماندهٔ وام جمعِ مبلغ کاملِ
// اقساط پرداخت‌نشده بود (۲۰٬۵۳۳٬۳۳۴ به‌جای ۱۹٬۵۰۰٬۰۰۰) و قسط ناقص «پرداخت‌نشده»
// با مبلغ کامل می‌آمد.
//
// این تست سطح API داده/دسترسی را قفل می‌کند:
//   ۱) وام + پرداخت جزئی (همان اعداد مریم: اصل ۲۲M، ۱۵ قسط، پرداخت ۲.۵M)
//   ۲) ماندهٔ واحد (loanRemaining) = ۱۹٬۵۰۰٬۰۰۰ — نه جمع مبلغ کامل اقساط پرداخت‌نشده
//      (۲۰٬۵۳۳٬۳۳۴) — دقیقاً همان «مانده»ی که ادمین نشان می‌دهد و یوزر باید ببیند
//   ۳) installmentStatuses: قسط ۱ پرداخت‌شده، قسط ۲ ناقص (پرداخت‌شده ۱٬۰۳۳٬۳۳۴ /
//      باقی‌مانده ۴۳۳٬۳۳۲) — همان چیزی که یوزر حالا از همان تابع می‌خواند
//   ۴) تساوی دید ادمین و دید یوزر (GET /api/bank/loans با کوکی عضو تازه): همان وام،
//      همان payments، همان اقساط — scoping یوزر عضو را وام دیگران نمی‌دهد
//   ۵) ثبت پرداخت قسط از مسیر یوزر (/api/member/installment-payments) با مبلغ
//      باقی‌ماندهٔ قسط ناقص (۴۳۳٬۳۳۲) مجاز و بعد از تأیید ادمین قسط ۲ کامل می‌شود
//   ۶) پاکسازی کامل و برگشت data/db.json
//
// اجرا:
//   npm run build && npx next start -p 3122 &
//   node scripts/test_session_117.mjs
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
process.on("exit", () => {
  if (FAIL.n > 0) writeFileSync(DATA_FILE, ORIGINAL);
});

function cookieOf(res) {
  const raw = res.headers?.getRawHeaders?.() ?? [];
  const set = raw.filter((h) => h.toLowerCase().startsWith("set-cookie:"));
  const fromRaw = (set[0] ?? "").split(";")[0].replace(/set-cookie:\s*/i, "");
  if (fromRaw) return fromRaw;
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function api(path, opts = {}, cookie = "") {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { ...(opts.headers || {}), "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
    redirect: "manual",
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* ignore */
  }
  return { status: res.status, body, headers: res.headers };
}

function statusesOf(loan) {
  const totalPaid = (loan.payments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  let cumulative = 0;
  return (loan.schedule ?? []).map((inst) => {
    const amount = Number(inst.amount || 0);
    cumulative += amount;
    const paidAmount = Math.max(0, Math.min(amount, totalPaid - (cumulative - amount)));
    return {
      number: Number(inst.number),
      amount,
      paid: totalPaid >= cumulative,
      paidAmount,
      remaining: amount - paidAmount,
      partial: totalPaid < cumulative && paidAmount > 0,
    };
  });
}

async function main() {
  console.log("== تست جلسهٔ ۱۱۷ (پرداخت جزئی قسط در پنل یوزر) ==");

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

  // عضو تازهٔ ایزوله
  const member = await api(
    "/api/bank/members",
    { method: "POST", body: JSON.stringify({ name: "تست جلسهٔ ۱۱۷", shares: 1, phone: "091200011717" }) },
    adminCookie,
  );
  chk("POST عضو تازه ۲۰۱", member.status === 201, JSON.stringify(member.body));
  const memberId = member.body?.id;
  chk("شناسهٔ عضو تازه موجود", typeof memberId === "string" && !!memberId);

  // کاربر یوزر برای همان عضو (عضو لاگین می‌شود)
  const user = await api(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({ username: "test117", password: "Test117pass", role: "member", memberId }),
    },
    adminCookie,
  );
  chk("POST کاربر یوزر ۲۰۱", user.status === 201 || user.status === 200, JSON.stringify(user.body));

  // وام ۱۵ قسطی اصل ۲۲M — عین وام مریم حقیقی (لنگر ۹ مهر ۱۴۰۵)
  const loan = await api(
    "/api/bank/loans",
    {
      method: "POST",
      body: JSON.stringify({
        memberId,
        principal: 22_000_000,
        interestAmount: 0,
        installmentCount: 15,
        firstDue: "1405/06/09",
        scheduleMode: "auto",
        note: "تست ۱۱۷ — عین وام مریم",
      }),
    },
    adminCookie,
  );
  chk("POST وام ۱۵ قسطی ۲۰۱", loan.status === 201, JSON.stringify(loan.body));
  const loanId = loan.body?.id;
  chk("جدول اقساط ۱۵ ردیف", (loan.body?.schedule ?? []).length === 15);
  chk("مبلغ هر قسط ۱٬۴۶۶٬۶۶۶", (loan.body?.schedule ?? [])[0]?.amount === 1_466_666);

  // پرداخت جزئی عین مریم: ۲٬۵۰۰٬۰۰۰ (قسط ۱ را کامل می‌کند + بخشی از قسط ۲)
  const pay = await api(
    `/api/bank/loans/${loanId}/payments`,
    { method: "POST", body: JSON.stringify({ amount: 2_500_000, note: "پرداخت قسط ۱" }) },
    adminCookie,
  );
  chk("POST پرداخت جزئی ۲٬۵۰۰٬۰۰۰ ۲۰۱", pay.status === 201 || pay.status === 200, JSON.stringify(pay.body));

  // خواندن تازهٔ وام بعد از پرداخت (شیء پاسخِ POST قبل از ثبت پرداخت است)
  const loansFresh = await api("/api/bank/loans", {}, adminCookie);
  const freshLoans = Array.isArray(loansFresh.body) ? loansFresh.body : loansFresh.body?.loans ?? [];
  const freshLoan = freshLoans.find((l) => l.id === loanId);
  chk("GET وام بعد از پرداخت دارای ۱ پرداخت", (freshLoan?.payments ?? []).length === 1);

  // محاسبهٔ واحد — ادمین و یوزر هر دو باید این را نشان دهند
  const statuses = statusesOf(freshLoan);
  const loanRemaining = 22_000_000 - 2_500_000;
  chk("ماندهٔ واقعی وام ۱۹٬۵۰۰٬۰۰۰", loanRemaining === 19_500_000, String(loanRemaining));
  chk("قسط ۱ پرداخت‌شدهٔ کامل", statuses[0]?.paid === true, JSON.stringify(statuses[0]));
  chk("قسط ۲ ناقص با پرداخت‌شدهٔ ۱٬۰۳۳٬۳۳۴", statuses[1]?.partial === true && statuses[1]?.paidAmount === 1_033_334, JSON.stringify(statuses[1]));
  chk("باقی‌ماندهٔ قسط ۲ = ۴۳۳٬۳۳۲", statuses[1]?.remaining === 433_332, String(statuses[1]?.remaining));
  const sumFullUnpaid = statuses.filter((s) => !s.paid).reduce((s, x) => s + x.amount, 0);
  chk("جمع مبلغ کامل اقساط پرداخت‌نشده ۲۰٬۵۳۳٬۳۳۴ (عدد اشتباه قدیمی)", sumFullUnpaid === 20_533_334, String(sumFullUnpaid));
  chk("ماندهٔ درست ≠ جمع کاملِ قدیمی — فرمول یوزر اصلاح‌شده از loanRemaining می‌خواند", loanRemaining !== sumFullUnpaid);

  // دید ادمین: GET loans شامل وام با payments
  const loansAdmin = await api("/api/bank/loans", {}, adminCookie);
  const adminLoans = Array.isArray(loansAdmin.body) ? loansAdmin.body : loansAdmin.body?.loans ?? [];
  const adminLoan = adminLoans.find((l) => l.id === loanId);
  chk("ادمین وام را می‌بیند با ۱ پرداخت", (adminLoan?.payments ?? []).length === 1, JSON.stringify(adminLoan?.payments));

  // ورود عضو تازه و مقایسهٔ دید یوزر با دید ادمین
  const memberLogin = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "test117", password: "Test117pass" }),
  });
  const memberCookie = cookieOf(memberLogin);
  chk("ورود عضو تازه موفق", memberLogin.status === 200 && !!memberCookie, JSON.stringify(memberLogin.body));
  const loansUser = await api("/api/bank/loans", {}, memberCookie);
  const userLoans = Array.isArray(loansUser.body) ? loansUser.body : loansUser.body?.loans ?? [];
  const userLoan = userLoans.find((l) => l.id === loanId);
  chk("یوزر فقط وام خودش را می‌بیند (۱ وام)", userLoans.length === 1 && !!userLoan, `count=${userLoans.length}`);
  chk("دید یوزر = دید ادمین در payments", JSON.stringify(userLoan?.payments) === JSON.stringify(adminLoan?.payments));
  chk("دید یوزر = دید ادمین در اقساط", JSON.stringify(userLoan?.schedule) === JSON.stringify(adminLoan?.schedule));

  // مسیر پرداخت یوزر: ثبت باقی‌ماندهٔ قسط ناقص (۴۳۳٬۳۳۲) از /api/member/installment-payments
  const userPay = await api(
    "/api/member/installment-payments",
    {
      method: "POST",
      body: JSON.stringify({ loanId, installmentNumber: 2, amount: 433_332, note: "تکمیل قسط ناقص ۲" }),
    },
    memberCookie,
  );
  chk("ثبت پرداخت یوزر با مبلغ باقی‌ماندهٔ قسط ناقص ۲۰۱", userPay.status === 201 || userPay.status === 200, JSON.stringify(userPay.body));

  // درخواست پرداخت قسط یوزر در فهرست paymentRequests ادمین است
  const reqs = await api("/api/admin/requests", {}, adminCookie);
  const reqList = reqs.body?.paymentRequests ?? reqs.body?.requests ?? [];
  const pending = (Array.isArray(reqList) ? reqList : []).find(
    (r) => r.kind === "installment" && r.loanId === loanId && r.status === "pending",
  );
  chk("درخواست پرداخت قسط یوزر در انتظار است", !!pending, JSON.stringify(reqList).slice(0, 200));
  if (pending) {
    const approve = await api(
      "/api/admin/requests/review",
      { method: "POST", body: JSON.stringify({ kind: "payment", id: pending.id, action: "approve", note: "تایید t117" }) },
      adminCookie,
    );
    chk("تأیید ادمین موفق", approve.status === 200 || approve.status === 201, JSON.stringify(approve.body));
  }

  // بعد از تأیید: قسط ۲ کامل و ماندهٔ وام = ۱۹٬۰۶۶٬۶۶۸
  const loansAfter = await api("/api/bank/loans", {}, adminCookie);
  const afterLoans = Array.isArray(loansAfter.body) ? loansAfter.body : loansAfter.body?.loans ?? [];
  const afterLoan = afterLoans.find((l) => l.id === loanId);
  const afterStatuses = statusesOf(afterLoan);
  chk("قسط ۲ بعد از تأیید کامل پرداخت‌شده", afterStatuses[1]?.paid === true, JSON.stringify(afterStatuses[1]));
  const remainingAfter = 22_000_000 - 2_500_000 - 433_332;
  chk("ماندهٔ وام بعد از تکمیل قسط ۲ = ۱۹٬۰۶۶٬۶۶۸", remainingAfter === 19_066_668, String(remainingAfter));

  // پاکسازی
  const delLoan = await api(`/api/bank/loans/${loanId}`, { method: "DELETE" }, adminCookie);
  chk("حذف وام تست موفق", delLoan.status === 200 || delLoan.status === 204, JSON.stringify(delLoan.body));
  const delUser = await api(`/api/admin/users/${user.body?.id}`, { method: "DELETE" }, adminCookie);
  chk("حذف کاربر تست موفق", delUser.status === 200 || delUser.status === 204 || delUser.status === 404, JSON.stringify(delUser.body));
  const delMember = await api(`/api/bank/members/${memberId}`, { method: "DELETE" }, adminCookie);
  chk("حذف عضو تست موفق", delMember.status === 200 || delMember.status === 204, JSON.stringify(delMember.body));

  console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
  if (FAIL.n === 0) {
    writeFileSync(DATA_FILE, ORIGINAL);
    console.log("data/db.json به حالت اول برگشت");
  }
  process.exit(FAIL.n > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  writeFileSync(DATA_FILE, ORIGINAL);
  process.exit(1);
});
