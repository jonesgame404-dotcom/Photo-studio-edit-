package com.photoartstudio.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;

/**
 * PHOTO ART STUDIO — Android host.
 *
 * Loads the bundled editor from a synthetic https origin (appassets.local) so
 * localStorage / IndexedDB behave exactly like the web version, intercepts all
 * requests to read straight from APK assets, provides a file chooser for
 * "Import Photo", and exposes AndroidBridge.saveFile() so exports land in the
 * device Downloads folder.
 */
public class MainActivity extends Activity {

    private static final String TAG = "PhotoArtStudio";
    private static final String ORIGIN_HOST = "appassets.local";
    private static final String START_URL = "https://" + ORIGIN_HOST + "/index.html";

    private static final int FILE_PICK = 1001;
    private static final int PERM_STORAGE = 1002;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private String[] pendingSave;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);     // localStorage
        s.setDatabaseEnabled(true);       // IndexedDB
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);          // the app implements its own pinch zoom
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try { s.setSafeBrowsingEnabled(false); } catch (Throwable ignored) { }
        }
        WebView.setWebContentsDebuggingEnabled(true);

        webView.setWebViewClient(new WebViewClient() {
            /* If the renderer is killed under memory pressure, recreate the page instead of crashing the
               activity — the app offers to restore the last autosave on launch. */
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                try {
                    if (webView != null) { webView.destroy(); }
                } catch (Throwable ignored) { }
                webView = null;
                recreate();
                return true;
            }
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!ORIGIN_HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
                String rel = path.startsWith("/") ? path.substring(1) : path;
                try {
                    InputStream in = getAssets().open(rel);
                    return new WebResourceResponse(mimeFor(rel), "UTF-8", in);
                } catch (IOException e) {
                    byte[] empty = new byte[0];
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                            null, new ByteArrayInputStream(empty));
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (ORIGIN_HOST.equals(u.getHost())) return false;
                String scheme = u.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); }
                    catch (Exception ignored) { }
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_PICK);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                Log.d(TAG, cm.messageLevel() + ": " + cm.message()
                        + " (" + cm.sourceId() + ":" + cm.lineNumber() + ")");
                return true;
            }
        });

        webView.addJavascriptInterface(new Bridge(this), "AndroidBridge");

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    /* ---------------- file chooser ---------------- */
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_PICK) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                filePathCallback = null;
                return;
            }
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /* ---------------- save to Downloads ---------------- */
    public void saveFile(final String name, final String mime, final String dataUrl) {
        runOnUiThread(new Runnable() {
            @Override public void run() { requestSave(name, mime, dataUrl); }
        });
    }

    private void requestSave(String name, String mime, String dataUrl) {
        String safe = (name == null ? "export" : name).replaceAll("[\\\\/:*?\"<>|\\s]+", "_");
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    != PackageManager.PERMISSION_GRANTED) {
                pendingSave = new String[]{safe, mime, dataUrl};
                requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, PERM_STORAGE);
                return;
            }
        }
        doSave(safe, mime, dataUrl);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == PERM_STORAGE && pendingSave != null) {
            String[] p = pendingSave;
            pendingSave = null;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                doSave(p[0], p[1], p[2]);
            } else {
                Toast.makeText(this, "Storage permission needed to save files", Toast.LENGTH_LONG).show();
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    private void doSave(String name, String mime, String dataUrl) {
        try {
            int comma = dataUrl.indexOf(',');
            if (comma < 0) throw new IOException("bad data url");
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.NO_WRAP);
            if (mime == null || mime.isEmpty()) mime = "application/octet-stream";

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                ContentResolver cr = getContentResolver();
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) throw new IOException("could not create download entry");
                OutputStream os = cr.openOutputStream(uri);
                if (os == null) throw new IOException("could not open stream");
                try { os.write(bytes); } finally { os.close(); }
                cv.clear();
                cv.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(uri, cv, null, null);
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists()) dir.mkdirs();
                File out = new File(dir, name);
                int n = 1;
                while (out.exists()) {
                    String base = name, ext = "";
                    int dot = name.lastIndexOf('.');
                    if (dot > 0) { base = name.substring(0, dot); ext = name.substring(dot); }
                    out = new File(dir, base + " (" + (n++) + ")" + ext);
                }
                FileOutputStream fos = new FileOutputStream(out);
                try { fos.write(bytes); } finally { fos.close(); }
                MediaScannerConnection.scanFile(this,
                        new String[]{out.getAbsolutePath()}, new String[]{mime}, null);
            }
            Toast.makeText(this, "Saved to Downloads: " + name, Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Log.e(TAG, "save failed", e);
            Toast.makeText(this, "Save failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    /* ---------------- lifecycle ---------------- */
    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    /* ---------------- lifecycle & memory pressure ----------------
       Background: pause JS timers/animations so the app does not burn CPU while hidden; the web app also
       flushes an autosave on `visibilitychange` and releases render caches.
       Memory pressure: forward Android trim levels to the page (`pas-low-memory` event) so it can drop
       scratch pools, cached layer bitmaps and effect buffers before the OS kills the process. */
    @Override
    protected void onPause() {
        if (webView != null) {
            try { webView.evaluateJavascript("try{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('pagehide'));}catch(e){}", null); } catch (Throwable ignored) { }
            webView.onPause(); webView.pauseTimers();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) { webView.resumeTimers(); webView.onResume(); }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (webView == null) return;
        final String lvl = level >= TRIM_MEMORY_COMPLETE || level == TRIM_MEMORY_RUNNING_CRITICAL ? "hard"
                : (level >= TRIM_MEMORY_BACKGROUND || level == TRIM_MEMORY_RUNNING_LOW ? "soft" : "");
        if (lvl.isEmpty()) return;
        try {
            webView.evaluateJavascript("try{window.dispatchEvent(new CustomEvent('pas-low-memory',{detail:{level:'" + lvl + "'}}));}catch(e){}", null);
        } catch (Throwable ignored) { }
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        onTrimMemory(TRIM_MEMORY_COMPLETE);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /* ---------------- helpers ---------------- */
    private static String mimeFor(String p) {
        String f = p.toLowerCase();
        if (f.endsWith(".html") || f.endsWith(".htm")) return "text/html";
        if (f.endsWith(".css")) return "text/css";
        if (f.endsWith(".js") || f.endsWith(".mjs")) return "application/javascript";
        if (f.endsWith(".json") || f.endsWith(".pasjson")) return "application/json";
        if (f.endsWith(".png")) return "image/png";
        if (f.endsWith(".jpg") || f.endsWith(".jpeg")) return "image/jpeg";
        if (f.endsWith(".webp")) return "image/webp";
        if (f.endsWith(".svg")) return "image/svg+xml";
        if (f.endsWith(".gif")) return "image/gif";
        if (f.endsWith(".ico")) return "image/x-icon";
        if (f.endsWith(".woff2")) return "font/woff2";
        if (f.endsWith(".txt") || f.endsWith(".md")) return "text/plain";
        return "application/octet-stream";
    }

    /** Exposed to JavaScript as AndroidBridge.saveFile(name, mime, dataUrl) */
    public static class Bridge {
        private final MainActivity act;
        Bridge(MainActivity a) { act = a; }

        @JavascriptInterface
        public void saveFile(String name, String mime, String dataUrl) {
            act.saveFile(name, mime, dataUrl);
        }

        @JavascriptInterface
        public String platform() { return "android"; }
    }
}
