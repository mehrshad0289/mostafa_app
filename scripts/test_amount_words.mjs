// تست مستقل تبدیل عدد به حروف فارسی (جلسهٔ ۸۳) — اجرا:
//   node --experimental-strip-types scripts/test_amount_words.mjs
import { amountToPersianWords } from "../lib/amount-words.ts";

const PASS = { n: 0 };
const FAIL = { n: 0 };
function chk(name, got, want) {
  const ok = got === want;
  if (ok) {
    PASS.n++;
    console.log(`PASS  ${name}`);
  } else {
    FAIL.n++;
    console.log(`FAIL  ${name} → got: «${got}» want: «${want}»`);
  }
}

chk("صفر", amountToPersianWords(0), "صفر");
chk("منفی هم مثبت حساب می‌شود", amountToPersianWords(-5), "پنج");
chk("یک", amountToPersianWords(1), "یک");
chk("نه", amountToPersianWords(9), "نه");
chk("ده", amountToPersianWords(10), "ده");
chk("پانزده", amountToPersianWords(15), "پانزده");
chk("بیست", amountToPersianWords(20), "بیست");
chk("بیست و سه", amountToPersianWords(23), "بیست و سه");
chk("صد", amountToPersianWords(100), "صد");
chk("دویست و پنج", amountToPersianWords(205), "دویست و پنج");
chk("سیصد و دوازده", amountToPersianWords(312), "سیصد و دوازده");
chk("نهصد و نود و نه", amountToPersianWords(999), "نهصد و نود و نه");
chk("یک هزار", amountToPersianWords(1000), "یک هزار");
chk("دو هزار و پانصد", amountToPersianWords(2500), "دو هزار و پانصد");
chk(
  "یک هزار و دویست و سی و چهار",
  amountToPersianWords(1234),
  "یک هزار و دویست و سی و چهار",
);
chk("بیست هزار", amountToPersianWords(20000), "بیست هزار");
chk("یک میلیون", amountToPersianWords(1000000), "یک میلیون");
chk(
  "دو میلیون و سیصد هزار",
  amountToPersianWords(2300000),
  "دو میلیون و سیصد هزار",
);
chk(
  "بیست و پنج میلیون",
  amountToPersianWords(25000000),
  "بیست و پنج میلیون",
);
chk(
  "صد و بیست و سه میلیون و چهارصد و پنجاه و شش هزار و هفتصد و هشتاد و نه",
  amountToPersianWords(123456789),
  "صد و بیست و سه میلیون و چهارصد و پنجاه و شش هزار و هفتصد و هشتاد و نه",
);
chk("یک میلیارد", amountToPersianWords(1000000000), "یک میلیارد");
chk("یک هزار میلیارد", amountToPersianWords(1000000000000), "یک هزار میلیارد");
chk(
  "یک هزار میلیارد و دویست و سی و چهار میلیارد و پانصد و شصت و هفت میلیون و هشتصد و نود هزار و صد و بیست و سه",
  amountToPersianWords(1234567890123),
  "یک هزار میلیارد و دویست و سی و چهار میلیارد و پانصد و شصت و هفت میلیون و هشتصد و نود هزار و صد و بیست و سه",
);
chk(
  "رقم‌ها برای فراتر از هزار میلیارد",
  amountToPersianWords(1234567890123456),
  "1,234,567,890,123,456",
);
chk("رشتهٔ رقم فارسی", amountToPersianWords("۱۲٬۵۰۰"), "دوازده هزار و پانصد");
chk("رشتهٔ کاما", amountToPersianWords("12,500"), "دوازده هزار و پانصد");
chk("اعشار کف می‌شود", amountToPersianWords(1500.75), "یک هزار و پانصد");

console.log(`\nنتیجه: ${PASS.n} PASS / ${FAIL.n} FAIL`);
process.exit(FAIL.n > 0 ? 1 : 0);
