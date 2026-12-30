package com.chaptercompanion.app;

import android.graphics.Color;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Colors Android's status and navigation bars to match the app's theme. */
@CapacitorPlugin(name = "SystemBars")
public class SystemBarsPlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        final int color;
        try {
            color = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException | StringIndexOutOfBoundsException e) {
            call.reject("color must be like #1a1612");
            return;
        }
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", true));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
            WindowInsetsControllerCompat icons = WindowCompat.getInsetsController(window, window.getDecorView());
            icons.setAppearanceLightStatusBars(!dark);
            icons.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }
}
