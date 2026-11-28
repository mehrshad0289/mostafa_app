#!/usr/bin/env bash
# تست جلسه ۶۶ — بازطراحی پوسته موبایل لایه یوزر به درخواست کاربر:
#   نوار پایین عضو ۴ آیتمی (خدمات | خانه | گزارش | بیشتر)، حذف کامل نوار بالایی
#   پوسته، خانهٔ یوزر با دایرهٔ لوگو بالا-راست + زنگوله + ساعت زنده، تب «خدمات» =
#   فقط ۴ مربع، تب «بیشتر» = گرید خدمات قبلی + مستطیل یک‌تیکهٔ برند، مدیر بدون تغییر.
#
# توجه: پوستهٔ /mobile محتوایش کلاینت‌ساید رندر می‌شود (SSR فقط حالت «در حال باز
# کردن…» است) — چک‌های ظاهری و تعاملی (۴ آیتم نوار، دایرهٔ لوگو، مستطیل برند،
# بازگشت بخش‌ها، مودال خروج، پرش اکشن‌های سریع) با agent-browser و اسکرین‌شات
# انجام شد (جلسه ۶۶ در HANDOFF). این اسکریپت فقط بذر داده + سلامت API را چک می‌کند.
#
# اجرا: bash scripts/test_session_66.sh  (سرور بیلدشده باید روی پورت 3100 بالا باشد)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
ADMIN_JAR="$TMP/admin.jar"
MEMBER_JAR="$TMP/member.jar"
OUT="$TMP/last"
RAND="t66$RANDOM"

post() { # post <path> <json> [jar]
  local jar="${3:-$TMP/none.jar}"
  curl -s -o "$OUT" -w "%{http_code}" -X POST "$BASE$1" \
    -H "Content-Type: application/json" -b "$jar" -c "$jar" -d "$2"
}
get() { # get <path> <jar>
  curl -s -o "$OUT" -w "%{http_code}" -X GET "$BASE$1" -b "$2" -c "$2"
}
patch() { # patch <path> <json> <jar>
  curl -s -o "$OUT" -w "%{http_code}" -X PATCH "$BASE$1" \
    -H "Content-Type: application/json" -b "$3" -c "$3" -d "$2"
}
say() { echo "$1"; }
chk() { # chk <name> <expr result 0/1>
  if [ "$2" = "1" ]; then PASS=$((PASS+1)); say "PASS  $1";
  else FAIL=$((FAIL+1)); say "FAIL  $1"; fi
}
has() { grep -q "$2" "$OUT" 2>/dev/null && echo 1 || echo 0; }
uid_of() { python3 -c "
import json
d=json.load(open('$OUT'))
u=[x for x in d['users'] if x['username']=='$1']
print(u[0]['id'] if u else '')"; }

# ---------- آماده‌سازی ----------
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/login" || echo 000) && [ "$code" = "200" ] && break
  sleep 1
done

say "== 1) ورود ادمین =="
code=$(post /api/auth/login '{"username":"admin","password":"Admin@12345"}' "$ADMIN_JAR")
chk "ورود ادمین → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say "== 2) ساخت عضو آزمایشی و اتصال به بانک =="
code=$(post /api/auth/register "{\"username\":\"$RAND\",\"password\":\"Test@123\",\"fullName\":\"عضو جلسه ۶۶ دوم\"}")
chk "ثبت‌نام عضو → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
get /api/admin/users "$ADMIN_JAR"
UID66=$(uid_of "$RAND")
code=$(post "/api/admin/users/$UID66/activate" '{}' "$ADMIN_JAR")
chk "فعال‌سازی عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(post /api/bank/members '{"name":"عضو جلسه ۶۶ دوم","shares":5}' "$ADMIN_JAR")
chk "ساخت عضو بانک → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
BMID=$(python3 -c "import json;print(json.load(open('$OUT'))['id'])")
code=$(patch "/api/admin/users/$UID66" "{\"memberId\":\"$BMID\"}" "$ADMIN_JAR")
chk "اتصال کاربر به عضو بانک → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(post /api/auth/login "{\"username\":\"$RAND\",\"password\":\"Test@123\"}" "$MEMBER_JAR")
chk "ورود عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"share\",\"memberIds\":[\"$BMID\"],\"amount\":150000,\"title\":\"پرداخت سهام س۶۶\"}" "$ADMIN_JAR")
chk "واریز سهام → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"misc\",\"memberIds\":[\"$BMID\"],\"amount\":100000,\"title\":\"واریز متفرقه س۶۶\"}" "$ADMIN_JAR")
chk "واریز متفرقه → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"withdraw_misc\",\"memberIds\":[\"$BMID\"],\"amount\":30000,\"title\":\"برداشت متفرقه س۶۶\"}" "$ADMIN_JAR")
chk "برداشت متفرقه → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"

say "== 3) پوسته موبایل پاسخ می‌دهد (SSR = اسکلت لودینگ) =="
code=$(get /mobile "$MEMBER_JAR")
chk "GET /mobile عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "عضو: اسکلت لودینگ برند دارد" "$(has "$OUT" '/logo.png')"
code=$(get /mobile "$ADMIN_JAR")
chk "GET /mobile مدیر → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say "== 4) سلامت APIها (رگرسیون) =="
code=$(get /api/auth/me "$MEMBER_JAR")
chk "me عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "me عضو: نقش member" "$(has "$OUT" '"role":"member"')"
code=$(get /api/bank/deposits "$MEMBER_JAR")
chk "deposits عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "واریز سهام عضو دیده می‌شود" "$(has "$OUT" 'پرداخت سهام س۶۶')"
code=$(get /api/member/notifications "$MEMBER_JAR")
chk "notifications عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say ""
say "نتیجه: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ] && say "همهٔ چک‌ها سبز" || say "چک‌های قرمز وجود دارد"
exit "$FAIL"
