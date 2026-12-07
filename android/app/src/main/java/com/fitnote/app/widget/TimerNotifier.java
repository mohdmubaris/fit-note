package com.fitnote.app.widget;

import android.annotation.TargetApi;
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
import android.os.Handler;
import android.os.Looper;
import com.fitnote.app.R;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Live timers (docs/NATIVE-CONTRACT.md §1b): one ongoing notification per timer id
 * ("rest", "workout", "interval") with a self-running chronometer, shown in full on the lock screen.
 * Plain ongoing notifications, no foreground service. A countdown removes itself at the end;
 * a rest that runs out by itself turns into a short "Rest over" note first.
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
    /** how long the "Rest over" note stays before it removes itself */
    private static final long OVER_MS = 45000L;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static volatile Context appContext;
    private static final Runnable REST_END_NOW = () -> {
        Context c = appContext;
        if (c != null) {
            try {
                onRestEnd(c);
            } catch (Exception ignored) {}
        }
    };
    private static final Runnable REFRESH_LATER = () -> {
        Context c = appContext;
        if (c != null) FitWidgetProviders.refreshAll(c);
    };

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
            // optional: make the "Rest over" note pop up on one of the app's own reminder channels
            s.put("alertOnEnd", FitStore.bool(in, "alertOnEnd", false));
            s.put("alertChannel", FitStore.str(in, "alertChannel", ""));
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
            FitStore.setRestOver(c, false);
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

    /**
     * The app says the timer is finished. A rest that reached zero by itself becomes "Rest over";
     * anything else (skipped, cancelled, workout ended) is removed at once.
     */
    public static void stop(Context c, String id) {
        if (!isValidId(id)) return;
        if (REST.equals(id)) {
            JSONObject s = spec(c, id);
            // the note already says "Rest over": let it finish by itself
            if (s == null && FitStore.restOverRecently(c)) return;
            if (ranOut(s)) {
                finishRest(c, s);
                return;
            }
        }
        cancelNow(c, id);
    }

    /** removes the timer immediately */
    static void cancelNow(Context c, String id) {
        if (!isValidId(id)) return;
        forget(c, id);
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(notificationId(id));
        } catch (Exception ignored) {}
        if (REST.equals(id)) {
            FitStore.setRestOver(c, false);
            FitStore.clearRest(c);
            cancelRestEnd(c);
            FitWidgetProviders.refreshAll(c);
        }
    }

    /** a running countdown whose end time has arrived */
    private static boolean ranOut(JSONObject s) {
        if (s == null) return false;
        if ("up".equals(FitStore.str(s, "mode", "down")) || FitStore.bool(s, "paused", false)) return false;
        long endsAt = (long) FitStore.num(s, "endsAt", 0);
        return endsAt > 0 && System.currentTimeMillis() >= endsAt - 1500L;
    }

    /** the rest reached zero: tidy up, and say so when Fit Note is not the app on screen */
    private static void finishRest(Context c, JSONObject s) {
        forget(c, REST);
        FitStore.clearRest(c);
        cancelRestEnd(c);
        boolean shown = false;
        // only while it is news: a late fallback alarm must not announce a rest that ended a while ago
        boolean fresh = System.currentTimeMillis() - (long) FitStore.num(s, "endsAt", 0) < 10000L;
        if (fresh && !FitWidgetsPlugin.isOnScreen()) shown = showOver(c, s);
        if (shown) {
            FitStore.setRestOver(c, true);
            appContext = c.getApplicationContext();
            MAIN.removeCallbacks(REFRESH_LATER);
            MAIN.postDelayed(REFRESH_LATER, 61000L);
        } else {
            FitStore.setRestOver(c, false);
            try {
                NotificationManager nm = c.getSystemService(NotificationManager.class);
                if (nm != null) nm.cancel(notificationId(REST));
            } catch (Exception ignored) {}
        }
        FitWidgetProviders.refreshAll(c);
    }

    /** Fit Note came to the front: a "Rest over" note has done its job */
    static void clearRestOver(Context c) {
        try {
            if (!FitStore.restOverRecently(c)) return;
            if (spec(c, REST) != null) return; // a new rest is already running
            FitStore.setRestOver(c, false);
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(notificationId(REST));
            FitWidgetProviders.refreshAll(c);
        } catch (Exception ignored) {}
    }

    // ───────── buttons handled natively, so they work while the app is closed ─────────
    /** rest:+15, rest:-15, rest:skip */
    static void adjustRest(Context c, String action) {
        long ends = FitStore.restEndsAt(c);
        if (ends <= 0 || "rest:skip".equals(action)) {
            cancelNow(c, REST);
            return;
        }
        long delta = "rest:+15".equals(action) ? 15000L : -15000L;
        ends += delta;
        if (ends <= System.currentTimeMillis() + 500) {
            cancelNow(c, REST);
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
        JSONObject s = spec(c, REST);
        if (s == null) {
            // already tidied (this is the second of the two wake-ups), or the rest came from the summary only
            FitWidgetProviders.refreshAll(c);
            return;
        }
        if (ranOut(s)) finishRest(c, s);
        else cancelNow(c, REST);
    }

    private static PendingIntent restEndIntent(Context c) {
        return FitActionReceiver.broadcast(c, FitActionReceiver.REST_END, 210);
    }

    /**
     * Two wake-ups for the end of a rest: a timer inside the running app (on time, so the widget never
     * counts below zero while Fit Note is alive) and an ordinary inexact alarm (no special permission)
     * as the fallback for when the app's process is gone.
     */
    private static void scheduleRestEnd(Context c, long endsAt) {
        try {
            appContext = c.getApplicationContext();
            MAIN.removeCallbacks(REST_END_NOW);
            MAIN.postDelayed(REST_END_NOW, Math.max(0L, endsAt - System.currentTimeMillis()) + 250L);
        } catch (Exception ignored) {}
        try {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (am != null) am.set(AlarmManager.RTC, endsAt + 400, restEndIntent(c));
        } catch (Exception ignored) {}
    }

    private static void cancelRestEnd(Context c) {
        try {
            MAIN.removeCallbacks(REST_END_NOW);
        } catch (Exception ignored) {}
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

    private static void ensureChannel(NotificationManager nm) {
        if (nm.getNotificationChannel(CHANNEL) != null) return;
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

    /** Android 16+: the segmented progress bar that "Live Updates" show on the lock screen and in the chip */
    @TargetApi(36)
    private static final class Api36 {
        private Api36() {}

        static void progress(Notification.Builder b, int total, int done, int color) {
            int max = Math.max(1, total);
            Notification.ProgressStyle style = new Notification.ProgressStyle();
            style.addProgressSegment(new Notification.ProgressStyle.Segment(max).setColor(color));
            style.setProgress(Math.max(0, Math.min(max, done)));
            style.setStyledByProgress(true);
            b.setStyle(style);
        }
    }

    /**
     * The rest ran out: the countdown becomes a short "Rest over" note that removes itself.
     * Quiet by default (the app schedules its own end-of-rest reminder); it pops up only when the
     * app asked for that (alertOnEnd) and named one of its existing channels (alertChannel).
     */
    private static boolean showOver(Context c, JSONObject s) {
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null || !nm.areNotificationsEnabled()) return false;
            ensureChannel(nm);
            String channel = CHANNEL;
            boolean alert = false;
            String wanted = FitStore.str(s, "alertChannel", "");
            if (FitStore.bool(s, "alertOnEnd", false) && !wanted.isEmpty() && nm.getNotificationChannel(wanted) != null) {
                channel = wanted;
                alert = true;
            }
            String subtitle = FitStore.str(s, "subtitle", "");
            Notification.Builder b = new Notification.Builder(c, channel)
                .setSmallIcon(R.drawable.ic_stat_fit)
                .setColor(colorOf(s))
                .setContentTitle("Rest over — go")
                .setContentText(subtitle.isEmpty() ? "Time for your next set" : subtitle)
                .setOngoing(false)
                .setAutoCancel(true)
                .setOnlyAlertOnce(!alert)
                .setShowWhen(false)
                .setUsesChronometer(false)
                .setTimeoutAfter(OVER_MS)
                .setCategory(Notification.CATEGORY_STATUS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(FitActionReceiver.open(c, "open:workout", code(REST, 1)));
            // a fresh post, so it is allowed to alert when the app asked for that
            if (alert) nm.cancel(notificationId(REST));
            nm.notify(notificationId(REST), b.build());
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean show(Context c, JSONObject s) {
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null) return false;
            ensureChannel(nm);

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
                    // safety net: never keep counting below zero if nothing wakes us at the end
                    .setTimeoutAfter(left + (REST.equals(id) ? 1500L : 0L))
                    .setCategory(Notification.CATEGORY_PROGRESS);
                if (total > 0) {
                    // a snapshot: it moves on every update (new phase, +15 s …), the chronometer runs by itself
                    int done = (int) Math.max(0L, Math.min((long) total, total - (left + 999L) / 1000L));
                    boolean styled = false;
                    if (Build.VERSION.SDK_INT >= 36) {
                        try {
                            Api36.progress(b, total, done, colorOf(s));
                            styled = true;
                        } catch (Throwable ignored) {}
                    }
                    if (!styled) b.setProgress(total, done, false);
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
