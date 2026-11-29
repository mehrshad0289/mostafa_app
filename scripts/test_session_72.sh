#!/usr/bin/env bash
# تست جلسه ۷۲ — «در پنل یوزر اندازهٔ تمام صفحات یکسان باشد؛ وقتی کشویی باز
#   می‌کنی یک اندازه باشند»: چک‌های سطح کد برای یک‌قالبی صفحه‌های پوستهٔ
#   /mobile (عرض محتوا + فاصلهٔ بالا/پایین + هم‌قامتی مودال‌های بازشو)
#   + چک API سبک ادمین/عضو برای اطمینان از سلامت اجرا.
#
# اجرا: bash scripts/test_session_72.sh  (سرور بیلدشده روی پورت 3100)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
ADMIN_JAR="$TMP/admin.jar"
OUT="$TMP/last"

post() { curl -s -o "$OUT" -w "%{http_code}" -X POST "$BASE$1" \
  -H "Content-Type: application/json" -b "${3:-$TMP/none.jar}" -c "${3:-$TMP/none.jar}" -d "$2"; }
get() { curl -s -o "$OUT" -w "%{http_code}" -X GET "$BASE$1" -b "$2" -c "$2"; }
say() { echo "$1"; }
chk() { if [ "$2" = "1" ]; then PASS=$((PASS+1)); say "PASS  $1"; else FAIL=$((FAIL+1)); say "FAIL  $1"; fi; }
src_has() { grep -q "$2" "$1" 2>/dev/null && echo 1 || echo 0; }
src_lacks() { grep -q "$2" "$1" 2>/dev/null && echo 0 || echo 1; }

DV="app/components/DashboardView.tsx"
SS="app/components/mobile/ServicesScreen.tsx"
SD="app/components/mobile/ServiceDetailScreen.tsx"
TS="app/components/mobile/TransactionsScreen.tsx"

say "== 1) عرض محتوای یکسان در همهٔ صفحات (حذف سقف 21rem) =="
chk "کلاس قدیمی mx-auto max-w-[21rem] حذف شده" "$(src_lacks "$DV" 'mx-auto grid w-full max-w-\[21rem\]')"
chk "گرید ۲×۲ خدمات تمام‌عرض (grid w-full grid-cols-2)" "$(src_has "$DV" 'grid w-full grid-cols-2 gap-3')"
chk "کامنت جلسه ۷۲ کنار گرید هست" "$(src_has "$DV" 'جلسه ۷۲')"

say "== 2) فاصلهٔ بالای صفحات پد-دار یکسان (pt-4) =="
chk "main داشبورد embedded با pt-4" "$(src_has "$DV" 'w-full space-y-4 px-4 pb-6 pt-4')"
chk "هیروی خانه با -mt-4 جبران شد" "$(src_has "$DV" 'relative -mx-4 -mt-4 overflow-hidden')"
chk "ریشهٔ تب بیشتر با pt-4 و pb-6" "$(src_has "$SS" 'space-y-5 px-4 pb-6 pt-4')"
chk "جزئیات خدمات با pt-4 و pb-6" "$(src_has "$SD" 'px-4 pb-6 pt-4')"
chk "گزارش‌ها با pb-6" "$(src_has "$TS" 'div className="pb-6"')"

say "== 3) مودال‌های بازشو هم‌قامت (max-w-md + max-h-[85vh] + rounded-3xl) =="
chk "Modal داشبورد max-h-[85vh]" "$(src_has "$DV" 'max-h-\[85vh\] w-full max-w-md overflow-y-auto rounded-3xl')"
chk "Modal داشبورد دیگر 90vh ندارد" "$(src_lacks "$DV" 'max-h-\[90vh\]')"
chk "مودال خروج بیشتر max-w-md" "$(src_has "$SS" 'max-h-\[85vh\] w-full max-w-md')"
chk "پنل زنگوله عضو از قبل 85vh/max-w-md" "$(src_has 'app/components/mobile/MemberBell.tsx' 'max-h-\[85vh\] w-full max-w-md')"
chk "مودال جزئیات گزارش‌ها 85vh/max-w-md" "$(src_has "$TS" 'max-h-\[85vh\] w-full max-w-md')"

say "== 4) سلامت اجرا (API) =="
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/login" || echo 000) && [ "$code" = "200" ] && break
  sleep 1
done
code=$(post /api/auth/login '{"username":"admin","password":"Admin@12345"}' "$ADMIN_JAR")
chk "ورود ادمین → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
get /api/auth/me "$ADMIN_JAR"
chk "me ادمین → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(curl -s -o "$OUT" -w "%{http_code}" "$BASE/mobile")
chk "صفحهٔ /mobile → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say ""
say "نتیجه: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ] && say "همهٔ چک‌ها سبز" || say "چک‌های قرمز بالا را درست کنید"
exit $([ "$FAIL" = "0" ] && echo 0 || echo 1)
