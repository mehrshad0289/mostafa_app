package com.fambank.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.Manifest;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * فَم بانک — پوستهٔ اندروید (WebView) روی اپ Next.js.
 *
 * تمام منطق و داده سمت سایت است (دامنهٔ زیر)؛ این اپ فقط همان را تمام‌صفحه و با
 * آیکون/نام برند نشان می‌دهد: جاوااسکریپت و DOM storage روشن، دکمهٔ برگشت گوشی
 * به تاریخچهٔ خود اپ وصل است، پیوندهای خارجی (tel:/mailto:/…) به اپ‌های دیگر
 * سپرده می‌شوند، دانلودهای معمولی با DownloadManager انجام می‌شود و اگر سایت در
 * دسترس نباشد یک صفحهٔ فارسی برنددار با دکمهٔ «تلاش دوباره» می‌آید.
 *
 * دامنه (نسخهٔ ۱٫۳): دامنهٔ کوتاه قدیمی `mostafaapp.vercel.app` از پروژهٔ Vercel
 * جدا شده و ۴۰۴ می‌دهد (گزارش «نصب شد اما باز نمی‌شود»؛ جلسهٔ ۸۱) — بیلد زندهٔ
 * همین ریپو روی alias برنچِ main پروژه سرو می‌شود؛ این alias با هر پوش به main
 * خودش به‌روز می‌شود.
 */
public class MainActivity extends Activity {

    private static final String START_URL =
            "https://mostafaapp-git-main-mehrshads-projects-97f03628.vercel.app/mobile";

    private WebView webView;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    return false; // داخل خود اپ باز می‌شود
                }
                openExternal(uri);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showUnavailablePage(R.string.offline_title, R.string.offline_message);
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                // خطای HTTP روی فریم اصلی (مثل ۴۰۴ وقتی سایت روی سرویس میزبانی فعال نیست)
                // هم باید صفحهٔ فارسی برنددار بیاید — وگرنه متن خام انگلیسیِ سرور نشان
                // داده می‌شود و کاربر فکر می‌کند اپ «باز نمی‌شود».
                if (request.isForMainFrame()) {
                    showUnavailablePage(R.string.server_title, R.string.server_message);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient());

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                if (url == null || url.startsWith("blob:") || url.startsWith("data:")) {
                    // فایل‌های تولیدشدهٔ لحظه‌ای در مرورگر با DownloadManager قابل گرفتن نیستند
                    Toast.makeText(MainActivity.this, R.string.download_unsupported, Toast.LENGTH_LONG).show();
                    return;
                }
                try {
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    String cookie = CookieManager.getInstance().getCookie(url);
                    if (cookie != null) {
                        req.addRequestHeader("Cookie", cookie);
                    }
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.enqueue(req);
                        Toast.makeText(MainActivity.this, R.string.download_started, Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, R.string.download_failed, Toast.LENGTH_LONG).show();
                }
            }
        });

        setContentView(webView);
        webView.loadUrl(START_URL);

        // جلسهٔ ۱۱۲ — اعلان‌های برنامه روی صفحهٔ اصلی گوشی:
        // ۱) کانال اعلان (اندروید ۸+) ۲) درخواست مجوز POST_NOTIFICATIONS
        // (اندروید ۱۳+) ۳) چینش بازرس هر ۱۵ دقیقه (PollReceiver)
        createNotificationChannel();
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4001);
        }
        PollReceiver.schedule(this);
    }

    /** ساخت کانال اعلان — idempotent است و هر بار باز شدن اپ دوباره ساخته می‌شود */
    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
                PollReceiver.CHANNEL_ID,
                getString(R.string.notif_channel_name),
                NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription(getString(R.string.notif_channel_desc));
        nm.createNotificationChannel(channel);
    }

    private void openExternal(Uri uri) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, uri);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.open_link_failed, Toast.LENGTH_SHORT).show();
        }
    }

    /** صفحهٔ فارسی برنددار برای وقتی سایت در دسترس نیست؛ دکمهٔ «تلاش دوباره» دارد. */
    private void showUnavailablePage(int titleRes, int messageRes) {
        String html = "<!DOCTYPE html><html dir=\"rtl\" lang=\"fa\"><head>"
                + "<meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
                + "<style>"
                + "html,body{margin:0;min-height:100%}"
                + "body{font-family:sans-serif;background:#1a46af;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}"
                + ".card{background:#ffffff;border-radius:24px;padding:32px 28px;max-width:360px;width:100%;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.25)}"
                + ".logo{width:64px;height:64px;border-radius:18px;background:#1a46af;color:#ffffff;font-size:28px;font-weight:bold;line-height:64px;margin:0 auto 16px}"
                + "h1{font-size:19px;color:#12224d;margin:0 0 10px}"
                + "p{font-size:14px;line-height:2;color:#4a5568;margin:0 0 22px}"
                + "button{background:#1a46af;color:#ffffff;border:0;border-radius:14px;padding:12px 36px;font-size:15px;font-family:inherit}"
                + "button:active{opacity:.85}"
                + "</style></head><body><div class=\"card\">"
                + "<div class=\"logo\">ف</div>"
                + "<h1>" + getString(titleRes) + "</h1>"
                + "<p>" + getString(messageRes) + "</p>"
                + "<button onclick=\"location.replace('" + START_URL + "')\">تلاش دوباره</button>"
                + "</div></body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
