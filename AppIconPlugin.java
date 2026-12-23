package com.vynora.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Switches the launcher icon (Vynora Premium "App icon" setting).
 * AndroidManifest.xml declares one activity-alias per style; exactly one is enabled.
 */
@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {

    private static final String[] STYLES = {"default", "darkblue", "golden", "black", "neon", "luxury", "exclusive"};

    private static String aliasFor(String style) {
        return "com.vynora.app.Icon" + Character.toUpperCase(style.charAt(0)) + style.substring(1);
    }

    private static boolean isKnown(String style) {
        for (String s : STYLES) {
            if (s.equals(style)) return true;
        }
        return false;
    }

    @PluginMethod
    public void setIcon(PluginCall call) {
        String style = call.getString("style");
        if (style == null || !isKnown(style)) {
            call.reject("Unknown icon style");
            return;
        }
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            String pkg = ctx.getPackageName();
            // enable the new one first so the app is never left without a launcher icon
            pm.setComponentEnabledSetting(new ComponentName(pkg, aliasFor(style)),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            for (String other : STYLES) {
                if (!other.equals(style)) {
                    pm.setComponentEnabledSetting(new ComponentName(pkg, aliasFor(other)),
                            PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
                }
            }
            JSObject out = new JSObject();
            out.put("style", style);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not change the icon: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getIcon(PluginCall call) {
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        String current = "default";
        for (String s : STYLES) {
            int state = pm.getComponentEnabledSetting(new ComponentName(ctx.getPackageName(), aliasFor(s)));
            if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) current = s;
        }
        JSObject out = new JSObject();
        out.put("style", current);
        call.resolve(out);
    }
}
