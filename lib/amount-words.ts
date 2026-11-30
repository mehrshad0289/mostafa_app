/**
 * تبدیل مبلغ به حروف فارسی — مستقل و client-safe (بدون هیچ import)
 * تا هم در کامپوننت‌ها و هم در اسکریپت تست مستقیم استفاده شود (جلسهٔ ۸۳).
 * تا ۹۹۹٬۹۹۹٬۹۹۹٬۹۹۹٬۹۹۹ (هزار میلیارد) پشتیبانی می‌شود؛ بزرگ‌تر از آن رقم‌ها
 * برمی‌گردد تا هرگز کلمهٔ نادرست تولید نشود.
 */

const ONES = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"];
const TEENS = [
  "ده",
  "یازده",
  "دوازده",
  "سیزده",
  "چهارده",
  "پانزده",
  "شانزده",
  "هفده",
  "هجده",
  "نوزده",
];
const TENS = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"];
const HUNDREDS = [
  "",
  "صد",
  "دویست",
  "سیصد",
  "چهارصد",
  "پانصد",
  "ششصد",
  "هفتصد",
  "هشتصد",
  "نهصد",
];
const SCALES = ["", "هزار", "میلیون", "میلیارد", "هزار میلیارد"];

/** سه‌رقمی ۰ تا ۹۹۹ به حروف — خروجی با « و » به هم می‌چسبند */
function threeDigitsToWords(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h > 0) parts.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    parts.push(TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t > 0) parts.push(TENS[t]);
    if (o > 0) parts.push(ONES[o]);
  }
  return parts.join(" و ");
}

/** مبلغ (عدد صحیح نامنفی) به حروف فارسی — «صفر» برای صفر */
export function amountToPersianWords(amount: number | string): string {
  const clean =
    typeof amount === "number"
      ? Math.floor(Math.abs(amount))
      : Math.floor(
          Math.abs(
            Number(
              String(amount)
                .replace(/[\u066c\u060c,\s]/g, "")
                .replace(/[۰-۹]/g, (d) =>
                  String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)),
                ),
            ) || 0,
          ),
        );
  if (!Number.isFinite(clean) || clean <= 0) return "صفر";
  if (clean > 999_999_999_999_999) {
    return clean.toLocaleString("en-US");
  }
  const groups: number[] = [];
  let rest = clean;
  while (rest > 0) {
    groups.push(rest % 1000);
    rest = Math.floor(rest / 1000);
  }
  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    if (groups[i] === 0) continue;
    const groupWords = threeDigitsToWords(groups[i]);
    const scale = SCALES[i] ?? "";
    words.push(scale ? `${groupWords} ${scale}` : groupWords);
  }
  return words.join(" و ") || "صفر";
}
