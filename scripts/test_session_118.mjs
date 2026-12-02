// تست جلسهٔ ۱۱۸ — «کاربر تکراری درست نکن»
//
// سناریوی واقعی پروداکشن (لاگ حسابرسی ۲۰۲۶-۱۲-۰۲): ثبت‌نام عمومی zinab با نام
// «زینب صبور» تایید شد؛ چون ensureMemberRecordForUser هم‌نام‌یابی نداشت، رکورد عضو
// تکراری ساخته شد؛ ادمین آن را حذف کرد و «ترمیم خودکار» بلافاصله رکورد تکراری بعدی
// را ساخت (۱۷:۲۲ ساخت تکراری → ۱۸:۱۰ حذف → ۱۸:۱۱ بازساخت تکراری).
//
// اصلاح جلسهٔ ۱۱۸: پیش از ساخت رکورد تازه، اگر عضوی با همین نام از قبل هست و به
// کاربرِ عضوِ فعالِ دیگری وصل نیست، کاربر به همان وصل می‌شود. این تست سناریوی
// پروداکشن را در هر سه مسیر قفل می‌کند:
//   ۱) تایید ثبت‌نام عمومی (reviewRegistration) — پیام «وصل شد» + بدون رکورد تکراری
//   ۲) ترمیم خودکار (ensureBankMemberRecords از GET ادمین) — اکانتِ dangling به عضوِ
//      هم‌نام وصل می‌شود نه رکورد تازه
//   ۳) ساخت کاربر توسط ادمین بدون انتخاب عضو — همان
//   ۴) گارد ابهام: دو عضو هم‌نامِ آزاد → رکورد تازه (بدون حدس)
//   ۵) گارد اشتغال: عضوِ هم‌نامِ متصل به اکانتِ فعالِ دیگر → رکورد تازه
//   ۶) نام با فاصلهٔ اضافه هم بعد از trim هم‌نام شمرده می‌شود
//   ۷) مسیر قدیمی سالم: نامِ بدون هم‌نام → رکورد تازه مثل قبل
//   ۸) پنل یوزر عضوِ وصل‌شده دادهٔ واقعی را می‌بیند (GET /api/bank/loans با کوکی عضو)
//
// اجرا:
//   npm run build && npx next start -p 3122 &
//   node scripts/test_session_118.mjs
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

const REAL_ID = "m118-zinab-real";
const NAME = "زینب صبور";

function seedDb() {
  const db = JSON.parse(ORIGINAL);
  // پاکسازی leftover ران‌های قبلی (کاربران/اعضای تست و درخواست‌های ثبت‌نام‌شان)
  const testUserIds = new Set(
    (db.users ?? [])
      .filter((u) => String(u.username).startsWith("test118") || u.username === "dbg118")
      .map((u) => u.id),
  );
  db.users = (db.users ?? []).filter((u) => !testUserIds.has(u.id));
  if (db.bank.settings?.registrationRequests) {
    for (const id of testUserIds) delete db.bank.settings.registrationRequests[id];
  }
  db.bank.members = (db.bank.members ?? []).filter(
    (m) => m.id !== REAL_ID && m.name !== NAME,
  );
  db.bank.deposits = (db.bank.deposits ?? []).filter((d) => d.memberId !== REAL_ID);
  db.bank.loans = (db.bank.loans ?? []).filter((l) => l.memberId !== REAL_ID);
  db.bank.members.unshift({
    id: REAL_ID,
    name: NAME,
    shares: 3,
    phone: "",
    gender: "female",
    note: "رکورد واقعی شبیه‌سازی‌شدهٔ پروداکشن",
    totalDeposited: 1200000,
    settled: false,
    settledAt: null,
    settlementClaim: null,
    settlementDebt: null,
    settlementNet: null,
    createdAt: "2021-10-22T08:30:00.000Z",
  });
  db.bank.deposits = (db.bank.deposits ?? []).filter((d) => d.memberId !== REAL_ID);
  db.bank.deposits.push({
    id: "d118-1",
    memberId: REAL_ID,
    memberName: NAME,
    type: "share",
    amount: 1200000,
    periodKey: "1405/09",
    title: "پرداخت سهام ۱۴۰۵/۰۹/۰۲",
    createdAt: "2026-11-30T10:00:00.000Z",
  });
  db.bank.loans = (db.bank.loans ?? []).filter((l) => l.memberId !== REAL_ID);
  db.bank.loans.push({
    id: "l118-1",
    memberId: REAL_ID,
    memberName: NAME,
    principal: 9000000,
    interestAmount: 0,
    totalAmount: 9000000,
    disbursedAmount: 9000000,
    interestMode: "beginning",
    installmentCount: 2,
    status: "active",
    createdAt: "2026-11-30T10:00:00.000Z",
    note: "تست جلسهٔ ۱۱۸",
    schedule: [
      { id: "l118-1-i1", number: 1, amount: 4500000, dueAt: "1405/10/05" },
      { id: "l118-1-i2", number: 2, amount: 4500000, dueAt: "1405/11/05" },
    ],
    payments: [],
  });
  writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function userOf(body, username) {
  const list = Array.isArray(body) ? body : body?.users ?? body?.items ?? [];
  return (list ?? []).find((u) => u.username === username);
}

async function memberCount(adminCookie, name = NAME) {
  const res = await api("/api/bank/members", {}, adminCookie);
  return {
    count: (res.body ?? []).filter((m) => m.name === name).length,
    total: (res.body ?? []).length,
    res,
  };
}

async function main() {
  console.log("== تست جلسهٔ ۱۱۸ (کاربر تکراری درست نکن) ==");

  seedDb();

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

  // دادهٔ seed دیده می‌شود (خواندن از فایل در هر درخواست)
  const seeded = await memberCount(adminCookie);
  chk("عضو واقعی «زینب صبور» بعد از seed یکتاست", seeded.count === 1, `count=${seeded.count}`);

  // ---------- ۱) تایید ثبت‌نام عمومی → وصل به عضوِ موجود ----------
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username: "test118z",
      password: "Test118pass",
      fullName: NAME,
      phone: "091200011811",
      gender: "female",
    }),
  });
  chk("ثبت‌نام عمومی test118z ۲۰۱", reg.status === 201, JSON.stringify(reg.body));

  const pending = await api("/api/admin/registrations", {}, adminCookie);
  const entry = (pending.body?.pending ?? []).find((e) => e.username === "test118z");
  chk("درخواست ثبت‌نام در فهرست ادمین", !!entry, JSON.stringify(pending.body).slice(0, 200));

  const approve = await api(
    "/api/admin/registrations",
    { method: "POST", body: JSON.stringify({ userId: entry.userId, action: "approve" }) },
    adminCookie,
  );
  chk("تایید ثبت‌نام ۲۰۰", approve.status === 200, JSON.stringify(approve.body).slice(0, 200));
  chk(
    "پیام تایید: «وصل شد» و «تکراری ساخته نشد»",
    typeof approve.body?.message === "string" &&
      approve.body.message.includes("وصل شد") &&
      approve.body.message.includes("تکراری ساخته نشد"),
    approve.body?.message ?? "",
  );

  const users1 = await api("/api/admin/users", {}, adminCookie);
  const z1 = userOf(users1.body, "test118z");
  chk("اکانت test118z به عضوِ واقعی وصل شد", z1?.memberId === REAL_ID, `memberId=${z1?.memberId}`);
  const afterApprove = await memberCount(adminCookie);
  chk("بدون رکورد تکراری بعد از تایید (شمارش «زینب صبور» = ۱)", afterApprove.count === 1, `count=${afterApprove.count}`);

  const audit1 = await api("/api/bank/audit", {}, adminCookie);
  const log1 = Array.isArray(audit1.body) ? audit1.body : audit1.body?.auditLog ?? [];
  chk(
    "حسابرسی: اتصال به عضوِ موجود با منبع «تایید ثبت‌نام عمومی»",
    log1.some(
      (e) =>
        String(e.detail).includes("از ساخته‌شدن رکورد تکراری جلوگیری شد") &&
        String(e.detail).includes("تایید ثبت‌نام عمومی") &&
        String(e.detail).includes("test118z"),
    ),
  );

  // ---------- ۸) پنل یوزرِ وصل‌شده دادهٔ واقعی را می‌بیند ----------
  const zLogin = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "test118z", password: "Test118pass" }),
  });
  const zCookie = cookieOf(zLogin);
  chk("ورود test118z موفق", zLogin.status === 200 && !!zCookie, JSON.stringify(zLogin.body));
  const zLoans = await api("/api/bank/loans", {}, zCookie);
  chk(
    "پنل یوزر وامِ عضوِ واقعی را می‌بیند (نه رکورد خالی)",
    Array.isArray(zLoans.body) && zLoans.body.some((l) => l.id === "l118-1" && l.memberId === REAL_ID),
    JSON.stringify(zLoans.body)?.slice(0, 200),
  );

  // ---------- ۲) ترمیم خودکار → اکانتِ dangling به عضوِ هم‌نام وصل می‌شود ----------
  const dbMid = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  const u = dbMid.users.find((x) => x.username === "test118z");
  u.memberId = "m118-dangling-nonexistent";
  writeFileSync(DATA_FILE, JSON.stringify(dbMid, null, 2));

  await api("/api/admin/users", {}, adminCookie); // GET ادمین → ensureBankMemberRecords

  const users2 = await api("/api/admin/users", {}, adminCookie);
  const z2 = userOf(users2.body, "test118z");
  chk("ترمیم خودکار اکانتِ dangling را به عضوِ هم‌نام وصل کرد", z2?.memberId === REAL_ID, `memberId=${z2?.memberId}`);
  const afterRepair = await memberCount(adminCookie);
  chk("بدون بازساختِ تکراری بعد از ترمیم (شمارش «زینب صبور» = ۱)", afterRepair.count === 1, `count=${afterRepair.count}`);

  const audit2 = await api("/api/bank/audit", {}, adminCookie);
  const log2 = Array.isArray(audit2.body) ? audit2.body : audit2.body?.auditLog ?? [];
  chk(
    "حسابرسی: اتصال با منبع «ترمیم خودکار اعضا»",
    log2.some((e) => String(e.detail).includes("ترمیم خودکار اعضا") && String(e.detail).includes("از ساخته‌شدن رکورد تکراری جلوگیری شد")),
  );

  // ---------- ۳) ساخت کاربر توسط ادمین بدون انتخاب عضو → وصل به موجود ----------
  // اول test118z را غیرفعال می‌کنیم تا عضوِ واقعی «آزاد» شود (وگرنه گاردِ اشتغال
  // درست کار می‌کند و رکورد تازه می‌سازد — همان انتظارِ تست ۵)
  const users2b = await api("/api/admin/users", {}, adminCookie);
  const z1b = userOf(users2b.body, "test118z");
  const deact0 = await api(`/api/admin/users/${z1b.id}/deactivate`, { method: "POST" }, adminCookie);
  chk("غیرفعال‌سازی test118z برای آزادشدن عضو", deact0.status === 200 || deact0.status === 201, JSON.stringify(deact0.body).slice(0, 150));
  const create3 = await api(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({ username: "test118z3", password: "Test118pass", role: "member", fullName: NAME, phone: "091200011813" }),
    },
    adminCookie,
  );
  chk("ساخت کاربر ادمینی ۲۰۰/۲۰۱", create3.status === 200 || create3.status === 201, JSON.stringify(create3.body).slice(0, 200));
  const users3 = await api("/api/admin/users", {}, adminCookie);
  const z3 = userOf(users3.body, "test118z3");
  chk("اکانت ادمینی هم به عضوِ موجود وصل شد", z3?.memberId === REAL_ID, `memberId=${z3?.memberId}`);
  const afterCreate = await memberCount(adminCookie);
  chk("بدون رکورد تکراری بعد از ساخت ادمینی (شمارش = ۱)", afterCreate.count === 1, `count=${afterCreate.count}`);
  // test118z3 را هم غیرفعال می‌کنیم تا در تست ابهام دو نامزدِ آزاد داشته باشیم
  const z3b = userOf(users3.body, "test118z3");
  const deact3 = await api(`/api/admin/users/${z3b.id}/deactivate`, { method: "POST" }, adminCookie);
  chk("غیرفعال‌سازی test118z3", deact3.status === 200 || deact3.status === 201, JSON.stringify(deact3.body).slice(0, 150));

  // ---------- ۴) گارد ابهام: دو عضو هم‌نامِ آزاد → رکورد تازه ----------
  const dup = await api(
    "/api/bank/members",
    { method: "POST", body: JSON.stringify({ name: NAME, shares: 1, phone: "091200011899" }) },
    adminCookie,
  );
  chk("عضو دومِ هم‌نام ساخته شد", dup.status === 201 && typeof dup.body?.id === "string", JSON.stringify(dup.body).slice(0, 150));
  const dupId = dup.body?.id;
  const create4 = await api(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({ username: "test118z4", password: "Test118pass", role: "member", fullName: NAME, phone: "091200011814" }),
    },
    adminCookie,
  );
  chk("ساخت کاربر در وضعیت ابهام ۲۰۰/۲۰۱", create4.status === 200 || create4.status === 201, JSON.stringify(create4.body).slice(0, 150));
  const users4 = await api("/api/admin/users", {}, adminCookie);
  const z4 = userOf(users4.body, "test118z4");
  chk(
    "در ابهام رکورد تازه ساخته می‌شود (بدون حدس)",
    z4?.memberId && z4.memberId !== REAL_ID && z4.memberId !== dupId,
    `memberId=${z4?.memberId}`,
  );
  const afterAmbig = await memberCount(adminCookie);
  chk("در ابهام شمارش «زینب صبور» = ۳", afterAmbig.count === 3, `count=${afterAmbig.count}`);

  // پاکسازی وضعیت ابهام
  const z4User = userOf(users4.body, "test118z4");
  const delU4 = await api(`/api/admin/users/${z4User.id}`, { method: "DELETE" }, adminCookie);
  chk("حذف کاربر test118z4", delU4.status === 200 || delU4.status === 204, String(delU4.status));
  const delM4 = await api(`/api/bank/members/${z4.memberId}`, { method: "DELETE" }, adminCookie);
  chk("حذف عضوِ تازهٔ test118z4", delM4.status === 200 || delM4.status === 204, String(delM4.status));
  const delDup = await api(`/api/bank/members/${dupId}`, { method: "DELETE" }, adminCookie);
  chk("حذف عضو دومِ هم‌نام", delDup.status === 200 || delDup.status === 204, String(delDup.status));

  // ---------- ۵) گارد اشتغال: عضوِ هم‌نامِ متصل به اکانتِ فعالِ دیگر → رکورد تازه ----------
  // test118z را دوباره فعال می‌کنیم (عضوِ واقعی را اشغال می‌کند)
  const users4b = await api("/api/admin/users", {}, adminCookie);
  const z1c = userOf(users4b.body, "test118z");
  const act0 = await api(`/api/admin/users/${z1c.id}/activate`, { method: "POST" }, adminCookie);
  chk("فعال‌سازی مجدد test118z", act0.status === 200 || act0.status === 201, JSON.stringify(act0.body).slice(0, 150));
  const create5 = await api(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({ username: "test118z5", password: "Test118pass", role: "member", fullName: NAME, phone: "091200011815" }),
    },
    adminCookie,
  );
  chk("ساخت کاربر دوم با نامِ اشغال‌شده ۲۰۰/۲۰۱", create5.status === 200 || create5.status === 201, JSON.stringify(create5.body).slice(0, 150));
  const users5 = await api("/api/admin/users", {}, adminCookie);
  const z5 = userOf(users5.body, "test118z5");
  chk(
    "عضوِ اشغال‌شده دوباره وصل نمی‌شود — رکورد تازه",
    z5?.memberId && z5.memberId !== REAL_ID,
    `memberId=${z5?.memberId}`,
  );
  const z5User = userOf(users5.body, "test118z5");
  await api(`/api/admin/users/${z5User.id}`, { method: "DELETE" }, adminCookie);
  await api(`/api/bank/members/${z5.memberId}`, { method: "DELETE" }, adminCookie);

  // ---------- ۶) نام با فاصلهٔ اضافه → بعد از trim هم‌نام شمرده می‌شود ----------
  // test118z را دوباره غیرفعال می‌کنیم تا عضوِ واقعی آزاد شود
  const users5b = await api("/api/admin/users", {}, adminCookie);
  const z1User = userOf(users5b.body, "test118z");
  const deact = await api(`/api/admin/users/${z1User.id}/deactivate`, { method: "POST" }, adminCookie);
  chk("غیرفعال‌سازی test118z", deact.status === 200 || deact.status === 201, JSON.stringify(deact.body).slice(0, 150));
  const create6 = await api(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({ username: "test118z6", password: "Test118pass", role: "member", fullName: `  ${NAME}  `, phone: "091200011816" }),
    },
    adminCookie,
  );
  chk("ساخت کاربر با فاصلهٔ اضافه ۲۰۰/۲۰۱", create6.status === 200 || create6.status === 201, JSON.stringify(create6.body).slice(0, 150));
  const users6 = await api("/api/admin/users", {}, adminCookie);
  const z6 = userOf(users6.body, "test118z6");
  chk("نامِ با فاصلهٔ اضافه هم به عضوِ موجود وصل شد", z6?.memberId === REAL_ID, `memberId=${z6?.memberId}`);
  const afterTrim = await memberCount(adminCookie);
  chk("شمارش «زینب صبور» بعد از trim همچنان = ۱", afterTrim.count === 1, `count=${afterTrim.count}`);
  const z6User = userOf(users6.body, "test118z6");
  await api(`/api/admin/users/${z6User.id}`, { method: "DELETE" }, adminCookie);

  // ---------- ۷) مسیر قدیمی سالم: نامِ بدون هم‌نام → رکورد تازه ----------
  const reg7 = await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username: "test118n",
      password: "Test118pass",
      fullName: "عضو تازهٔ جلسهٔ ۱۱۸",
      phone: "091200011817",
    }),
  });
  chk("ثبت‌نام نامِ تازه ۲۰۱", reg7.status === 201, JSON.stringify(reg7.body).slice(0, 150));
  const pending7 = await api("/api/admin/registrations", {}, adminCookie);
  const entry7 = (pending7.body?.pending ?? []).find((e) => e.username === "test118n");
  const approve7 = await api(
    "/api/admin/registrations",
    { method: "POST", body: JSON.stringify({ userId: entry7.userId, action: "approve" }) },
    adminCookie,
  );
  chk("تایید نامِ تازه ۲۰۰", approve7.status === 200, JSON.stringify(approve7.body).slice(0, 150));
  chk(
    "پیام مسیر قدیمی: «به فهرست اعضا اضافه شد»",
    typeof approve7.body?.message === "string" && approve7.body.message.includes("به فهرست اعضا اضافه شد"),
    approve7.body?.message ?? "",
  );
  const afterNew = await memberCount(adminCookie, "عضو تازهٔ جلسهٔ ۱۱۸");
  chk("برای نامِ تازه رکورد جدید ساخته شد (شمارش = ۱)", afterNew.count === 1, `count=${afterNew.count}`);

  // ---------- پایان ----------
  writeFileSync(DATA_FILE, ORIGINAL); // برگشت کامل دادهٔ محلی
  console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
  if (FAIL.n > 0) process.exit(1);
}

main().catch((err) => {
  console.error("خطای غیرمنتظره:", err);
  // حتی در کرش هم دادهٔ محلی باید برگردد تا leftover نماند
  try {
    writeFileSync(DATA_FILE, ORIGINAL);
  } catch {}
  process.exit(1);
});
