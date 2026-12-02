// تست جلسهٔ ۱۱۵ — «تاریخ سررسیدهای دقیق بر اساس تقویم شمسی باشد روز مشخصی از ماه»
// درخواست کاربر: سررسید قسط‌ها باید روی یک روز مشخصِ ماه شمسی ثابت بماند. باگ قبلی:
// makeSchedule با ماه میلادی گام می‌برد و روز شمسی هر ماه جلو می‌رفت
// (۹ مهر → ۱۰ آبان → ۱۱ دی → …).
// پوشش تست:
//   ۱) وام تازهٔ ۱۵ قسطی: همهٔ سررسیدها روی روزِ لنگر (۹) در ماه‌های متوالی شمسی
//      حتی عبور از مرز سال (۱۴۰۵/۱۲ → ۱۴۰۶/۰۱)
//   ۲) clamp روزِ بزرگ‌تر از طول ماه: لنگر ۳۱ مهر → قسط دوم ۳۰ آبان (ماه ۳۰روزه)
//   ۳) لنگر ۳۰ بهمن → قسط دوم اسفند (۲۹/۳۰) و قسط سوم ۳۰ فروردین سال بعد
//   ۴) نقطهٔ نرمال‌سازی: dryRun روی دادهٔ سالم = صفر تغییر (idempotent)
//   ۵) وام دریف‌شده (شبیه‌سازی دادهٔ قدیمی با ویرایش مستقیم db.json): dryRun فقط
//      قسط‌های پرداخت‌نشده را گزارش می‌دهد؛ اجرای واقعی روزشان را روی لنگر
//      می‌گذارد و قسط پرداخت‌شده دست‌نخورده می‌ماند؛ اجرای دوباره صفر تغییر
//   ۶) پاکسازی و برگشت data/db.json
// اجرا:
//   npm run build && npx next start -p 3123 &
//   node --import ./scripts/t78-register-ts.mjs scripts/test_session_115.mjs
import { register } from "node:module";
register(new URL("./t78-ts-resolve.mjs", import.meta.url));
import { readFileSync, writeFileSync } from "node:fs";
import { jalaliToGregorian, jalaliParts, jalaliMonthLength } from "../lib/bank.ts";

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

const BASE = process.env.BASE_URL ?? "http://localhost:3123";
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

/** اجزای شمسی یک ISO — با تقویم persian و ساعت UTC (سررسیدها ۱۲:۰۰ UTC ذخیره می‌شوند) */
function jalaliOf(iso) {
  const fmt = new Intl.DateTimeFormat("en-u-ca-persian-nu-latn", {
    timeZone: "UTC",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day) };
}

/** ISO جدید از اجزای شمسی — با همان مبدأ lib/bank.ts (ساعت ۱۲:۰۰) */
function isoOf(jy, jm, jd) {
  const g = jalaliToGregorian(jy, jm, jd);
  g.setHours(12, 0, 0, 0);
  return g.toISOString();
}

async function main() {
  console.log("== تست سرور جلسهٔ ۱۱۵ (سررسید شمسی ثابت + نرمال‌سازی) ==");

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
    {
      method: "POST",
      body: JSON.stringify({ name: "تست جلسهٔ ۱۱۵", shares: 1, phone: "091200011515" }),
    },
    adminCookie,
  );
  chk("POST عضو تازه ۲۰۱", member.status === 201, JSON.stringify(member.body));
  const memberId = member.body?.id;

  async function createLoan(firstDue, count, principal) {
    const res = await api(
      "/api/bank/loans",
      {
        method: "POST",
        body: JSON.stringify({
          memberId,
          principal,
          interestAmount: 0,
          installmentCount: count,
          firstDue,
          scheduleMode: "auto",
          note: "تست سررسید شمسی ۱۱۵",
        }),
      },
      adminCookie,
    );
    return res;
  }

  // ۱) وام ۱۵ قسطی از ۹ آذر — همه روی روز ۹ با عبور از مرز سال
  const loanA = await createLoan("1405/09/09", 15, 15_000_000);
  chk("POST وام ۱۵ قسطی ۲۰۱", loanA.status === 201, JSON.stringify(loanA.body));
  const loanAId = loanA.body?.id;
  const schedA = loanA.body?.schedule ?? [];
  const jA = schedA.map((inst) => jalaliOf(inst.dueAt));
  chk("همهٔ ۱۵ قسط روی روز ۹ شمسی", jA.every((j) => j.d === 9), JSON.stringify(jA.slice(0, 4)));
  chk(
    "قسط ۱ = ۱۴۰۵/۰۹ و قسط ۴ = ۱۴۰۵/۱۲",
    jA[0].m === 9 && jA[0].y === 1405 && jA[3].m === 12 && jA[3].y === 1405,
  );
  chk(
    "قسط ۵ از مرز سال می‌گذرد: ۱۴۰۶/۰۱ روز ۹",
    jA[4].y === 1406 && jA[4].m === 1 && jA[4].d === 9,
    JSON.stringify(jA[4]),
  );
  const expectedMonths = [];
  for (let i = 0; i < 15; i++) {
    const idx = 9 - 1 + i;
    expectedMonths.push({ y: 1405 + Math.floor(idx / 12), m: (idx % 12) + 1 });
  }
  chk(
    "ماه‌های شمسی متوالی بدون پرش (۹..۱۲ سپس ۱..۹ سال بعد)",
    jA.every((j, i) => j.m === expectedMonths[i].m && j.y === expectedMonths[i].y),
  );

  // ۲) clamp: لنگر ۳۱ شهریور (ماه ۳۱روزه) → قسط دوم ۳۰ مهر (ماه ۳۰روزه؛ مهر ۳۱ ندارد)
  const loanB = await createLoan("1405/06/31", 2, 2_000_000);
  chk("POST وام لنگر ۳۱ شهریور ۲۰۱", loanB.status === 201, JSON.stringify(loanB.body));
  const jB = (loanB.body?.schedule ?? []).map((inst) => jalaliOf(inst.dueAt));
  chk("قسط ۱ = ۱۴۰۵/۰۶/۳۱", jB[0]?.y === 1405 && jB[0]?.m === 6 && jB[0]?.d === 31, JSON.stringify(jB[0]));
  chk("قسط ۲ = ۱۴۰۵/۰۷/۳۰ (مهر ۳۰روزه، clamp)", jB[1]?.y === 1405 && jB[1]?.m === 7 && jB[1]?.d === 30, JSON.stringify(jB[1]));
  // و 입력 نامعتبر (مهر ۳۱ که وجود ندارد) باید رد شود
  const loanBad = await createLoan("1405/07/31", 2, 2_000_000);
  chk("لنگر نامعتبر (مهر ۳۱) رد می‌شود", loanBad.status !== 201, JSON.stringify(loanBad.body));

  // ۳) لنگر ۳۰ بهمن → اسفند (۲۹ یا ۳۰) → فروردین سال بعد
  const loanC = await createLoan("1405/11/30", 3, 3_000_000);
  chk("POST وام لنگر ۳۰ بهمن ۲۰۱", loanC.status === 201, JSON.stringify(loanC.body));
  const jC = (loanC.body?.schedule ?? []).map((inst) => jalaliOf(inst.dueAt));
  const esfandLen = jalaliMonthLength(1405, 12);
  chk(
    `قسط ۲ = ۱۴۰۵/۱۲/${esfandLen} (طول اسفند ۱۴۰۵)`,
    jC[1]?.y === 1405 && jC[1]?.m === 12 && jC[1]?.d === esfandLen,
    JSON.stringify(jC[1]),
  );
  chk("قسط ۳ = ۱۴۰۶/۰۱/۳۰", jC[2]?.y === 1406 && jC[2]?.m === 1 && jC[2]?.d === 30, JSON.stringify(jC[2]));

  // ۴) dryRun روی دادهٔ سالم = صفر تغییر
  const dry0 = await api(
    "/api/bank/loans/normalize-schedules",
    { method: "POST", body: JSON.stringify({ dryRun: true }) },
    adminCookie,
  );
  chk("dryRun روی دادهٔ سالم ۲۰۰", dry0.status === 200, JSON.stringify(dry0.body).slice(0, 200));
  const changedMine = (dry0.body?.details ?? []).filter(
    (d) => [loanAId, loanB.body?.id, loanC.body?.id].includes(d.loanId),
  );
  chk("وام‌های تازهٔ جلسه در dryRun صفر تغییر دارند", changedMine.length === 0, JSON.stringify(changedMine).slice(0, 200));

  // ۵) شبیه‌سازی وام قدیمی دریف‌شده: پرداخت قسط ۱ + دریف روز قسط‌های بعد در db.json
  const pay1 = await api(
    `/api/bank/loans/${loanAId}/payments`,
    { method: "POST", body: JSON.stringify({ amount: 1_000_000, note: "پرداخت قسط ۱" }) },
    adminCookie,
  );
  chk("پرداخت قسط ۱ وام A — ۲۰۰", pay1.status === 200, JSON.stringify(pay1.body));

  const dbJson = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  const loanRow = dbJson.bank.loans.find((l) => l.id === loanAId);
  chk("وام A در db.json پیدا شد", !!loanRow);
  const paidIsoBefore = loanRow.schedule[0].dueAt;
  // دریف مثل مولد قدیمی: همان ماه شمسی، روز = ۹ + (شماره قسط − ۱) با سقف طول ماه
  for (const inst of loanRow.schedule) {
    if (inst.number === 1) continue; // پرداخت‌شده — دست نمی‌خورد
    const j = jalaliOf(inst.dueAt);
    const day = Math.min(9 + inst.number - 1, jalaliMonthLength(j.y, j.m));
    inst.dueAt = isoOf(j.y, j.m, day);
  }
  writeFileSync(DATA_FILE, JSON.stringify(dbJson, null, 2), "utf8");

  const dry1 = await api(
    "/api/bank/loans/normalize-schedules",
    { method: "POST", body: JSON.stringify({ dryRun: true }) },
    adminCookie,
  );
  const mine1 = (dry1.body?.details ?? []).find((d) => d.loanId === loanAId);
  chk("dryRun بعد از دریف: وام A را با تغییر گزارش می‌کند", !!mine1, JSON.stringify(dry1.body).slice(0, 300));
  const numbers = (mine1?.changes ?? []).map((c) => c.number);
  chk(
    "تغییرها فقط قسط‌های ۲ به بعد است (قسط پرداخت‌شده ۱ دست‌نخورده)",
    !!mine1 && numbers.length === 14 && !numbers.includes(1),
    JSON.stringify(numbers),
  );
  chk(
    "نمونهٔ تغییر: قسط ۲ از دریف به ۱۴۰۵/۱۰/۰۹",
    mine1?.changes?.some((c) => c.number === 2 && c.toJalali === "1405/10/09"),
    JSON.stringify(mine1?.changes?.slice(0, 2)),
  );

  const run1 = await api(
    "/api/bank/loans/normalize-schedules",
    { method: "POST", body: JSON.stringify({}) },
    adminCookie,
  );
  chk("اجرای واقعی ۲۰۰", run1.status === 200, JSON.stringify(run1.body).slice(0, 200));
  chk("اجرای واقعی: installmentsChanged ≥ ۱۴", (run1.body?.installmentsChanged ?? 0) >= 14, String(run1.body?.installmentsChanged));

  const loansAfter = await api("/api/bank/loans", {}, adminCookie);
  const loansArr = Array.isArray(loansAfter.body) ? loansAfter.body : loansAfter.body?.loans ?? [];
  const freshA = loansArr.find((l) => l.id === loanAId);
  const jAfter = (freshA?.schedule ?? []).map((inst) => jalaliOf(inst.dueAt));
  chk("بعد از نرمال‌سازی: همهٔ قسط‌های پرداخت‌نشده روی روز ۹", jAfter.slice(1).every((j) => j.d === 9), JSON.stringify(jAfter.slice(1, 5)));
  chk("قسط پرداخت‌شده ۱ عیناً همان تاریخ قبل", freshA?.schedule?.[0]?.dueAt === paidIsoBefore, `${paidIsoBefore} vs ${freshA?.schedule?.[0]?.dueAt}`);
  chk("ماه‌های شمسی بعد از نرمال‌سازی عیناً همان ماه‌های قبلی‌اند", jAfter.every((j, i) => j.m === expectedMonths[i].m && j.y === expectedMonths[i].y));

  // ۶) idempotent: اجرای دوم صفر تغییر
  const dry2 = await api(
    "/api/bank/loans/normalize-schedules",
    { method: "POST", body: JSON.stringify({ dryRun: true }) },
    adminCookie,
  );
  const mine2 = (dry2.body?.details ?? []).filter((d) => d.loanId === loanAId);
  chk("اجرای دوم idempotent است (صفر تغییر برای وام A)", mine2.length === 0, JSON.stringify(mine2).slice(0, 200));

  // پاکسازی
  const delA = await api(`/api/bank/loans/${loanAId}`, { method: "DELETE" }, adminCookie);
  const delB = await api(`/api/bank/loans/${loanB.body?.id}`, { method: "DELETE" }, adminCookie);
  const delC = await api(`/api/bank/loans/${loanC.body?.id}`, { method: "DELETE" }, adminCookie);
  chk("حذف وام‌های تست موفق", delA.status === 200 && delB.status === 200 && delC.status === 200, JSON.stringify([delA.status, delB.status, delC.status]));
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
