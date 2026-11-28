package com.fitnote.app.widget;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;
import org.json.JSONArray;

/**
 * JavaScript bridge: window.Capacitor.Plugins.FitWidgets (docs/NATIVE-CONTRACT.md §1).
 * The web app pushes a summary; native sends action strings back.
 */
@CapacitorPlugin(name = "FitWidgets")
public class FitWidgetsPlugin extends Plugin {
    /** intent extra carrying an action when a widget / tile / notification opens the app */
    public static final String EXTRA_ACTION = "fitAction";
    private static final String EXTRA_CONSUMED = "fitActionConsumed";
    private static final String EVENT = "fitAction";

    private static WeakReference<FitWidgetsPlugin> live = new WeakReference<>(null);
    private volatile boolean resumed = false;

    @Override
    public void load() {
        live = new WeakReference<>(this);
        // cold start from a widget button or a fitnote://action/<name> link: the web app is not
        // listening yet, so the action waits in the queue for takeActions()
        try {
            String a = actionOf(getActivity().getIntent());
            if (a != null) FitStore.queueAction(getContext(), a);
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        try {
            String a = actionOf(intent);
            if (a != null) emit(a);
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        resumed = true;
    }

    @Override
    protected void handleOnPause() {
        resumed = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        resumed = false;
        if (live.get() == this) live = new WeakReference<>(null);
        super.handleOnDestroy();
    }

    /** reads (once) the action an intent carries: our own extra, or a fitnote://action/<name> link */
    private static String actionOf(Intent i) {
        if (i == null) return null;
        if ((i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        if (i.getBooleanExtra(EXTRA_CONSUMED, false)) return null;
        String a = i.getStringExtra(EXTRA_ACTION);
        if (a == null) {
            Uri u = i.getData();
            if (u != null && "fitnote".equalsIgnoreCase(u.getScheme()) && "action".equalsIgnoreCase(u.getHost())) {
                String p = u.getPath();
                if (p != null && p.length() > 1) a = p.substring(1);
            }
        }
        if (a == null) return null;
        i.putExtra(EXTRA_CONSUMED, true);
        return FitStore.isValidAction(a) ? a : null;
    }

    private void emit(String action) {
        final JSObject data = new JSObject();
        data.put("action", action);
        if (getBridge() == null) {
            FitStore.queueAction(getContext(), action);
            return;
        }
        getBridge().executeOnMainThread(() -> notifyListeners(EVENT, data, true));
    }

    /**
     * An action happened (widget button, tile, notification button).
     * App on screen → "fitAction" event now. Otherwise it is queued for takeActions() on launch / resume.
     * Rest-timer actions also go straight to a running app in the background, so its timer stays in step.
     */
    public static void dispatch(Context c, String action) {
        if (!FitStore.isValidAction(action)) return;
        FitWidgetsPlugin p = live.get();
        boolean rest = action.startsWith("rest:");
        if (p != null && p.getBridge() != null && (p.resumed || rest)) {
            p.emit(action);
        } else {
            FitStore.queueAction(c, action);
        }
    }

    // ───────── contract methods ─────────
    @PluginMethod
    public void setSummary(PluginCall call) {
        String json = call.getString("json");
        boolean ok = false;
        if (json != null) {
            ok = FitStore.saveSummary(getContext(), json);
            FitWidgetProviders.refreshAll(getContext());
        }
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        boolean writable;
        try {
            writable = FitStore.prefs(c).edit().putLong("probe", System.currentTimeMillis()).commit();
        } catch (Exception e) {
            writable = false;
        }
        JSObject r = new JSObject();
        r.put("group", FitStore.PREFS);
        r.put("writable", writable);
        r.put("hasSummary", FitStore.hasSummary(c));
        r.put("widgetCount", FitWidgetProviders.count(c));
        call.resolve(r);
    }

    @PluginMethod
    public void reload(PluginCall call) {
        FitWidgetProviders.refreshAll(getContext());
        JSObject r = new JSObject();
        r.put("ok", true);
        call.resolve(r);
    }

    @PluginMethod
    public void takeActions(PluginCall call) {
        JSONArray queued = FitStore.takeActions(getContext());
        JSArray out = new JSArray();
        for (int i = 0; i < queued.length(); i++) {
            String a = queued.optString(i, "");
            if (FitStore.isValidAction(a)) out.put(a);
        }
        JSObject r = new JSObject();
        r.put("actions", out);
        call.resolve(r);
        // pending water was shown on the widgets; the app owns it from here
        if (queued.length() > 0) FitWidgetProviders.refreshAll(getContext());
    }

    @PluginMethod
    public void startRest(PluginCall call) {
        boolean ok = false;
        try {
            long endsAt = (long) call.getData().optDouble("endsAt", 0);
            int total = (int) Math.round(call.getData().optDouble("total", 0));
            String title = call.getString("title", "Rest");
            if (endsAt > System.currentTimeMillis()) {
                ok = RestNotifier.start(getContext(), endsAt, total, title);
            } else {
                RestNotifier.stop(getContext());
            }
        } catch (Exception ignored) {}
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void stopRest(PluginCall call) {
        try {
            RestNotifier.stop(getContext());
        } catch (Exception ignored) {}
        JSObject r = new JSObject();
        r.put("ok", true);
        call.resolve(r);
    }
}
