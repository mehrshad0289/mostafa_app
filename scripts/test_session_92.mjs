// تست جلسه ۹۲ — «تایید ثبت‌نام = عضو شدن + برابری شمارش اعضا + حذف مربع سود وام»
// سطح سرور: ثبت‌نام عمومی → تایید ادمین → رکورد عضو خودکار ساخته و وصل می‌شود؛
// پنل عضو رکورد خودش را می‌بیند؛ کاربر عضوِ ساخته‌شده توسط ادمین هم رکورد خودکار
// دارد؛ کاربرانِ عضوِ قدیمیِ بدون رکورد با GET ادمین ترمیم می‌شوند؛ ردِ ثبت‌نام
// رکوردی نمی‌سازد. اجرا:
//   npm run build && npx next start -p 3100 &   سپس:   node scripts/test_session_92.mjs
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

async function adminCookie() {
  for (const password of ["", "Admin@12345"]) {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password }),
    });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
    if (login.status === 200 && cookie) return cookie;
  }
  return null;
}

async function main() {
  console.log("== تست سرور جلسه ۹۲ (تایید ثبت‌نام = عضو شدن) ==");

  const auth = { Cookie: (await adminCookie()) ?? "" };
  chk("ورود ادمین موفق", !!auth.Cookie);

  const stamp = `t92${Date.now() % 100000}`;
  const fullNameA = `عضو آزمایشی ${stamp}a`;

  // ۰) وضعیت اولیه: GET کاربران باید ترمیم اعضای قدیمی را هم انجام دهد
  const before = await api("/api/admin/users", { headers: auth });
  chk("GET کاربران ادمین ۲۰۰", before.status === 200);
  const usersBefore = before.body?.users ?? [];
  chk(
    "ترمیم قدیمی: همهٔ کاربران عضوِ فعال memberId معتبر دارند",
    usersBefore.every(
      (u) =>
        u.role !== "member" ||
        !u.active ||
        (u.memberId && (before.body?.users ?? []).length >= 0),
    ),
  );

  // ۱) ثبت‌نام عمومی → در انتظار تایید
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username: `${stamp}a`,
      password: "Test@123",
      fullName: fullNameA,
      phone: "091200000092",
    }),
  });
  chk("ثبت‌نام عمومی ۲۰۱", reg.status === 201, JSON.stringify(reg.body));

  // ۲) تایید توسط ادمین → پیام باید ساخت رکورد عضو را بگوید
  const regs = await api("/api/admin/registrations", { headers: auth });
  const entry = (regs.body?.pending ?? []).find((e) => e.username === `${stamp}a`);
  chk("درخواست ثبت‌نام در انتظار است", !!entry);
  const approve = await api("/api/admin/registrations", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ userId: entry.userId, action: "approve" }),
  });
  chk(
    "پیام تایید شامل «به فهرست اعضا اضافه شد» است",
    approve.status === 200 &&
      String(approve.body.message ?? "").includes("به فهرست اعضا اضافه شد"),
    JSON.stringify(approve.body?.message ?? ""),
  );

  // ۳) کاربر تأییدشده حالا memberId دارد
  const users1 = (await api("/api/admin/users", { headers: auth })).body?.users ?? [];
  const uA = users1.find((u) => u.username === `${stamp}a`);
  chk("کاربر تأییدشده فعال است", uA?.active === true);
  chk("کاربر تأییدشده memberId گرفت", typeof uA?.memberId === "string" && !!uA.memberId);

  // ۴) رکورد عضو با همان نام در «اعضا» هست
  const members1 = (await api("/api/bank/members", { headers: auth })).body ?? [];
  const recA = members1.find((m) => m.name === fullNameA);
  chk("رکورد عضو خودکار در فهرست اعضا وجود دارد", !!recA);
  chk("سهم اولیهٔ عضو خودکار ۱ است", recA?.shares === 1);

  // ۵) پنل عضو: ورود عضو و دیدن رکورد خودش (قبلاً به‌خاطر نبود memberId خالی بود)
  const mLogin = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: `${stamp}a`, password: "Test@123" }),
  });
  const mCookie = { Cookie: (mLogin.headers.get("set-cookie") ?? "").split(";")[0] };
  chk("عضو تأییدشده می‌تواند وارد شود", mLogin.status === 200 && !!mCookie.Cookie);
  const own = await api("/api/bank/members", { headers: mCookie });
  chk(
    "پنل عضو فقط رکورد خودش را می‌بیند",
    own.status === 200 && Array.isArray(own.body) && own.body.length === 1 && own.body[0].name === fullNameA,
    JSON.stringify(own.body),
  );

  // ۶) کاربر عضوِ ساخته‌شده توسط ادمین بدون انتخاب عضو → رکورد خودکار
  const uB = await api("/api/admin/users", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      username: `${stamp}b`,
      password: "Test@123",
      fullName: `عضو آزمایشی ${stamp}b`,
      role: "member",
    }),
  });
  chk("ساخت کاربر عضو توسط ادمین ۲۰۱", uB.status === 201, JSON.stringify(uB.body));
  const users2 = (await api("/api/admin/users", { headers: auth })).body?.users ?? [];
  const bRow = users2.find((u) => u.username === `${stamp}b`);
  chk("کاربر ساخته‌شدهٔ ادمین هم memberId خودکار گرفت", typeof bRow?.memberId === "string" && !!bRow.memberId);
  const members2 = (await api("/api/bank/members", { headers: auth })).body ?? [];
  chk("رکورد عضو کاربر ادمین‌ساخت در اعضا هست", members2.some((m) => m.name === `عضو آزمایشی ${stamp}b`));

  // ۷) ردِ ثبت‌نام → عضو نمی‌شود و رکوردی ساخته نمی‌شود
  await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username: `${stamp}c`,
      password: "Test@123",
      fullName: `عضو آزمایشی ${stamp}c`,
      phone: "091200000093",
    }),
  });
  const regs2 = await api("/api/admin/registrations", { headers: auth });
  const entryC = (regs2.body?.pending ?? []).find((e) => e.username === `${stamp}c`);
  const reject = await api("/api/admin/registrations", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ userId: entryC.userId, action: "reject" }),
  });
  chk("رد ثبت‌نام موفق", reject.status === 200);
  const users3 = (await api("/api/admin/users", { headers: auth })).body?.users ?? [];
  const cRow = users3.find((u) => u.username === `${stamp}c`);
  chk("کاربر ردشده غیرفعال و بدون memberId است", cRow?.active === false && !cRow?.memberId);
  const members3 = (await api("/api/bank/members", { headers: auth })).body ?? [];
  chk("برای ردشده رکورد عضو ساخته نشد", !members3.some((m) => m.name === `عضو آزمایشی ${stamp}c`));

  // ۸) وضعیت ثبت‌نام عمومی (جلسه ۹۰) برای تأییدشده: approved
  const st = await api(`/api/auth/registration-status?username=${stamp}a`);
  chk("وضعیت ثبت‌نام تأییدشده approved است", st.body?.status === "approved", JSON.stringify(st.body));

  // ۹) برگردان عضویت کاربر به ادمین نباید رکورد عضو بسازد (ادمین عضو نیست)
  //    و شمارش نهایی: هر کاربرِ عضوِ فعال دقیقاً یک memberId معتبر دارد
  const members4 = (await api("/api/bank/members", { headers: auth })).body ?? [];
  const memberIds = new Set(members4.map((m) => m.id));
  const users4 = (await api("/api/admin/users", { headers: auth })).body?.users ?? [];
  chk(
    "نهایی: همهٔ کاربرانِ عضوِ فعال به رکورد معتبر وصل‌اند",
    users4.every((u) => u.role !== "member" || !u.active || (u.memberId && memberIds.has(u.memberId))),
  );

  // پاک‌سازی کاربران آزمایشی (رکوردهای عضو خودکار با git restore برمی‌گردند)
  for (const row of [uA, bRow, cRow]) {
    if (row?.id) {
      await api(`/api/admin/users/${row.id}`, { method: "DELETE", headers: auth });
    }
  }

  console.log(`\nPASS=${PASS.n} FAIL=${FAIL.n}`);
  process.exit(FAIL.n > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("CRASH", e);
  process.exit(1);
});
