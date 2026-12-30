package com.chaptercompanion.app;

import com.getcapacitor.BridgeActivity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.core.content.IntentCompat;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LlamaPlugin.class);
        registerPlugin(SystemBarsPlugin.class);
        registerPlugin(SaveFilePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        setIntent(shareAsOpen(getIntent()));
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(shareAsOpen(intent));
    }

    /** Capacitor reports files opened with the app but not files shared to it, so make a share look like an open. */
    private static Intent shareAsOpen(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return intent;
        Uri file = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        if (file == null) return intent;
        return new Intent(intent).setAction(Intent.ACTION_VIEW).setDataAndType(file, intent.getType());
    }
}
