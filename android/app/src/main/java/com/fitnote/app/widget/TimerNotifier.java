package com.fitnote.app.widget;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;
import com.fitnote.app.R;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Live timers (docs/NATIVE-CONTRACT.md §1b): one ongoing notification per timer id
 * ("rest", "workout", "interval") with a self-running chronometer. Plain ongoing notifications,
 * no foreground service; a countdown removes itself at the end.
 * The last spec of every timer is kept in SharedPreferences so buttons still work when the app is closed.
 */
public final class TimerNotifier {
    private TimerNotifier() {}

    public static final String REST = "rest";
    public static final String WORKOUT = "workout";
    public static final String INTERVAL = "interval";

    static final String CHANNEL = "fit_timers";
    private static final String OLD_CHANNEL = "fit_rest";
    private static final String KEY = "timer_";
    private static final int DEFAULT_COLOR = 0xFFFF453A;
    private static final String REST_COLOR = "#64D2FF";

    public static boolean isValidId(String id) {
        return REST.equals(id) || WORKOUT.equals(id) || INTERVAL.equals(id);
    }

    private static int slot(String id) {
        if (WORKOUT.equals(id)) return 1;
        if (INTERVAL.equals(id)) return 2;
        return 0;
    }

    /** every timer has its own stable notification */
    private static int notificationId(String id) {
        return 7301 + slot(id);
    }

    private static int code(String id, int n) {
        return 200 + slot(id) * 20 + n;
    }

    // ───────── stored state (per id) ─────────
    static JSONObject spec(Context c, String id) {
        try {
            String s = FitStore.prefs(c).getString(KEY + id, null);
            if (s == null || s.isEmpty()) return null;
            return new JSONObject(s);
        } catch (Exception e) {
            return null;
        }
    }

    private static void save(Context c, String id, JSONObject s) {
        try {
            FitStore.prefs(c).edit().putString(KEY + id, s.toString()).commit();
        } catch (Exception ignored) {}
    }

    private static void forget(Context c, String id) {
        try {
            FitStore.prefs(c).edit().remove(KEY + id).commit();
        } catch (Exception ignored) {}
    }

    // ───────── start / update / stop ─────────
    /**
     * Shows the timer, or updates it in place when it is already showing.
     * False when the spec is unusable or notifications are switched off for Fit Note.
     */
    public static boolean start(Context c, JSONObject in) {
        String id = FitStore.str(in, "id", "");
        if (!isValidId(id)) return false;
        long now = System.currentTimeMillis();
        boolean up = "up".equals(FitStore.str(in, "mode", "down"));
        boolean paused = FitStore.bool(in, "paused", false);
        long endsAt = (long) FitStore.num(in, "endsAt", 0);
        long startedAt = (long) FitStore.num(in, "startedAt", 0);
        int total = (int) Math.max(0, Math.round(FitStore.num(in, "total", 0)));
        String title = FitStore.str(in, "title", "");
        if (title.isEmpty()) title = REST.equals(id) ? "Rest" : "Timer";
        if (up && startedAt <= 0) startedAt = now;
        if (!up && !paused && endsAt <= now) {
            stop(c, id);
            return false;
        }

        JSONObject s = new JSONObject();
        try {
            s.put("id", id);
            s.put("mode", up ? "up" : "down");
            s.put("title", title);
            s.put("subtitle", FitStore.str(in, "subtitle", ""));
            s.put("emoji", FitStore.str(in, "emoji", ""));
            s.put("color", FitStore.str(in, "color", ""));
            s.put("endsAt", endsAt);
            s.put("total", total);
            s.put("startedAt", startedAt);
            s.put("paused", paused);
            s.put("pausedText", FitStore.str(in, "pausedText", ""));
            if (paused) {
                // remember when the pause began, so a native "Resume" can shift the clock correctly
                JSONObject old = spec(c, id);
                long pausedAt = old != null && FitStore.bool(old, "paused", false) ? (long) FitStore.num(old, "pausedAt", now) : now;
                s.put("pausedAt", pausedAt);
            }
        } catch (Exception e) {
            return false;
        }
        save(c, id, s);

        if (REST.equals(id)) {
            // the Rest widget follows the "rest" timer
            if (!up && !paused) {
                FitStore.setRest(c, endsAt, total, title);
                scheduleRestEnd(c, endsAt);
            } else {
                FitStore.clearRest(c);
                cancelRestEnd(c);
            }
            FitWidgetProviders.refreshAll(c);
        }
        return show(c, s);
    }

    public static void stop(Context c, String id) {
        if (!isValidId(id)) return;
        forget(c, id);
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(notificationId(id));
        } catch (Exception ignored) {}
        if (REST.equals(id)) {
            FitStore.clearRest(c);
            cancelRestEnd(c);
            FitWidgetProviders.refreshAll(c);
        }
    }

    // ───────── buttons handled natively, so they work while the app is closed ─────────
    /** rest:+15, rest:-15, rest:skip */
    static void adjustRest(Context c, String action) {
        long ends = FitStore.restEndsAt(c);
        if (ends <= 0 || "rest:skip".equals(action)) {
            stop(c, REST);
            return;
        }
        long delta = "rest:+15".equals(action) ? 15000L : -15000L;
        ends += delta;
        if (ends <= System.currentTimeMillis() + 500) {
            stop(c, REST);
            return;
        }
        int total = Math.max(0, FitStore.restTotal(c) + (int) (delta / 1000));
        try {
            JSONObject s = spec(c, REST);
            if (s == null) {
                s = new JSONObject();
                s.put("id", REST);
                s.put("title", FitStore.restTitle(c));
                s.put("color", REST_COLOR);
            }
            s.put("mode", "down");
            s.put("paused", false);
            s.put("endsAt", ends);
            s.put("total", total);
            start(c, s);
        } catch (Exception ignored) {}
    }

    /** clock:toggle — pauses / resumes the workout clock shown in the notification */
    static void toggleClock(Context c) {
        try {
            JSONObject s = spec(c, WORKOUT);
            if (s == null || !"up".equals(FitStore.str(s, "mode", "down"))) return;
            long now = System.currentTimeMillis();
            long startedAt = (long) FitStore.num(s, "startedAt", now);
            if (FitStore.bool(s, "paused", false)) {
                long pausedAt = (long) FitStore.num(s, "pausedAt", now);
                s.put("startedAt", startedAt + Math.max(0L, now - pausedAt));
                s.put("paused", false);
            } else {
                s.put("paused", true);
                s.put("pausedText", clock(now - startedAt));
            }
            start(c, s);
        } catch (Exception ignored) {}
    }

    private static String clock(long ms) {
        long sec = Math.max(0L, ms / 1000L);
        long h = sec / 3600L;
        long m = (sec % 3600L) / 60L;
        long s = sec % 60L;
        if (h > 0) return String.format(Locale.US, "%d:%02d:%02d", h, m, s);
        return String.format(Locale.US, "%d:%02d", m, s);
    }

    // ───────── the rest timer reached zero: tidy the Rest widget ─────────
    static void onRestEnd(Context c) {
        if (FitStore.restEndsAt(c) > 0) return; // it was extended meanwhile
        stop(c, REST);
    }

    private static PendingIntent restEndIntent(Context c) {
        return FitActionReceiver.broadcast(c, FitActionReceiver.REST_END, 210);
    }

    /** an ordinary (inexact) alarm: no special permission, it only refreshes the widget after the end */
    private static void scheduleRestEnd(Context c, long endsAt) {
        try {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (am != null) am.set(AlarmManager.RTC, endsAt + 400, restEndIntent(c));
        } catch (Exception ignored) {}
    }

    private static void cancelRestEnd(Context c) {
        try {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (am != null) am.cancel(restEndIntent(c));
        } catch (Exception ignored) {}
    }

    // ───────── the notification ─────────
    private static int colorOf(JSONObject s) {
        try {
            String hex = FitStore.str(s, "color", "");
            if (!hex.isEmpty()) return Color.parseColor(hex) | 0xFF000000;
        } catch (Exception ignored) {}
        return DEFAULT_COLOR;
    }

    private static Notification.Action button(Context c, String label, String action, int requestCode) {
        return new Notification.Action.Builder((Icon) null, label, FitActionReceiver.broadcast(c, action, requestCode)).build();
    }

    private static boolean show(Context c, JSONObject s) {
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null) return false;
            if (nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Live timers", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("Quiet, self-updating timers for rest, workouts and intervals");
                ch.setShowBadge(false);
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
                try {
                    nm.deleteNotificationChannel(OLD_CHANNEL);
                } catch (Exception ignored) {}
            }

            String id = FitStore.str(s, "id", REST);
            boolean up = "up".equals(FitStore.str(s, "mode", "down"));
            boolean paused = FitStore.bool(s, "paused", false);
            long now = System.currentTimeMillis();
            long endsAt = (long) FitStore.num(s, "endsAt", 0);
            long startedAt = (long) FitStore.num(s, "startedAt", now);
            int total = (int) Math.max(0, Math.round(FitStore.num(s, "total", 0)));

            String emoji = FitStore.str(s, "emoji", "");
            String heading = (emoji.isEmpty() ? "" : emoji + " ") + FitStore.str(s, "title", "Timer");
            String subtitle = FitStore.str(s, "subtitle", "");
            String text;
            if (paused) {
                String pausedText = FitStore.str(s, "pausedText", "");
                text = "Paused" + (pausedText.isEmpty() ? "" : " " + pausedText) + (subtitle.isEmpty() ? "" : " · " + subtitle);
            } else {
                text = subtitle;
            }

            Notification.Builder b = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_fit)
                .setColor(colorOf(s))
                .setContentTitle(heading)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(FitActionReceiver.open(c, "open:workout", code(id, 1)));
            if (!text.isEmpty()) b.setContentText(text);

            if (paused) {
                b.setUsesChronometer(false).setShowWhen(false).setCategory(Notification.CATEGORY_PROGRESS);
            } else if (up) {
                b.setWhen(startedAt).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(false)
                    .setCategory(Notification.CATEGORY_STOPWATCH);
            } else {
                long left = Math.max(1000L, endsAt - now);
                b.setWhen(endsAt).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true)
                    .setTimeoutAfter(left)
                    .setCategory(Notification.CATEGORY_PROGRESS);
                if (total > 0) {
                    // a snapshot: it moves on every update (new phase, +15 s …), the chronometer runs by itself
                    int done = (int) Math.max(0L, Math.min((long) total, total - (left + 999L) / 1000L));
                    b.setProgress(total, done, false);
                }
            }

            if (REST.equals(id) && !up && !paused) {
                b.addAction(button(c, "−15 s", "rest:-15", code(id, 2)));
                b.addAction(button(c, "+15 s", "rest:+15", code(id, 3)));
                b.addAction(button(c, "Skip", "rest:skip", code(id, 4)));
            } else if (WORKOUT.equals(id)) {
                b.addAction(button(c, "Set done ✓", "set:done", code(id, 2)));
                b.addAction(button(c, paused ? "Resume" : "Pause", "clock:toggle", code(id, 3)));
            }

            if (Build.VERSION.SDK_INT >= 36) {
                // Android 16 "Live Updates": ask for the promoted ongoing style (status-bar chip, lock screen).
                // Set through its documented extra key so it compiles on any SDK; ignored where unsupported.
                Bundle extras = new Bundle();
                extras.putBoolean("android.requestPromotedOngoing", true);
                b.addExtras(extras);
            }

            nm.notify(notificationId(id), b.build());
            return nm.areNotificationsEnabled();
        } catch (Exception e) {
            return false;
        }
    }
}
