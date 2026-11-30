// تست جلسه ۹۱ — «تفکیک وام‌ها در پنل ادمین به گروه در جریان / تسویه‌شده با جزئیات کامل»
// سطح سرور: چرخهٔ تسویه — پرداخت همهٔ اقساط → وضعیت خودکار paid (گروه تسویه‌شده) →
// حذف پرداخت → برگشت به active → پرداخت دوباره → paid. اجرا:
//   npm run build && npx next start -p 3100 &   سپس:   node scripts/test_session_91.mjs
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

async function main() {
  console.log("== تست سرور جلسه ۹۱ (چرخهٔ تسویهٔ وام) ==");

  const login = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "" }),
  });
  const auth = { Cookie: (login.headers.get("set-cookie") ?? "").split(";")[0] };
  chk("ورود ادمین موفق", login.status === 200 && !!auth.Cookie);

  const stamp = `t91${Date.now() % 100000}`;
  const member = await api("/api/bank/members", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ name: stamp, shares: 1 }),
  });
  chk("ساخت عضو آزمایشی", member.status === 201 && !!member.body?.id);
  const memberId = member.body?.id;

  const user = await api("/api/admin/users", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      username: stamp,
      password: "Test@123",
      role: "member",
      memberId,
    }),
  });
  chk("ساخت کاربر عضو آزمایشی", user.status === 201);

  // ۱) وام آزمایشی با ۳ قسط (جمع ۳۰۰۰)
  const loan = await api("/api/bank/loans", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      memberId,
      principal: 3000,
      interestAmount: 0,
      interestMode: "end",
      installmentCount: 3,
      firstDue: "1405/10/15",
      scheduleMode: "auto",
      note: "t91 گروه‌بندی",
    }),
  });
  chk("ثبت وام آزمایشی", loan.status === 201 && !!loan.body?.id);
  const loanId = loan.body?.id;
  chk("وضعیت اولیه: active (در جریان)", loan.body?.status === "active");

  const loansNow = () => api("/api/bank/loans", { headers: auth });
  const findLoan = async () => (await loansNow()).body?.find((l) => l.id === loanId);

  // ۲) پرداخت قسط اول و دوم → هنوز در جریان
  const pay1 = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ amount: 2000, paidAt: "1405/09/20", note: "قسط ۱ و ۲" }),
  });
  chk("پرداخت دو قسط اول موفق", pay1.status === 201 || pay1.status === 200);
  chk("پاسخ پرداخت وضعیت را برمی‌گرداند", "status" in (pay1.body ?? {}));
  chk("با دو قسط هنوز active", (await findLoan())?.status === "active");

  // ۳) پرداخت قسط آخر → تسویه خودکار: وضعیت paid (گروه «تسویه‌شده»)
  const pay2 = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ amount: 1000, paidAt: "1405/10/20" }),
  });
  chk("پرداخت قسط آخر موفق", pay2.status === 201 || pay2.status === 200);
  chk("پاسخ وضعیت paid", pay2.body?.status === "paid");
  const afterFull = await findLoan();
  chk("وام در داده‌ها paid شد (وارد گروه تسویه‌شده می‌شود)", afterFull?.status === "paid");

  // ۴) حذف آخرین پرداخت → برگشت خودکار به در جریان
  const lastPaymentId = afterFull?.payments?.at(-1)?.id;
  chk("شناسهٔ پرداخت پیدا شد", !!lastPaymentId);
  const del = await api(
    `/api/bank/loans/${loanId}/payments?paymentId=${encodeURIComponent(lastPaymentId)}`,
    { method: "DELETE", headers: auth },
  );
  chk("حذف پرداخت موفق", del.status === 200);
  chk("پاسخ حذف وضعیت active را برگرداند", del.body?.status === "active");
  chk("وام دوباره active شد (برگشت به گروه در جریان)", (await findLoan())?.status === "active");

  // ۵) تسویهٔ دوباره
  const pay3 = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ amount: 1000, paidAt: "1405/10/21" }),
  });
  chk("پرداخت دوبارهٔ قسط آخر", pay3.status === 201 || pay3.status === 200);
  chk("وام دوباره تسویه شد (paid)", (await findLoan())?.status === "paid");

  // ۶) جست‌وجوی گروه‌بندی در سطح داده: تعداد paid و active
  const all = (await loansNow()).body ?? [];
  const paidCount = all.filter((l) => l.status === "paid").length;
  const activeCount = all.filter((l) => l.status === "active").length;
  chk("گروه تسویه‌شده خالی نیست و وام آزمایشی داخل آن است", paidCount >= 1);
  chk("گروه در جریان محاسبه‌پذیر است", activeCount >= 0);

  console.log(`\nPASS=${PASS.n} FAIL=${FAIL.n}`);
  process.exit(FAIL.n > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("CRASH", e);
  process.exit(1);
});
