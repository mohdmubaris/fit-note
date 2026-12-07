package com.fitnote.app.widget;

import android.app.AlarmManager;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import com.fitnote.app.R;
import java.util.Calendar;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Home-screen widgets. The web app saves a small ready-to-show summary (docs/NATIVE-CONTRACT.md §2 and §2b);
 * the widgets only display it, so they cost no battery and work while the app is closed.
 *
 * Every widget: shows "Open Fit Note" until the first summary arrives, shows zeros (not yesterday's
 * numbers) once the day has changed, respects hideNumbers, and redraws when it is resized.
 */
public final class FitWidgetProviders {
    private FitWidgetProviders() {}

    private static final String HIDDEN = "•••";
    private static final String DASH = "—";
    private static final String[] RING_KEYS = {"move", "workout", "steps", "water"};
    /** the root view of every widget layout (the id Android 12+ uses for rounded corners) */
    private static final int ROOT = android.R.id.background;
    private static final int[] DAY_IDS = {R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6, R.id.d7};

    private static final Base[] ALL = {
        new RingsSmallWidget(), new RingsMediumWidget(), new RingsLargeWidget(), new NextWorkoutWidget(),
        new ActiveWorkoutWidget(), new RestTimerWidget(), new WaterWidget(), new StepsWidget(),
        new StreakSmallWidget(), new StreakMediumWidget(), new WeightWidget(), new FoodWidget(),
        new LastWorkoutWidget(), new QuickActionsWidget()
    };

    /** redraws every placed widget from the stored summary */
    public static void refreshAll(Context context) {
        try {
            Context c = context.getApplicationContext();
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            if (m == null) return;
            int placed = 0;
            for (Base w : ALL) {
                try {
                    int[] ids = m.getAppWidgetIds(new ComponentName(c, w.getClass()));
                    if (ids == null || ids.length == 0) continue;
                    placed += ids.length;
                    w.onUpdate(c, m, ids);
                } catch (Exception ignored) {}
            }
            if (placed > 0) scheduleMidnight(c);
        } catch (Exception ignored) {}
    }

    /** how many Fit Note widgets are on the home screen */
    public static int count(Context context) {
        int n = 0;
        try {
            Context c = context.getApplicationContext();
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            if (m == null) return 0;
            for (Base w : ALL) {
                int[] ids = m.getAppWidgetIds(new ComponentName(c, w.getClass()));
                if (ids != null) n += ids.length;
            }
        } catch (Exception ignored) {}
        return n;
    }

    /** a quiet alarm just after midnight, so "today" numbers do not stay on screen into tomorrow */
    private static void scheduleMidnight(Context c) {
        try {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (am == null) return;
            Calendar k = Calendar.getInstance();
            k.add(Calendar.DAY_OF_MONTH, 1);
            k.set(Calendar.HOUR_OF_DAY, 0);
            k.set(Calendar.MINUTE, 0);
            k.set(Calendar.SECOND, 5);
            k.set(Calendar.MILLISECOND, 0);
            // not exact and it never wakes the phone: it runs when the phone is next awake after midnight
            am.set(AlarmManager.RTC, k.getTimeInMillis(), FitActionReceiver.broadcast(c, FitActionReceiver.REFRESH, 211));
        } catch (Exception ignored) {}
    }

    // ───────── the stored summary, read once per redraw ─────────
    static final class Snap {
        final Context c;
        final JSONObject s;
        final JSONObject rings;
        /** a summary has been stored at least once */
        final boolean has;
        final boolean hide;
        /** the summary is from an earlier day: today's numbers start again at zero */
        final boolean stale;
        final boolean oldWeek;
        final int pendingWater;

        Snap(Context c) {
            this.c = c;
            this.s = FitStore.summary(c);
            this.has = FitStore.hasSummary(c);
            this.rings = FitStore.obj(s, "rings");
            this.hide = FitStore.bool(s, "hideNumbers", false);
            this.stale = FitStore.isStale(s);
            this.oldWeek = stale && FitStore.isOldWeek(s);
            this.pendingWater = FitStore.pendingWaterMl(c);
        }

        /** value of one ring; water also counts taps the app has not picked up yet */
        double ringValue(String key) {
            double v = stale ? 0 : FitStore.num(FitStore.obj(rings, key), "value", 0);
            if ("water".equals(key)) v += pendingWater;
            return Math.max(0, v);
        }

        double ringGoal(String key) {
            return Math.max(0, FitStore.num(FitStore.obj(rings, key), "goal", 0));
        }

        double[] ringProgress() {
            double[] p = new double[RING_KEYS.length];
            for (int i = 0; i < RING_KEYS.length; i++) {
                double goal = ringGoal(RING_KEYS[i]);
                p[i] = goal > 0 ? Math.min(1, ringValue(RING_KEYS[i]) / goal) : 0;
            }
            return p;
        }

        String ringText(String key, String fallbackUnit) {
            if (hide) return HIDDEN;
            JSONObject ring = FitStore.obj(rings, key);
            if (ring == null && !("water".equals(key) && pendingWater > 0)) return DASH;
            String unit = FitStore.str(ring, "unit", fallbackUnit);
            double goal = ringGoal(key);
            String text = whole(ringValue(key));
            if (goal > 0) text += " / " + whole(goal);
            if (unit != null && !unit.isEmpty() && !"steps".equals(unit)) text += " " + unit;
            return text;
        }

        int pct(String key) {
            double goal = ringGoal(key);
            return goal > 0 ? (int) Math.min(100, Math.round(ringValue(key) * 100 / goal)) : 0;
        }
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

    private static int count(JSONObject o, String key) {
        return (int) Math.max(0, Math.round(FitStore.num(o, key, 0)));
    }

    private static RemoteViews views(Context c, int layout) {
        return new RemoteViews(c.getPackageName(), layout);
    }

    /** the friendly "nothing to show yet" card; tapping it opens Fit Note */
    private static RemoteViews empty(Context c) {
        RemoteViews v = views(c, R.layout.widget_empty);
        v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:today", 100));
        return v;
    }

    /** side of the rings picture in dp, from the size the launcher gave this widget */
    private static float ringSide(int wDp, int hDp, float fallback, float reserved) {
        int side = Math.min(wDp, hDp);
        if (side <= 0) return fallback;
        return Math.max(56f, Math.min(200f, side - reserved));
    }

    /** 0 = Monday … 6 = Sunday */
    private static int todayIndex() {
        int d = Calendar.getInstance().get(Calendar.DAY_OF_WEEK); // Sunday = 1
        return (d + 5) % 7;
    }

    /** whole days from a yyyy-MM-dd date to today; -1 when unreadable */
    private static int daysAgo(String date) {
        try {
            String[] p = date.split("-");
            Calendar then = Calendar.getInstance();
            then.clear();
            then.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 12, 0, 0);
            Calendar now = Calendar.getInstance();
            now.set(Calendar.HOUR_OF_DAY, 12);
            now.set(Calendar.MINUTE, 0);
            now.set(Calendar.SECOND, 0);
            now.set(Calendar.MILLISECOND, 0);
            long diff = Math.round((now.getTimeInMillis() - then.getTimeInMillis()) / 86400000.0);
            return diff < 0 ? -1 : (int) diff;
        } catch (Exception e) {
            return -1;
        }
    }

    private static void fillRingNumbers(RemoteViews v, Snap s) {
        v.setTextViewText(R.id.w_move, s.ringText("move", "kcal"));
        v.setTextViewText(R.id.w_workout, s.ringText("workout", "min"));
        v.setTextViewText(R.id.w_steps, s.ringText("steps", ""));
        v.setTextViewText(R.id.w_water, s.ringText("water", "ml"));
    }

    private static int weekDone(Snap s) {
        return s.oldWeek ? 0 : count(FitStore.obj(s.s, "week"), "done");
    }

    private static void fillStreak(RemoteViews v, Snap s) {
        int streak = count(s.s, "streak");
        int done = weekDone(s);
        int target = count(FitStore.obj(s.s, "week"), "target");
        v.setTextViewText(R.id.w_streak_num, s.hide ? HIDDEN : String.valueOf(streak));
        String line;
        if (s.hide) line = "This week";
        else if (target > 0) line = done + " of " + target + " this week";
        else line = done + " this week";
        v.setTextViewText(R.id.w_streak_week, line);
    }

    private static void fillDays(RemoteViews v, Snap s) {
        JSONArray days = s.oldWeek ? null : FitStore.arr(FitStore.obj(s.s, "week"), "days");
        int today = todayIndex();
        for (int i = 0; i < DAY_IDS.length; i++) {
            boolean on = days != null && i < days.length() && days.optBoolean(i, false);
            int bg = on ? R.drawable.widget_dot_on : (i == today ? R.drawable.widget_dot_today : R.drawable.widget_dot_off);
            v.setInt(DAY_IDS[i], "setBackgroundResource", bg);
            v.setTextColor(DAY_IDS[i], on ? 0xFFFFFFFF : 0x9EEBEBF5);
        }
    }

    private static String nextLine(JSONObject next) {
        int exercises = count(next, "exercises");
        int minutes = count(next, "minutes");
        StringBuilder sub = new StringBuilder();
        if (exercises > 0) sub.append(exercises).append(exercises == 1 ? " exercise" : " exercises");
        if (minutes > 0) {
            if (sub.length() > 0) sub.append(" · ");
            sub.append(minutes).append(" min");
        }
        return sub.toString();
    }

    /** "1,450 / 2,200 kcal" for today's food; null when the app has not sent food */
    private static String foodLine(Snap s) {
        JSONObject food = FitStore.obj(s.s, "food");
        if (food == null) return null;
        if (s.hide) return HIDDEN;
        double kcal = s.stale ? 0 : Math.max(0, FitStore.num(food, "kcal", 0));
        double goal = Math.max(0, FitStore.num(food, "goal", 0));
        return whole(kcal) + (goal > 0 ? " / " + whole(goal) : "") + " kcal";
    }

    // ───────── base: one place that draws, falls back and handles resizing ─────────
    abstract static class Base extends AppWidgetProvider {
        /** builds the widget; wDp / hDp are the smallest size the launcher reports (0 when unknown) */
        abstract RemoteViews build(Context c, Snap s, int wDp, int hDp);

        /** false for widgets that are useful before the app has ever sent a summary */
        boolean needsSummary() {
            return true;
        }

        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            if (ids == null || ids.length == 0) return;
            Snap s = new Snap(c);
            for (int id : ids) render(c, m, id, s, null);
        }

        @Override
        public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
            render(c, m, id, new Snap(c), options);
        }

        private void render(Context c, AppWidgetManager m, int id, Snap s, Bundle options) {
            RemoteViews v = null;
            try {
                int w = 0;
                int h = 0;
                try {
                    Bundle o = options != null ? options : m.getAppWidgetOptions(id);
                    if (o != null) {
                        w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
                        h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
                    }
                } catch (Exception ignored) {}
                v = needsSummary() && !s.has ? empty(c) : build(c, s, w, h);
            } catch (Exception e) {
                v = null;
            }
            try {
                if (v == null) v = empty(c);
                m.updateAppWidget(id, v);
            } catch (Exception ignored) {}
        }
    }

    // ───────── Today rings (small) ─────────
    public static class RingsSmallWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_rings_small);
            v.setImageViewBitmap(R.id.w_rings, FitDraw.rings(c, s.ringProgress(), ringSide(wDp, hDp, 110f, 46f)));
            JSONObject move = FitStore.obj(s.rings, "move");
            String center = "";
            if (move != null && !s.hide) center = whole(s.ringValue("move")) + " " + FitStore.str(move, "unit", "kcal");
            v.setTextViewText(R.id.w_rings_center, center);
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:today", 101));
            return v;
        }
    }

    // ───────── Today rings (medium) ─────────
    public static class RingsMediumWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_rings_medium);
            v.setImageViewBitmap(R.id.w_rings, FitDraw.rings(c, s.ringProgress(), 110f));
            fillRingNumbers(v, s);
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:today", 102));
            return v;
        }
    }

    // ───────── Today (large): rings, week, next workout, food ─────────
    public static class RingsLargeWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_rings_large);
            v.setImageViewBitmap(R.id.w_rings, FitDraw.rings(c, s.ringProgress(), 110f));
            fillRingNumbers(v, s);
            fillStreak(v, s);
            fillDays(v, s);

            JSONObject active = FitStore.obj(s.s, "active");
            JSONObject next = FitStore.obj(s.s, "next");
            String activeName = FitStore.str(active, "name", "");
            String nextName = FitStore.str(next, "name", "");
            if (active != null) {
                v.setTextViewText(R.id.w_next_name, activeName.isEmpty() ? "Workout" : activeName);
                v.setTextViewText(R.id.w_next_sub, "In progress");
                v.setTextViewText(R.id.w_next_start, "Continue");
                v.setOnClickPendingIntent(R.id.w_next_start, FitActionReceiver.open(c, "open:workout", 104));
            } else {
                v.setTextViewText(R.id.w_next_name, nextName.isEmpty() ? "No workout planned" : nextName);
                v.setTextViewText(R.id.w_next_sub, nextName.isEmpty() ? "Tap Start to pick one" : nextLine(next));
                v.setTextViewText(R.id.w_next_start, "Start");
                v.setOnClickPendingIntent(R.id.w_next_start, FitActionReceiver.open(c, "start", 105));
            }

            String food = foodLine(s);
            JSONObject meal = FitStore.obj(s.s, "meal");
            String mealName = FitStore.str(meal, "name", "");
            if (food == null) food = "Food: open Fit Note to log";
            else if (!mealName.isEmpty()) food += " · next: " + mealName;
            v.setTextViewText(R.id.w_food_line, food);
            v.setOnClickPendingIntent(R.id.w_food_line, FitActionReceiver.open(c, "open:diet", 106));
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:today", 103));
            return v;
        }
    }

    // ───────── Next workout + Start ─────────
    public static class NextWorkoutWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_next);
            JSONObject next = FitStore.obj(s.s, "next");
            JSONObject active = FitStore.obj(s.s, "active");
            String name = FitStore.str(next, "name", "");
            if (active != null) {
                String activeName = FitStore.str(active, "name", "");
                v.setTextViewText(R.id.w_next_name, activeName.isEmpty() ? "Workout" : activeName);
                v.setTextViewText(R.id.w_next_sub, "In progress");
                v.setTextViewText(R.id.w_next_start, "Continue workout");
                v.setOnClickPendingIntent(R.id.w_next_start, FitActionReceiver.open(c, "open:workout", 113));
            } else {
                if (name.isEmpty()) {
                    v.setTextViewText(R.id.w_next_name, "No workout planned");
                    v.setTextViewText(R.id.w_next_sub, "Tap Start to pick one");
                } else {
                    v.setTextViewText(R.id.w_next_name, name);
                    v.setTextViewText(R.id.w_next_sub, nextLine(next));
                }
                v.setTextViewText(R.id.w_next_start, "Start workout");
                v.setOnClickPendingIntent(R.id.w_next_start, FitActionReceiver.open(c, "start", 112));
            }
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:workout", 111));
            return v;
        }
    }

    // ───────── Workout in progress ─────────
    public static class ActiveWorkoutWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_active);
            JSONObject a = FitStore.obj(s.s, "active");
            if (a == null) {
                String nextName = FitStore.str(FitStore.obj(s.s, "next"), "name", "");
                v.setTextViewText(R.id.w_active_name, "No workout running");
                v.setTextViewText(R.id.w_active_exercise, nextName.isEmpty() ? "Tap Start to begin" : "Next: " + nextName);
                v.setTextViewText(R.id.w_active_sets, "");
                v.setChronometer(R.id.w_active_chrono, SystemClock.elapsedRealtime(), null, false);
                v.setViewVisibility(R.id.w_active_chrono, View.GONE);
                v.setViewVisibility(R.id.w_active_paused, View.GONE);
                v.setTextViewText(R.id.w_active_done, "Start");
                v.setOnClickPendingIntent(R.id.w_active_done, FitActionReceiver.open(c, "start", 162));
            } else {
                String name = FitStore.str(a, "name", "");
                String exercise = FitStore.str(a, "exercise", "");
                int done = count(a, "setsDone");
                int total = count(a, "setsTotal");
                v.setTextViewText(R.id.w_active_name, name.isEmpty() ? "Workout" : name);
                v.setTextViewText(R.id.w_active_exercise, exercise.isEmpty() ? "In progress" : exercise);
                String sets;
                if (s.hide) sets = "";
                else if (total > 0) sets = Math.min(done, total) + " of " + total + " sets";
                else sets = done + (done == 1 ? " set" : " sets");
                v.setTextViewText(R.id.w_active_sets, sets);

                long startedAt = (long) FitStore.num(a, "startedAt", 0);
                boolean paused = FitStore.bool(a, "paused", false);
                long now = System.currentTimeMillis();
                if (startedAt > 0 && startedAt <= now && !paused) {
                    v.setViewVisibility(R.id.w_active_chrono, View.VISIBLE);
                    v.setViewVisibility(R.id.w_active_paused, View.GONE);
                    v.setChronometerCountDown(R.id.w_active_chrono, false);
                    v.setChronometer(R.id.w_active_chrono, SystemClock.elapsedRealtime() - (now - startedAt), null, true);
                } else {
                    v.setChronometer(R.id.w_active_chrono, SystemClock.elapsedRealtime(), null, false);
                    v.setViewVisibility(R.id.w_active_chrono, View.GONE);
                    v.setViewVisibility(R.id.w_active_paused, paused ? View.VISIBLE : View.GONE);
                    v.setTextViewText(R.id.w_active_paused, "Paused");
                }
                v.setTextViewText(R.id.w_active_done, "Set done ✓");
                v.setOnClickPendingIntent(R.id.w_active_done, FitActionReceiver.broadcast(c, "set:done", 163));
            }
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:workout", 161));
            return v;
        }
    }

    // ───────── Rest timer ─────────
    public static class RestTimerWidget extends Base {
        @Override
        boolean needsSummary() {
            return false;
        }

        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_rest);
            long endsAt = FitStore.restEndsAt(c);
            int total = FitStore.restTotal(c);
            if (endsAt > 0) {
                long base = SystemClock.elapsedRealtime() + (endsAt - System.currentTimeMillis());
                v.setViewVisibility(R.id.w_rest_chrono, View.VISIBLE);
                v.setViewVisibility(R.id.w_rest_idle, View.GONE);
                v.setChronometerCountDown(R.id.w_rest_chrono, true);
                v.setChronometer(R.id.w_rest_chrono, base, null, true);
                v.setTextViewText(R.id.w_rest_sub, total > 0 ? "of " + total + " s" : "Resting");
            } else {
                boolean over = FitStore.restOverRecently(c);
                v.setChronometer(R.id.w_rest_chrono, SystemClock.elapsedRealtime(), null, false);
                v.setViewVisibility(R.id.w_rest_chrono, View.GONE);
                v.setViewVisibility(R.id.w_rest_idle, View.VISIBLE);
                v.setTextViewText(R.id.w_rest_idle, over ? "Go" : DASH);
                v.setTextViewText(R.id.w_rest_sub, over ? "Rest over" : "No timer running");
            }
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:workout", 121));
            return v;
        }
    }

    // ───────── Water + quick add ─────────
    public static class WaterWidget extends Base {
        @Override
        boolean needsSummary() {
            return false;
        }

        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_water);
            double value = s.ringValue("water");
            double goal = s.ringGoal("water");
            int glass = FitStore.glassMl(s.s);
            String text = s.hide ? HIDDEN : whole(value) + (goal > 0 ? " / " + whole(goal) : "") + " ml";
            v.setTextViewText(R.id.w_water_value, text);
            v.setProgressBar(R.id.w_water_bar, 100, s.pct("water"), false);
            v.setTextViewText(R.id.w_water_add, "+ " + glass + " ml");
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:water", 131));
            v.setOnClickPendingIntent(R.id.w_water_add, FitActionReceiver.broadcast(c, "water:" + glass, 132));
            return v;
        }
    }

    // ───────── Steps + distance ─────────
    public static class StepsWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_steps);
            double goal = s.ringGoal("steps");
            v.setTextViewText(R.id.w_steps_value, s.hide ? HIDDEN : whole(s.ringValue("steps")));
            v.setTextViewText(R.id.w_steps_goal, goal > 0 && !s.hide ? "of " + whole(goal) : "steps today");
            v.setProgressBar(R.id.w_steps_bar, 100, s.pct("steps"), false);
            JSONObject dist = FitStore.obj(s.s, "distance");
            String d = "";
            if (dist != null && !s.hide) {
                double km = s.stale ? 0 : Math.max(0, FitStore.num(dist, "value", 0));
                d = oneDecimal(km) + " " + FitStore.str(dist, "unit", "km");
            }
            v.setTextViewText(R.id.w_steps_dist, d);
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:steps", 171));
            return v;
        }
    }

    // ───────── Weekly streak ─────────
    public static class StreakSmallWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_streak_small);
            fillStreak(v, s);
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:progress", 141));
            return v;
        }
    }

    public static class StreakMediumWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_streak_medium);
            fillStreak(v, s);
            fillDays(v, s);
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:progress", 142));
            return v;
        }
    }

    // ───────── Body weight trend ─────────
    public static class WeightWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_weight);
            JSONObject w = FitStore.obj(s.s, "weight");
            String unit = FitStore.str(w, "unit", "kg");
            double value = FitStore.num(w, "value", 0);
            JSONArray t = FitStore.arr(w, "trend");
            int n = t == null ? 0 : Math.min(t.length(), 400);
            double[] tmp = new double[n];
            int count = 0;
            for (int i = 0; i < n; i++) {
                double d = t.optDouble(i, Double.NaN);
                if (!Double.isNaN(d) && !Double.isInfinite(d)) tmp[count++] = d;
            }
            double[] trend = new double[count];
            System.arraycopy(tmp, 0, trend, 0, count);

            if (w == null || value <= 0) {
                v.setTextViewText(R.id.w_weight_value, DASH);
                v.setTextViewText(R.id.w_weight_delta, "Log your weight in Fit Note");
            } else if (s.hide) {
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
                double bmi = FitStore.num(s.s, "bmi", 0);
                if (bmi > 0) delta += (delta.isEmpty() ? "" : " · ") + "BMI " + oneDecimal(bmi);
                v.setTextViewText(R.id.w_weight_delta, delta);
            }
            float sparkW = wDp > 0 ? Math.max(80f, Math.min(240f, wDp - 150f)) : 160f;
            float sparkH = hDp > 0 ? Math.max(40f, Math.min(110f, hDp - 28f)) : 72f;
            v.setImageViewBitmap(R.id.w_weight_spark, FitDraw.sparkline(c, trend, sparkW, sparkH));
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:body", 151));
            return v;
        }
    }

    // ───────── Calories / food ─────────
    public static class FoodWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_food);
            JSONObject food = FitStore.obj(s.s, "food");
            JSONObject meal = FitStore.obj(s.s, "meal");
            String line = foodLine(s);
            if (line == null) {
                v.setTextViewText(R.id.w_food_value, DASH);
                v.setProgressBar(R.id.w_food_bar, 100, 0, false);
                v.setTextViewText(R.id.w_food_protein, "Log food in Fit Note");
            } else {
                v.setTextViewText(R.id.w_food_value, line);
                double kcal = s.stale ? 0 : Math.max(0, FitStore.num(food, "kcal", 0));
                double goal = Math.max(0, FitStore.num(food, "goal", 0));
                v.setProgressBar(R.id.w_food_bar, 100, goal > 0 ? (int) Math.min(100, Math.round(kcal * 100 / goal)) : 0, false);
                String protein = "";
                if (!s.hide && (food.has("protein") || food.has("proteinGoal"))) {
                    double p = s.stale ? 0 : Math.max(0, FitStore.num(food, "protein", 0));
                    double pg = Math.max(0, FitStore.num(food, "proteinGoal", 0));
                    protein = "Protein " + whole(p) + (pg > 0 ? " / " + whole(pg) : "") + " g";
                }
                v.setTextViewText(R.id.w_food_protein, protein);
            }
            String mealName = FitStore.str(meal, "name", "");
            String mealText = "";
            if (!mealName.isEmpty()) {
                mealText = "Next: " + mealName;
                int mk = count(meal, "kcal");
                if (mk > 0 && !s.hide) mealText += " · " + whole(mk) + " kcal";
                String what = FitStore.str(meal, "text", "");
                if (!what.isEmpty()) mealText += " · " + what;
            }
            v.setTextViewText(R.id.w_food_meal, mealText);
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:diet", 181));
            return v;
        }
    }

    // ───────── Last workout + records this week ─────────
    public static class LastWorkoutWidget extends Base {
        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_last);
            JSONObject last = FitStore.obj(s.s, "last");
            String name = FitStore.str(last, "name", "");
            if (last == null) {
                v.setTextViewText(R.id.w_last_name, "No workouts yet");
                v.setTextViewText(R.id.w_last_sub, "Finish a workout to see it here");
            } else {
                v.setTextViewText(R.id.w_last_name, name.isEmpty() ? "Workout" : name);
                StringBuilder sub = new StringBuilder();
                int ago = daysAgo(FitStore.str(last, "date", ""));
                if (ago == 0) sub.append("Today");
                else if (ago == 1) sub.append("Yesterday");
                else if (ago > 1) sub.append(ago).append(" days ago");
                if (!s.hide) {
                    int minutes = count(last, "minutes");
                    if (minutes > 0) {
                        if (sub.length() > 0) sub.append(" · ");
                        sub.append(minutes).append(" min");
                    }
                    double volume = FitStore.num(last, "volume", 0);
                    if (volume > 0) {
                        if (sub.length() > 0) sub.append(" · ");
                        sub.append(whole(volume)).append(" ").append(FitStore.str(last, "unit", "kg"));
                    }
                }
                v.setTextViewText(R.id.w_last_sub, sub.toString());
            }
            int prs = s.oldWeek ? 0 : count(s.s, "prsWeek");
            String prLine;
            if (s.hide) prLine = "";
            else if (prs == 1) prLine = "1 record this week";
            else if (prs > 1) prLine = prs + " records this week";
            else prLine = "No records yet this week";
            v.setTextViewText(R.id.w_last_prs, prLine);
            v.setOnClickPendingIntent(ROOT, FitActionReceiver.open(c, "open:progress", 191));
            return v;
        }
    }

    // ───────── Quick actions ─────────
    public static class QuickActionsWidget extends Base {
        @Override
        boolean needsSummary() {
            return false;
        }

        @Override
        RemoteViews build(Context c, Snap s, int wDp, int hDp) {
            RemoteViews v = views(c, R.layout.widget_quick);
            int glass = FitStore.glassMl(s.s);
            boolean active = FitStore.obj(s.s, "active") != null;
            v.setTextViewText(R.id.q_start, active ? "Continue" : "Start");
            v.setTextViewText(R.id.q_water, "+" + glass + " ml");
            v.setOnClickPendingIntent(R.id.q_start, FitActionReceiver.open(c, active ? "open:workout" : "start", 401));
            v.setOnClickPendingIntent(R.id.q_water, FitActionReceiver.broadcast(c, "water:" + glass, 402));
            v.setOnClickPendingIntent(R.id.q_weight, FitActionReceiver.open(c, "open:body", 403));
            v.setOnClickPendingIntent(R.id.q_diet, FitActionReceiver.open(c, "open:diet", 404));
            return v;
        }
    }
}
