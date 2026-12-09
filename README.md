# Snapsite

A small, dependency-free, mobile-first web app for field inspections. It is a prototype, not a substitute for project-specific engineering and safety procedures.

## Run and test

Run `python3 -m http.server 8000 --bind 0.0.0.0` and open the served URL. On Android, open the HTTPS URL in Chrome and use **Add to Home screen** or **Install app** if offered. HTTPS (or localhost for local development) is required for offline service workers, microphone access and installation. Open the app once online, wait for it to load, then try airplane mode. Camera and microphone availability and permission depend on the browser and device. An embedded preview may need microphone permissions or to be opened directly.

For fast iteration, edit the files and refresh. The service worker uses network-first requests, so online refreshes get the latest code. When changing the app shell, update `CACHE` and the versioned asset URLs in both `index.html` and `sw.js` to keep offline files in sync. On a deployed HTTPS host, refreshing while online gets updates without reinstalling. No build step or app-store release is needed. Test on a real Android phone before relying on it.

Visits, photos, notes, and recordings are in IndexedDB; checklists and custom folder buttons are in localStorage. They remain on that browser/device and aren't synchronized or backed up. Clearing browser/site data, uninstalling in some cases, storage pressure, or device loss can erase them. Do not rely on this prototype as the only copy of important site data. No user data is sent to a server by the app.

## Visits and capture

Select a visit above the tabs or create one with a visit name and site name. Each visit has its own photos, notes, custom checkboxes and checklist progress. The first upgrade groups existing items and checklist data in **Previous work**, preserving the original site names on each item. Site-name edits apply to new items only. A new installation starts with a **First visit**. Finish photo sorting, close the annotation editor, and stop recording before switching visits. Separate visit deletion and export/backup are not yet implemented.

Tap **Take photo** or **Choose photo**, then tap a colored folder button. The photo is saved to an Unsorted holding area on this device before you choose a folder. If interrupted, reopen the same visit and choose a folder for the waiting photo. Under **Customize photo folders**, add a folder with a color and symbol for its quick button. Folder definitions are shared across visits on the device. A custom folder can be removed only while empty across all visits. The gallery groups each visit's photos by folder and local capture date; the displayed name uses folder, site name, and date.

Tap a photo to annotate it. Long-press a label (or focus it and press Enter) for options; drag arrows directly and select end styles and colors. Use Line only or Numbered flag as needed. Flags count up separately per photo and deleted numbers are not reused. Manual **Dimension** lines have draggable ends and a center value in mm, m, or inches; no dimensions are calculated from the image. The original file is not modified; labels, arrows, dimensions, and names are stored as editable metadata. Export is not implemented.

In **Notes**, save text or start a voice recording, then tap **Stop & save**. Recordings are stored in the current visit and played back in the notes list. If saving fails, keep the page open and retry. Recording requires microphone permission and a browser supporting MediaRecorder; test playback on the intended device. Audio is not transcribed. Notes are grouped by site and local date.

Add custom checkboxes separately from the HVAC starter checklist, choosing Critical, Important, or Normal priority. Custom checks and completion state belong to the active visit; changing visits does not copy them.

## Next steps

Export/backup and thorough offline and physical-device testing are important before relying on the app in the field. More configurable disciplines and checklist templates are not yet implemented. iPhone support can be added/tested using the same web app, although iOS install, storage, and browser behavior differ; this does not currently produce a native Android or iOS app.

## Android APK and updates

Snapsite also has a Capacitor Android wrapper (`ai.snapsite.field`) that bundles the web files inside the APK; it does not require a live site to run. It is a separate application from the browser preview: existing browser data will **not** automatically appear in the installed APK. Its private on-device data is preserved during a normal Android update only if the package ID and signing key stay the same; uninstalling the app removes its data. Backup and export are not yet implemented. Camera, storage, offline behavior, and microphone recording still need testing on a real Android phone.

### Quick local test APK

On a computer install Node.js 22, Java 21, Android Studio / Android SDK (Android platform 35, build tools, and platform tools), and set `ANDROID_HOME` to the SDK location. The first build downloads Gradle and Android dependencies. In the project folder:

```sh
npm ci
npm run android:apk
```

The test APK will be at `android/app/build/outputs/apk/debug/app-debug.apk`. Transfer it to the phone and install it. To rebuild and install an update with a USB-connected phone, enable USB debugging, approve the computer on the phone, then run:

```sh
npm run android:update
```

This runs `adb install -r` after building. Android will preserve the installed app's data only when the APK has the same package and signing key, and its version code is not lower. Debug builds on the same computer normally reuse `~/.android/debug.keystore`; do not delete it or switch computers/keys if you want to update the same test install. Debug builds are for testing, not a secure distribution channel. An Android package cannot silently update itself with a shell command on the phone; Android's installer or an app store must install each update, and user approval may be required.

### Signed APK for repeatable distribution

Use a private Android signing keystore that you control and back it up safely **outside this repository**. Never commit the keystore, its passwords, or share them in chat. Use the same keystore and alias for every update. Debug APKs and release APKs usually have different signatures and cannot update each other without uninstalling (which deletes local data).

For a local signed build, set these environment variables privately on your computer: `SNAPSITE_KEYSTORE_PATH` (absolute path), `SNAPSITE_STORE_PASSWORD`, `SNAPSITE_KEY_ALIAS`, and `SNAPSITE_KEY_PASSWORD`. Then run `npm run android:release`; the signed output is `android/app/build/outputs/apk/release/app-release.apk`. With USB debugging, `npm run android:update:release` builds and installs the signed update. The build generates a timestamp-based version code; `SNAPSITE_VERSION_CODE` can be supplied explicitly, and must not be lower than the installed version.

A manual GitHub Actions workflow in `.github/workflows/android-apk.yml` can build a signed APK artifact after the workflow is available on the repository's default branch. Configure the GitHub Actions secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` in repository settings (not in chat), then run **Build signed Android APK** from Actions. The artifact is retained for 30 days. The keystore secret is the base64-encoded keystore file; keep a separate secure backup, since GitHub does not let you retrieve a secret later. This workflow builds an APK but does not automatically install it on a phone.
