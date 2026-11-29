#!/usr/bin/env bash
# تست جلسه ۷۴ — «در پنل ادمین دکمه سرچ کلی بالای سر صفحه اول؛ در پنل یوزر همه
#   کلمه حساب کاربری حذف شود بجای آن دکمه سرچ کلی قرار گیرد»:
#   چک‌های سطح کد برای هر سه جای‌گذاری GlobalSearch (ادمین دسکتاپ، خانهٔ موبایل
#   مدیر، هیروی خانهٔ یوزر) + حذف برچسب «حساب کاربری» + گلیف search + سلامت
#   اندپوینت‌های دادهٔ سرچ (نقش‌محور) با بذر t74* — بدون تغییر schema.
#
# اجرا: bash scripts/test_session_74.sh  (سرور بیلدشده روی پورت 3100)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
ADMIN_JAR="$TMP/admin.jar"
MEMBER_JAR="$TMP/member.jar"
OUT="$TMP/last"

post() { curl -s -o "$OUT" -w "%{http_code}" -X POST "$BASE$1" \
  -H "Content-Type: application/json" -b "${3:-$TMP/none.jar}" -c "${3:-$TMP/none.jar}" -d "$2"; }
get() { curl -s -o "$OUT" -w "%{http_code}" -X GET "$BASE$1" -b "$2" -c "$2"; }
say() { echo "$1"; }
chk() { if [ "$2" = "1" ]; then PASS=$((PASS+1)); say "PASS  $1"; else FAIL=$((FAIL+1)); say "FAIL  $1"; fi; }
src_has() { grep -q "$2" "$1" 2>/dev/null && echo 1 || echo 0; }
src_lacks() { grep -q "$2" "$1" 2>/dev/null && echo 0 || echo 1; }

GS="app/components/GlobalSearch.tsx"
DV="app/components/DashboardView.tsx"
AD="app/admin/page.tsx"
MB="app/mobile/page.tsx"
CI="app/components/mobile/ClayIcon.tsx"

say "== 1) کامپوننت GlobalSearch (سرچ کلی مشترک دو نقش) =="
chk "فایل GlobalSearch.tsx هست" "$([ -f "$GS" ] && echo 1 || echo 0)"
chk "دو واریانت bar/hero دارد" "$(src_has "$GS" 'variant = "bar"')"
chk "نرمال‌سازی ارقام فارسی/عربی دارد" "$(src_has "$GS" '06F0')"
chk "بستن با Esc دارد" "$(src_has "$GS" 'Escape')"
chk "دکمهٔ برگشت گوشی مودال را می‌بندد (useBackHandler)" "$(src_has "$GS" 'useBackHandler')"
chk "فهرست کاربران فقط برای مدیر (api/admin/users مشروط)" "$(src_has "$GS" 'Promise.resolve({ users: \[\] })')"
chk "مودال هم‌قامت یوزر 85vh/rounded-3xl/max-w-md" "$(src_has "$GS" 'max-h-\[85vh\]')"

say "== 2) گلیف search در ClayIcon =="
chk "نوع ClayIconName شامل search" "$(src_has "$CI" '| "search";')"
chk "تُن search در TONES" "$(src_has "$CI" 'search: \["#9CC6FF", "#4C82E0"\]')"
chk "گلیف ذره‌بین (circle) در GLYPHS" "$(src_has "$CI" 'circle cx=\"10.8\"')"

say "== 3) پنل یوزر: حذف «حساب کاربری» + دکمهٔ سرچ در هیرو =="
chk "برچسب UI «حساب کاربری» از هیرو حذف شده" "$(src_lacks "$DV" '>حساب کاربری</p>')"
chk "GlobalSearch واریانت hero در هیرو نشسته" "$(src_has "$DV" '<GlobalSearch variant=\"hero\" />')"
chk "import GlobalSearch در DashboardView" "$(src_has "$DV" 'import GlobalSearch')"
chk "کامنت جلسه ۷۴ کنار هیرو هست" "$(src_has "$DV" 'جلسه ۷۴')"

say "== 4) پنل ادمین: نوار سرچ بالای هیرو (دسکتاپ + موبایل) =="
chk "دسکتاپ /admin نوار bar را بالای هیرو گذاشت" "$(src_has "$AD" '<GlobalSearch variant=\"bar\" />')"
chk "import GlobalSearch در ادمین دسکتاپ" "$(src_has "$AD" 'import GlobalSearch')"
chk "نوار در اولین عنصر قبل از هیروی جلسه ۶۰ است" "$(python3 - <<'PY'
import re
src = open("app/admin/page.tsx").read()
gs = src.find('<GlobalSearch variant="bar" />')
hero = src.find('هیرو خوش‌آمدگویی با تصویر سه‌بعدی')
print(1 if 0 < gs < hero else 0)
PY
)"
chk "خانهٔ موبایل مدیر نوار bar دارد" "$(src_has "$MB" '<GlobalSearch variant=\"bar\" />')"
chk "import GlobalSearch در پوستهٔ موبایل" "$(src_has "$MB" 'import GlobalSearch')"

say "== 5) سلامت اجرا + اندپوینت‌های دادهٔ سرچ =="
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/login" || echo 000) && [ "$code" = "200" ] && break
  sleep 1
done
chk "صفحهٔ /login → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(post /api/auth/login '{"username":"admin","password":"Admin@12345"}' "$ADMIN_JAR")
chk "ورود ادمین → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
for ep in /api/bank/deposits /api/bank/loans /api/bank/members /api/admin/users; do
  code=$(get "$ep" "$ADMIN_JAR")
  chk "GET $ep (ادمین) → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
done

say "== 6) بذر t74* + ایزولاسیون نقش عضو (دادهٔ سرچ نقش‌محور) =="
# پسوند تصادفی — اجرای تکراری بذر تکراری نمی‌سازد (الگوی جلسه ۶۵)
SFX="$(date +%s | tail -c 6)"
code=$(post /api/bank/members "{\"name\":\"جستجوگر تست t74-$SFX\",\"shares\":2,\"phone\":\"09120000$SFX\",\"gender\":\"male\"}" "$ADMIN_JAR")
chk "ساخت عضو بذر → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
MEMBER_ID=$(python3 -c "import json;print(json.load(open('$OUT'))['id'])" 2>/dev/null || echo "")
code=$(post /api/admin/users "{\"username\":\"t74search$SFX\",\"password\":\"T74!pass\",\"fullName\":\"کاربر تست سرچ\",\"role\":\"member\",\"memberId\":\"$MEMBER_ID\"}" "$ADMIN_JAR")
chk "ساخت کاربر بذر → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"share\",\"memberIds\":[\"$MEMBER_ID\"],\"amount\":500000}" "$ADMIN_JAR")
chk "واریزی سهام بذر → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/auth/login "{\"username\":\"t74search$SFX\",\"password\":\"T74!pass\"}" "$MEMBER_JAR")
chk "ورود عضو بذر → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
get /api/bank/deposits "$MEMBER_JAR"
COUNT=$(python3 -c "import json;print(len(json.load(open('$OUT'))))" 2>/dev/null || echo -1)
chk "عضو فقط تراکنش‌های خودش را می‌بیند (۱ رکورد)" "$([ "$COUNT" = "1" ] && echo 1 || echo 0)"
code=$(get /api/admin/users "$MEMBER_JAR")
chk "فهرست کاربران برای عضو → 403" "$([ "$code" = "403" ] && echo 1 || echo 0)"

say ""
say "نتیجه: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ] && say "همهٔ چک‌ها سبز" || say "چک‌های قرمز بالا را درست کنید"
exit $([ "$FAIL" = "0" ] && echo 0 || echo 1)
