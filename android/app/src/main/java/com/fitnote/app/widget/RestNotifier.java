package com.fitnote.app.widget;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.graphics.drawable.Icon;
import com.fitnote.app.R;

/**
 * The ongoing rest-timer notification: a live countdown with −15 / +15 / Skip.
 * A plain ongoing notification (no foreground service); Android removes it by itself at the end.
 */
public final class RestNotifier {
    private RestNotifier() {}

    static final String CHANNEL = "fit_rest";
    static final int ID = 7301;
    private static final int ACCENT = 0xFFFF453A;

    /** shows / refreshes the countdown; false when notifications are switched off for Fit Note */
    public static boolean start(Context c, long endsAt, int totalSeconds, String title) {
        FitStore.setRest(c, endsAt, totalSeconds, title);
        boolean ok = show(c, endsAt, title);
        scheduleEnd(c, endsAt);
        FitWidgetProviders.refreshAll(c);
        return ok;
    }

    public static void stop(Context c) {
        FitStore.clearRest(c);
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(ID);
        } catch (Exception ignored) {}
        try {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (am != null) am.cancel(endIntent(c));
        } catch (Exception ignored) {}
        FitWidgetProviders.refreshAll(c);
    }

    /** rest:+15, rest:-15, rest:skip — keeps the notification and widgets right even if the app is closed */
    static void adjust(Context c, String action) {
        long ends = FitStore.restEndsAt(c);
        if (ends <= 0 || "rest:skip".equals(action)) {
            stop(c);
            return;
        }
        long delta = "rest:+15".equals(action) ? 15000L : -15000L;
        ends += delta;
        if (ends <= System.currentTimeMillis() + 500) {
            stop(c);
            return;
        }
        int total = Math.max(0, FitStore.restTotal(c) + (int) (delta / 1000));
        start(c, ends, total, FitStore.restTitle(c));
    }

    /** the timer reached zero */
    static void onEnd(Context c) {
        if (FitStore.restEndsAt(c) > 0) return; // it was extended meanwhile
        stop(c);
    }

    private static PendingIntent endIntent(Context c) {
        return FitActionReceiver.broadcast(c, FitActionReceiver.REST_END, 210);
    }

    /** an ordinary (inexact) alarm: no special permission, only tidies the widgets after the end */
    private static void scheduleEnd(Context c, long endsAt) {
        try {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (am != null) am.set(AlarmManager.RTC, endsAt + 400, endIntent(c));
        } catch (Exception ignored) {}
    }

    private static boolean show(Context c, long endsAt, String title) {
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null) return false;
            if (nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Rest timer", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("A quiet countdown while you rest between sets");
                ch.setShowBadge(false);
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
            long left = Math.max(1000L, endsAt - System.currentTimeMillis());
            String heading = title == null || title.isEmpty() ? "Rest" : title;
            Notification.Builder b = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_fit)
                .setColor(ACCENT)
                .setContentTitle(heading)
                .setContentText("Resting · tap to open your workout")
                .setWhen(endsAt)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setTimeoutAfter(left)
                .setContentIntent(FitActionReceiver.open(c, "open:workout", 201))
                .addAction(new Notification.Action.Builder((Icon) null, "−15 s", FitActionReceiver.broadcast(c, "rest:-15", 202)).build())
                .addAction(new Notification.Action.Builder((Icon) null, "+15 s", FitActionReceiver.broadcast(c, "rest:+15", 203)).build())
                .addAction(new Notification.Action.Builder((Icon) null, "Skip", FitActionReceiver.broadcast(c, "rest:skip", 204)).build());
            nm.notify(ID, b.build());
            return nm.areNotificationsEnabled();
        } catch (Exception e) {
            return false;
        }
    }
}
