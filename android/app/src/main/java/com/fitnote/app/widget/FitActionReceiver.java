package com.fitnote.app.widget;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;
import com.fitnote.app.MainActivity;

/**
 * Buttons on widgets, tiles and the rest notification land here (the app may be closed).
 * The action is handed to the web app now, or queued until it next opens.
 */
public class FitActionReceiver extends BroadcastReceiver {
    public static final String ACTION = "com.fitnote.app.widget.FIT_ACTION";
    /** internal: the rest timer reached zero → tidy up the notification and widgets */
    static final String REST_END = "internal:restEnd";
    /** internal: just redraw the widgets (sent shortly after midnight, when "today" starts again) */
    static final String REFRESH = "internal:refresh";

    @Override
    public void onReceive(Context c, Intent i) {
        if (i == null || !ACTION.equals(i.getAction())) return;
        try {
            handle(c, i.getStringExtra(FitWidgetsPlugin.EXTRA_ACTION));
        } catch (Exception ignored) {}
    }

    /** runs an action that needs no screen (water, rest timer buttons, set done) */
    public static void handle(Context c, String action) {
        if (action == null) return;
        if (REST_END.equals(action)) {
            TimerNotifier.onRestEnd(c);
            return;
        }
        if (REFRESH.equals(action)) {
            FitWidgetProviders.refreshAll(c);
            return;
        }
        if (!FitStore.isValidAction(action)) return;
        if (action.startsWith("rest:")) TimerNotifier.adjustRest(c, action);
        if ("clock:toggle".equals(action)) TimerNotifier.toggleClock(c);
        // the widget moves at once; the app's next summary replaces this guess
        if ("set:done".equals(action)) FitStore.bumpSetDone(c);
        FitWidgetsPlugin.dispatch(c, action);
        if (action.startsWith("water:")) {
            try {
                Toast.makeText(c.getApplicationContext(), "+" + action.substring(6) + " ml water", Toast.LENGTH_SHORT).show();
            } catch (Exception ignored) {}
        }
        FitWidgetProviders.refreshAll(c);
    }

    /** a button that works without opening the app */
    public static PendingIntent broadcast(Context c, String action, int requestCode) {
        Intent i = new Intent(c, FitActionReceiver.class).setAction(ACTION).putExtra(FitWidgetsPlugin.EXTRA_ACTION, action);
        return PendingIntent.getBroadcast(c, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Intent openIntent(Context c, String action) {
        Intent i = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (action != null) i.putExtra(FitWidgetsPlugin.EXTRA_ACTION, action);
        return i;
    }

    /** a button that opens Fit Note and hands it the action (start, open:…) */
    public static PendingIntent open(Context c, String action, int requestCode) {
        return PendingIntent.getActivity(c, requestCode, openIntent(c, action), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
