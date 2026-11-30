// تست دود جلسهٔ ۸۴ — چرخهٔ ثبت‌نام عمومی و تایید/رد ادمین
// اجرا: node scripts/test_session_84.mjs <port>
// پیش‌نیاز: سرور next روی پورت داده‌شده بالا باشد و db.json از قبل بکاپ شده باشد.
const BASE = `http://localhost:${process.argv[2] || 3100}`;

const PASS = { n: 0 };
const FAIL = { n: 0 };
function chk(name, ok, extra = "") {
  if (ok) {
    PASS.n++;
    console.log(`PASS  ${name}`);
  } else {
    FAIL.n++;
    console.log(`FAIL  ${name} ${extra}`);
  }
}

/** فراخوانی با نگه‌داشتن کوکی نشست */
let adminCookie = "";
async function call(path, options = {}, useAdminCookie = false) {
  const headers = { "Content-Type": "application/json", ...(options.headers ?? {}) };
  if (useAdminCookie && adminCookie) headers.Cookie = adminCookie;
  const r = await fetch(`${BASE}${path}`, { ...options, headers });
  const setCookie = r.headers.get("set-cookie");
  return { status: r.status, body: await r.json().catch(() => ({})), setCookie };
}

const stamp = Date.now().toString(36);
const U1 = `smoke84_${stamp}`;
const U2 = `smoke84b_${stamp}`;
const PASSWD = "Test@12345";

async function main() {
  // ورود ادمین بدون رمز (فقط در محیط تست/لوکال)
  const login = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin" }),
  });
  if (login.status === 200 && login.setCookie) {
    adminCookie = login.setCookie.split(";")[0];
  }
  chk("ورود ادمین", login.status === 200 && adminCookie !== "");

  // گارد دسترسی
  const guard = await call("/api/admin/registrations");
  chk("GET ثبت‌نام‌ها بدون نشست رد می‌شود", guard.status === 401 || guard.status === 403);
  const guardPost = await call("/api/admin/registrations", {
    method: "POST",
    body: JSON.stringify({ userId: "x", action: "approve" }),
  });
  chk(
    "POST بررسی بدون نشست رد می‌شود",
    guardPost.status === 401 || guardPost.status === 403,
  );

  // ثبت‌نام دو کاربر آزمایشی
  const reg1 = await call("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username: U1, password: PASSWD, fullName: "تست تأیید", phone: "09120000001" }),
  });
  chk("ثبت‌نام کاربر اول ۲۰۱", reg1.status === 201, JSON.stringify(reg1.body));
  const reg2 = await call("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username: U2, password: PASSWD, fullName: "تست رد" }),
  });
  chk("ثبت‌نام کاربر دوم ۲۰۱", reg2.status === 201, JSON.stringify(reg2.body));

  // ورود قبل از تایید بسته است
  const preLogin = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: U1, password: PASSWD }),
  });
  chk(
    "ورود قبل از تایید ۴۰۳ با پیام «تأیید نشده»",
    preLogin.status === 403 && String(preLogin.body.error || "").includes("تأیید"),
    JSON.stringify(preLogin.body),
  );

  // فهرست ادمین: هر دو در انتظار
  const list1 = await call("/api/admin/registrations", {}, true);
  const pendUsernames = (list1.body.pending ?? []).map((e) => e.username);
  chk("فهرست در انتظار شامل هر دو ثبت‌نام", list1.status === 200 && pendUsernames.includes(U1) && pendUsernames.includes(U2), JSON.stringify(pendUsernames));
  chk("نام و تلفن ثبت‌نام‌کننده در فهرست هست", (list1.body.pending ?? []).some((e) => e.username === U1 && e.fullName === "تست تأیید" && e.phone === "09120000001"));
  const id1 = (list1.body.pending ?? []).find((e) => e.username === U1)?.userId;
  const id2 = (list1.body.pending ?? []).find((e) => e.username === U2)?.userId;
  chk("شناسه کاربرها در فهرست هست", Boolean(id1) && Boolean(id2));

  // تایید کاربر اول
  const approve = await call("/api/admin/registrations", {
    method: "POST",
    body: JSON.stringify({ userId: id1, action: "approve" }),
  }, true);
  chk("تایید موفق با پیام", approve.status === 200 && String(approve.body.message || "").includes("تأیید"), JSON.stringify(approve.body));
  chk("پس از تایید، فهرست در انتظار فقط کاربر دوم است", (approve.body.pending ?? []).map((e) => e.username).join() === U2);
  chk("بررسی‌شده‌ها شامل کاربر اول با status approved", (approve.body.reviewed ?? []).some((e) => e.username === U1 && e.status === "approved" && e.reviewedAt));

  // ورود کاربر تاییدشده موفق
  const okLogin = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: U1, password: PASSWD }),
  });
  chk("ورود کاربر تاییدشده ۲۰۰", okLogin.status === 200, JSON.stringify(okLogin.body));

  // بررسی دوباره همان درخواست خطا می‌دهد
  const reApprove = await call("/api/admin/registrations", {
    method: "POST",
    body: JSON.stringify({ userId: id1, action: "reject" }),
  }, true);
  chk("بررسی دوبارهٔ درخواست تأییدشده خطا می‌دهد", reApprove.status === 400 && String(reApprove.body.error || "").includes("قبلاً"));

  // رد کاربر دوم
  const reject = await call("/api/admin/registrations", {
    method: "POST",
    body: JSON.stringify({ userId: id2, action: "reject" }),
  }, true);
  chk("رد موفق با پیام", reject.status === 200 && String(reject.body.message || "").includes("رد"), JSON.stringify(reject.body));
  const blockedLogin = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: U2, password: PASSWD }),
  });
  chk(
    "ورود کاربر ردشده ۴۰۳ با پیام «رد شده»",
    blockedLogin.status === 403 && String(blockedLogin.body.error || "").includes("رد"),
    JSON.stringify(blockedLogin.body),
  );
  chk("پس از رد، فهرست در انتظار خالی است", (reject.body.pending ?? []).length === 0);

  console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
  process.exit(FAIL.n > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("اجرای تست شکست خورد:", e);
  process.exit(1);
});
