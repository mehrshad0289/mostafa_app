# فَم بانک — نسخهٔ اندروید (APK)

پوستهٔ **WebView** روی همین اپ Next.js: سایت داخل یک WebView تمام‌صفحهٔ برنددار
باز می‌شود. هیچ منطق/داده‌ای داخل اپ نیست؛ هر تغییری در سایت بلافاصله داخل اپ هم
دیده می‌شود (بدون آپدیت APK). URL شروع: `/mobile` (مثل PWA؛ اگر کاربر لاگین نباشد
سایت خودش به `/login` می‌برد).

دامنهٔ شروع (نسخهٔ ۱٫۳ به بعد): `https://mostafaapp-git-main-mehrshads-projects-97f03628.vercel.app/mobile`
— دامنهٔ کوتاه قدیمی `mostafaapp.vercel.app` از پروژهٔ Vercel جدا شده و ۴۰۴
DEPLOYMENT_NOT_FOUND می‌دهد (دلیل گزارش «نصب شد اما باز نمی‌شود»، جلسهٔ ۸۱)؛
alias برنچِ main با هر پوش به main خودش به‌روز می‌شود. اگر صاحب پروژه دامنهٔ
کوتاه را دوباره در داشبورد Vercel وصل کند، اپ همچنان با همین alias کار می‌کند.

## امکانات اپ

- آیکون و نام برند «فَم بانک» (آیکون‌ها از `public/pwa/` ساخته می‌شوند)
- اسپلش سرمه‌ای (`theme_color` مانیفست) + نوار وضعیت هم‌رنگ
- دکمهٔ برگشت گوشی = برگشت داخل اپ (تاریخچهٔ WebView)
- صفحهٔ فارسی «اتصال برقرار نشد» با دکمهٔ «تلاش دوباره» وقتی سایت/اینترنت در دسترس نیست
- پیوندهای غیر http (tel:, mailto:, …) به اپ‌های دیگر سپرده می‌شوند
- دانلودهای معمولی با DownloadManager (فایل‌های blob فقط پیام راهنما می‌دهند)

## ساخت APK

نیازمندی‌ها: `java` (11+؛ JRE کافی است)، کامپایلر `ecj.jar`، Android **build-tools 34**
و **platform android-34** (فقط `android.jar`). در فضای کاری ایجنت این‌ها از قبل در
`/home/z/my-project/android-tools/` هستند (build-tools در پوشهٔ `android-14` که نام
کد‌نسن ۳۴ است، platform در `android-34`، و `ecj.jar` از Maven Central).

```bash
# ۱) آیکون‌ها (فقط وقتی public/pwa/ عوض شده)
python3 android/make_launcher_icons.py

# ۲) بیلد و امضا (رمز keystore از محیط؛ هرگز در گیت نیست — قانون ۶)
KS_PASS='...' bash android/build_apk.sh
# خروجی: android/out/FamBank.apk (aligned + signed + verify شده)
```

بار اول اگر keystore نباشد، با `GEN_KEYSTORE=1` ساخته می‌شود:

```bash
GEN_KEYSTORE=1 KS_PASS='...' bash android/build_apk.sh
```

## امضا و انتشار

- keystore انتشار **خارج از ریپو** نگهداری می‌شود (پیش‌فرض اسکریپت:
  `/home/z/my-project/mostafa-apk-keystore/fambank-release.keystore`) و رمز آن فقط در
  چت به صاحب پروژه گفته شده است — در گیت/دوکیومنت نمی‌آید (قانون ۶).
- **keystore را نگه دارید**: هر آپدیت APK باید با همان امضا باشد وگرنه اندروید آپدیت
  روی نصب قبلی را قبول نمی‌کند (باید پاک‌نصب شود).
- برای انتشار در گوگل‌پلی به AAB نیاز است (از همین پروژه با Gradle یا `bundletool`
  قابل تبدیل/ساخت است)؛ برای نصب مستقیم (sideload) همین APK کافی است.

## جزئیات فنی

- `package`: `com.fambank.app` — `minSdk 24` (اندروید ۷+) — `targetSdk 34` —
  `versionCode 5` / `versionName 1.4` (۱٫۰ باگ «نصب ولی کرش هنگام باز شدن» داشت:
  کلاس‌های داخلی از dex افتاده بودند؛ ۱٫۲ خطای HTTP فریم اصلی مثل ۴۰۴ را هم با
  صفحهٔ فارسی برنددار نشان می‌دهد؛ ۱٫۳ دامنهٔ شروع به alias زندهٔ Vercel تغییر
  کرد چون دامنهٔ قدیمی از پروژه جدا شده بود و اپ صفحهٔ «سرور در دسترس نیست»
  نشان می‌داد؛ ۱٫۴ همان پوسته با keystore جدید — keystore نسخهٔ ۱٫۳ و رمز آن با
  بازیافت فضای کاری ایجنت از بین رفته بود و ناچار keystore تازه ساخته شد؛ **APK
  ۱٫۴ روی نصب قبلی آپدیت نمی‌شود و باید اول نسخهٔ قبلی uninstall شود** (اثر
  انگشت گواهی SHA-256: `c575ea4d9786e0f98b08158d01c156e5c47f239600ed1c124229cd57c6c6f58a`)
- فقط مجوز `INTERNET`؛ `usesCleartextTraffic=false` (فقط https)
- آیکون adaptive (اندروید ۸+) از `icon-maskable-*` + آیکون legacy از `icon-*`
- `android/` جزو بیلد Next.js نیست و هیچ تاثیری روی سایت/دیپلوی ندارد
