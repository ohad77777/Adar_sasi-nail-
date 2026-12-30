# Release checklist — Android + iOS

> **עדכון מסלול חינמי (2026-12-30):** בלי Blaze, בלי SMS/OTP ובלי Cloud Functions production בתשלום. כניסה בשם+טלפון עם Anonymous Auth; ראו `docs/free-plan.md`. הוראות OTP/Blaze/Functions ישנות במסמך זה אינן בתוקף.


## Decisions needed from Ohad/Adar

- [ ] Confirm final app name and bundle/application ID. Current draft ID:
      `com.adarsasinail.app` (hard to change after store publication).
- [x] Developer-account owner decided: Adar is an osek zair; Apple Individual in her name, Google Play Organization with D-U-N-S if approved, otherwise Personal.
- [x] Native push provider decided: FCM on Android, FCM -> APNs on iPhone; no OneSignal in store app.
- [x] Free Spark plan approved: name+phone, Anonymous Auth, no SMS/Blaze.
- [ ] Confirm cancellation policy, business contact details, and privacy contact.
- [ ] Confirm final logo/icon and screenshots.

## Accounts and signing

- [ ] Apple Developer Program account; App Store Connect app record.
- [ ] Google Play Console developer account; Play app record.
- [ ] Android upload keystore generated and backed up securely (never commit it).
- [ ] Play App Signing enabled.
- [ ] iOS distribution certificate/profile or Xcode managed signing.
- [ ] TestFlight internal testers and Google Play internal/closed testing.

## Firebase / push

See `docs/push-diagnosis.md` and `docs/push-setup.md`.

- [x] Emulator config, demo seed and Rules test script prepared.
- [ ] Staging Firebase project and emulator tests run with Java/firebase-tools.
- [ ] Firebase Anonymous Auth enabled in staging; Phone/SMS provider not used.
- [ ] Admin custom claim and MFA.
- [ ] v2 data model + Rules deployed to staging and tested.
- [ ] Rules + seed deployed to staging; concurrent-booking lock test passes; trusted free Push sender connected.
- [ ] Android Firebase app + `android/app/google-services.json` for package
      `com.adarsasinail.app` (environment config, not a server secret).
- [ ] iOS Firebase app + `ios/App/App/GoogleService-Info.plist`, added to the
      Xcode App target, for bundle ID `com.adarsasinail.app`.
- [ ] APNs authentication key uploaded to Firebase; Push + Background Modes verified in Xcode.
- [ ] Push tested on physical Android and iPhone: foreground, background, killed,
      permission denied, token refresh, logout/account deletion.

## App quality

- [x] Local mock tests: anonymous name+phone login, persistent restart, logout, admin claim, customer cannot self-admin, atomic booking locks/rate.
- [ ] Physical-device test booking, waitlist, cancellation, gallery, notifications, profile, persistent login after restart/update, logout, account deletion, offline/slow network, and revoked session.
- [ ] Test small/large phones, Hebrew RTL, Dynamic Type/font scaling, dark
      status bar, safe areas, Android back button.
- [ ] Remove test data and default credentials from every bundle.
- [ ] Crash reporting and privacy-safe analytics decision.
- [ ] Accessibility pass: labels, contrast, touch targets.

## Store materials

Prepared drafts: `store/submission-pack-he.md`, `store/data-safety-privacy-labels.md`, `store/privacy-policy-draft.md`, `store/terms-draft-he.md`.

- [ ] Final 1024×1024 icon, Android adaptive icon, feature graphic.
- [ ] iPhone and Android screenshots with demo data only.
- [ ] Hebrew listing, keywords, category, support URL/email, marketing URL.
- [ ] Public privacy-policy URL and account-deletion URL.
- [ ] Apple privacy labels and Google Play Data safety form matching reality.
- [ ] Review notes with working test name+phone (no code).
- [ ] Age rating / content declarations.
- [ ] Version/build numbers and release notes.

## Current blockers in this Linux workspace

- No Java/Android SDK: Android Gradle build/AAB cannot run here yet.
- No macOS/Xcode/CocoaPods: iOS archive/TestFlight build cannot run here.
- No Apple/Google developer accounts or signing assets were created.
- Firebase production was intentionally not changed.
