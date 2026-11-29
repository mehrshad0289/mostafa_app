// تست جلسه ۷۸ — «تاریخ شمسی اقساط/پرداخت‌ها + عنوان و مقدار کل وام‌های پرداختی + ثبت چند قسط هم‌زمان»
// بخش ۱: واحد (بدون سرور) — اجرا: node scripts/test_session_78.mjs units
// بخش ۲: سرور — اجرا: node scripts/test_session_78.mjs server  (بیلد روی پورت 3100)
// یا همه: node scripts/test_session_78.mjs all
import {
  interpretStoredDate,
  jalaliParts,
  jalaliToDate,
  loanRemaining,
  makeSchedule,
  monthlyTotals,
  installmentStatuses,
} from "../lib/bank.ts";

const PASS = { n: 0 };
const FAIL = { n: 0 };
function chk(name, cond) {
  if (cond) {
    PASS.n++;
    console.log(`PASS  ${name}`);
  } else {
    FAIL.n++;
    console.log(`FAIL  ${name}`);
  }
}
const sameYmd = (date, y, m, d) => {
  const p = jalaliParts(date);
  return p.year === y && p.month === m && p.day === d;
};

function units() {
  console.log("== بخش ۱ — تست واحد ==");

  // ۱) بازتفسیر پرداخت خراب: متن شمسی که با new Date به میلادی سال ۱۴۰۵ ذخیره شده
  const corrupt = new Date("1405/09/05").toISOString();
  const fixed = interpretStoredDate(corrupt);
  const expected = jalaliToDate("1405/09/05");
  chk(
    "paidAt خراب (میلادی 1405-09-05) بازتفسیر می‌شود به شمسی ۱۴۰۵/۰۹/۰۵",
    !!fixed && !!expected && sameYmd(fixed, 1405, 9, 5),
  );
  chk(
    "بازهٔ زمانی بازتفسیر همان روز jalaliToDate است (اختلاف < ۱۳ ساعت)",
    !!fixed &&
      !!expected &&
      Math.abs(fixed.getTime() - expected.getTime()) < 13 * 3600 * 1000,
  );

  // ۲) تاریخ سالم دست نمی‌خورد
  const todayIso = new Date("2026-11-29T10:00:00.000Z").toISOString();
  const kept = interpretStoredDate(todayIso);
  chk("ISO میلادی سالم بدون تغییر می‌ماند", kept?.toISOString() === todayIso);

  // ۳) ورودی متن شمسی مستقیم هم درست بازتفسیر می‌شود
  const fromText = interpretStoredDate("1405/08/27");
  chk("متن شمسی ۱۴۰۵/۰۸/۲۷ به تاریخ درست تبدیل می‌شود", !!fromText && sameYmd(fromText, 1405, 8, 27));

  // ۴) مقدار نامعتبر → null
  chk("رشتهٔ نامعتبر null برمی‌گرداند", interpretStoredDate("garbage") === null);

  // ۵) تجمیع ماهانه: پرداخت خراب در ماه شمسی درست می‌افتد نه ماه ۷۸۴
  const loan = {
    createdAt: "2026-01-01T00:00:00.000Z",
    disbursedAmount: 100,
    principal: 100,
    payments: [{ id: "p1", amount: 50, paidAt: corrupt, note: "" }],
  };
  const rows = monthlyTotals({ deposits: [], loans: [loan] });
  const repayRow = rows.find((r) => r.repayment === 50);
  chk(
    "monthlyTotals پرداخت خراب را در ماه شمسی ۱۴۰۵/۰۹ تجمیع می‌کند",
    !!repayRow && repayRow.key === "1405/09",
  );

  // ۶) وضعیت اقساط با پرداخت تجمعی (پایهٔ ثبت چند قسط هم‌زمان)
  const sched = makeSchedule({
    total: 6000000,
    months: 3,
    firstDue: "1405/08/01",
    mode: "auto",
  });
  const paidLoan = {
    schedule: sched,
    payments: [{ id: "x", amount: 4000000, paidAt: "", note: "" }],
  };
  const statuses = installmentStatuses(paidLoan);
  chk(
    "با پرداخت ۴٬۰۰۰٬۰۰۰ تومان قسط ۱ و ۲ پرداخت‌شده و قسط ۳ نه",
    statuses[0].paid && statuses[1].paid && !statuses[2].paid,
  );
  const fullyPaid = {
    schedule: sched,
    payments: [{ id: "y", amount: 6000000, paidAt: "", note: "" }],
  };
  chk(
    "پرداخت کامل هر ۳ قسط را پرداخت‌شده می‌کند",
    installmentStatuses(fullyPaid).every((s) => s.paid),
  );
  chk("loanRemaining پس از پرداخت کامل صفر است", loanRemaining(fullyPaid) === 0);
}

// ---------- بخش ۲ — سرور ----------
const BASE = process.env.BASE_URL ?? "http://localhost:3100";

async function api(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  return { status: res.status, body, headers: res.headers };
}

async function server() {
  console.log("== بخش ۲ — تست سرور ==");

  // ورود ادمین (رمز خالی مطابق HANDOFF)
  const login = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "" }),
  });
  const setCookie = login.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  chk("ورود ادمین موفق", login.status === 200 && !!cookie);
  const auth = { Cookie: cookie };

  // عضو آزمایشی
  const member = await api("/api/bank/members", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ name: "t78-multi", shares: 1 }),
  });
  chk("ساخت عضو آزمایشی", member.status === 201 && !!member.body?.id);
  const memberId = member.body?.id;

  // وام ۶ میلیون / ۳ قسط / اولین قسط ۱۴۰۵/۰۸/۰۱
  const loan = await api("/api/bank/loans", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      memberId,
      principal: 6000000,
      interestAmount: 0,
      interestMode: "end",
      installmentCount: 3,
      firstDue: "1405/08/01",
      scheduleMode: "auto",
    }),
  });
  chk("ثبت وام آزمایشی", loan.status === 201 && !!loan.body?.id);
  const loanId = loan.body?.id;
  chk(
    "سررسید قسط ۱ = شمسی ۱۴۰۵/۰۸/۰۱",
    !!loan.body?.schedule?.[0] &&
      sameYmd(new Date(loan.body.schedule[0].dueAt), 1405, 8, 1),
  );

  // پرداخت با متن شمسی لاتین‌رقم — دقیقاً ورودی معیوبِ گذشته
  const pay1 = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ amount: 2000000, paidAt: "1405/09/05", note: "t78" }),
  });
  chk("ثبت پرداخت اول (۲ میلیون)", pay1.status === 200);
  const stored = pay1.body?.payment?.paidAt ?? "";
  chk(
    "paidAt لاتین‌رقم 1405/09/05 دیگر میلادیِ سال ۱۴۰۵ ذخیره نمی‌شود",
    !stored.startsWith("1405-"),
  );
  chk(
    "paidAt ذخیره‌شده همان شمسی ۱۴۰۵/۰۹/۰۵ است",
    !!stored && sameYmd(new Date(stored), 1405, 9, 5),
  );

  // پرداخت با ارقام فارسی
  const pay2 = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ amount: 1000000, paidAt: "۱۴۰۵/۰۹/۰۱" }),
  });
  chk("ثبت پرداخت دوم با ارقام فارسی", pay2.status === 200);
  chk(
    "paidAt فارسی‌رقم ۱۴۰۵/۰۹/۰۱ درست ذخیره شد",
    !!pay2.body?.payment?.paidAt &&
      sameYmd(new Date(pay2.body.payment.paidAt), 1405, 9, 1),
  );
  chk("مانده وام = ۳ میلیون", loanRemaining(pay2.body.loan) === 3000000);

  // ثبت هم‌زمان دو قسط آخر با یک پرداخت جمعی (۴ میلیون)
  const pay3 = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      amount: 4000000,
      paidAt: "1405/09/10",
      note: "پرداخت قسط ۲ تا ۳",
    }),
  });
  chk("ثبت پرداخت جمعی دو قسط (۴ میلیون)", pay3.status === 200);
  chk("پس از پرداخت جمعی، وضعیت وام = paid", pay3.body?.status === "paid");
  chk("مانده صفر شد", loanRemaining(pay3.body.loan) === 0);
  chk(
    "هر سه قسط پرداخت‌شده اعلام می‌شود",
    installmentStatuses(pay3.body.loan).every((s) => s.paid),
  );

  // GET عمومی: getBank تعمیر تاریخ را اعمال کرده باشد
  const list = await api("/api/bank/loans", { headers: auth });
  const mine = (list.body ?? []).find((l) => l.id === loanId);
  chk(
    "GET /api/bank/loans تاریخ پرداخت‌ها را سالم برمی‌گرداند",
    !!mine?.payments?.length &&
      mine.payments.every((p) => !String(p.paidAt).startsWith("1405-")),
  );

  // پاک‌سازی: حذف وام و عضو آزمایشی
  const delLoan = await api(`/api/bank/loans/${loanId}`, {
    method: "DELETE",
    headers: auth,
  });
  const delMember = await api(`/api/bank/members/${memberId}`, {
    method: "DELETE",
    headers: auth,
  });
  chk("پاک‌سازی وام و عضو آزمایشی", delLoan.status === 200 && delMember.status === 200);
}

const mode = process.argv[2] ?? "all";
if (mode === "units" || mode === "all") units();
if (mode === "server" || mode === "all") await server();
console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
process.exit(FAIL.n > 0 ? 1 : 0);
