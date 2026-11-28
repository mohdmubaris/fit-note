package com.fitnote.app.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import com.fitnote.app.R;
import java.util.Calendar;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Home-screen widgets. The web app saves a small ready-to-show summary (docs/NATIVE-CONTRACT.md §2);
 * the widgets only display it, so they cost no battery and work while the app is closed.
 */
public final class FitWidgetProviders {
    private FitWidgetProviders() {}

    private static final String HIDDEN = "•••";
    private static final String DASH = "—";
    private static final String[] RING_KEYS = {"move", "workout", "steps", "water"};

    private static final Class<?>[] ALL = {
        RingsSmallWidget.class, RingsMediumWidget.class, NextWorkoutWidget.class, RestTimerWidget.class,
        WaterWidget.class, StreakSmallWidget.class, StreakMediumWidget.class, WeightWidget.class
    };

    /** asks every placed widget to redraw from the stored summary */
    public static void refreshAll(Context context) {
        try {
            Context c = context.getApplicationContext();
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            if (m == null) return;
            for (Class<?> k : ALL) {
                int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
                if (ids == null || ids.length == 0) continue;
                Intent i = new Intent(c, k).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
                c.sendBroadcast(i);
            }
        } catch (Exception ignored) {}
    }

    /** how many Fit Note widgets are on the home screen */
    public static int count(Context context) {
        int n = 0;
        try {
            Context c = context.getApplicationContext();
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            if (m == null) return 0;
            for (Class<?> k : ALL) {
                int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
                if (ids != null) n += ids.length;
            }
        } catch (Exception ignored) {}
        return n;
    }

    // ───────── shared helpers ─────────
    private static String whole(double v) {
        return String.format(Locale.getDefault(), "%,d", Math.round(v));
    }

    private static String oneDecimal(double v) {
        double r = Math.round(v * 10.0) / 10.0;
        if (r == Math.rint(r)) return String.format(Locale.getDefault(), "%d", (long) r);
        return String.format(Locale.getDefault(), "%.1f", r);
    }

    /** value of one ring; water also counts taps the app has not picked up yet */
    private static double ringValue(Context c, JSONObject rings, String key) {
        double v = FitStore.num(FitStore.obj(rings, key), "value", 0);
        if ("water".equals(key)) v += FitStore.pendingWaterMl(c);
        return Math.max(0, v);
    }

    private static double ringGoal(JSONObject rings, String key) {
        return Math.max(0, FitStore.num(FitStore.obj(rings, key), "goal", 0));
    }

    private static double[] ringProgress(Context c, JSONObject summary) {
        JSONObject rings = FitStore.obj(summary, "rings");
        double[] p = new double[RING_KEYS.length];
        for (int i = 0; i < RING_KEYS.length; i++) {
            double goal = ringGoal(rings, RING_KEYS[i]);
            p[i] = goal > 0 ? Math.min(1, ringValue(c, rings, RING_KEYS[i]) / goal) : 0;
        }
        return p;
    }

    private static String ringText(Context c, JSONObject summary, String key, String fallbackUnit, boolean hide) {
        if (hide) return HIDDEN;
        JSONObject rings = FitStore.obj(summary, "rings");
        if (FitStore.obj(rings, key) == null && !("water".equals(key) && FitStore.pendingWaterMl(c) > 0)) return DASH;
        String unit = FitStore.str(FitStore.obj(rings, key), "unit", fallbackUnit);
        double goal = ringGoal(rings, key);
        String text = whole(ringValue(c, rings, key));
        if (goal > 0) text += " / " + whole(goal);
        if (unit != null && !unit.isEmpty() && !"steps".equals(unit)) text += " " + unit;
        return text;
    }

    private static void push(AppWidgetManager m, int id, RemoteViews v) {
        try {
            m.updateAppWidget(id, v);
        } catch (Exception ignored) {}
    }

    // ───────── Today rings (small) ─────────
    public static class RingsSmallWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            JSONObject s = FitStore.summary(c);
            boolean hide = FitStore.bool(s, "hideNumbers", false);
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rings_small);
                try {
                    v.setImageViewBitmap(R.id.w_rings, FitDraw.rings(c, ringProgress(c, s), 132));
                    JSONObject move = FitStore.obj(FitStore.obj(s, "rings"), "move");
                    String center = "";
                    if (move != null && !hide) center = whole(Math.max(0, FitStore.num(move, "value", 0))) + " " + FitStore.str(move, "unit", "kcal");
                    v.setTextViewText(R.id.w_rings_center, center);
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:workout", 101));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }

    // ───────── Today rings (medium) ─────────
    public static class RingsMediumWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            JSONObject s = FitStore.summary(c);
            boolean hide = FitStore.bool(s, "hideNumbers", false);
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rings_medium);
                try {
                    v.setImageViewBitmap(R.id.w_rings, FitDraw.rings(c, ringProgress(c, s), 120));
                    v.setTextViewText(R.id.w_move, ringText(c, s, "move", "kcal", hide));
                    v.setTextViewText(R.id.w_workout, ringText(c, s, "workout", "min", hide));
                    v.setTextViewText(R.id.w_steps, ringText(c, s, "steps", "", hide));
                    v.setTextViewText(R.id.w_water, ringText(c, s, "water", "ml", hide));
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:workout", 102));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }

    // ───────── Next workout + Start ─────────
    public static class NextWorkoutWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            JSONObject next = FitStore.obj(FitStore.summary(c), "next");
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_next);
                try {
                    String name = FitStore.str(next, "name", "");
                    if (next == null || name.isEmpty()) {
                        v.setTextViewText(R.id.w_next_name, "No workout planned");
                        v.setTextViewText(R.id.w_next_sub, "Tap Start to pick one");
                    } else {
                        v.setTextViewText(R.id.w_next_name, name);
                        int exercises = (int) Math.round(FitStore.num(next, "exercises", 0));
                        int minutes = (int) Math.round(FitStore.num(next, "minutes", 0));
                        StringBuilder sub = new StringBuilder();
                        if (exercises > 0) sub.append(exercises).append(exercises == 1 ? " exercise" : " exercises");
                        if (minutes > 0) {
                            if (sub.length() > 0) sub.append(" · ");
                            sub.append(minutes).append(" min");
                        }
                        v.setTextViewText(R.id.w_next_sub, sub.toString());
                    }
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:workout", 111));
                    v.setOnClickPendingIntent(R.id.w_next_start, FitActionReceiver.open(c, "start", 112));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }

    // ───────── Rest timer ─────────
    public static class RestTimerWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            long endsAt = FitStore.restEndsAt(c);
            int total = FitStore.restTotal(c);
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rest);
                try {
                    if (endsAt > 0) {
                        long base = SystemClock.elapsedRealtime() + (endsAt - System.currentTimeMillis());
                        v.setViewVisibility(R.id.w_rest_chrono, View.VISIBLE);
                        v.setViewVisibility(R.id.w_rest_idle, View.GONE);
                        v.setChronometerCountDown(R.id.w_rest_chrono, true);
                        v.setChronometer(R.id.w_rest_chrono, base, null, true);
                        v.setTextViewText(R.id.w_rest_sub, total > 0 ? "of " + total + " s" : "Resting");
                    } else {
                        v.setChronometer(R.id.w_rest_chrono, SystemClock.elapsedRealtime(), null, false);
                        v.setViewVisibility(R.id.w_rest_chrono, View.GONE);
                        v.setViewVisibility(R.id.w_rest_idle, View.VISIBLE);
                        v.setTextViewText(R.id.w_rest_idle, DASH);
                        v.setTextViewText(R.id.w_rest_sub, "No timer running");
                    }
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:workout", 121));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }

    // ───────── Water + quick add ─────────
    public static class WaterWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            JSONObject s = FitStore.summary(c);
            boolean hide = FitStore.bool(s, "hideNumbers", false);
            JSONObject rings = FitStore.obj(s, "rings");
            double value = ringValue(c, rings, "water");
            double goal = ringGoal(rings, "water");
            int glass = FitStore.glassMl(s);
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_water);
                try {
                    String text = hide ? HIDDEN : whole(value) + (goal > 0 ? " / " + whole(goal) : "") + " ml";
                    v.setTextViewText(R.id.w_water_value, text);
                    int pct = goal > 0 ? (int) Math.min(100, Math.round(value * 100 / goal)) : 0;
                    v.setProgressBar(R.id.w_water_bar, 100, pct, false);
                    v.setTextViewText(R.id.w_water_add, "+ " + glass + " ml");
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:water", 131));
                    v.setOnClickPendingIntent(R.id.w_water_add, FitActionReceiver.broadcast(c, "water:" + glass, 132));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }

    // ───────── Weekly streak ─────────
    private static void fillStreak(RemoteViews v, JSONObject s) {
        boolean hide = FitStore.bool(s, "hideNumbers", false);
        int streak = (int) Math.max(0, Math.round(FitStore.num(s, "streak", 0)));
        JSONObject week = FitStore.obj(s, "week");
        int done = (int) Math.max(0, Math.round(FitStore.num(week, "done", 0)));
        int target = (int) Math.max(0, Math.round(FitStore.num(week, "target", 0)));
        v.setTextViewText(R.id.w_streak_num, hide ? HIDDEN : String.valueOf(streak));
        String line;
        if (hide) line = "This week";
        else if (target > 0) line = done + " of " + target + " this week";
        else line = done + " this week";
        v.setTextViewText(R.id.w_streak_week, line);
    }

    public static class StreakSmallWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            JSONObject s = FitStore.summary(c);
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_streak_small);
                try {
                    fillStreak(v, s);
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:progress", 141));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }

    private static final int[] DAY_IDS = {R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6, R.id.d7};

    /** 0 = Monday … 6 = Sunday */
    private static int todayIndex() {
        int d = Calendar.getInstance().get(Calendar.DAY_OF_WEEK); // Sunday = 1
        return (d + 5) % 7;
    }

    public static class StreakMediumWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            JSONObject s = FitStore.summary(c);
            JSONArray days = FitStore.arr(FitStore.obj(s, "week"), "days");
            int today = todayIndex();
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_streak_medium);
                try {
                    fillStreak(v, s);
                    for (int i = 0; i < DAY_IDS.length; i++) {
                        boolean on = days != null && i < days.length() && days.optBoolean(i, false);
                        int bg = on ? R.drawable.widget_dot_on : (i == today ? R.drawable.widget_dot_today : R.drawable.widget_dot_off);
                        v.setInt(DAY_IDS[i], "setBackgroundResource", bg);
                        v.setTextColor(DAY_IDS[i], on ? 0xFFFFFFFF : 0x9EEBEBF5);
                    }
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:progress", 142));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }

    // ───────── Body weight trend ─────────
    public static class WeightWidget extends AppWidgetProvider {
        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            JSONObject s = FitStore.summary(c);
            boolean hide = FitStore.bool(s, "hideNumbers", false);
            JSONObject w = FitStore.obj(s, "weight");
            String unit = FitStore.str(w, "unit", "kg");
            double value = FitStore.num(w, "value", 0);
            JSONArray t = FitStore.arr(w, "trend");
            int n = t == null ? 0 : t.length();
            double[] tmp = new double[n];
            int count = 0;
            for (int i = 0; i < n; i++) {
                double d = t.optDouble(i, Double.NaN);
                if (!Double.isNaN(d) && !Double.isInfinite(d)) tmp[count++] = d;
            }
            double[] trend = new double[count];
            System.arraycopy(tmp, 0, trend, 0, count);
            for (int id : ids) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_weight);
                try {
                    if (w == null || value <= 0) {
                        v.setTextViewText(R.id.w_weight_value, DASH);
                        v.setTextViewText(R.id.w_weight_delta, "Log your weight in Fit Note");
                    } else if (hide) {
                        v.setTextViewText(R.id.w_weight_value, HIDDEN);
                        v.setTextViewText(R.id.w_weight_delta, "");
                    } else {
                        v.setTextViewText(R.id.w_weight_value, oneDecimal(value) + " " + unit);
                        String delta = "";
                        if (trend.length >= 2) {
                            double d = Math.round((trend[trend.length - 1] - trend[0]) * 10.0) / 10.0;
                            if (d > 0) delta = "+" + oneDecimal(d) + " " + unit;
                            else if (d < 0) delta = "−" + oneDecimal(-d) + " " + unit;
                            else delta = "No change";
                        }
                        v.setTextViewText(R.id.w_weight_delta, delta);
                    }
                    v.setImageViewBitmap(R.id.w_weight_spark, FitDraw.sparkline(c, trend, 200, 72));
                    v.setOnClickPendingIntent(R.id.w_root, FitActionReceiver.open(c, "open:progress", 151));
                } catch (Exception ignored) {}
                push(m, id, v);
            }
        }
    }
}
