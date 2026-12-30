package com.chaptercompanion.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Downloads a new version of this app from its own GitHub releases and hands it to Android's
 * installer. Android asks the reader before installing, and only accepts the same signing key.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final String RELEASES = "https://github.com/alex-potter/bookbuddy/releases/download/";
    private static final long MOST_BYTES = 200L * 1024 * 1024;
    private volatile boolean busy;

    private File file() { return new File(new File(getContext().getCacheDir(), "updates"), "bookbuddy.apk"); }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        String sha256 = call.getString("sha256", "");
        if (!url.startsWith(RELEASES) || !sha256.matches("[0-9a-f]{64}")) { call.reject("That isn't a BookBuddy update."); return; }
        if (busy) { call.reject("The update is already downloading."); return; }
        busy = true;
        new Thread(() -> {
            try {
                fetch(url, sha256);
                check();
                call.resolve();
            } catch (BadUpdate e) {
                file().delete();
                call.reject(e.getMessage());
            } catch (Exception e) {
                file().delete();
                call.reject("The update couldn't be downloaded. Check your connection and try again.", e);
            } finally {
                busy = false;
            }
        }).start();
    }

    private void fetch(String url, String sha256) throws Exception {
        File target = file();
        File folder = target.getParentFile();
        if (folder != null && !folder.isDirectory() && !folder.mkdirs()) throw new IOException("No folder");
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(20_000);
        connection.setReadTimeout(30_000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
            if (!"https".equals(connection.getURL().getProtocol())) throw new IOException("Not https");
            long total = connection.getContentLengthLong(), done = 0;
            int told = -1;
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[64 * 1024];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    done += n;
                    if (done > MOST_BYTES) throw new BadUpdate("The update is far too big, so it wasn't installed.");
                    out.write(buffer, 0, n);
                    digest.update(buffer, 0, n);
                    int percent = total > 0 ? (int) (100 * done / total) : 0;
                    if (percent != told) {
                        told = percent;
                        JSObject progress = new JSObject();
                        progress.put("percent", percent);
                        notifyListeners("progress", progress);
                    }
                }
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format("%02x", b));
            if (!hex.toString().equals(sha256)) throw new BadUpdate("The download was damaged, so it wasn't installed. Try again.");
        } finally {
            connection.disconnect();
        }
    }

    /** Android would refuse a wrong one too, but with a message nobody understands. */
    private void check() throws Exception {
        PackageManager manager = getContext().getPackageManager();
        PackageInfo update = manager.getPackageArchiveInfo(file().getPath(), signatureFlag());
        PackageInfo current = manager.getPackageInfo(getContext().getPackageName(), signatureFlag());
        if (update == null || !current.packageName.equals(update.packageName)) throw new BadUpdate("The download isn't BookBuddy, so it wasn't installed.");
        if (!isFromSameSigner(update, current)) throw new BadUpdate("This update was signed with a different key, so Android can't install it over your app. Don't uninstall: that would delete your books.");
        if (code(update) <= code(current)) throw new BadUpdate("You already have this version.");
    }

    @SuppressWarnings("deprecation")
    private static int signatureFlag() { return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES; }

    @SuppressWarnings("deprecation")
    private static long code(PackageInfo info) { return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode; }

    @SuppressWarnings("deprecation")
    private static Set<Signature> signers(PackageInfo info) throws BadUpdate {
        Signature[] found = Build.VERSION.SDK_INT >= 28 ? (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()) : info.signatures;
        if (found == null || found.length == 0) throw new BadUpdate("The update isn't signed, so it wasn't installed.");
        return new HashSet<>(Arrays.asList(found));
    }

    /** Signed with the same key, or with a newer one that the old key vouches for (Android's key rotation). */
    private static boolean isFromSameSigner(PackageInfo update, PackageInfo current) throws BadUpdate {
        Set<Signature> now = signers(current);
        if (signers(update).equals(now)) return true;
        if (Build.VERSION.SDK_INT < 28 || update.signingInfo == null || update.signingInfo.hasMultipleSigners()) return false;
        Signature[] history = update.signingInfo.getSigningCertificateHistory();
        return history != null && new HashSet<>(Arrays.asList(history)).containsAll(now);
    }

    /** Opens Android's installer, or first the setting that allows this app to use it. */
    @PluginMethod
    public void install(PluginCall call) {
        try {
            check();
            JSObject result = new JSObject();
            if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
                result.put("needsPermission", true);
            } else {
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file());
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                result.put("needsPermission", false);
            }
            call.resolve(result);
        } catch (BadUpdate e) {
            call.reject(e.getMessage());
        } catch (Exception e) {
            call.reject("Android's installer couldn't be opened. Try again.", e);
        }
    }

    /** A problem to tell the reader about in these words. */
    private static class BadUpdate extends Exception { BadUpdate(String message) { super(message); } }
}
