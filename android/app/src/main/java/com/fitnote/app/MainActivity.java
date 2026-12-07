package com.fitnote.app;

import android.os.Bundle;
import com.fitnote.app.auth.FitAuthPlugin;
import com.fitnote.app.health.FitHealthPlugin;
import com.fitnote.app.steps.FitStepsPlugin;
import com.fitnote.app.widget.FitWidgetsPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // our own native plugins: widgets / tiles / rest notification, and Health Connect
        registerPlugin(FitWidgetsPlugin.class);
        registerPlugin(FitHealthPlugin.class);
        registerPlugin(FitStepsPlugin.class);
        registerPlugin(FitAuthPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
