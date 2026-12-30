package com.chaptercompanion.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/** Saves a file to the phone's Downloads folder. A web page inside an app can't download anything itself. */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        String data = call.getString("data");
        if (name == null || data == null) { call.reject("Nothing to save."); return; }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            JSObject result = new JSObject();
            result.put("folder", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? toDownloads(name, bytes) : toAppFolder(name, bytes));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("The file couldn't be saved. Your phone may be full.", e);
        }
    }

    private String toDownloads(String name, byte[] bytes) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, name.endsWith(".zip") ? "application/zip" : "application/octet-stream");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("No Downloads folder");
        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) throw new IOException("Can't write");
            out.write(bytes);
        } catch (IOException e) {
            resolver.delete(uri, null, null);
            throw e;
        }
        values.clear();
        values.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
        return "Downloads";
    }

    /** Before Android 10, Downloads needs a permission, but the app's own folder doesn't. */
    private String toAppFolder(String name, byte[] bytes) throws IOException {
        File folder = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (folder == null) throw new IOException("No storage");
        try (FileOutputStream out = new FileOutputStream(new File(folder, name))) { out.write(bytes); }
        return folder.getAbsolutePath();
    }
}
