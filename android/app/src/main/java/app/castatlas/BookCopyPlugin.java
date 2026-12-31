package app.castatlas;

import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * A second copy of each book, outside the browser's database: the browser throws the whole database away
 * when it finds it damaged. One file per book, with the book's key in front of its data.
 */
@CapacitorPlugin(name = "BookCopy")
public class BookCopyPlugin extends Plugin {
    private static final String END = ".book";

    @PluginMethod
    public void write(PluginCall call) {
        String key = call.getString("key"), data = call.getString("data");
        if (key == null || data == null) { call.reject("Nothing to keep."); return; }
        File file = null, unfinished = null;
        try {
            file = fileFor(key);
            unfinished = new File(file.getPath() + ".new");
            try (FileOutputStream raw = new FileOutputStream(unfinished); DataOutputStream out = new DataOutputStream(raw)) {
                out.writeUTF(key);
                out.write(Base64.decode(data, Base64.DEFAULT));
                out.flush();
                raw.getFD().sync();
            }
            // The old copy stays until the new one is complete.
            if (!unfinished.renameTo(file)) throw new IOException("Can't replace the copy");
            call.resolve();
        } catch (Exception e) {
            if (unfinished != null) unfinished.delete();
            call.reject("The copy couldn't be written.", e);
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        String key = call.getString("key");
        JSObject result = new JSObject();
        try {
            File file = key == null ? null : fileFor(key);
            if (file == null || !file.exists()) { call.resolve(result); return; }
            try (DataInputStream in = new DataInputStream(new FileInputStream(file))) {
                in.readUTF();
                byte[] bytes = new byte[in.available()];
                in.readFully(bytes);
                result.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
            }
            call.resolve(result);
        } catch (Exception e) {
            call.reject("The copy couldn't be read.", e);
        }
    }

    @PluginMethod
    public void list(PluginCall call) {
        JSArray keys = new JSArray();
        File[] files = folder().listFiles((dir, name) -> name.endsWith(END));
        if (files != null) for (File file : files) {
            try (DataInputStream in = new DataInputStream(new FileInputStream(file))) { keys.put(in.readUTF()); } catch (IOException e) { /* not a copy */ }
        }
        JSObject result = new JSObject();
        result.put("keys", keys);
        call.resolve(result);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        try {
            String key = call.getString("key");
            if (key != null) fileFor(key).delete();
            call.resolve();
        } catch (Exception e) {
            call.reject("The copy couldn't be deleted.", e);
        }
    }

    private File folder() {
        File folder = new File(getContext().getNoBackupFilesDir(), "books");
        folder.mkdirs();
        return folder;
    }

    private File fileFor(String key) throws Exception {
        StringBuilder name = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8))) name.append(String.format("%02x", b));
        return new File(folder(), name + END);
    }
}
