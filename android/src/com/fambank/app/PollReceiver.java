package com.fambank.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.text.TextUtils;
import android.webkit.CookieManager;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * بازرسِ اعلان‌های فَم بانک — جلسهٔ ۱۱۲ (به درخواست کاربر: «امکان امدن اعلان‌های
 * برنامه بر روی صفحه اصلی گوشی وجود داشته باشد»).
 *
 * WebView اعلان سیستمی ندارد و Push API هم در WebView کار نمی‌کند؛ پس اپ خودش
 * هر ۱۵ دقیقه یک‌بار (AlarmManager غیر دقیق؛ کم‌مصرف و بدون مجوز ویژه) با کوکی
 * نشستِ سایت نقطهٔ سبک <code>/api/member/poll?since=…</code> را می‌خواند و اگر
 * اعلان تازه‌ای (وام ثبت‌شده، پرداخت سهام، پیام مدیر، نتیجهٔ درخواست‌ها) بعد از
 * آخرین بار ثبت شده باشد، یک اعلان اندروید واقعی روی صفحهٔ اصلی گوشی می‌سازد.
 *
 * ملاحظات:
 * - مبنای زمانی (since) در SharedPreferences نگه داشته می‌شود؛ بار اول فقط مبنا
 *   ثبت می‌شود تا اعلان‌های قدیمی به‌صورت اسپم برسند.
 * - اگر کاربر داخل اپ لاگین نباشد (کوکی sessionId نیست) هیچ کاری نمی‌کند.
 * - نوتیفیکیشن با لمس خودِ اپ را باز می‌کند و با خواندن، خودش پاک می‌شود.
 * - هر خطا (شبکه، JSON، مجوز) بی‌صدا رد می‌شود تا اپ مزاحم نشود؛ دورهٔ بعد
 *   دوباره تلاش می‌شود.
 *
 * جلسهٔ ۱۱۶ — اعلان حالا روی صفحهٔ قفل هم با محتوای کامل نمایش داده می‌شود:
 * کانال با اهمیت بالا و VISIBILITY_PUBLIC (و اولویت بالا برای اندروید ۲۴/۲۵).
 */
public class PollReceiver extends BroadcastReceiver {

    static final String PREFS = "fambank-notif";
    static final String PREF_LAST_AT = "lastAt";
    /**
     * جلسهٔ ۱۱۶ — کانال تازه با اهمیت بالا برای نمایش کامل روی صفحهٔ قفل.
     * اهمیت کانال در اندروید ۸+ پس از ساخته‌شدن دیگر عوض نمی‌شود؛ چون نسخهٔ
     * ۱٫۵ کانال قدیمی را با IMPORTANCE_DEFAULT ساخته، کانال تازه ساخته می‌شود
     * و کانال قدیمی حذف می‌گردد (الگوی استاندارد تغییر اهمیت).
     */
    static final String CHANNEL_ID = "fambank_notifications_lock";
    static final String LEGACY_CHANNEL_ID = "fambank_notifications";
    static final int NOTIFY_ID = 1001;
    static final int ALARM_REQUEST_CODE = 2001;
    /** همان دامنهٔ زندهٔ MainActivity (نسخهٔ ۱٫۳ به بعد) */
    static final String BASE_ORIGIN =
            "https://mostafaapp-git-main-mehrshads-projects-97f03628.vercel.app";
    /** هر ۱۵ دقیقه — کمینهٔ setInexactRepeating و کم‌مصرف */
    static final long INTERVAL_MS = 15 * 60 * 1000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        final PendingResult result = goAsync();
        new Thread(() -> {
            try {
                pollOnce(context);
            } catch (Throwable ignored) {
                // اعلان حیاتی نیست؛ هر خطایی دورهٔ بعد دوباره تلاش می‌شود
            } finally {
                result.finish();
            }
        }, "fambank-poll").start();
    }

    /** چینش زنگ بازرسی — از MainActivity و BootReceiver صدا زده می‌شود */
    static void schedule(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent intent = new Intent(context, PollReceiver.class);
        PendingIntent pi = PendingIntent.getBroadcast(
                context,
                ALARM_REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long first = SystemClock.elapsedRealtime() + 60_000L;
        am.setInexactRepeating(AlarmManager.ELAPSED_REALTIME_WAKEUP, first, INTERVAL_MS, pi);
    }

    /** لحظهٔ جاری به ISO-8601 UTC (همان قالبی که سرور در «at» می‌فرستد) */
    private static String isoNow() {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date());
    }

    /** یک دور کامل: خواندن کوکی، صدا زدن سرور، ساختن اعلان، جلو بردن مبنا */
    private static void pollOnce(Context context) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String lastAt = prefs.getString(PREF_LAST_AT, null);
        if (lastAt == null) {
            // بار اول: فقط مبنا ثبت می‌شود تا اعلان‌های قدیمیِ قبل از نصب برسند
            prefs.edit().putString(PREF_LAST_AT, isoNow()).apply();
            return;
        }

        String cookie;
        try {
            cookie = CookieManager.getInstance().getCookie(BASE_ORIGIN);
        } catch (Throwable t) {
            return; // WebView در این فرایند در دسترس نیست؛ دورهٔ بعد
        }
        if (TextUtils.isEmpty(cookie) || !cookie.contains("sessionId=")) {
            return; // لاگین نیست — اعلان معنا ندارد
        }

        String url = BASE_ORIGIN + "/api/member/poll?since=" + URLEncoder.encode(lastAt, "UTF-8");
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(15_000);
        conn.setReadTimeout(20_000);
        conn.setRequestProperty("Cookie", cookie);
        conn.setRequestProperty("Accept", "application/json");
        int code = conn.getResponseCode();
        if (code != 200) return;

        StringBuilder sb = new StringBuilder();
        InputStream in = conn.getInputStream();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        } finally {
            in.close();
        }

        JSONObject root = new JSONObject(sb.toString());
        String serverTime = root.optString("serverTime", isoNow());
        int count = root.optInt("count", 0);
        JSONObject newest = root.optJSONObject("newest");

        if (newest != null && count > 0) {
            String title = newest.optString("title", "");
            String body = newest.optString("body", "");
            if (TextUtils.isEmpty(title)) title = context.getString(R.string.notif_default_title);
            if (count > 1) {
                String more = NumberFormat.getNumberInstance(new Locale("fa")).format(count - 1);
                String extra = context.getString(R.string.notif_more_suffix, more);
                body = TextUtils.isEmpty(body) ? extra : body + "\n" + extra;
            }
            if (areNotificationsEnabled(context)) {
                notify(context, title, body);
            }
            String at = newest.optString("at", null);
            if (at != null && at.compareTo(lastAt) > 0) {
                lastAt = at;
            }
        }

        // مبنا همیشه جلو می‌رود تا اگر اعلان ساخته نشد (مجوز بسته و…) هر دوره
        // همان اعلان تکرار نشود
        if (serverTime.compareTo(lastAt) > 0) {
            lastAt = serverTime;
        }
        prefs.edit().putString(PREF_LAST_AT, lastAt).apply();
    }

    private static boolean areNotificationsEnabled(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        return nm != null && nm.areNotificationsEnabled();
    }

    /**
     * جلسهٔ ۱۱۶ — کانال اعلان با اهمیت بالا + حذف کانال قدیمی نسخهٔ ۱٫۵.
     * از MainActivity و notify() صدا زده می‌شود؛ idempotent است.
     */
    static void ensureChannel(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    context.getString(R.string.notif_channel_name),
                    NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription(context.getString(R.string.notif_channel_desc));
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            channel.setShowBadge(true);
            nm.createNotificationChannel(channel);
            // کانال قدیمی نسخهٔ ۱٫۵ (DEFAULT) حذف می‌شود تا در تنظیمات دو کانال نماند
            if (nm.getNotificationChannel(LEGACY_CHANNEL_ID) != null) {
                nm.deleteNotificationChannel(LEGACY_CHANNEL_ID);
            }
        }
    }

    private static void notify(Context context, String title, String body) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        ensureChannel(context);
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                3001,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = android.os.Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);
        // جلسهٔ ۱۱۶ — نمایش کامل اعلان روی صفحهٔ قفل:
        // VISIBILITY_PUBLIC = محتوا روی صفحهٔ قفل قفل‌دار پنهان نمی‌شود
        // (پیش‌فرض PRIVATE است و «محتوای پنهان» نشان می‌دهد)،
        // CATEGORY + اولویت بالا = نمایش سرپرِ Heads-up در اندروید ۲۴/۲۵ (پیش از کانال‌ها)
        builder.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setPriority(Notification.PRIORITY_HIGH)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);
        nm.notify(NOTIFY_ID, builder.build());
    }
}
