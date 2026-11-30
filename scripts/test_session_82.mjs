// تست جلسه ۸۲ — «ویزارد استپ‌به‌استپ ثبت وام ادمین (مبلغ→ماه→توضیحات→ثبت واریز) +
// رکورد واریز (روز واریز، فایل واریز عکس/متن) + جدول کامل سررسید اقساط +
// پرداخت با کلیک روی سررسید و مبلغ دلخواه + پیوست عکس یا متن روی پرداخت»
// فقط بخش سرور (پورت ۳۱۰۰) — اجرا:
//   npm run build && npx next start -p 3100 &
//   node scripts/test_session_82.mjs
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
  console.log("== تست سرور جلسه ۸۲ ==");

  // ورود ادمین (رمز خالی مطابق HANDOFF)
  const login = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "" }),
  });
  const auth = { Cookie: (login.headers.get("set-cookie") ?? "").split(";")[0] };
  chk("ورود ادمین موفق", login.status === 200 && !!auth.Cookie);

  const member = await api("/api/bank/members", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ name: "t82-deposit", shares: 1 }),
  });
  chk("ساخت عضو آزمایشی", member.status === 201 && !!member.body?.id);
  const memberId = member.body?.id;

  const user = await api("/api/admin/users", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      username: "t82user",
      password: "t82pass",
      role: "member",
      memberId,
    }),
  });
  chk("ساخت کاربر عضو آزمایشی", user.status === 201 && !!user.body?.user?.id);

  const userLogin = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "t82user", password: "t82pass" }),
  });
  const userAuth = { Cookie: (userLogin.headers.get("set-cookie") ?? "").split(";")[0] };
  chk("ورود کاربر عضو موفق", userLogin.status === 200 && !!userAuth.Cookie);

  // ۱) ویزارد: ثبت وام با رکورد واریز متن‌دار (استپ ثبت واریز)
  const loanText = await api("/api/bank/loans", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      memberId,
      principal: 5000000,
      interestAmount: 500000,
      interestMode: "end",
      installmentCount: 4,
      firstDue: "1405/10/15",
      scheduleMode: "auto",
      note: "t82 ویزارد",
      deposit: {
        day: "1405/09/20",
        attachment: { kind: "text", data: "واریز از کارت شخصی — پیگیری ۱۲۳۴۵" },
        note: "وجه وام یکجا واریز شد",
      },
    }),
  });
  chk("ثبت وام با رکورد واریز (استپ آخر ویزارد)", loanText.status === 201 && !!loanText.body?.id);
  const loanIdText = loanText.body?.id;
  chk("جدول اقساط کامل ۴ قسط ساخته شد", loanText.body?.schedule?.length === 4);
  chk(
    "جمع اقساط = کل بازپرداخت (۵٬۵۰۰٬۰۰۰)",
    Math.abs((loanText.body?.schedule ?? []).reduce((s, i) => s + i.amount, 0) - 5500000) < 0.01,
  );

  const settingsText = await api("/api/bank/settings", { headers: auth });
  const depText = settingsText.body?.loanDeposits?.[loanIdText];
  chk("رکورد واریز در تنظیمات ذخیره شد", !!depText && depText.day === "1405/09/20");
  chk(
    "پیوست متن واریز درست ذخیره شد",
    depText?.attachment?.kind === "text" && depText.attachment.data.includes("۱۲۳۴۵"),
  );
  chk("یادداشت واریز ذخیره شد", depText?.note === "وجه وام یکجا واریز شد");

  // ۲) واریز نامعتبر: روز غیرشمسی → ۴۰۰ و وامی ثبت نمی‌شود
  const loansCountBefore = (await api("/api/bank/loans", { headers: auth })).body.length;
  const badDeposit = await api("/api/bank/loans", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      memberId,
      principal: 1000000,
      installmentCount: 2,
      firstDue: "1405/10/15",
      deposit: { day: "yalda", attachment: { kind: "text", data: "x" } },
    }),
  });
  chk("روز واریز نامعتبر → ۴۰۰", badDeposit.status === 400);
  const loansCountAfter = (await api("/api/bank/loans", { headers: auth })).body.length;
  chk("با خطای واریز، وامی ثبت نشد", loansCountAfter === loansCountBefore);

  // ۳) پیوست عکس واریز با فرمت هر عکس (PNG کوچک) از مسیر «ویرایش واریز» (PATCH)
  const loanImg = await api("/api/bank/loans", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      memberId,
      principal: 2000000,
      installmentCount: 2,
      firstDue: "1405/10/15",
    }),
  });
  chk("ثبت وام بدون واریز (واریز بعداً)", loanImg.status === 201 && !!loanImg.body?.id);
  const loanIdImg = loanImg.body?.id;
  const patchDeposit = await api(`/api/bank/loans/${loanIdImg}`, {
    method: "PATCH",
    headers: auth,
    body: JSON.stringify({
      deposit: {
        day: "1405/09/25",
        attachment: { kind: "image", data: TINY_PNG, name: "receipt.png" },
        note: "",
      },
    }),
  });
  chk("PATCH واریز با عکس موفق", patchDeposit.status === 200);
  const settingsImg = await api("/api/bank/settings", { headers: auth });
  const depImg = settingsImg.body?.loanDeposits?.[loanIdImg];
  chk(
    "پیوست عکس واریز ذخیره شد",
    depImg?.attachment?.kind === "image" && depImg.attachment.data === TINY_PNG,
  );

  // ۴) پیوست واریز نامعتبر (نه عکس نه متن درست) → ۴۰۰
  const patchBad = await api(`/api/bank/loans/${loanIdImg}`, {
    method: "PATCH",
    headers: auth,
    body: JSON.stringify({
      deposit: {
        day: "1405/09/25",
        attachment: { kind: "image", data: "not-a-data-url" },
      },
    }),
  });
  chk("پیوست عکس نامعتبر → ۴۰۰", patchBad.status === 400);

  // ۵) پرداخت مدیر: متن رسید + عکس رسید (کلیک روی سررسید همان فرم را با قسط شروع باز می‌کند)
  const payText = await api(`/api/bank/loans/${loanIdText}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      amount: 1000000,
      paidAt: "1405/10/15",
      note: "t82 قسط ۱",
      receiptText: "پرداخت کارت‌به‌کارت — پیگیری ۹۸۷۶۵",
    }),
  });
  chk("ثبت پرداخت با متن رسید", payText.status === 200 && !!payText.body?.payment?.id);
  const loansAfterPay = await api("/api/bank/loans", { headers: auth });
  const loanTextAfter = loansAfterPay.body.find((l) => l.id === loanIdText);
  chk(
    "متن رسید در رکورد پرداخت ذخیره شد",
    loanTextAfter?.payments?.[0]?.receiptText?.includes("۹۸۷۶۵") === true,
  );

  const payImg = await api(`/api/bank/loans/${loanIdText}/payments`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      amount: 750000,
      paidAt: "1405/10/20",
      note: "t82 مبلغ دلخواه",
      receipt: TINY_PNG,
    }),
  });
  chk(
    "پرداخت مبلغ دلخواه با عکس رسید (مسیر قدیمی سالم)",
    payImg.status === 200 && payImg.body?.payment?.amount === 750000,
  );

  // ۶) حریم داده: تنظیمات برای عضو loanDeposits ندارد؛ وام عضو هم کلید واریز ندارد
  const settingsMember = await api("/api/bank/settings", { headers: userAuth });
  chk(
    "تنظیمات برای عضو loanDeposits ندارد (حریم داده)",
    settingsMember.status === 200 && !("loanDeposits" in (settingsMember.body ?? {})),
  );
  const memberLoans = await api("/api/bank/loans", { headers: userAuth });
  chk(
    "عضو فقط وام خودش را می‌بیند",
    memberLoans.status === 200 &&
      memberLoans.body.length === 2 &&
      memberLoans.body.every((l) => l.memberId === memberId),
  );
  chk(
    "پرداخت متن‌دار در لیست پرداخت‌های وام دیده می‌شود",
    (memberLoans.body.find((l) => l.id === loanIdText)?.payments ?? []).some(
      (p) => !!p.receiptText,
    ),
  );

  // ۷) حذف وام → رکورد واریز آن هم از تنظیمات پاک می‌شود
  await api(`/api/bank/loans/${loanIdText}`, { method: "DELETE", headers: auth });
  const settingsAfterDel = await api("/api/bank/settings", { headers: auth });
  chk(
    "حذف وام، رکورد واریزش را هم پاک کرد",
    !settingsAfterDel.body?.loanDeposits?.[loanIdText],
  );

  // پاک‌سازی: حذف وام و عضو آزمایشی (کاربر با بازیابی db.json پاک می‌شود)
  const delLoan = await api(`/api/bank/loans/${loanIdImg}`, {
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
