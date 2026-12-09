import { cpSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const mode = process.argv[2] || 'build';
if (!['sync', 'build', 'install', 'release', 'install-release'].includes(mode)) {
  console.error('Usage: node scripts/android.mjs sync|build|install|release|install-release'); process.exit(1);
}
const root = resolve(import.meta.dirname, '..');
const web = join(root, 'www');
mkdirSync(web, { recursive: true });
for (const file of ['index.html', 'app.js', 'photos.js', 'style.css', 'sw.js', 'manifest.webmanifest', 'icon.svg']) {
  cpSync(join(root, file), join(web, file));
}
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) { console.error(`Could not run ${command}: ${result.error.message}`); process.exit(1); }
  if (result.status !== 0) process.exit(result.status || 1);
}
const windows = process.platform === 'win32';
run(process.execPath, [join(root, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor'), 'sync', 'android']);
if (mode === 'sync') process.exit(0);
if (mode === 'release' || mode === 'install-release') {
  for (const name of ['SNAPSITE_KEYSTORE_PATH', 'SNAPSITE_STORE_PASSWORD', 'SNAPSITE_KEY_ALIAS', 'SNAPSITE_KEY_PASSWORD']) {
    if (!process.env[name]) { console.error(`Missing ${name}. A release APK must use your own persistent signing key.`); process.exit(1); }
  }
}
const gradle = join(root, 'android', windows ? 'gradlew.bat' : 'gradlew');
const env = { ...process.env, SNAPSITE_VERSION_CODE: process.env.SNAPSITE_VERSION_CODE || String(Math.floor(Date.now() / 1000)) };
run(gradle, [(mode === 'release' || mode === 'install-release') ? 'assembleRelease' : 'assembleDebug'], { cwd: join(root, 'android'), env, shell: windows });
const apk = join(root, 'android', 'app', 'build', 'outputs', 'apk', (mode === 'release' || mode === 'install-release') ? 'release' : 'debug', (mode === 'release' || mode === 'install-release') ? 'app-release.apk' : 'app-debug.apk');
console.log(`\nAPK ready: ${apk}`);
if (mode === 'install' || mode === 'install-release') {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const adb = sdk ? join(sdk, 'platform-tools', windows ? 'adb.exe' : 'adb') : 'adb';
  run(adb, ['install', '-r', apk]);
  console.log('Update installed. Android retains app data when the package and signing key match.');
}
