// تست جلسه ۷۹ — «دید کامل اقساط برای مدیر + پرداخت قسط از یک قسط مشخص با مبلغ دلخواه
// (مدیر و عضو) + عکس رسید در پرداخت مدیر و انتقال رسید پرداخت تأییدشدهٔ عضو + سوابق دستی هر عضو»
// فقط بخش سرور (پورت ۳۱۰۰) — اجرا:
//   npm run build && npx next start -p 3100 &
//   node scripts/test_session_79.mjs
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
// رسید آزمایشی — data URL تصویر (۱×۱ PNG واقعی، کوچک)
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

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
  console.log("== تست سرور جلسه ۷۹ ==");

  // ورود ادمین (رمز خالی مطابق HANDOFF)
  const login = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "" }),
  });
  const setCookie = login.headers.get("set-cookie") ?? "";
  const auth = { Cookie: setCookie.split(";")[0] };
  chk("ورود ادمین موفق", login.status === 200 && !!auth.Cookie);

  // عضو و کاربر عضو آزمایشی
  const member = await api("/api/bank/members", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ name: "t79-receipt", shares: 1 }),
  });
  chk("ساخت عضو آزمایشی", member.status === 201 && !!member.body?.id);
  const memberId = member.body?.id;

  const user = await api("/api/admin/users", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      username: "t79user",
      password: "t79pass",
      role: "member",
      memberId,
    }),
  });
  chk("ساخت کاربر عضو آزمایشی", user.status === 201 && !!user.body?.user?.id);

  const userLogin = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "t79user", password: "t79pass" }),
  });
  const userAuth = { Cookie: (userLogin.headers.get("set-cookie") ?? "").split(";")[0] };
  chk("ورود کاربر عضو موفق", userLogin.status === 200 && !!userAuth.Cookie);

  // وام ۶ میلیون / ۳ قسط — قسط اول ۱۴۰۵/۰۸/۰۱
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
  chk("ثبت وام آزمایشی (۳ قسط ۲ میلیونی)", loan.status === 201 && !!loan.body?.id);
  const loanId = loan.body?.id;

  // ۱) پرداخت مستقیم مدیر با عکس رسید
  const payReceipt = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      amount: 2000000,
      paidAt: "1405/09/05",
      note: "t79 قسط ۱",
      receipt: TINY_PNG,
    }),
  });
  chk("پرداخت مدیر با رسید → 200", payReceipt.status === 200);
  chk(
    "رسید ذخیره‌شده در رکورد پرداخت",
    payReceipt.body?.payment?.receipt === TINY_PNG,
  );

  const badReceipt = await api(`/api/bank/loans/${loanId}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      amount: 100,
      receipt: "data:text/html;base64,PGI+aGk8L2I+",
    }),
  });
  chk(
    "رسید با فرمت غیرعکس رد می‌شود (۴۰۰)",
    badReceipt.status === 400 &&
      String(badReceipt.body?.error ?? "").includes("عکس"),
  );

  const list = await api("/api/bank/loans", { headers: auth });
  const mine = (list.body ?? []).find((l) => l.id === loanId);
  chk(
    "GET /api/bank/loans رسید پرداخت را برمی‌گرداند",
    mine?.payments?.[0]?.receipt === TINY_PNG,
  );

  // ۲) پرداخت قسط توسط عضو — مبلغ صفر رد می‌شود؛ بدون مبلغ = مبلغ خود قسط
  // (قسط ۱ با پرداخت مدیر بالا پرداخت شده؛ از قسط ۲ و ۳ استفاده می‌شود)
  const payZero = await api("/api/member/installment-payments", {
    method: "POST",
    headers: userAuth,
    body: JSON.stringify({
      loanId,
      installmentNumber: 2,
      amount: 0,
      note: "مبلغ صفر",
    }),
  });
  chk("مبلغ صفر رد می‌شود (۴۰۰)", payZero.status === 400);

  const payDefault = await api("/api/member/installment-payments", {
    method: "POST",
    headers: userAuth,
    body: JSON.stringify({
      loanId,
      installmentNumber: 2,
      receipt: TINY_PNG,
      note: "t79 پرداخت پیش‌فرض",
    }),
  });
  chk(
    "درخواست پرداخت قسط بدون مبلغ = مبلغ خود قسط (۲ میلیون)",
    payDefault.status === 201 && payDefault.body?.request?.amount === 2000000,
  );
  chk("رسید درخواست ذخیره شد", payDefault.body?.request?.receipt === TINY_PNG);

  // ۳) پرداخت قسط توسط عضو با مبلغ دلخواه
  const payCustom = await api("/api/member/installment-payments", {
    method: "POST",
    headers: userAuth,
    body: JSON.stringify({
      loanId,
      installmentNumber: 3,
      amount: 1500000,
      note: "پرداخت دلخواه بخشی از قسط",
    }),
  });
  chk(
    "درخواست با مبلغ دلخواه ۱٬۵۰۰٬۰۰۰ ثبت می‌شود",
    payCustom.status === 201 && payCustom.body?.request?.amount === 1500000,
  );

  const payDup = await api("/api/member/installment-payments", {
    method: "POST",
    headers: userAuth,
    body: JSON.stringify({
      loanId,
      installmentNumber: 3,
      amount: 1000000,
      note: "درخواست تکراری",
    }),
  });
  chk(
    "درخواست دوم برای همان قسط معلق رد می‌شود (۴۰۰)",
    payDup.status === 400,
  );

  // ۴) تأیید درخواست مبلغ دلخواه — پرداخت با همان مبلغ ساخته می‌شود
  const approve = await api("/api/admin/requests/review", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      kind: "payment",
      id: payCustom.body?.request?.id,
      action: "approve",
      note: "تایید t79",
    }),
  });
  chk("تأیید درخواست مبلغ دلخواه", approve.status === 200);
  const loansAfter = await api("/api/bank/loans", { headers: auth });
  const loanAfter = (loansAfter.body ?? []).find((l) => l.id === loanId);
  const approvedPayment = loanAfter?.payments?.find(
    (p) => p.amount === 1500000,
  );
  chk(
    "پرداخت ۱٬۵۰۰٬۰۰۰ تومانی در وام ساخته شد",
    !!approvedPayment,
  );

  // ۵) تأیید درخواست با رسید — رسید به پرداخت وام منتقل می‌شود
  const approveWithReceipt = await api("/api/admin/requests/review", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      kind: "payment",
      id: payDefault.body?.request?.id,
      action: "approve",
    }),
  });
  chk("تأیید درخواست رسیددار", approveWithReceipt.status === 200);
  const loansFinal = await api("/api/bank/loans", { headers: auth });
  const loanFinal = (loansFinal.body ?? []).find((l) => l.id === loanId);
  const carriedPayment = loanFinal?.payments?.find(
    (p) =>
      p.amount === 2000000 &&
      String(p.note ?? "").includes("توسط کاربر «t79user»"),
  );
  chk(
    "رسید درخواست تأییدشده به پرداخت وام منتقل شد",
    carriedPayment?.receipt === TINY_PNG,
  );

  // ۶) سوابق دستی عضو — ثبت/خواندن/حذف
  const h1 = await api(`/api/bank/members/${memberId}/history`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      at: "1405/09/05",
      category: "loan",
      title: "توافق پرداخت نقدی قسط اول",
      amount: "۵۰۰٬۰۰۰",
      note: "تست جلسه ۷۹",
    }),
  });
  chk("ثبت رکورد سوابق → 201", h1.status === 201 && !!h1.body?.entry?.id);
  chk(
    "مبلغ فارسی‌رقم پارس شد (۵۰۰٬۰۰۰)",
    h1.body?.entry?.amount === 500000,
  );

  const hInvalid = await api(`/api/bank/members/${memberId}/history`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ at: "1405/09/05", title: "", category: "share" }),
  });
  chk("رکورد بدون عنوان رد می‌شود (۴۰۰)", hInvalid.status === 400);

  const settingsAdmin = await api("/api/bank/settings", { headers: auth });
  const adminHistory = settingsAdmin.body?.memberHistory?.[memberId] ?? [];
  chk(
    "تنظیمات ادمین شامل memberHistory عضو است",
    settingsAdmin.status === 200 && adminHistory.length === 1 &&
      adminHistory[0].title === "توافق پرداخت نقدی قسط اول",
  );

  const settingsMember = await api("/api/bank/settings", { headers: userAuth });
  chk(
    "تنظیمات برای عضو memberHistory ندارد (حریم داده)",
    settingsMember.status === 200 && !("memberHistory" in (settingsMember.body ?? {})),
  );

  const hDelete = await api(
    `/api/bank/members/${memberId}/history?entryId=${encodeURIComponent(h1.body.entry.id)}`,
    { method: "DELETE", headers: auth },
  );
  chk("حذف رکورد سوابق", hDelete.status === 200);
  const settingsAfter = await api("/api/bank/settings", { headers: auth });
  chk(
    "پس از حذف، فهرست سوابق عضو خالی است",
    (settingsAfter.body?.memberHistory?.[memberId] ?? []).length === 0,
  );

  const hNoAdmin = await api(`/api/bank/members/${memberId}/history`, {
    method: "POST",
    headers: userAuth,
    body: JSON.stringify({ at: "1405/09/05", title: "x", category: "share" }),
  });
  chk("عضو اجازه ثبت سوابق ندارد (۴۰۳)", hNoAdmin.status === 403);

  // پاک‌سازی: حذف وام و عضو آزمایشی (کاربر و درخواست‌ها با بازیابی db.json پاک می‌شوند)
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

await main();
console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
process.exit(FAIL.n > 0 ? 1 : 0);
