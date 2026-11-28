package com.fitnote.app.widget;

import android.content.Context;
import android.content.SharedPreferences;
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
    private static final int MAX_QUEUE = 100;

    /** the only action strings native accepts (contract §3) */
    private static final Pattern ACTION = Pattern.compile(
        "^(start|set:done|water:\\d{1,5}|weight:\\d{1,3}(\\.\\d{1,2})?|rest:(\\+15|-15|skip)|clock:toggle|open:(workout|water|progress))$");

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
            prefs(c).edit().putString(KEY_ACTIONS, "[]").commit();
        } catch (Exception ignored) {}
        return a;
    }

    /** water tapped on a widget / tile that the web app has not picked up yet */
    public static synchronized int pendingWaterMl(Context c) {
        int total = 0;
        JSONArray a = readQueue(c);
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
