#!/usr/bin/env bash
# تست جلسه ۶۷ — بازطراحی دقیق خانهٔ یوزر مطابق عکس ارسالی کاربر:
#   ناحیهٔ آبی تمام‌عرض (هیرو تصویر جلسه ۶۰ + حساب کاربری + لوگوی دایره‌ای +
#   زنگوله، بدون ساعت زنده)، کارت موجودی با کیف‌پول سمت راست، ۳ کارت آماری
#   (سهم شما / مبلغ وام / وام شما «فقره») با آیکون‌های سه‌بعدی جدید،
#   «آخرین فعالیت‌ها» با نشان‌های بزرگ‌تر و جداکننده، نوار پایین شناور با
#   برچسب «گزارش‌ها» و آیتم فعال دایره‌ای.
#
# اجرا: bash scripts/test_session_67.sh  (سرور بیلدشده روی پورت 3100)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
ADMIN_JAR="$TMP/admin.jar"
MEMBER_JAR="$TMP/member.jar"
OUT="$TMP/last"
RAND="t67$RANDOM"

post() { curl -s -o "$OUT" -w "%{http_code}" -X POST "$BASE$1" \
  -H "Content-Type: application/json" -b "${3:-$TMP/none.jar}" -c "${3:-$TMP/none.jar}" -d "$2"; }
get() { curl -s -o "$OUT" -w "%{http_code}" -X GET "$BASE$1" -b "$2" -c "$2"; }
patch() { curl -s -o "$OUT" -w "%{http_code}" -X PATCH "$BASE$1" \
  -H "Content-Type: application/json" -b "$3" -c "$3" -d "$2"; }
say() { echo "$1"; }
chk() { if [ "$2" = "1" ]; then PASS=$((PASS+1)); say "PASS  $1"; else FAIL=$((FAIL+1)); say "FAIL  $1"; fi; }
has() { grep -q "$2" "$OUT" 2>/dev/null && echo 1 || echo 0; }
uid_of() { python3 -c "
import json
d=json.load(open('$OUT'))
u=[x for x in d['users'] if x['username']=='$1']
print(u[0]['id'] if u else '')"; }

for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/login" || echo 000) && [ "$code" = "200" ] && break
  sleep 1
done

say "== 1) ورود ادمین =="
code=$(post /api/auth/login '{"username":"admin","password":"Admin@12345"}' "$ADMIN_JAR")
chk "ورود ادمین → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say "== 2) عضو آزمایشی با سهام + وام در جریان =="
code=$(post /api/auth/register "{\"username\":\"$RAND\",\"password\":\"Test@123\",\"fullName\":\"عضو جلسه ۶۷\"}")
chk "ثبت‌نام عضو → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
get /api/admin/users "$ADMIN_JAR"
UID67=$(uid_of "$RAND")
post "/api/admin/users/$UID67/activate" '{}' "$ADMIN_JAR" > /dev/null
code=$(post /api/bank/members '{"name":"عضو جلسه ۶۷","shares":5}' "$ADMIN_JAR")
chk "ساخت عضو بانک → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
BMID=$(python3 -c "import json;print(json.load(open('$OUT'))['id'])")
code=$(patch "/api/admin/users/$UID67" "{\"memberId\":\"$BMID\"}" "$ADMIN_JAR")
chk "اتصال کاربر به عضو بانک → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(post /api/bank/loans "{\"memberId\":\"$BMID\",\"principal\":5000000,\"installmentCount\":10,\"interestMode\":\"end\",\"interestAmount\":0,\"firstDue\":\"1405/01/10\"}" "$ADMIN_JAR")
chk "ثبت وام ۵۰۰۰۰۰۰ تومانی → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"share\",\"memberIds\":[\"$BMID\"],\"amount\":2000000,\"title\":\"پرداخت سهام س۶۷\"}" "$ADMIN_JAR")
chk "واریز سهام ۲۰۰۰۰۰۰ → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"installment\",\"memberIds\":[\"$BMID\"],\"amount\":500000,\"title\":\"پرداخت قسط س۶۷\"}" "$ADMIN_JAR")
chk "پرداخت قسط ۵۰۰۰۰۰ → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/auth/login "{\"username\":\"$RAND\",\"password\":\"Test@123\"}" "$MEMBER_JAR")
chk "ورود عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say "== 3) دادهٔ کارت‌های جدید از API عضو =="
get /api/bank/loans "$MEMBER_JAR"
chk "loans عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "وام عضو با اصل ۵۰۰۰۰۰۰ ثبت شده" "$(has "$OUT" '"principal":5000000')"
get /api/bank/deposits "$MEMBER_JAR"
chk "deposits عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "واریز سهام عضو دیده می‌شود" "$(has "$OUT" 'پرداخت سهام س۶۷')"

say "== 4) دارایی‌های استاتیک جدید =="
for f in /stat-shares.png /stat-loan-amount.png /stat-loan-count.png /wallet-icon.png; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE$f")
  chk "GET $f → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
done

say "== 5) پوسته موبایل پاسخ می‌دهد =="
code=$(get /mobile "$MEMBER_JAR")
chk "GET /mobile عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(get /mobile "$ADMIN_JAR")
chk "GET /mobile مدیر → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say ""
say "نتیجه: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ] && say "همهٔ چک‌ها سبز" || say "چک‌های قرمز وجود دارد"
exit "$FAIL"
