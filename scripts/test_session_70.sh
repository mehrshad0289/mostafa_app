#!/usr/bin/env bash
# تست جلسه ۷۰ — «مربع تراکنش متفرقه در خانهٔ ادمین دسکتاپ»:
#   seed عضو آزمایشی + واریز متفرقه ۱۰۰٬۰۰۰ + برداشت متفرقه ۳۰٬۰۰۰ برای تست
#   مرورگر؛ چک API سبک. خودِ لمس مربع و کارت جزئیات فقط با agent-browser
#   قابل چک است (SSR /admin دادهٔ کلاینت را ندارد).
#
# اجرا: bash scripts/test_session_70.sh  (سرور بیلدشده روی پورت 3100)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
ADMIN_JAR="$TMP/admin.jar"
OUT="$TMP/last"
RAND="t70$RANDOM"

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

say "== 2) عضو آزمایشی + تراکنش‌های متفرقه (دادهٔ مربع جدید) =="
code=$(post /api/auth/register "{\"username\":\"$RAND\",\"password\":\"Test@123\",\"fullName\":\"عضو جلسه ۷۰\"}")
chk "ثبت‌نام عضو → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
get /api/admin/users "$ADMIN_JAR"
UID70=$(uid_of "$RAND")
post "/api/admin/users/$UID70/activate" '{}' "$ADMIN_JAR" > /dev/null
code=$(post /api/bank/members '{"name":"عضو جلسه ۷۰","shares":5}' "$ADMIN_JAR")
chk "ساخت عضو بانک → 201" "$([ "$code" = "201" ] && echo 1 || echo 0)"
BMID=$(python3 -c "import json;print(json.load(open('$OUT'))['id'])")
code=$(patch "/api/admin/users/$UID70" "{\"memberId\":\"$BMID\"}" "$ADMIN_JAR")
chk "اتصال کاربر به عضو بانک → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"misc\",\"memberIds\":[\"$BMID\"],\"amount\":100000,\"title\":\"واریز متفرقه س۷۰\"}" "$ADMIN_JAR")
chk "واریز متفرقه ۱۰۰٬۰۰۰ → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"
code=$(post /api/bank/deposits "{\"type\":\"withdraw_misc\",\"memberIds\":[\"$BMID\"],\"amount\":30000,\"title\":\"برداشت متفرقه س۷۰\"}" "$ADMIN_JAR")
chk "برداشت متفرقه ۳۰٬۰۰۰ → 200/201" "$([ "$code" = "200" ] || [ "$code" = "201" ] && echo 1 || echo 0)"

say "== 3) سلامت داده برای مربع تراکنش متفرقه =="
code=$(get /api/bank/deposits "$ADMIN_JAR")
chk "deposits ادمین → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "واریز متفرقهٔ س۷۰ ثبت شده" "$(has "$OUT" 'واریز متفرقه س۷۰')"
chk "برداشت متفرقهٔ س۷۰ ثبت شده" "$(has "$OUT" 'برداشت متفرقه س۷۰')"

say ""
say "نتیجه: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ] && say "همهٔ چک‌ها سبز" || say "چک‌های قرمز وجود دارد"
exit "$FAIL"
