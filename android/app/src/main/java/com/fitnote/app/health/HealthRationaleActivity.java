package com.fitnote.app.health;

import android.app.Activity;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import com.fitnote.app.R;

/**
 * Health Connect opens this page when someone taps "privacy policy" / "why does Fit Note need this?"
 * on the permission screen. Plain text, no data is read here.
 */
public class HealthRationaleActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int pad = (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 24, getResources().getDisplayMetrics());

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad * 2, pad, pad);
        box.setBackgroundColor(0xFF000000);

        TextView title = new TextView(this);
        title.setText(R.string.health_rationale_title);
        title.setTextColor(0xFFFFFFFF);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        title.setTypeface(title.getTypeface(), android.graphics.Typeface.BOLD);
        box.addView(title);

        TextView body = new TextView(this);
        body.setText(R.string.health_rationale_body);
        body.setTextColor(0xCCEBEBF5);
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        body.setLineSpacing(0f, 1.25f);
        body.setPadding(0, pad / 2, 0, pad);
        box.addView(body);

        TextView close = new TextView(this);
        close.setText(R.string.health_rationale_close);
        close.setTextColor(0xFFFFFFFF);
        close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        close.setGravity(Gravity.CENTER);
        close.setPadding(pad, pad / 2, pad, pad / 2);
        close.setBackgroundResource(R.drawable.widget_btn_accent);
        close.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        });
        box.addView(close);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xFF000000);
        scroll.setFillViewport(true);
        scroll.addView(box);
        setContentView(scroll);
    }
}
