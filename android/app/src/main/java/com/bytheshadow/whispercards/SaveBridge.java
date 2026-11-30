package com.bytheshadow.whispercards;

import android.webkit.JavascriptInterface;

/**
 * 只暴露一个方法给页面：saveFile。
 * 页面在 Android 壳里不会走 a[download]（WebView 不支持），改由这里拉起系统「保存到」。
 */
final class SaveBridge {

    private final MainActivity activity;

    SaveBridge(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void saveFile(String name, String mime, String base64) {
        activity.beginSave(name, mime, base64);
    }
}
