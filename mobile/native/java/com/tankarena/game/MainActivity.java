package com.tankarena.game;

import android.app.Activity;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.net.Uri;
import java.io.ByteArrayInputStream;
import java.io.IOException;


public class MainActivity extends Activity {
    private WebView web;
    private static final String HOME = "http://45.94.214.40:8080/";
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        immersive();
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void pulse(int ms) {
                Vibrator v=(Vibrator)getSystemService(VIBRATOR_SERVICE);
                if(v!=null && v.hasVibrator()) v.vibrate(VibrationEffect.createOneShot(Math.max(1,Math.min(ms,90)),VibrationEffect.DEFAULT_AMPLITUDE));
            }
        },"TankHaptics");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest req) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest req) {
                Uri uri=req.getUrl();
                if ((HOME + "api/info").equals(uri.toString())) return null;
                String file=uri.getPath();
                if (uri.toString().startsWith(HOME) && ("/".equals(file) || "/native-bridge.js".equals(file) || "/client.js".equals(file))) {
                    boolean html="/".equals(file);
                    try { return new WebResourceResponse(html?"text/html":"application/javascript","UTF-8",
                        getAssets().open(html?"index.html":file.substring(1))); } catch(IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(web);
        web.loadUrl(HOME);
    }
    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
    @Override public void onWindowFocusChanged(boolean focused) { super.onWindowFocusChanged(focused); if(focused) immersive(); }
    @Override protected void onDestroy() {
        WebView old=web; web=null; old.destroy();
        super.onDestroy();
    }
}
