#!/usr/bin/env bash
#
# ساخت APK اندروید «فَم بانک» — پوستهٔ WebView روی سایت Next.js.
#
# هیچ رمزی داخل ریپو نیست (قانون ۶): رمز keystore باید از محیط بیاید:
#   KS_PASS='...' bash android/build_apk.sh
# اگر keystore وجود نداشته باشد، با GEN_KEYSTORE=1 ساخته می‌شود (فقط بار اول).
#
# نیازها: java 11+ (JRE کافی است)، ecj.jar (کامپایلر)، Android build-tools 34
# و platform android-34. مسیرها با متغیرهای محیطی ANDROID_BUILD_TOOLS /
# ANDROID_PLATFORM_JAR / ECJ_JAR / KEYSTORE قابل تغییرند؛ پیش‌فرض‌ها مطابق
# فضای کاری ایجنت است.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${OUT:-$HERE/out}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-/home/z/my-project/android-tools/android-14}"
PLATFORM_JAR="${ANDROID_PLATFORM_JAR:-/home/z/my-project/android-tools/android-34/android.jar}"
ECJ_JAR="${ECJ_JAR:-/home/z/my-project/android-tools/ecj.jar}"
KEYSTORE="${KEYSTORE:-/home/z/my-project/mostafa-apk-keystore/fambank-release.keystore}"
KS_ALIAS="${KS_ALIAS:-fambank}"
: "${KS_PASS:?KS_PASS must be set (keystore password)}"

mkdir -p "$OUT/gen" "$OUT/obj" "$OUT/dex"

if [ ! -f "$KEYSTORE" ] && [ "${GEN_KEYSTORE:-0}" = "1" ]; then
  echo "[0/6] generating release keystore at $KEYSTORE"
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" -alias "$KS_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=Fam Bank, OU=FamBank, O=Mostafa App, L=Tehran, C=IR"
fi

echo "[1/6] aapt2 compile + link"
"$BUILD_TOOLS/aapt2" compile --dir "$HERE/res" -o "$OUT/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$OUT/app-unsigned.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$HERE/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  --java "$OUT/gen" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 6 --version-name 1.5 \
  --auto-add-overlay

echo "[2/6] java compile (ECJ)"
java -jar "$ECJ_JAR" -nowarn -encoding UTF-8 -source 1.8 -target 1.8 \
  -cp "$PLATFORM_JAR" -d "$OUT/obj" \
  "$OUT/gen/com/fambank/app/R.java" \
  "$HERE/src/com/fambank/app/MainActivity.java" \
  "$HERE/src/com/fambank/app/PollReceiver.java" \
  "$HERE/src/com/fambank/app/BootReceiver.java"

echo "[3/6] dex (d8)"
# مهم: کل *.class باید داده شود — شامل کلاس‌های داخلی ناشناس MainActivity$1/$2.
# حذفشان = کرش آنی هنگام باز شدن اپ (باگ نسخهٔ 1.0 جلسهٔ ۷۷).
"$BUILD_TOOLS/d8" --lib "$PLATFORM_JAR" --release --min-api 24 \
  --output "$OUT/dex" \
  "$OUT/obj/com/fambank/app/"*.class

echo "[4/6] package classes.dex"
(cd "$OUT/dex" && zip -q "$OUT/app-unsigned.apk" classes.dex)

echo "[5/6] zipalign"
"$BUILD_TOOLS/zipalign" -f 4 "$OUT/app-unsigned.apk" "$OUT/app-aligned.apk"

echo "[6/6] apksigner sign + verify"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" --ks-key-alias "$KS_ALIAS" --ks-pass "pass:$KS_PASS" \
  --out "$OUT/FamBank.apk" "$OUT/app-aligned.apk"
"$BUILD_TOOLS/apksigner" verify "$OUT/FamBank.apk"

echo "OK -> $OUT/FamBank.apk"
