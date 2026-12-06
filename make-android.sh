#!/usr/bin/env bash
set -e
# Generates the Android project next to the web files, then it can be built with gradle.
mkdir -p android
mkdir -p "android/"
cat > 'android/build.gradle' <<'ZH_EOF'
plugins {
    id 'com.android.application' version '8.5.2' apply false
}
ZH_EOF
mkdir -p "android/"
cat > 'android/gradle.properties' <<'ZH_EOF'
org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
ZH_EOF
mkdir -p "android/"
cat > 'android/settings.gradle' <<'ZH_EOF'
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = 'ZombieHunt'
include ':app'
ZH_EOF
mkdir -p "android/app"
cat > 'android/app/build.gradle' <<'ZH_EOF'
plugins {
    id 'com.android.application'
}

android {
    namespace 'com.borderland.zombiehunt'
    compileSdk 34

    defaultConfig {
        applicationId 'com.borderland.zombiehunt'
        minSdk 24
        targetSdk 34
        versionCode 1
        versionName '1.0'
    }

    buildTypes {
        release {
            minifyEnabled false
        }
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
}

// The game UI lives once, in /client. It is copied into the APK at build time, and the deployed
// server address (env SERVER_URL or -PserverUrl=...) is baked into config.js.
def rawServer = System.getenv('SERVER_URL') ?: (project.findProperty('serverUrl') ?: '')
def serverUrl = rawServer.toString().trim().replaceAll('[^A-Za-z0-9:/._~%?=&-]', '')

tasks.register('copyWeb', Copy) {
    from("${rootDir}/..") { include 'index.html','app.js','style.css','sw.js','manifest.webmanifest','icon-192.png','icon-512.png' }
    into("${projectDir}/src/main/assets/www")
    doLast {
        file("${projectDir}/src/main/assets/www/config.js").text = "window.ZH_SERVER = '${serverUrl}';\n"
    }
}

tasks.named('preBuild') { dependsOn 'copyWeb' }
ZH_EOF
mkdir -p "android/app/src/main"
cat > 'android/app/src/main/AndroidManifest.xml' <<'ZH_EOF'
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.VIBRATE" />

    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:theme="@style/AppTheme"
        android:usesCleartextTraffic="true">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden|keyboard|smallestScreenSize|screenLayout"
            android:screenOrientation="portrait"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
ZH_EOF
mkdir -p "android/app/src/main/java/com/borderland/zombiehunt"
cat > 'android/app/src/main/java/com/borderland/zombiehunt/MainActivity.java' <<'ZH_EOF'
package com.borderland.zombiehunt;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Thin native shell: hosts the game UI (bundled in assets/www) in a full-screen WebView. */
public class MainActivity extends Activity {
    private WebView web;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.parseColor("#070304"));
        getWindow().setNavigationBarColor(Color.parseColor("#070304"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#070304"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setBuiltInZoomControls(false);
        s.setSupportZoom(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("file".equals(u.getScheme())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        web.loadUrl("file:///android_asset/www/index.html");
    }

    /** Native share sheet used by the "Invite friends" button. */
    private class Bridge {
        @JavascriptInterface
        public void share(final String text) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(i, "Invite friends"));
                }
            });
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("window.__zhBack ? window.__zhBack() : false", value -> {
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }

    @Override
    protected void onDestroy() {
        if (web != null) { web.destroy(); }
        super.onDestroy();
    }
}
ZH_EOF
mkdir -p "android/app/src/main/res/values"
cat > 'android/app/src/main/res/values/strings.xml' <<'ZH_EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">Zombie Hunt</string>
</resources>
ZH_EOF
mkdir -p "android/app/src/main/res/values"
cat > 'android/app/src/main/res/values/styles.xml' <<'ZH_EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="android:Theme.Material.NoActionBar">
        <item name="android:windowBackground">@color/bg</item>
        <item name="android:statusBarColor">@color/bg</item>
        <item name="android:navigationBarColor">@color/bg</item>
    </style>
</resources>
ZH_EOF
mkdir -p "android/app/src/main/res/values"
cat > 'android/app/src/main/res/values/colors.xml' <<'ZH_EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="bg">#070304</color>
</resources>
ZH_EOF
mkdir -p android/app/src/main/res/mipmap-mdpi
cp icon-192.png android/app/src/main/res/mipmap-mdpi/ic_launcher.png
mkdir -p android/app/src/main/res/mipmap-hdpi
cp icon-192.png android/app/src/main/res/mipmap-hdpi/ic_launcher.png
mkdir -p android/app/src/main/res/mipmap-xhdpi
cp icon-192.png android/app/src/main/res/mipmap-xhdpi/ic_launcher.png
mkdir -p android/app/src/main/res/mipmap-xxhdpi
cp icon-192.png android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png
mkdir -p android/app/src/main/res/mipmap-xxxhdpi
cp icon-192.png android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png
