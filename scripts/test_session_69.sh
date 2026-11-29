#!/usr/bin/env bash
# تست جلسه ۶۹ — «نوار برند بالای تب «خدمات» یوزر با شعار کلمه‌به‌کلمه»:
#   seed عضو آزمایشی با دادهٔ واقعی برای تست مرورگر + چک API سبک.
#   خودِ انیمیشن کلمه‌به‌کلمه فقط با agent-browser قابل چک است
#   (SSR /mobile فقط اسکلت لودینگ است — نکتهٔ جلسه ۶۶).
#
# اجرا: bash scripts/test_session_69.sh  (سرور بیلدشده روی پورت 3100)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
ADMIN_JAR="$TMP/admin.jar"
MEMBER_JAR="$TMP/member.jar"
OUT="$TMP/last"
RAND="t69$RANDOM"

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

say "== 2) عضو آزمایشی (کاربر تست نوار خدمات) =="
code=$(post /api/auth/register "{\"username\":\"$RAND\",\"password\":\"Test@123\",\"fullName\":\"عضو جلسه ۶۹\"}")
chk "ثبت‌نام عضو → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
get /api/admin/users "$ADMIN_JAR"
UID69=$(uid_of "$RAND")
post "/api/admin/users/$UID69/activate" '{}' "$ADMIN_JAR" > /dev/null
code=$(post /api/bank/members '{"name":"عضو جلسه ۶۹","shares":5}' "$ADMIN_JAR")
chk "ساخت عضو بانک → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
BMID=$(python3 -c "import json;print(json.load(open('$OUT'))['id'])")
code=$(patch "/api/admin/users/$UID69" "{\"memberId\":\"$BMID\"}" "$ADMIN_JAR")
chk "اتصال کاربر به عضو بانک → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(post /api/auth/login "{\"username\":\"$RAND\",\"password\":\"Test@123\"}" "$MEMBER_JAR")
chk "ورود عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say "== 3) سلامت API عضو =="
get /api/auth/me "$MEMBER_JAR"
chk "me عضو → 200 و memberId متصل" "$(has "$OUT" '"memberId":"'$BMID'"')"
get /api/bank/deposits "$MEMBER_JAR"
chk "deposits عضو → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say ""
say "نتیجه: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ] && say "همهٔ چک‌ها سبز" || say "چک‌های قرمز وجود دارد"
exit "$FAIL"
