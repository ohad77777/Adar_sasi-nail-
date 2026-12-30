# Build status — 2026-12-30

> **עדכון מסלול חינמי (2026-12-30):** בלי Blaze, בלי SMS/OTP ובלי Cloud Functions production בתשלום. כניסה בשם+טלפון עם Anonymous Auth; ראו `docs/free-plan.md`. הוראות OTP/Blaze/Functions ישנות במסמך זה אינן בתוקף.


Environment: Linux, Node.js v24.22.1, npm 10.9.4.

## Passed

- `npm install --no-audit --no-fund` — 98 packages installed.
- `npx cap add android` — Android project created.
- `npx cap add ios` — iOS/Xcode project created.
- `npx cap sync` — web assets copied; 4 plugins detected on each platform:
  App, Push Notifications, Splash Screen, Status Bar.
- `npm run check` — static checks passed with 2 known security warnings:
  legacy Firebase-root access and Firebase Auth not wired yet.
- JSON/XML/plist parsing checks passed for Capacitor config, manifest,
  draft Rules, AndroidManifest, Info.plist, entitlements, and AppIcon catalog.
- `node --check www/assets/native-bridge.js` passed.
- Local HTTP smoke test: `/` returned HTTP 200 and the native bridge returned
  HTTP 200.

## Not built here

- Android: `./gradlew assembleDebug --no-daemon` stopped with
  `JAVA_HOME is not set and no 'java' command could be found in your PATH.`
  Java/JDK, Android SDK, `adb`, and `sdkmanager` are missing, so no APK/AAB
  was produced.
- iOS: `xcodebuild` is not available on Linux; Xcode and CocoaPods are missing,
  so no simulator build, archive, IPA, or TestFlight upload was produced.
- `npx cap doctor` reported installed Capacitor packages and
  `Xcode is not installed`. Its Android success line does not replace a real
  Gradle build.

## Store readiness

Not store-ready. Complete `docs/security-plan.md` and
`docs/release-checklist.md`, configure signing/Firebase/push, then build and
test signed artifacts on physical Android and iPhone devices.

## Push architecture update — 2026-12-30

- Replaced `@capacitor/push-notifications` with
  `@capacitor-firebase/messaging@9.0.0` to avoid raw APNs tokens on iOS.
- Enabled Firebase Installation ID registration on Android and iOS, with
  FCM auto-init disabled until authenticated SMS sign-in.
- Removed OneSignal from the customer bundle and native projects.
- Added Android notification channels/default channel/icon/color, iOS
  AppDelegate forwarding, FID registration/outbox/unregister and appointment
  deep-link handling in the native bridge.
- Added server-side FCM/APNs sending, device registration/cleanup, delivery
  idempotency, appointment events and scheduled reminders in the Functions
  draft.
- `npx cap sync` passed and found Firebase Messaging on Android and iOS.
- `npm run check` passed with the same 2 legacy security warnings.
- Functions draft: `npm test` passed (4 tests: registration validation,
  FCM/APNs payload/deep link, invalid-target classification, Asia/Jerusalem
  DST conversion).
- Still not built: APK/AAB (no Java/Android SDK) and IPA/Archive (no
  macOS/Xcode). `google-services.json`, `GoogleService-Info.plist` and the
  APNs key are intentionally absent until Adar/business accounts and Firebase
  staging/production projects are created.

## Secure v2 + persistent login update — 2026-12-30

- Installed `@capacitor-firebase/authentication@9.0.0`; `npx cap sync`
  found 5 plugins on Android and iOS, including Firebase Authentication and
  Firebase Messaging.
- Implemented staging-ready Phone OTP, persistent session restore without
  repeated SMS, token/claim refresh, offline cache, profile, separated data
  loading, server booking/cancellation/waitlist/notifications, admin push
  mode and account deletion. Firebase v2 remains disabled until staging
  config is supplied; legacy root access is still the active fallback.
- Local tests passed: client mocks 5/5; Functions domain/push 10/10;
  TypeScript check; static checks with 2 intentional warnings (legacy active,
  v2 disabled pending staging).
- Firebase Emulator config/seed/Rules tests are prepared. A local Auth/Functions
  emulator smoke attempt did not complete because its approval timed out; it
  was not retried. RTDB emulator also requires Java, which is absent here.
- Still no APK/AAB or IPA/Archive in this Linux workspace.


## Free staging activation — 2026-12-30

- Firebase v2 enabled against `adar-sasi-nail-staging` only.
- Legacy production config/root access removed from the customer bundle.
- `npm test` passed 16/16; `npm run check` passed with 0 warnings;
  `npx cap sync` passed for Android and iOS.
- Live staging smoke passed and cleaned up: public read, anonymous sign-in,
  test profile create/read/delete, and anonymous Auth user deletion.
- No Blaze, SMS, Push send, booking, or production access.
