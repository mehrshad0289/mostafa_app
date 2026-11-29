#!/usr/bin/env bash
# تست جلسه ۷۱ — «اپ موبایل» (PWA):
#   manifest + آیکون‌های any/maskable + سرویس‌ورکر + متاهای iOS در HTML +
#   safe-area standalone. لمس مربع «نصب اپ» و رندر بخش نصب فقط با
#   agent-browser قابل چک است (خودِ بخش سمت کلاینت رندر می‌شود).
#
# اجرا: bash scripts/test_session_71.sh  (سرور بیلدشده روی پورت 3100)
set -u
BASE="http://localhost:3100"
PASS=0; FAIL=0
TMP=$(mktemp -d)
OUT="$TMP/last"
say() { echo "$1"; }
chk() { if [ "$2" = "1" ]; then PASS=$((PASS+1)); say "PASS  $1"; else FAIL=$((FAIL+1)); say "FAIL  $1"; fi; }

for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/login" || echo 000) && [ "$code" = "200" ] && break
  sleep 1
done

say "== 1) manifest =="
code=$(curl -s -o "$OUT" -w "%{http_code}" "$BASE/manifest.webmanifest")
chk "GET /manifest.webmanifest → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "name = فَم بانک" "$(python3 -c "import json;d=json.load(open('$OUT'));print(1 if d.get('name')=='فَم بانک' else 0)")"
chk "start_url = /mobile" "$(python3 -c "import json;d=json.load(open('$OUT'));print(1 if d.get('start_url')=='/mobile' else 0)")"
chk "display = standalone" "$(python3 -c "import json;d=json.load(open('$OUT'));print(1 if d.get('display')=='standalone' else 0)")"
chk "dir = rtl و lang = fa" "$(python3 -c "import json;d=json.load(open('$OUT'));print(1 if d.get('dir')=='rtl' and d.get('lang')=='fa' else 0)")"
chk "۴ آیکون (۲ any + ۲ maskable)" "$(python3 -c "
import json
d = json.load(open('$OUT'))
icons = d.get('icons', [])
p = [i.get('purpose') for i in icons]
print(1 if p.count('any') == 2 and p.count('maskable') == 2 else 0)")"

say "== 2) آیکون‌ها =="
for spec in "pwa/icon-192.png 192" "pwa/icon-512.png 512" "pwa/icon-maskable-192.png 192" "pwa/icon-maskable-512.png 512"; do
  set -- $spec
  code=$(curl -s -o "$TMP/icon.png" -w "%{http_code}" "$BASE/$1")
  ok=$([ "$code" = "200" ] && python3 -c "from PIL import Image;im=Image.open('$TMP/icon.png');print(1 if im.size==($2,$2) else 0)" || echo 0)
  chk "$1 → 200 و ${2}×${2}" "$ok"
done

say "== 3) سرویس‌ورکر =="
code=$(curl -s -o "$OUT" -w "%{http_code}" "$BASE/sw.js")
chk "GET /sw.js → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "sw.js: درخواست‌های /api کش نمی‌شوند" "$(grep -q 'startsWith("/api/")' "$OUT" && echo 1 || echo 0)"

say "== 4) HTML /mobile: لینک manifest و متاهای iOS و safe-area =="
code=$(curl -s -o "$OUT" -w "%{http_code}" "$BASE/mobile")
chk "GET /mobile → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
chk "link rel=manifest" "$(grep -q 'rel="manifest"' "$OUT" && echo 1 || echo 0)"
chk "apple-mobile-web-app-capable = yes" "$(grep -q 'name="apple-mobile-web-app-capable" content="yes"' "$OUT" && echo 1 || echo 0)"
chk "mobile-web-app-capable = yes (اندروید)" "$(grep -q 'name="mobile-web-app-capable" content="yes"' "$OUT" && echo 1 || echo 0)"
chk "apple-mobile-web-app-status-bar-style = black-translucent" "$(grep -q 'name="apple-mobile-web-app-status-bar-style" content="black-translucent"' "$OUT" && echo 1 || echo 0)"
chk "apple-mobile-web-app-title = فَم بانک" "$(grep -q 'name="apple-mobile-web-app-title" content="فَم بانک"' "$OUT" && echo 1 || echo 0)"
chk "apple-touch-icon لینک شده" "$(grep -q 'rel="apple-touch-icon"' "$OUT" && echo 1 || echo 0)"
chk "ثبت سرویس‌ورکر در head" "$(grep -q 'serviceWorker.register("/sw.js")' "$OUT" && echo 1 || echo 0)"
chk "theme-color = #1a46af" "$(grep -q 'name="theme-color" content="#1a46af"' "$OUT" && echo 1 || echo 0)"
chk "viewport-fit=cover" "$(grep -q 'viewport-fit=cover' "$OUT" && echo 1 || echo 0)"
chk "کلاس mobile-shell در پوسته" "$(grep -q 'mobile-shell' "$OUT" && echo 1 || echo 0)"

say "== 5) رگرسیون سبک =="
code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/login")
chk "GET /login → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"
code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/")
chk "GET / → 200" "$([ "$code" = "200" ] && echo 1 || echo 0)"

say ""
say "نتیجه: $PASS PASS / $FAIL FAIL"
[ "$FAIL" = "0" ]
