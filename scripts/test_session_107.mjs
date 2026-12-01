// تست رگرسیون جلسهٔ ۱۰۷ — فرمول مانده خالص: «جمع واریزی سهام − بدهی وام، فقط همین»
// درخواست کاربر: «باید جمع واریزی سهام از بدهی وام کم شود فقط همین» + «عصمت رو
// اشتباه حساب کردی اون تعهد آذر رو حساب کرده» — باگ قبلی: مانده تعهد ماه جاری از
// مانده خالص کم می‌شد. اجرا:
//   node --import ./scripts/t78-register-ts.mjs scripts/test_session_107.mjs
import { register } from "node:module";
register(new URL("./t78-ts-resolve.mjs", import.meta.url));

import {
  memberClaim,
  memberDebt,
  memberNet,
  memberShareDue,
} from "../lib/bank.ts";

const PASS = { n: 0 };
const FAIL = { n: 0 };
function chk(name, got, want) {
  const ok = got === want;
  if (ok) {
    PASS.n++;
    console.log(`PASS  ${name} = ${got}`);
  } else {
    FAIL.n++;
    console.log(`FAIL  ${name} → got: ${got}  want: ${want}`);
  }
}

// «حالا» ثابت: ۲ دسامبر ۲۰۲۶ ≈ ۱۱ آذر ۱۴۰۵ — ماه جاری = ۱۴۰۵/۰۹
const NOW = new Date("2026-12-02T08:30:00Z");
const CUR = "1405/09";
const AMOUNT = 400000;

// عضو مثل عصمت: ۱ سهم، عضویت ۱۴۰۰/۰۷/۲۹، واریزی‌ها تا ۱۴۰۵/۰۸ (آذر هنوز پرداخت نشده)
const esmat = {
  id: "m-esmat",
  name: "عصمت حقیقی",
  shares: 1,
  createdAt: "2021-10-21T12:00:00.000Z", // ۱۴۰۰/۰۷/۲۹
  shareDueExempt: false,
};

function shareDeposits(total, months) {
  // months: فهرست periodKey های «۱۴۰۰/۰۷» … — مبالغ روی توزیع ثابت ۴۰۰هزار
  const rows = [];
  for (const pk of months) {
    rows.push({
      id: `d-${pk}`,
      memberId: esmat.id,
      type: "share",
      amount: 400000,
      periodKey: pk,
      title: `پرداخت سهام ${pk}/۰۸`,
      createdAt: `2025-01-01T12:00:00.000Z`,
      payments: [],
    });
  }
  return rows;
}

// ۶۱ ماه × ۴۰۰هزار از ۱۴۰۰/۰۷ تا ۱۴۰۵/۰۸ = ۲۴٬۴۰۰٬۰۰۰ (آذر ۱۴۰۵ غایب)
const months61 = [];
for (let y = 1400, m = 7, i = 0; i < 61; i++) {
  months61.push(`${y}/${String(m).padStart(2, "0")}`);
  m++;
  if (m > 12) { m = 1; y++; }
}
const depEsmat = shareDeposits(61 * AMOUNT, months61);
const totalEsmat = 61 * AMOUNT;

// ۱) باگ گزارش‌شده: تعهد آذر (۴۰۰هزار) نباید در مانده خالص عصمت اثر بگذارد
chk("تعهد ماه جاری عصمت (آذر) = ۴۰۰هزار", memberShareDue(esmat, depEsmat, AMOUNT, NOW).left, AMOUNT);
chk("مانده خالص عصمت = کل واریزی‌ها (تعهد حذف شد)", memberNet(depEsmat, [], esmat.id), totalEsmat);
chk("مانده خالص عصمت ≠ واریزی − تعهد (باگ قدیمی)", memberNet(depEsmat, [], esmat.id), totalEsmat);
// بدهی کل با تعهد می‌ماند (ستون جداگانهٔ خودش)
chk("بدهی کل عصمت = ۰ وام + ۴۰۰هزار تعهد", memberDebt(esmat, depEsmat, [], AMOUNT, NOW), AMOUNT);

// ۲) هم‌تای عصمت که آذر را پرداخته — مانده خالص = کل واریزی‌ها (قاعدهٔ یکسان)
const ghamar = { ...esmat, id: "m-ghamar", name: "قمر حقیقی" };
const depGhamar = [
  ...depEsmat.map((d) => ({ ...d, memberId: ghamar.id })),
  {
    id: "d-ghamar-azar",
    memberId: ghamar.id,
    type: "share",
    amount: AMOUNT,
    periodKey: CUR,
    title: "پرداخت سهام ۱۴۰۵/۰۹/۰۵",
    createdAt: "2026-11-24T12:00:00.000Z",
  },
];
chk("تعهد قمر (آذر پرداخت شده) = ۰", memberShareDue(ghamar, depGhamar, AMOUNT, NOW).left, 0);
chk("مانده خالص قمر = کل واریزی‌ها", memberNet(depGhamar, [], ghamar.id), totalEsmat + AMOUNT);
// نکتهٔ مقایسهٔ کاربر: مانده خالص هر عضو = واریزی خودش، مستقل از وضعیت تعهد ماه

// ۳) عضو بدهکار با وام (مثل خاطره): مانده خالص = واریزی − مانده وام
const khaterEH = { ...esmat, id: "m-kh", name: "خاطره", shareDueExempt: true };
const depKh = [
  { id: "d-kh-1", memberId: khaterEH.id, type: "share", amount: 6500000, periodKey: "1405/08", title: "سهم", createdAt: "2026-11-10T12:00:00.000Z" },
];
const loanKh = {
  id: "l-kh",
  memberId: khaterEH.id,
  totalAmount: 10000000,
  payments: [{ id: "p1", amount: 3000000, paidAt: "2026-06-01T12:00:00.000Z" }],
};
chk("مانده خالص عضو وام‌دار = واریزی − مانده وام", memberNet(depKh, [loanKh], khaterEH.id), 6500000 - 7000000);
chk("تعهد عضو معاف = ۰", memberShareDue(khaterEH, depKh, AMOUNT, NOW).left, 0);
chk("بدهی کل عضو وام‌دار معاف = مانده وام", memberDebt(khaterEH, depKh, [loanKh], AMOUNT, NOW), 7000000);

// ۴) عضو غیرمعاف با وام: مانده خالص باز هم مستقل از تعهد
const maryam = { ...esmat, id: "m-my", name: "مریم حقیقی", shares: 2 };
const depMy = depEsmat.map((d) => ({ ...d, memberId: maryam.id, amount: 400000 }));
const loanMy = { id: "l-my", memberId: maryam.id, totalAmount: 20000000, payments: [{ id: "p1", amount: 500000, paidAt: "2026-07-01T12:00:00.000Z" }] };
chk("مانده خالص مریم = واریزی − مانده وام", memberNet(depMy, [loanMy], maryam.id), 61 * AMOUNT - 19500000);
chk("بدهی کل مریم = مانده وام + تعهد", memberDebt(maryam, depMy, [loanMy], AMOUNT, NOW), 19500000 + 800000);

// ۵) ناوردأ کلی: مانده خالص همیشه = memberClaim − Σ مانده وام‌ها
for (const [m, dep, ls] of [
  [esmat, depEsmat, []],
  [ghamar, depGhamar, []],
  [khaterEH, depKh, [loanKh]],
  [maryam, depMy, [loanMy]],
]) {
  const loansRem = ls.reduce((s, l) => s + Math.max(0, Number(l.totalAmount) - l.payments.reduce((x, p) => x + p.amount, 0)), 0);
  chk(`ناوردای ${m.name}`, memberNet(dep, ls, m.id), memberClaim(dep, m.id) - loansRem);
}

console.log(`\n${PASS.n} PASS / ${FAIL.n} FAIL`);
if (FAIL.n > 0) process.exit(1);
