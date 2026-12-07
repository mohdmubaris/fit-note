package com.fitnote.app.widget;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import org.json.JSONObject;

/** Quick Settings tiles (swipe down from the top): "Start workout" and "+ Water". */
public final class FitTiles {
    private FitTiles() {}

    static void label(TileService s, String label, String sub, int state) {
        try {
            Tile t = s.getQsTile();
            if (t == null) return;
            t.setState(state);
            t.setLabel(label);
            if (Build.VERSION.SDK_INT >= 29) t.setSubtitle(sub);
            t.updateTile();
        } catch (Exception ignored) {}
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    static void launch(TileService s, PendingIntent pi, Intent fallback) {
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                s.startActivityAndCollapse(pi);
            } else {
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                s.startActivityAndCollapse(fallback);
            }
        } catch (Exception ignored) {}
    }

    /** opens Fit Note and starts the next planned workout (or the start screen) */
    public static class StartTile extends TileService {
        @Override
        public void onStartListening() {
            JSONObject next = FitStore.obj(FitStore.summary(this), "next");
            String name = FitStore.str(next, "name", "");
            label(this, "Start workout", name.isEmpty() ? "Fit Note" : name, Tile.STATE_INACTIVE);
        }

        @Override
        public void onClick() {
            launch(this, FitActionReceiver.open(this, "start", 301), FitActionReceiver.openIntent(this, "start"));
        }
    }

    /** adds one glass of water without opening the app */
    public static class WaterTile extends TileService {
        private String subtitle() {
            JSONObject s = FitStore.summary(this);
            if (FitStore.bool(s, "hideNumbers", false)) return "Fit Note";
            JSONObject water = FitStore.obj(FitStore.obj(s, "rings"), "water");
            // a summary from an earlier day: today starts again at zero
            double stored = FitStore.isStale(s) ? 0 : FitStore.num(water, "value", 0);
            long value = Math.round(Math.max(0, stored)) + FitStore.pendingWaterMl(this);
            long goal = Math.round(Math.max(0, FitStore.num(water, "goal", 0)));
            return goal > 0 ? value + " / " + goal + " ml" : value + " ml";
        }

        @Override
        public void onStartListening() {
            int glass = FitStore.glassMl(FitStore.summary(this));
            label(this, "+ " + glass + " ml water", subtitle(), Tile.STATE_INACTIVE);
        }

        @Override
        public void onClick() {
            int glass = FitStore.glassMl(FitStore.summary(this));
            FitActionReceiver.handle(this, "water:" + glass);
            label(this, "+ " + glass + " ml water", subtitle(), Tile.STATE_ACTIVE);
        }
    }
}
