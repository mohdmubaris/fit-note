package com.fitnote.app.widget;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;

/** Small pictures for widgets (RemoteViews has no ring or chart view, so they are drawn into bitmaps). */
final class FitDraw {
    private FitDraw() {}

    static final int RED = 0xFFFF453A;
    static final int GREEN = 0xFF30D158;
    static final int TEAL = 0xFF64D2FF;
    static final int BLUE = 0xFF0A84FF;
    /** Move, Workout, Steps, Water — outside to inside (DESIGN.md §2.4) */
    static final int[] RING_COLORS = {RED, GREEN, TEAL, BLUE};

    private static int px(Context c, float dp) {
        float d = c.getResources().getDisplayMetrics().density;
        if (d <= 0) d = 2f;
        return Math.max(1, Math.round(dp * d));
    }

    private static float clamp01(double v) {
        if (Double.isNaN(v) || v < 0) return 0f;
        if (v > 1) return 1f;
        return (float) v;
    }

    /** four concentric progress rings; progress values are 0…1 */
    static Bitmap rings(Context c, double[] progress, float sizeDp) {
        int size = Math.min(px(c, sizeDp), 300);
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float stroke = size * 0.08f;
        float gap = size * 0.02f;
        Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
        track.setStyle(Paint.Style.STROKE);
        track.setStrokeWidth(stroke);
        Paint arc = new Paint(Paint.ANTI_ALIAS_FLAG);
        arc.setStyle(Paint.Style.STROKE);
        arc.setStrokeWidth(stroke);
        arc.setStrokeCap(Paint.Cap.ROUND);
        RectF oval = new RectF();
        for (int i = 0; i < RING_COLORS.length; i++) {
            float inset = stroke / 2f + i * (stroke + gap);
            if (size - 2 * inset <= stroke) break;
            oval.set(inset, inset, size - inset, size - inset);
            int color = RING_COLORS[i];
            track.setColor((color & 0x00FFFFFF) | 0x38000000);
            canvas.drawArc(oval, 0f, 360f, false, track);
            float p = progress != null && i < progress.length ? clamp01(progress[i]) : 0f;
            if (p > 0f) {
                arc.setColor(color);
                canvas.drawArc(oval, -90f, Math.max(1f, 360f * p), false, arc);
            }
        }
        return bmp;
    }

    /** a soft line chart of the weight trend, oldest → newest */
    static Bitmap sparkline(Context c, double[] values, float widthDp, float heightDp) {
        int w = Math.min(px(c, widthDp), 480);
        int h = Math.min(px(c, heightDp), 180);
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float stroke = Math.max(2f, h * 0.045f);
        float pad = stroke * 2.2f;
        Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(stroke);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeJoin(Paint.Join.ROUND);
        line.setColor(RED);

        int n = values == null ? 0 : values.length;
        if (n < 2) {
            // nothing to compare yet: a quiet baseline
            line.setColor(0x44FFFFFF);
            canvas.drawLine(pad, h / 2f, w - pad, h / 2f, line);
            return bmp;
        }
        double min = values[0];
        double max = values[0];
        for (double v : values) {
            if (v < min) min = v;
            if (v > max) max = v;
        }
        double span = max - min;
        if (span < 0.0001) span = 1;
        float[] xs = new float[n];
        float[] ys = new float[n];
        for (int i = 0; i < n; i++) {
            xs[i] = pad + (w - 2 * pad) * i / (float) (n - 1);
            ys[i] = max - min < 0.0001 ? h / 2f : (float) (pad + (h - 2 * pad) * (1 - (values[i] - min) / span));
        }
        Path path = new Path();
        path.moveTo(xs[0], ys[0]);
        for (int i = 1; i < n; i++) path.lineTo(xs[i], ys[i]);

        Path fill = new Path(path);
        fill.lineTo(xs[n - 1], h);
        fill.lineTo(xs[0], h);
        fill.close();
        Paint area = new Paint(Paint.ANTI_ALIAS_FLAG);
        area.setStyle(Paint.Style.FILL);
        area.setShader(new LinearGradient(0, 0, 0, h, 0x55FF453A, 0x00FF453A, Shader.TileMode.CLAMP));
        canvas.drawPath(fill, area);
        canvas.drawPath(path, line);

        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setStyle(Paint.Style.FILL);
        dot.setColor(0xFFFFFFFF);
        canvas.drawCircle(xs[n - 1], ys[n - 1], stroke * 1.5f, dot);
        dot.setColor(RED);
        canvas.drawCircle(xs[n - 1], ys[n - 1], stroke * 0.9f, dot);
        return bmp;
    }
}
