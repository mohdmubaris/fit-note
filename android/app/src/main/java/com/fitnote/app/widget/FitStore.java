package com.fitnote.app.widget;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.Calendar;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Everything native keeps on the phone: the summary the web app pushes (docs/NATIVE-CONTRACT.md §2),
 * the queue of actions waiting for the web app (§3) and the running rest timer.
 * Native code never reads the database.
 */
public final class FitStore {
    private FitStore() {}

    public static final String PREFS = "fitnote_widgets";
    public static final String KEY_SUMMARY = "summary";
    private static final String KEY_ACTIONS = "actions";
    private static final String KEY_REST_ENDS = "rest_endsAt";
    private static final String KEY_REST_TOTAL = "rest_total";
    private static final String KEY_REST_TITLE = "rest_title";
    private static final String KEY_WATER_GRACE = "water_grace_ml";
    private static final String KEY_WATER_GRACE_AT = "water_grace_at";
    private static final long WATER_GRACE_MS = 60000L;
    private static final int MAX_QUEUE = 100;

    /** the only action strings native accepts (contract §3) */
    private static final Pattern ACTION = Pattern.compile(
        "^(start|set:done|water:\\d{1,5}|weight:\\d{1,3}(\\.\\d{1,2})?|rest:(\\+15|-15|skip)|clock:toggle|open:(workout|water|progress|diet|body|today|steps))$");

    public static boolean isValidAction(String a) {
        return a != null && ACTION.matcher(a).matches();
    }

    static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ───────── summary ─────────
    public static boolean saveSummary(Context c, String json) {
        try {
            return prefs(c).edit().putString(KEY_SUMMARY, json).commit();
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean hasSummary(Context c) {
        try {
            String s = prefs(c).getString(KEY_SUMMARY, null);
            return s != null && !s.isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    /** never null; an unreadable summary is just an empty one */
    public static JSONObject summary(Context c) {
        try {
            String s = prefs(c).getString(KEY_SUMMARY, null);
            if (s == null || s.isEmpty()) return new JSONObject();
            return new JSONObject(s);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    // ───────── tolerant readers: one bad field never blanks a widget ─────────
    public static JSONObject obj(JSONObject o, String key) {
        try {
            if (o == null || o.isNull(key)) return null;
            return o.optJSONObject(key);
        } catch (Exception e) {
            return null;
        }
    }

    public static JSONArray arr(JSONObject o, String key) {
        try {
            if (o == null || o.isNull(key)) return null;
            return o.optJSONArray(key);
        } catch (Exception e) {
            return null;
        }
    }

    public static double num(JSONObject o, String key, double def) {
        try {
            if (o == null || o.isNull(key)) return def;
            double d = o.optDouble(key, def);
            if (Double.isNaN(d) || Double.isInfinite(d)) return def;
            return d;
        } catch (Exception e) {
            return def;
        }
    }

    public static String str(JSONObject o, String key, String def) {
        try {
            if (o == null || o.isNull(key)) return def;
            String s = o.optString(key, def);
            return s == null ? def : s;
        } catch (Exception e) {
            return def;
        }
    }

    public static boolean bool(JSONObject o, String key, boolean def) {
        try {
            if (o == null || o.isNull(key)) return def;
            return o.optBoolean(key, def);
        } catch (Exception e) {
            return def;
        }
    }

    /** size of one glass in ml, always sane */
    public static int glassMl(JSONObject summary) {
        int ml = (int) Math.round(num(summary, "glassMl", 250));
        if (ml < 1 || ml > 5000) ml = 250;
        return ml;
    }

    // ───────── action queue (native → web) ─────────
    private static JSONArray readQueue(Context c) {
        try {
            return new JSONArray(prefs(c).getString(KEY_ACTIONS, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static synchronized void queueAction(Context c, String action) {
        if (!isValidAction(action)) return;
        try {
            JSONArray a = readQueue(c);
            if (a.length() >= MAX_QUEUE) return;
            a.put(action);
            prefs(c).edit().putString(KEY_ACTIONS, a.toString()).commit();
        } catch (Exception ignored) {}
    }

    /** returns the queued actions and clears the queue */
    public static synchronized JSONArray takeActions(Context c) {
        JSONArray a = readQueue(c);
        try {
            // water handed over now stays on the widgets until the app's next summary includes it
            int water = waterIn(a);
            SharedPreferences.Editor e = prefs(c).edit().putString(KEY_ACTIONS, "[]");
            if (water > 0) {
                e.putInt(KEY_WATER_GRACE, graceWaterMl(c) + water).putLong(KEY_WATER_GRACE_AT, System.currentTimeMillis());
            }
            e.commit();
        } catch (Exception ignored) {}
        return a;
    }

    private static int waterIn(JSONArray a) {
        int total = 0;
        for (int i = 0; i < a.length(); i++) {
            String s = a.optString(i, "");
            if (s.startsWith("water:")) {
                try {
                    total += Integer.parseInt(s.substring(6));
                } catch (Exception ignored) {}
            }
        }
        return total;
    }

    /** water the app took from the queue a moment ago and has not yet reported back in a summary */
    private static int graceWaterMl(Context c) {
        try {
            SharedPreferences p = prefs(c);
            long at = p.getLong(KEY_WATER_GRACE_AT, 0L);
            long age = System.currentTimeMillis() - at;
            if (age < 0 || age > WATER_GRACE_MS) return 0;
            return Math.max(0, p.getInt(KEY_WATER_GRACE, 0));
        } catch (Exception e) {
            return 0;
        }
    }

    /** the app pushed a fresh summary: it already contains everything it took from the queue */
    public static void clearWaterGrace(Context c) {
        try {
            SharedPreferences p = prefs(c);
            if (p.contains(KEY_WATER_GRACE) || p.contains(KEY_WATER_GRACE_AT)) {
                p.edit().remove(KEY_WATER_GRACE).remove(KEY_WATER_GRACE_AT).commit();
            }
        } catch (Exception ignored) {}
    }

    /** water tapped on a widget / tile that the app's summary does not show yet */
    public static synchronized int pendingWaterMl(Context c) {
        return waterIn(readQueue(c)) + graceWaterMl(c);
    }

    /** "Set done" was tapped outside the app: count it on the stored summary straight away */
    public static synchronized void bumpSetDone(Context c) {
        try {
            if (!hasSummary(c)) return;
            JSONObject s = summary(c);
            JSONObject a = obj(s, "active");
            if (a == null) return;
            int done = (int) Math.max(0, Math.round(num(a, "setsDone", 0)));
            int total = (int) Math.max(0, Math.round(num(a, "setsTotal", 0)));
            if (total > 0 && done >= total) return;
            a.put("setsDone", done + 1);
            s.put("active", a);
            saveSummary(c, s.toString());
        } catch (Exception ignored) {}
    }

    // ───────── today ─────────
    /** local date as the web app writes it: yyyy-MM-dd */
    public static String todayKey() {
        Calendar k = Calendar.getInstance();
        return String.format(Locale.US, "%04d-%02d-%02d", k.get(Calendar.YEAR), k.get(Calendar.MONTH) + 1, k.get(Calendar.DAY_OF_MONTH));
    }

    /** true when the summary was written on an earlier day (its "today" numbers are yesterday's) */
    public static boolean isStale(JSONObject summary) {
        String d = str(summary, "date", "");
        return !d.isEmpty() && !d.equals(todayKey());
    }

    /** Monday (local midnight) of the week a yyyy-MM-dd date falls in; 0 when unreadable */
    static long mondayOf(String date) {
        try {
            String[] p = date.split("-");
            Calendar k = Calendar.getInstance();
            k.clear();
            k.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 12, 0, 0);
            int back = (k.get(Calendar.DAY_OF_WEEK) + 5) % 7; // Monday = 0
            k.add(Calendar.DAY_OF_MONTH, -back);
            return k.get(Calendar.YEAR) * 1000L + k.get(Calendar.DAY_OF_YEAR);
        } catch (Exception e) {
            return 0L;
        }
    }

    /** true when the summary was written in an earlier week (its week dots are last week's) */
    public static boolean isOldWeek(JSONObject summary) {
        String d = str(summary, "date", "");
        if (d.isEmpty()) return false;
        long then = mondayOf(d);
        return then != 0L && then != mondayOf(todayKey());
    }

    // ───────── rest timer ─────────
    public static void setRest(Context c, long endsAt, int totalSeconds, String title) {
        try {
            prefs(c).edit()
                .putLong(KEY_REST_ENDS, endsAt)
                .putInt(KEY_REST_TOTAL, Math.max(0, totalSeconds))
                .putString(KEY_REST_TITLE, title == null ? "" : title)
                .commit();
        } catch (Exception ignored) {}
        // keep the stored summary in step, so the Rest widget shows the same end time
        try {
            JSONObject s = summary(c);
            JSONObject r = new JSONObject();
            r.put("endsAt", endsAt);
            r.put("total", Math.max(0, totalSeconds));
            s.put("rest", r);
            saveSummary(c, s.toString());
        } catch (Exception ignored) {}
    }

    public static void clearRest(Context c) {
        try {
            prefs(c).edit().remove(KEY_REST_ENDS).remove(KEY_REST_TOTAL).remove(KEY_REST_TITLE).commit();
        } catch (Exception ignored) {}
        try {
            if (!hasSummary(c)) return;
            JSONObject s = summary(c);
            if (s.has("rest")) {
                s.remove("rest");
                saveSummary(c, s.toString());
            }
        } catch (Exception ignored) {}
    }

    private static final String KEY_REST_OVER_AT = "rest_over_at";

    /** remembers that a rest just ran out by itself (or forgets it), for the "Rest over" state */
    public static void setRestOver(Context c, boolean over) {
        try {
            if (over) prefs(c).edit().putLong(KEY_REST_OVER_AT, System.currentTimeMillis()).commit();
            else if (prefs(c).contains(KEY_REST_OVER_AT)) prefs(c).edit().remove(KEY_REST_OVER_AT).commit();
        } catch (Exception ignored) {}
    }

    /** true for one minute after a rest ran out by itself */
    public static boolean restOverRecently(Context c) {
        try {
            long at = prefs(c).getLong(KEY_REST_OVER_AT, 0L);
            long age = System.currentTimeMillis() - at;
            return at > 0 && age >= 0 && age < 60000L;
        } catch (Exception e) {
            return false;
        }
    }

    /** end of the running rest in epoch ms, or 0 when no rest is running */
    public static long restEndsAt(Context c) {
        long now = System.currentTimeMillis();
        try {
            long p = prefs(c).getLong(KEY_REST_ENDS, 0L);
            if (p > now) return p;
        } catch (Exception ignored) {}
        JSONObject r = obj(summary(c), "rest");
        long e = (long) num(r, "endsAt", 0);
        return e > now ? e : 0L;
    }

    public static int restTotal(Context c) {
        try {
            int t = prefs(c).getInt(KEY_REST_TOTAL, 0);
            if (t > 0) return t;
        } catch (Exception ignored) {}
        return (int) Math.round(num(obj(summary(c), "rest"), "total", 0));
    }

    public static String restTitle(Context c) {
        try {
            String t = prefs(c).getString(KEY_REST_TITLE, "");
            if (t != null && !t.isEmpty()) return t;
        } catch (Exception ignored) {}
        return "Rest";
    }
}
