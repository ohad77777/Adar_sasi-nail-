import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const warnings = [];

function check(condition, message) {
  if (condition) console.log(`✓ ${message}`);
  else {
    console.error(`✗ ${message}`);
    failures.push(message);
  }
}

function readJson(rel) {
  try {
    return JSON.parse(readFileSync(join(root, rel), 'utf8'));
  } catch (error) {
    check(false, `${rel} is valid JSON (${error.message})`);
    return null;
  }
}

const pkg = readJson('package.json');
const cap = readJson('capacitor.config.json');
const manifest = readJson('www/manifest.json');
readJson('firebase/database.rules.draft.json');
readJson('docs/live-db-security/target-after-migration.rules.json');
readJson('docs/live-db-security/emergency-lockdown.rules.json');
readJson('firebase.json');
readJson('firebase/emulator-seed.json');

check(Boolean(pkg?.dependencies?.['@capacitor/core']), 'Capacitor core dependency is declared');
check(Boolean(pkg?.dependencies?.['@capacitor/android']), 'Capacitor Android dependency is declared');
check(Boolean(pkg?.dependencies?.['@capacitor/ios']), 'Capacitor iOS dependency is declared');
check(cap?.webDir === 'www', 'Capacitor webDir points to www');
check(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(cap?.appId || ''), 'Capacitor appId has a valid reverse-domain shape');
check(manifest?.name === 'Adar Sasi Nail', 'PWA manifest name is preserved');

for (const rel of [
  'www/index.html',
  'www/assets/native-bridge.js',
  'www/icon-192.png',
  'www/icon-512.png',
  'README.md',
  'docs/security-plan.md',
  'docs/push-diagnosis.md',
  'docs/push-setup.md',
  'docs/staging-deploy-checklist.md',
  'docs/free-plan.md',
  'docs/release-checklist.md',
  'docs/build-status.md',
  'firebase/data-model.md',
  'firebase/database.rules.draft.json',
  'firebase/functions-draft/README.md',
  'store/privacy-policy-draft.md',
  'store/listing-he.md',
  'www/assets/firebase-config.js',
  'www/assets/firebase-v2.js',
  'admin/index.html',
  'admin/admin.css',
  'admin/admin.js',
  'admin/admin-core.js',
  'firebase/scripts/migrate-legacy-export.mjs',
  'docs/live-db-security/cutover-runbook-he.md'
]) {
  check(existsSync(join(root, rel)) && statSync(join(root, rel)).size > 0, `${rel} exists and is not empty`);
}

check(!existsSync(join(root, 'www/admin.html')), 'Admin panel is not bundled into the customer app');
check(existsSync(join(root, 'admin/index.html')), 'Separate web admin panel exists outside www');
check(existsSync(join(root, 'admin/image-utils.js')), 'Admin image compression helper exists');
const adminHtml = readFileSync(join(root, 'admin/index.html'), 'utf8');
const adminJs = readFileSync(join(root, 'admin/admin.js'), 'utf8');
const adminCore = readFileSync(join(root, 'admin/admin-core.js'), 'utf8');
check(adminJs.includes('signInAnonymously') && adminJs.includes('claims.admin === true'), 'Admin panel uses anonymous auth plus admin claim');
check(adminHtml.includes('data-tab="appointments"') && adminHtml.includes('data-tab="waitlist"') && adminHtml.includes('data-tab="clients"'), 'Admin panel includes appointments, waitlist, and clients');
check(adminJs.includes('public/gallery') && adminJs.includes('public/services/'), 'Admin panel manages gallery and service images');
check(!adminJs.includes('localStorage') && !/pass\s*:\s*['"][^'"]+['"]/.test(adminJs), 'Admin panel stores no admin password');
const draftRules = readFileSync(join(root, 'firebase/database.rules.draft.json'), 'utf8');
const targetRules = readFileSync(join(root, 'docs/live-db-security/target-after-migration.rules.json'), 'utf8');
check(draftRules === targetRules, 'Staging draft rules match cutover target rules');
const parsedRules = JSON.parse(targetRules).rules;
check(parsedRules['.read'] === false && parsedRules['.write'] === false, 'Target rules keep database root closed');
check(Boolean(parsedRules.legacyClients && parsedRules.legacyAppointments && parsedRules.occupiedSlots), 'Target rules include legacy archive and occupancy nodes');
const seed = readJson('firebase/emulator-seed.json');
check(Object.keys(seed?.public?.services || {}).length === 6, 'Seed has six real services');
check(Object.keys(seed?.public?.gallery || {}).length === 5, 'Seed has five imported gallery images');
for (const item of [...Object.values(seed?.public?.services || {}), ...Object.values(seed?.public?.gallery || {})]) {
  const rel = join('www', item.imageUrl || '');
  check(/^assets\/images\/.+\.jpg$/.test(item.imageUrl || '') && existsSync(join(root, rel)) && statSync(join(root, rel)).size < 320000,
    `${item.imageUrl} is a compressed local asset`);
}

const html = readFileSync(join(root, 'www/index.html'), 'utf8');
check(html.includes('assets/native-bridge.js'), 'Customer page loads the native bridge');
check(html.includes('viewport-fit=cover'), 'Customer page opts into safe-area layout');
check(!/pass\s*:\s*['"][^'"]+['"]/.test(html), 'No hard-coded admin password pattern in customer bundle');

check(!html.includes("database.ref('/').on") && !html.includes("database.ref('/').set"), 'No legacy Firebase root read/write remains in customer bundle');
check(!html.includes('adarsasinail-default-rtdb.firebaseio.com') && !html.includes('projectId:"adarsasinail"'), 'No legacy production Firebase config remains in customer bundle');
const v2 = readFileSync(join(root, 'www/assets/firebase-v2.js'), 'utf8');
const v2Config = readFileSync(join(root, 'www/assets/firebase-config.js'), 'utf8');
check(html.includes('firebase-auth-compat.js'), 'Firebase Auth SDK is loaded');
check(v2.includes('signInAnonymously') && v2.includes('signInWithNamePhone'), 'Free anonymous name+phone flow is implemented');
check(!v2.includes('signInWithPhoneNumber') && !v2.includes('confirmVerificationCode'), 'No SMS/OTP flow remains in v2 client');
check(v2.includes('refreshSession') && v2.includes('Persistence.LOCAL'), 'Persistent login restore is implemented');
check(!/localStorage\.setItem\([^)]*token/i.test(v2), 'ID token is not stored in localStorage');
check(/enabled:\s*true/.test(v2Config), 'Firebase v2 staging is enabled');
check(v2Config.includes("authMode: 'anonymous-name-phone'"), 'Firebase v2 uses free anonymous name+phone auth');
check(v2Config.includes('adar-sasi-nail-staging'), 'Firebase v2 config points at the staging project');
check(v2Config.includes('adar-sasi-nail-staging-default-rtdb.europe-west1.firebasedatabase.app'), 'Firebase v2 config uses the europe-west1 staging RTDB');
check(!html.includes('loadFromFirebase'), 'Legacy database loader is removed from customer bundle');

const googleServicesPath = join(root, 'android/app/google-services.json');
if (existsSync(googleServicesPath)) {
  const googleServices = readJson('android/app/google-services.json');
  check(googleServices?.project_info?.project_id === 'adar-sasi-nail-staging', 'Android google-services.json belongs to staging');
  check((googleServices?.client || []).some((client) => client?.client_info?.android_client_info?.package_name === 'com.adarsasinail.app'), 'Android google-services.json package matches com.adarsasinail.app');
} else {
  warnings.push('android/app/google-services.json is missing (gitignored Firebase environment file).');
}

const googleServicePlistPath = join(root, 'ios/App/App/GoogleService-Info.plist');
if (existsSync(googleServicePlistPath)) {
  const googleServicePlist = readFileSync(googleServicePlistPath, 'utf8');
  check(/<key>PROJECT_ID<\/key>\s*<string>adar-sasi-nail-staging<\/string>/.test(googleServicePlist), 'iOS GoogleService-Info.plist belongs to staging');
  check(/<key>BUNDLE_ID<\/key>\s*<string>com\.adarsasinail\.app<\/string>/.test(googleServicePlist), 'iOS GoogleService-Info.plist bundle matches com.adarsasinail.app');
  const xcodeProject = readFileSync(join(root, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
  check(xcodeProject.includes('GoogleService-Info.plist in Resources'), 'iOS GoogleService-Info.plist is included in App resources');
} else {
  warnings.push('ios/App/App/GoogleService-Info.plist is missing (gitignored Firebase environment file).');
}

for (const rel of ['www/assets/firebase-config.js', 'www/assets/firebase-v2.js', 'admin/admin.js', 'admin/admin-core.js', 'admin/image-utils.js']) {
  try { new vm.Script(readFileSync(join(root, rel), 'utf8'), { filename: rel }); check(true, `${rel} parses`); }
  catch (error) { check(false, `${rel} parses (${error.message})`); }
}
const bridge = readFileSync(join(root, 'www/assets/native-bridge.js'), 'utf8');
try {
  new vm.Script(bridge, { filename: 'native-bridge.js' });
  check(true, 'Native bridge JavaScript parses');
} catch (error) {
  check(false, `Native bridge JavaScript parses (${error.message})`);
}

// Parse inline scripts without executing them. External scripts are skipped.
const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
check(inlineScripts.length > 0, 'Inline customer script was found');
inlineScripts.forEach((source, index) => {
  try {
    new vm.Script(source, { filename: `www/index.html:inline-${index + 1}` });
    check(true, `Inline script ${index + 1} parses`);
  } catch (error) {
    check(false, `Inline script ${index + 1} parses (${error.message})`);
  }
});

check(Boolean(pkg?.dependencies?.['@capacitor-firebase/messaging']), 'Firebase Messaging plugin is declared');
check(Boolean(pkg?.dependencies?.['@capacitor-firebase/authentication']), 'Firebase Authentication plugin is declared');
check(!(cap?.plugins?.FirebaseAuthentication?.providers || []).includes('phone'), 'Native phone/SMS provider is not configured');
check(!pkg?.dependencies?.['@capacitor/push-notifications'], 'Conflicting Capacitor Push Notifications plugin is absent');
check(Boolean(cap?.plugins?.FirebaseMessaging), 'FirebaseMessaging presentation options are configured');
check(!html.toLowerCase().includes('onesignal'), 'OneSignal is absent from the customer bundle');
check(bridge.includes("plugin('FirebaseMessaging')"), 'Native bridge uses FirebaseMessaging');
check(bridge.includes('installationId'), 'Native bridge registers an FID');
check(bridge.includes('unregisterPush'), 'Native bridge can unregister on logout');
check(bridge.includes('adar:open-appointment'), 'Native bridge exposes appointment deep links');

const androidManifest = readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
check(androidManifest.includes('firebase_messaging_installation_id_enabled'), 'Android FID registration is enabled');
check(androidManifest.includes('firebase_messaging_auto_init_enabled'), 'Android FCM auto-init is explicitly configured');
check(androidManifest.includes('default_notification_channel_id'), 'Android default push channel is configured');

const iosPlist = readFileSync(join(root, 'ios/App/App/Info.plist'), 'utf8');
check(iosPlist.includes('FirebaseMessagingInstallationIdEnabled'), 'iOS FID registration is enabled');
check(iosPlist.includes('remote-notification'), 'iOS remote-notification background mode is configured');
const appDelegate = readFileSync(join(root, 'ios/App/App/AppDelegate.swift'), 'utf8');
check(appDelegate.includes('FirebaseMessagingPlugin.handleRemoteNotificationReceived'), 'iOS AppDelegate forwards remote notifications to Firebase Messaging');

for (const warning of warnings) console.warn(`⚠ ${warning}`);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log(`\nStatic checks passed with ${warnings.length} known warning(s).`);
