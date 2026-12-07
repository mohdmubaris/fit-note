package com.fitnote.app.health;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContract;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.PermissionController;
import androidx.health.connect.client.aggregate.AggregateMetric;
import androidx.health.connect.client.aggregate.AggregationResult;
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord;
import androidx.health.connect.client.records.ExerciseRouteResult;
import androidx.health.connect.client.records.ExerciseSessionRecord;
import androidx.health.connect.client.records.Record;
import androidx.health.connect.client.records.RestingHeartRateRecord;
import androidx.health.connect.client.records.StepsRecord;
import androidx.health.connect.client.records.WeightRecord;
import androidx.health.connect.client.records.metadata.DataOrigin;
import androidx.health.connect.client.records.metadata.Metadata;
import androidx.health.connect.client.request.AggregateRequest;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.InsertRecordsResponse;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.health.connect.client.units.Energy;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import kotlin.ResultKt;
import kotlin.coroutines.Continuation;
import kotlin.coroutines.CoroutineContext;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.coroutines.intrinsics.IntrinsicsKt;
import kotlin.jvm.JvmClassMappingKt;

/**
 * JavaScript bridge: window.Capacitor.Plugins.FitHealth (docs/NATIVE-CONTRACT.md §4) — Health Connect.
 * Entirely optional: every method answers quietly ({available:false}, {granted:false}, {}, {ok:false})
 * when Health Connect is missing, switched off or refuses. Nothing here may crash the app.
 */
@CapacitorPlugin(name = "FitHealth")
public class FitHealthPlugin extends Plugin {
    private static final String PROVIDER = "com.google.android.apps.healthdata";

    private static final String READ_STEPS = "android.permission.health.READ_STEPS";
    private static final String READ_ACTIVE_KCAL = "android.permission.health.READ_ACTIVE_CALORIES_BURNED";
    private static final String READ_WEIGHT = "android.permission.health.READ_WEIGHT";
    private static final String READ_RESTING_HR = "android.permission.health.READ_RESTING_HEART_RATE";
    private static final String WRITE_EXERCISE = "android.permission.health.WRITE_EXERCISE";
    private static final String WRITE_ACTIVE_KCAL = "android.permission.health.WRITE_ACTIVE_CALORIES_BURNED";

    private ActivityResultLauncher<Set<String>> launcher;
    private PluginCall pendingAccess;

    private static Set<String> wanted() {
        Set<String> s = new HashSet<>();
        s.add(READ_STEPS);
        s.add(READ_ACTIVE_KCAL);
        s.add(READ_WEIGHT);
        s.add(READ_RESTING_HR);
        s.add(WRITE_EXERCISE);
        s.add(WRITE_ACTIVE_KCAL);
        return s;
    }

    @Override
    public void load() {
        // must be registered while the activity is being created
        try {
            ActivityResultContract<Set<String>, Set<String>> contract = PermissionController.createRequestPermissionResultContract(PROVIDER);
            launcher = getActivity().registerForActivityResult(contract, granted -> onAccessResult(granted));
        } catch (Throwable t) {
            launcher = null;
        }
    }

    // ───────── calling Kotlin "suspend" functions from Java ─────────
    private interface Suspended<T> {
        Object call(Continuation<? super T> k) throws Throwable;
    }

    private interface Done<T> {
        void done(T value, Throwable error);
    }

    private static final class Cont<T> implements Continuation<T> {
        private final Done<T> cb;
        private boolean fired = false;

        Cont(Done<T> cb) {
            this.cb = cb;
        }

        @Override
        public CoroutineContext getContext() {
            return EmptyCoroutineContext.INSTANCE;
        }

        @Override
        @SuppressWarnings("unchecked")
        public void resumeWith(Object result) {
            T value;
            try {
                ResultKt.throwOnFailure(result);
                value = (T) result;
            } catch (Throwable t) {
                fire(null, t);
                return;
            }
            fire(value, null);
        }

        void fire(T value, Throwable error) {
            synchronized (this) {
                if (fired) return;
                fired = true;
            }
            try {
                cb.done(value, error);
            } catch (Throwable ignored) {}
        }
    }

    @SuppressWarnings("unchecked")
    private static <T> void await(Suspended<T> fn, Done<T> cb) {
        Cont<T> k = new Cont<>(cb);
        try {
            Object r = fn.call(k);
            if (r != IntrinsicsKt.getCOROUTINE_SUSPENDED()) k.fire((T) r, null);
        } catch (Throwable t) {
            k.fire(null, t);
        }
    }

    // ───────── helpers ─────────
    private boolean available() {
        try {
            return HealthConnectClient.getSdkStatus(getContext(), PROVIDER) == HealthConnectClient.SDK_AVAILABLE;
        } catch (Throwable t) {
            return false;
        }
    }

    private HealthConnectClient client() {
        try {
            if (!available()) return null;
            return HealthConnectClient.getOrCreate(getContext(), PROVIDER);
        } catch (Throwable t) {
            return null;
        }
    }

    private static void finish(PluginCall call, JSObject result) {
        try {
            call.resolve(result);
        } catch (Throwable ignored) {}
    }

    private static JSObject flag(String key, boolean value) {
        JSObject r = new JSObject();
        r.put(key, value);
        return r;
    }

    private static void granted(HealthConnectClient client, Done<Set<String>> cb) {
        FitHealthPlugin.<Set<String>>await(k -> client.getPermissionController().getGrantedPermissions(k), cb);
    }

    private static void aggregate(HealthConnectClient client, AggregateMetric<?> metric, TimeRangeFilter range, Done<AggregationResult> cb) {
        try {
            Set<AggregateMetric<?>> metrics = new HashSet<>();
            metrics.add(metric);
            final AggregateRequest request = new AggregateRequest(metrics, range, new HashSet<DataOrigin>());
            FitHealthPlugin.<AggregationResult>await(k -> client.aggregate(request, k), cb);
        } catch (Throwable t) {
            try {
                cb.done(null, t);
            } catch (Throwable ignored) {}
        }
    }

    // ───────── contract methods ─────────
    @PluginMethod
    public void isAvailable(PluginCall call) {
        finish(call, flag("available", available()));
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        final HealthConnectClient client = client();
        if (client == null) {
            finish(call, flag("granted", false));
            return;
        }
        final Set<String> wanted = wanted();
        granted(client, (have, error) -> {
            if (have != null && have.containsAll(wanted)) {
                finish(call, flag("granted", true));
                return;
            }
            if (launcher == null) {
                finish(call, flag("granted", have != null && have.contains(READ_STEPS)));
                return;
            }
            try {
                getActivity().runOnUiThread(() -> {
                    try {
                        PluginCall old = pendingAccess;
                        pendingAccess = call;
                        if (old != null && old != call) finish(old, flag("granted", false));
                        launcher.launch(wanted);
                    } catch (Throwable t) {
                        pendingAccess = null;
                        finish(call, flag("granted", false));
                    }
                });
            } catch (Throwable t) {
                finish(call, flag("granted", false));
            }
        });
    }

    private void onAccessResult(Set<String> grantedNow) {
        PluginCall call = pendingAccess;
        pendingAccess = null;
        if (call == null) return;
        boolean any = false;
        try {
            if (grantedNow != null) {
                for (String p : wanted()) {
                    if (grantedNow.contains(p)) {
                        any = true;
                        break;
                    }
                }
            }
        } catch (Throwable ignored) {}
        finish(call, flag("granted", any));
    }

    @PluginMethod
    public void readToday(PluginCall call) {
        final JSObject out = new JSObject();
        final HealthConnectClient client = client();
        if (client == null) {
            finish(call, out);
            return;
        }
        final TimeRangeFilter today;
        try {
            Instant start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant();
            today = TimeRangeFilter.between(start, Instant.now().plusSeconds(1));
        } catch (Throwable t) {
            finish(call, out);
            return;
        }
        granted(client, (have, error) -> {
            if (have == null) {
                finish(call, out);
                return;
            }
            readSteps(client, have, today, out, call);
        });
    }

    private void readSteps(HealthConnectClient client, Set<String> have, TimeRangeFilter today, JSObject out, PluginCall call) {
        if (!have.contains(READ_STEPS)) {
            readKcal(client, have, today, out, call);
            return;
        }
        aggregate(client, StepsRecord.COUNT_TOTAL, today, (res, error) -> {
            try {
                Long steps = res == null ? null : res.get(StepsRecord.COUNT_TOTAL);
                if (steps != null) out.put("steps", steps.longValue());
            } catch (Throwable ignored) {}
            readKcal(client, have, today, out, call);
        });
    }

    private void readKcal(HealthConnectClient client, Set<String> have, TimeRangeFilter today, JSObject out, PluginCall call) {
        if (!have.contains(READ_ACTIVE_KCAL)) {
            readRestingHr(client, have, today, out, call);
            return;
        }
        aggregate(client, ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, today, (res, error) -> {
            try {
                Energy energy = res == null ? null : res.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL);
                if (energy != null) out.put("activeKcal", Math.round(energy.getKilocalories()));
            } catch (Throwable ignored) {}
            readRestingHr(client, have, today, out, call);
        });
    }

    private void readRestingHr(HealthConnectClient client, Set<String> have, TimeRangeFilter today, JSObject out, PluginCall call) {
        if (!have.contains(READ_RESTING_HR)) {
            readWeight(client, have, out, call);
            return;
        }
        aggregate(client, RestingHeartRateRecord.BPM_AVG, today, (res, error) -> {
            try {
                Long bpm = res == null ? null : res.get(RestingHeartRateRecord.BPM_AVG);
                if (bpm != null) out.put("restingHr", bpm.longValue());
            } catch (Throwable ignored) {}
            readWeight(client, have, out, call);
        });
    }

    /** the latest weight entry of the last 90 days */
    private void readWeight(HealthConnectClient client, Set<String> have, JSObject out, PluginCall call) {
        if (!have.contains(READ_WEIGHT)) {
            finish(call, out);
            return;
        }
        try {
            Instant now = Instant.now().plusSeconds(1);
            final ReadRecordsRequest<WeightRecord> request = new ReadRecordsRequest<>(
                JvmClassMappingKt.getKotlinClass(WeightRecord.class),
                TimeRangeFilter.between(now.minus(90, ChronoUnit.DAYS), now),
                new HashSet<DataOrigin>(),
                false,
                1,
                null);
            FitHealthPlugin.<ReadRecordsResponse<WeightRecord>>await(k -> client.readRecords(request, k), (res, error) -> {
                try {
                    if (res != null && !res.getRecords().isEmpty()) {
                        double kg = res.getRecords().get(0).getWeight().getKilograms();
                        if (kg > 0) out.put("weightKg", Math.round(kg * 10.0) / 10.0);
                    }
                } catch (Throwable ignored) {}
                finish(call, out);
            });
        } catch (Throwable t) {
            finish(call, out);
        }
    }

    @PluginMethod
    public void writeWorkout(PluginCall call) {
        final HealthConnectClient client = client();
        if (client == null) {
            finish(call, flag("ok", false));
            return;
        }
        final long startMs;
        final long endMs;
        final double kcal;
        final String name;
        final boolean cardio;
        try {
            JSObject d = call.getData();
            startMs = (long) d.optDouble("start", 0);
            endMs = (long) d.optDouble("end", 0);
            kcal = d.optDouble("kcal", 0);
            name = d.optString("name", "Workout");
            cardio = d.optBoolean("cardio", false);
        } catch (Throwable t) {
            finish(call, flag("ok", false));
            return;
        }
        if (startMs <= 0 || endMs <= startMs) {
            finish(call, flag("ok", false));
            return;
        }
        granted(client, (have, error) -> {
            if (have == null || !have.contains(WRITE_EXERCISE)) {
                finish(call, flag("ok", false));
                return;
            }
            try {
                Instant start = Instant.ofEpochMilli(startMs);
                Instant end = Instant.ofEpochMilli(endMs);
                ZoneOffset zone = ZoneId.systemDefault().getRules().getOffset(start);
                Object metadata = manualMetadata();
                int type = cardio ? ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT : ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING;
                final List<Record> records = new ArrayList<>();
                records.add((Record) build(ExerciseSessionRecord.class, start, end, zone, metadata, null, type, name));
                if (kcal > 0 && !Double.isNaN(kcal) && !Double.isInfinite(kcal) && have.contains(WRITE_ACTIVE_KCAL)) {
                    try {
                        records.add((Record) build(ActiveCaloriesBurnedRecord.class, start, end, zone, metadata, Energy.kilocalories(kcal), 0, null));
                    } catch (Throwable ignored) {}
                }
                FitHealthPlugin.<InsertRecordsResponse>await(k -> client.insertRecords(records, k), (res, err) -> finish(call, flag("ok", res != null && err == null)));
            } catch (Throwable t) {
                finish(call, flag("ok", false));
            }
        });
    }

    // ───────── for FitSteps: today's steps from Health Connect, when connected and allowed ─────────
    public interface StepsCallback {
        /** steps since local midnight, or null when Health Connect is missing / not permitted / failed */
        void done(Long steps);
    }

    public static void stepsToday(android.content.Context context, StepsCallback cb) {
        try {
            if (HealthConnectClient.getSdkStatus(context, PROVIDER) != HealthConnectClient.SDK_AVAILABLE) {
                cb.done(null);
                return;
            }
            final HealthConnectClient client = HealthConnectClient.getOrCreate(context, PROVIDER);
            Instant start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant();
            final TimeRangeFilter today = TimeRangeFilter.between(start, Instant.now().plusSeconds(1));
            granted(client, (have, error) -> {
                if (have == null || !have.contains(READ_STEPS)) {
                    cb.done(null);
                    return;
                }
                aggregate(client, StepsRecord.COUNT_TOTAL, today, (res, err) -> {
                    Long steps = null;
                    try {
                        steps = res == null ? null : res.get(StepsRecord.COUNT_TOTAL);
                    } catch (Throwable ignored) {}
                    cb.done(steps);
                });
            });
        } catch (Throwable t) {
            try {
                cb.done(null);
            } catch (Throwable ignored) {}
        }
    }

    // ───────── building records without depending on one exact constructor signature ─────────
    /** Metadata.manualEntry(device = null) */
    private static Object manualMetadata() throws Exception {
        for (Method m : Metadata.class.getMethods()) {
            if (Modifier.isStatic(m.getModifiers()) && "manualEntry".equals(m.getName()) && m.getParameterTypes().length == 1) {
                return m.invoke(null, new Object[] {null});
            }
        }
        Object companion = Metadata.class.getField("Companion").get(null);
        for (Method m : companion.getClass().getMethods()) {
            if ("manualEntry".equals(m.getName()) && m.getParameterTypes().length == 1) {
                return m.invoke(companion, new Object[] {null});
            }
        }
        throw new NoSuchMethodException("Metadata.manualEntry");
    }

    /**
     * Calls the widest public constructor of a record, filling parameters by type
     * (start, end, zone offsets, metadata, energy, exercise type, title; everything else empty).
     */
    private static Object build(Class<?> type, Instant start, Instant end, ZoneOffset zone, Object metadata, Energy energy, int exerciseType, String title) throws Exception {
        List<Constructor<?>> candidates = new ArrayList<>();
        for (Constructor<?> c : type.getConstructors()) {
            if (c.isSynthetic()) continue;
            boolean skip = false;
            for (Class<?> p : c.getParameterTypes()) {
                if (p == ExerciseRouteResult.class) skip = true;
            }
            if (!skip) candidates.add(c);
        }
        Exception last = new NoSuchMethodException(type.getName());
        while (!candidates.isEmpty()) {
            Constructor<?> best = candidates.get(0);
            for (Constructor<?> c : candidates) {
                if (c.getParameterTypes().length > best.getParameterTypes().length) best = c;
            }
            candidates.remove(best);
            try {
                Class<?>[] ps = best.getParameterTypes();
                Object[] args = new Object[ps.length];
                int instants = 0;
                int strings = 0;
                for (int i = 0; i < ps.length; i++) {
                    Class<?> p = ps[i];
                    if (p == Instant.class) args[i] = instants++ == 0 ? start : end;
                    else if (p == ZoneOffset.class) args[i] = zone;
                    else if (p == Metadata.class) args[i] = metadata;
                    else if (p == Energy.class) args[i] = energy;
                    else if (p == int.class) args[i] = exerciseType;
                    else if (p == String.class) args[i] = strings++ == 0 ? title : null;
                    else if (p == List.class) args[i] = new ArrayList<Object>();
                    else if (p == long.class) args[i] = 0L;
                    else if (p == boolean.class) args[i] = Boolean.FALSE;
                    else if (p == float.class) args[i] = 0f;
                    else if (p == double.class) args[i] = 0d;
                    else args[i] = null;
                }
                return best.newInstance(args);
            } catch (Exception e) {
                last = e;
            }
        }
        throw last;
    }
}
