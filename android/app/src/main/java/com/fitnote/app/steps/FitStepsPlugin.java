package com.fitnote.app.steps;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.fitnote.app.health.FitHealthPlugin;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.Date;
import java.util.Locale;

/**
 * JavaScript bridge: window.Capacitor.Plugins.FitSteps (docs/NATIVE-CONTRACT.md §4b).
 * Step counting from the phone's own step counter (Sensor.TYPE_STEP_COUNTER, cumulative since boot).
 * Optional and fail-soft: no sensor or no permission answers quietly and never crashes.
 */
@CapacitorPlugin(
    name = "FitSteps",
    permissions = { @Permission(alias = "activity", strings = { Manifest.permission.ACTIVITY_RECOGNITION }) }
)
public class FitStepsPlugin extends Plugin {
    private static final String PREFS = "fitnote_steps";
    private static final String KEY_DAY = "day";
    private static final String KEY_BASE = "base";
    private static final String KEY_LAST = "last";
    private static final String KEY_CARRY = "carry";

    /**
     * Distance is an ESTIMATE: steps × an average adult walking stride. The phone's step counter
     * does not measure distance, and the real stride depends on height and pace.
     */
    private static final double STRIDE_M = 0.75;
    private static final long EMIT_EVERY_MS = 1000L;
    private static final long CADENCE_WINDOW_MS = 10000L;
    private static final long ONE_SHOT_TIMEOUT_MS = 2500L;
    private static final long HEALTH_TIMEOUT_MS = 4000L;

    private final Handler main = new Handler(Looper.getMainLooper());

    // live session (start … stop)
    private SensorEventListener sessionListener;
    private boolean sessionHasFirst = false;
    private long sessionLast = 0;
    private long sessionSteps = 0;
    private long lastEmitAt = 0;
    private long lastEmitSteps = -1;
    private final ArrayDeque<long[]> cadenceSamples = new ArrayDeque<>();

    // ───────── helpers ─────────
    private SensorManager sensors() {
        try {
            return (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        } catch (Exception e) {
            return null;
        }
    }

    private Sensor counter() {
        try {
            SensorManager sm = sensors();
            return sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        } catch (Exception e) {
            return null;
        }
    }

    private boolean permitted() {
        if (Build.VERSION.SDK_INT < 29) return true;
        try {
            return getContext().checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;
        } catch (Exception e) {
            return false;
        }
    }

    private static void finish(PluginCall call, JSObject result) {
        try {
            call.resolve(result);
        } catch (Exception ignored) {}
    }

    private static long distance(long steps) {
        return Math.round(steps * STRIDE_M);
    }

    private static String todayKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /**
     * Turns the counter (steps since the phone started) into steps today.
     * A per-day baseline is kept; a counter that went backwards means the phone restarted, so what was
     * counted before is carried over. Steps taken on a new day before Fit Note first reads the counter
     * cannot be told apart from yesterday's and are not counted (Health Connect, when connected, has them).
     */
    private synchronized long dayStepsFor(long counterValue) {
        try {
            SharedPreferences p = prefs();
            String day = todayKey();
            long base = p.getLong(KEY_BASE, counterValue);
            long last = p.getLong(KEY_LAST, counterValue);
            long carry = p.getLong(KEY_CARRY, 0L);
            if (!day.equals(p.getString(KEY_DAY, ""))) {
                base = counterValue;
                carry = 0L;
            } else if (counterValue < last) {
                carry += Math.max(0L, last - base);
                base = 0L;
            }
            p.edit().putString(KEY_DAY, day).putLong(KEY_BASE, base).putLong(KEY_LAST, counterValue).putLong(KEY_CARRY, carry).apply();
            return Math.max(0L, carry + (counterValue - base));
        } catch (Exception e) {
            return 0L;
        }
    }

    /** what was last known for today, without touching the sensor */
    private synchronized long storedDaySteps() {
        try {
            SharedPreferences p = prefs();
            if (!todayKey().equals(p.getString(KEY_DAY, ""))) return 0L;
            return Math.max(0L, p.getLong(KEY_CARRY, 0L) + (p.getLong(KEY_LAST, 0L) - p.getLong(KEY_BASE, 0L)));
        } catch (Exception e) {
            return 0L;
        }
    }

    private interface StepsResult {
        void done(long steps);
    }

    /** one reading of the counter; falls back to the last known value when the sensor stays silent */
    private void readPedometerToday(final StepsResult cb) {
        final SensorManager sm = sensors();
        final Sensor sensor = counter();
        if (sm == null || sensor == null || !permitted()) {
            cb.done(storedDaySteps());
            return;
        }
        final boolean[] answered = { false };
        final SensorEventListener once = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                if (answered[0]) return;
                answered[0] = true;
                try {
                    sm.unregisterListener(this);
                } catch (Exception ignored) {}
                long value = event != null && event.values != null && event.values.length > 0 ? (long) event.values[0] : -1L;
                cb.done(value >= 0 ? dayStepsFor(value) : storedDaySteps());
            }

            @Override
            public void onAccuracyChanged(Sensor s, int accuracy) {}
        };
        try {
            if (!sm.registerListener(once, sensor, SensorManager.SENSOR_DELAY_NORMAL, main)) {
                cb.done(storedDaySteps());
                return;
            }
        } catch (Exception e) {
            cb.done(storedDaySteps());
            return;
        }
        main.postDelayed(() -> {
            if (answered[0]) return;
            answered[0] = true;
            try {
                sm.unregisterListener(once);
            } catch (Exception ignored) {}
            cb.done(storedDaySteps());
        }, ONE_SHOT_TIMEOUT_MS);
    }

    // ───────── contract methods ─────────
    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", counter() != null);
        finish(call, r);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (counter() == null) {
            JSObject r = new JSObject();
            r.put("granted", false);
            finish(call, r);
            return;
        }
        if (permitted()) {
            JSObject r = new JSObject();
            r.put("granted", true);
            finish(call, r);
            return;
        }
        try {
            requestPermissionForAlias("activity", call, "accessResult");
        } catch (Exception e) {
            JSObject r = new JSObject();
            r.put("granted", false);
            finish(call, r);
        }
    }

    @PermissionCallback
    private void accessResult(PluginCall call) {
        if (call == null) return;
        JSObject r = new JSObject();
        r.put("granted", permitted());
        finish(call, r);
    }

    @PluginMethod
    public void today(final PluginCall call) {
        try {
            readPedometerToday(pedometer -> {
                final boolean[] answered = { false };
                final Runnable fallback = () -> {
                    if (answered[0]) return;
                    answered[0] = true;
                    JSObject r = new JSObject();
                    r.put("steps", pedometer);
                    r.put("distanceM", distance(pedometer));
                    r.put("source", "pedometer");
                    finish(call, r);
                };
                main.postDelayed(fallback, HEALTH_TIMEOUT_MS);
                // Health Connect merges phone + watch without double counting: prefer it when it answers
                FitHealthPlugin.stepsToday(getContext(), health -> main.post(() -> {
                    if (answered[0]) return;
                    if (health == null) {
                        main.removeCallbacks(fallback);
                        fallback.run();
                        return;
                    }
                    answered[0] = true;
                    main.removeCallbacks(fallback);
                    long steps = Math.max(0L, health.longValue());
                    JSObject r = new JSObject();
                    r.put("steps", steps);
                    r.put("distanceM", distance(steps));
                    r.put("source", "health");
                    finish(call, r);
                }));
            });
        } catch (Exception e) {
            JSObject r = new JSObject();
            r.put("steps", 0);
            r.put("source", "pedometer");
            finish(call, r);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        boolean ok = false;
        try {
            final SensorManager sm = sensors();
            final Sensor sensor = counter();
            if (sm != null && sensor != null && permitted()) {
                endSession();
                sessionHasFirst = false;
                sessionLast = 0;
                sessionSteps = 0;
                lastEmitAt = 0;
                lastEmitSteps = -1;
                cadenceSamples.clear();
                sessionListener = new SensorEventListener() {
                    @Override
                    public void onSensorChanged(SensorEvent event) {
                        try {
                            if (event == null || event.values == null || event.values.length == 0) return;
                            onSessionReading((long) event.values[0]);
                        } catch (Exception ignored) {}
                    }

                    @Override
                    public void onAccuracyChanged(Sensor s, int accuracy) {}
                };
                ok = sm.registerListener(sessionListener, sensor, SensorManager.SENSOR_DELAY_UI, main);
                if (!ok) sessionListener = null;
            }
        } catch (Exception e) {
            ok = false;
            sessionListener = null;
        }
        JSObject r = new JSObject();
        r.put("ok", ok);
        finish(call, r);
    }

    /** runs on the main thread for every counter reading of a live session */
    private void onSessionReading(long value) {
        if (!sessionHasFirst) {
            sessionHasFirst = true;
            sessionLast = value;
        }
        if (value >= sessionLast) sessionSteps += value - sessionLast;
        else sessionSteps += value; // the counter restarted from zero
        sessionLast = value;
        dayStepsFor(value);

        long now = System.currentTimeMillis();
        cadenceSamples.addLast(new long[] { now, sessionSteps });
        while (cadenceSamples.size() > 2 && now - cadenceSamples.peekFirst()[0] > CADENCE_WINDOW_MS) cadenceSamples.removeFirst();
        if (sessionSteps == lastEmitSteps || now - lastEmitAt < EMIT_EVERY_MS) return;
        lastEmitAt = now;
        lastEmitSteps = sessionSteps;

        JSObject data = new JSObject();
        data.put("steps", sessionSteps);
        data.put("distanceM", distance(sessionSteps));
        long[] oldest = cadenceSamples.peekFirst();
        if (oldest != null && now - oldest[0] >= 3000L) {
            // steps per minute over the last few seconds
            data.put("cadence", Math.round((sessionSteps - oldest[1]) * 60000.0 / (now - oldest[0])));
        }
        notifyListeners("steps", data);
    }

    private void endSession() {
        SensorEventListener l = sessionListener;
        sessionListener = null;
        if (l == null) return;
        try {
            SensorManager sm = sensors();
            if (sm != null) sm.unregisterListener(l);
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void stop(PluginCall call) {
        endSession();
        JSObject r = new JSObject();
        r.put("steps", sessionSteps);
        r.put("distanceM", distance(sessionSteps));
        finish(call, r);
    }

    @Override
    protected void handleOnDestroy() {
        endSession();
        super.handleOnDestroy();
    }
}
