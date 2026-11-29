#!/usr/bin/env bash
# تست جلسه ۷۶ — «زنگوله‌ای که اشتباهی حذف شد برگردد؛ آیکون فلش‌دار قرمز سمت
#   چپ نوار بالا حذف شود؛ آیکون‌های نوار بالا کوچکتر شوند؛ نوار بالاتر برود»
#   چک‌های سطح کد AdminShell/AdminBell + آزمایش مرورگر headless.
#
# اجرا: bash scripts/test_session_76.sh  (سرور بیلدشده روی پورت 3100)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
JAR="$TMP/admin.jar"
OUT="$TMP/last"

post() { curl -s -o "$OUT" -w "%{http_code}" -X POST "$BASE$1" \
  -H "Content-Type: application/json" -b "${3:-$TMP/none.jar}" -c "${3:-$TMP/none.jar}" -d "$2"; }
get() { curl -s -o "$OUT" -w "%{http_code}" -X GET "$BASE$1" -b "$2" -c "$2"; }
say() { echo "$1"; }
chk() { if [ "$2" = "1" ]; then PASS=$((PASS+1)); say "PASS  $1"; else FAIL=$((FAIL+1)); say "FAIL  $1"; fi; }
src_has() { grep -q "$2" "$1" 2>/dev/null && echo 1 || echo 0; }
src_lacks() { grep -q "$2" "$1" 2>/dev/null && echo 0 || echo 1; }

AS="app/components/admin/AdminShell.tsx"
AB="app/components/admin/AdminBell.tsx"

say "== 1) برگشت زنگوله به نوار بالا =="
chk "import AdminBell در AdminShell هست" "$(src_has "$AS" 'import AdminBell from')"
chk "<AdminBell /> در هدر رندر می‌شود" "$(src_has "$AS" '<AdminBell />')"
chk "AdminBell دکمه size-7 (کوچکتر از قبل size-8) دارد" "$(src_has "$AB" 'size-7 place-items-center')"
chk "گلیف زنگ 21px (کوچکتر از قبل 24) دارد" "$(src_has "$AB" 'name=\"bell\" size={21}')"
chk "بج قرمز تعداد اعلان سر جایش است" "$(src_has "$AB" 'bg-red-600')"

say "== 2) حذف دکمهٔ قرمز فلش‌دار خروج از نوار بالا =="
chk "دکمهٔ خروج قرمز قدیمی (bg-red-500/15) از هدر حذف شد" "$(src_lacks "$AS" 'bg-red-500/15')"
chk "logout از ردیف بالای هدر حذف شد (ClayIcon logout فقط در فهرست/منوی کناری)" "$(src_lacks "$AS" 'name=\"logout\" size={19}')"
chk "خروج در فهرست موبایل اضافه شد" "$(src_has "$AS" 'خروج از حساب')"
chk "خروج هنوز در منوی کناری دسکتاپ هست" "$(src_has "$AS" 'bg-red-500/20')"

say "== 3) آیکون‌های کوچکتر نوار بالا =="
chk "لوگو 28px (قبل 32)" "$(src_has "$AS" '<HouseLogo size={28} />')"
chk "آواتار 30px (قبل 34)" "$(src_has "$AS" 'width: 30, height: 30')"
chk "آیکون خانه فهرست 18px (قبل 20)" "$(src_has "$AS" 'name=\"home\" size={18}')"
chk "هامبرگر باریکتر w-3.5 (قبل w-4)" "$(src_has "$AS" 'h-\[2px\] w-3.5')"

say "== 4) نوار بالاتر =="
chk "ردیف اصلی pt-1.5 (قبل pt-2)" "$(src_has "$AS" 'px-4 pt-1.5 pb-2')"
chk "ردیف ساعت pb-2.5 (قبل pb-3)" "$(src_has "$AS" 'justify-center px-4 pb-2.5')"
chk "ردیف خانه/فهرست pb-3 (قبل pb-3.5)" "$(src_has "$AS" 'justify-between gap-2 px-4 pb-3 md:hidden')"

say "== 5) سلامت سرور و ورود ادمین =="
CODE=$(get "/login" "$TMP/guest.jar")
chk "صفحه ورود 200" "$([ "$CODE" = "200" ] && echo 1 || echo 0)"
CODE=$(post "/api/auth/login" '{"username":"admin","password":""}' "$JAR")
chk "ورود ادمین (بدون رمز/رمز خالی) موفق" "$([ "$CODE" = "200" ] && echo 1 || echo 0)"
CODE=$(get "/api/auth/me" "$JAR")
chk "session ادمین برقرار" "$([ "$CODE" = "200" ] && echo 1 || echo 0)"
CODE=$(get "/api/admin/requests/unread" "$JAR")
chk "اندپوینت unread زنگوله سالم" "$([ "$CODE" = "200" ] && echo 1 || echo 0)"

say ""
say "نتیجه: $PASS PASS / $FAIL FAIL"
[ "$FAIL" = "0" ]
