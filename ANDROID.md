# Tank Arena for Android

The APK connects automatically to the online lobby at http://45.94.214.40:8080. Choose public FFA or Teams to play immediately. To play with friends, create a private room and share the code shown in the waiting lobby. The match starts after everyone has been ready for five seconds. Friends on a different network can enter the code in the browser or app. Deploy the game service before testing online play.

## Build an APK locally

Install Node.js 22+, JDK 17 or 21, Android SDK Platform 35, and Android SDK Build-Tools 35 or 36. Set `ANDROID_HOME` to the SDK directory. Put the JDK tools on PATH or set `JAVA_HOME`.

From the repository root run

```sh
npm ci
npm run android:apk
```

The signed, verified APK is written to **dist/Tank-Arena-debug.apk** and copied to **dist/Tank-Arena.apk** and **website/downloads/Tank-Arena.apk**. The build bundles the game client and haptics bridge, compiles the native Android sources, aligns the APK and verifies the signature using the installed SDK tools. It creates a reusable local debug key in `mobile/.build/debug.keystore`. Keep that key to install future local builds over the same installation.

## Build on GitHub

In **Actions → Android APK**, select **Run workflow** on your branch. Open the successful run and download the **Tank-Arena-Android** artifact. Extract the ZIP to get the APK. The workflow also runs on pushes to main and feature branches. Each fresh runner generates its own debug key. For updates distributed to other people, use a persistent private release signing key.

## Device check

On mobile data, join a private Teams match created in a browser. Check movement and firing, disconnect briefly, and verify that the same tank returns. Have the creator leave and verify the guest can keep playing.
