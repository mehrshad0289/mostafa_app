package com.fambank.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * بازچینش بازرسِ اعلان‌ها بعد از روشن‌شدن گوشی — جلسهٔ ۱۱۲.
 * زنگ‌های AlarmManager بعد از ریبوت پاک می‌شوند؛ این گیرنده دوباره PollReceiver
 * را می‌چیند تا اعلان‌های صفحهٔ اصلی گوشی ادامه پیدا کنند.
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)) {
            PollReceiver.schedule(context);
        }
    }
}
