package com.bytheshadow.whispercards;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import java.io.OutputStream;

/**
 * 低语 · 传讯字卡 —— Android 壳。
 *
 * 网页资产全部打进 assets，用 WebViewAssetLoader 以 https://appassets... 提供：
 * 安全上下文成立（localStorage / IndexedDB 正常），而且不需要任何网络。
 * Service Worker 在壳里不注册（见 app/js/pwa.js），避免升级后继续吃旧缓存。
 *
 * 两处 WebView 默认不支持、必须自己接的能力：
 *   1. 导出（Blob + a[download]）→ 走 {@link SaveBridge}，用系统「保存到」对话框落盘；
 *   2. 导入（input[type=file]）→ 走 onShowFileChooser，用系统文件选择器。
 */
public class MainActivity extends Activity {

    static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final String PAPER = "#f4f4f2";
    private static final String INK = "#0b0b0d";

    private static final int REQ_SAVE = 11;
    private static final int REQ_PICK = 12;

    private WebView web;
    private ValueCallback<Uri[]> filePathCallback;

    private String pendingName;
    private String pendingMime;
    private byte[] pendingBytes;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(isDark() ? INK : PAPER));
        setContentView(web);
        applySystemBars();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setGeolocationEnabled(false);
        s.setSaveFormData(false);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // 只认自己的资产域名；其它链接一律不跳
                return !HOST.equals(request.getUrl().getHost());
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(pick, "选择文件"), REQ_PICK);
                } catch (Exception e) {
                    filePathCallback = null;
                    toast("这台设备没有文件选择器");
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new SaveBridge(this), "WhisperAndroid");

        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        web.loadUrl(START_URL);
    }

    /* ---------- 导出：JS 把 Blob 读成 base64 交过来 ---------- */

    void beginSave(final String name, final String mime, final String base64) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                pendingName = safeName(name);
                pendingMime = (mime == null || mime.length() == 0)
                        ? "application/octet-stream" : mime;
                try {
                    pendingBytes = Base64.decode(base64, Base64.DEFAULT);
                } catch (Exception e) {
                    pendingBytes = null;
                    toast("保存失败：数据无法解码");
                    return;
                }

                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                save.addCategory(Intent.CATEGORY_OPENABLE);
                save.setType(pendingMime);
                save.putExtra(Intent.EXTRA_TITLE, pendingName);
                try {
                    startActivityForResult(save, REQ_SAVE);
                } catch (Exception e) {
                    pendingBytes = null;
                    toast("这台设备没有「保存到」对话框");
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_PICK) {
            if (filePathCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
            return;
        }

        if (requestCode == REQ_SAVE) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null || pendingBytes == null) {
                pendingBytes = null;
                return;
            }
            try {
                OutputStream os = getContentResolver().openOutputStream(data.getData());
                if (os == null) throw new Exception("无法打开输出流");
                os.write(pendingBytes);
                os.close();
                toast("已保存 " + pendingName);
            } catch (Exception e) {
                toast("保存失败：" + e.getMessage());
            } finally {
                pendingBytes = null;
            }
        }
    }

    private static String safeName(String name) {
        if (name == null || name.length() == 0) return "whisper-backup";
        return name.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    private void toast(final String msg) {
        try {
            Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            finish();
            return;
        }
        // 页面先处理：不在 chat 页就切回 chat，已经在了才退出
        web.evaluateJavascript(
                "(function(){try{return !!(window.__whisperBack && window.__whisperBack());}"
                        + "catch(e){return false;}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (!"true".equals(value)) {
                            finish();
                        }
                    }
                });
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private boolean isDark() {
        int mode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private void applySystemBars() {
        Window w = getWindow();
        boolean dark = isDark();
        int bar = Color.parseColor(dark ? INK : PAPER);
        w.setStatusBarColor(bar);
        w.setNavigationBarColor(bar);

        View decor = w.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (dark) {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        } else {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        decor.setSystemUiVisibility(flags);
    }
}
