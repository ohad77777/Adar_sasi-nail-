# הגדרת Push native — FCM + APNs

> **עדכון מסלול חינמי (2026-12-30):** בלי Blaze, בלי SMS/OTP ובלי Cloud Functions production בתשלום. כניסה בשם+טלפון עם Anonymous Auth; ראו `docs/free-plan.md`. הוראות OTP/Blaze/Functions ישנות במסמך זה אינן בתוקף.


החלטות אוהד (2026-12-30):

- אפליקציית לקוחות ל-iPhone ול-Android ב-Capacitor.
- פאנל הניהול נשאר ווב/PWA.
- אדר עוסק זעיר: Apple Individual על שמה; Google Play Organization עם D-U-N-S אם יאושר, אחרת Personal.
- התחברות לקוחות בקוד SMS.
- התראות native אמינות ככל האפשר, כי OneSignal/Web Push לא עבד.

הארכיטקטורה: **Cloud Functions → Firebase Cloud Messaging**.
Android מקבל דרך FCM; iPhone מקבל דרך FCM → APNs. הלקוח רושם Firebase
Installation ID (FID). אין OneSignal באפליקציית החנות ואין שליחה מהדפדפן.

> אין לשלוח סיסמאות, קודי SMS, מפתח APNs `.p8`, service-account JSON או
> מפתחות חתימה בצ׳אט. אוהד/אדר מבצעים כניסה לחשבונות בעצמם ומזמינים
> משתמש נוסף רק אם צריך, בהרשאה מוגבלת.

## 1. חשבונות על שם אדר/העסק

### Apple Developer Program

1. אדר נכנסת עם Apple Account אישי שלה ל-Apple Developer ומצטרפת
   ל-Apple Developer Program כ-**Individual / Sole Proprietor**, כי היא עוסק זעיר.
   שם המוכר יהיה שמה המשפטי; שם האפליקציה נשאר Adar Sasi Nail.
2. לחשבון Individual לא צריך D-U-N-S. לא פותחים חשבון על שם אוהד כקיצור דרך.
3. אחרי אישור: App Store Connect → Apps → `+` → New App.
   - Platform: iOS
   - Name: `Adar Sasi Nail` (או השם הסופי שיוחלט)
   - Bundle ID: `com.adarsasinail.app` (לאשר לפני יצירה)
   - SKU: מזהה פנימי, למשל `adar-sasi-nail-ios`
4. Certificates, Identifiers & Profiles → Identifiers → App ID
   `com.adarsasinail.app` → להפעיל **Push Notifications**.
5. Keys → `+` → שם למשל `Adar Sasi Nail APNs` → להפעיל
   **Apple Push Notifications service (APNs)** → Register → Download.
   - שומרים את קובץ ה-`.p8` במקום מאובטח ומגובה; Apple מאפשרת הורדה
     אחת בלבד.
   - רושמים לעצמכם Key ID ו-Team ID. לא שולחים אותם בצ׳אט.
6. מזמינים את אוהד כמשתמש צוות ב-App Store Connect רק בהרשאה הדרושה
   לפיתוח/בדיקות, אם רוצים.

### Google Play Console

1. מנסים Play Console developer account כ-**Organization** עם D-U-N-S
   ומסמכי העוסק. אם Google לא מאשרת לעוסק זעיר, פותחים **Personal** על שם אדר
   ומתכננים את דרישות הבדיקה של חשבון Personal חדש.
2. משלימים אימות זהות/עסק, פרטי קשר ציבוריים ופרטי תשלום אם נדרש.
3. Create app:
   - App name: `Adar Sasi Nail`
   - Default language: Hebrew
   - App or game: App
   - Free or paid: לפי החלטת העסק
4. מזמינים את אוהד כמשתמש עם הרשאות release/testing מוגבלות, אם צריך.
5. בפרסום הראשון מפעילים Play App Signing ושומרים גיבוי מאובטח של
   upload keystore וסיסמאותיו מחוץ לריפו.

### Firebase

מומלץ: פרויקט staging נפרד קודם, ואחר כך production בבעלות חשבון
Google של אדר/העסק. לא משתמשים בפרויקט production לניסויי Rules.

1. Firebase Console → Add project → שם למשל
   `adar-sasi-nail-staging`, ואחר כך `adar-sasi-nail-prod`.
2. Project settings → Users and permissions: אדר היא Owner; אוהד מקבל
   הרשאת Editor/Developer לפי הצורך. לא משתפים סיסמת Google.
3. Authentication → Sign-in method → Phone → Enable.
   - מגדירים SMS region policy לישראל לפי הצורך.
   - מוסיפים מספרי בדיקה עם קוד קבוע רק ב-staging/לסקירת חנות.
   - בודקים מכסות ועלויות SMS לפני production.
4. Realtime Database → יוצרים DB באזור הקרוב/המתאים, מפעילים את
   `firebase/database.rules.draft.json` רק ב-staging ובודקים ב-Rules
   Playground/emulator.
5. Functions: פורסים את `firebase/functions-draft` ל-staging בלבד אחרי
   בדיקות emulator. האזור בקוד לתזכורות הוא `europe-west1`; לוודא שהוא
   מתאים לפרויקט ול-DB לפני פריסה.
6. Cloud Messaging API (V1) חייב להיות מופעל בפרויקט. ב-Cloud
   Functions משתמשים ב-Application Default Credentials; לא מורידים
   service-account key ולא שמים אותו באפליקציה.

## 2. רישום אפליקציות ב-Firebase

### Android

1. Firebase Console → Project overview → Add app → Android.
2. Android package name: `com.adarsasinail.app`.
3. מורידים `google-services.json`.
4. שמים אותו בדיוק כאן:

```text
android/app/google-services.json
```

5. מוודאים שה-`package_name` בקובץ הוא `com.adarsasinail.app`.
6. מריצים `npx cap sync android`.
7. בונים במכשיר Android אמיתי עם Google Play services. בודקים הרשאה,
   FID, הודעה foreground/background/killed ולחיצה למסך התור.

הקובץ אינו מפתח שרת, אבל עדיין מתייחסים אליו כקובץ תצורת סביבה ולא
מערבבים staging/production.

### iPhone

1. Firebase Console → Add app → iOS.
2. Apple bundle ID: `com.adarsasinail.app`.
3. מורידים `GoogleService-Info.plist`.
4. ב-Xcode מוסיפים אותו ל-target `App`, כך שהנתיב בריפו יהיה:

```text
ios/App/App/GoogleService-Info.plist
```

   חשוב: לא מספיק להעתיק קובץ לתיקייה; ב-Xcode מוודאים שהוא מסומן
   כחלק מ-target `App` ומופיע ב-Copy Bundle Resources.
5. Xcode → target App → Signing & Capabilities:
   - Team: צוות העסק של אדר.
   - Bundle Identifier: `com.adarsasinail.app`.
   - Capability: **Push Notifications**.
   - Capability: **Background Modes** → **Remote notifications**.
6. Firebase Console → Project settings → Cloud Messaging → Apple app
   configuration → APNs Authentication Key → Upload:
   - קובץ `.p8` שהורד מ-Apple.
   - Key ID.
   - Team ID.
7. מריצים `npx cap sync ios`, פותחים Xcode ובודקים על iPhone אמיתי.
   סימולטור אינו הוכחה ל-APNs production.

הפרויקט כבר כולל:

- `FirebaseMessagingInstallationIdEnabled = true`.
- `FirebaseMessagingAutoInitEnabled = false`, כדי לרשום רק אחרי SMS.
- callbacks ב-`AppDelegate.swift`.
- `remote-notification` ב-`Info.plist`.
- entitlement של Push; Xcode/חתימה קובעים development מול production.

## 3. חיבור הלקוח ל-Firebase Auth/Functions

הגשר הנוכחי (`www/assets/native-bridge.js`) כבר:

1. מבקש הרשאה רק אחרי כניסה.
2. יוצר ערוצי Android: `appointments`, `reminders`, `general`.
3. קורא `FirebaseMessaging.register()` בכל כניסה/הפעלה מאומתת.
4. מקבל `registered` עם FID.
5. שומר outbox מקומי אם שכבת Auth/Functions עדיין לא חוברה.
6. ב-logout קורא `unregisterPush()`.
7. בלחיצה פותח מסך תורים ותור ספציפי לפי `appointmentId`.

שכבת Firebase v2 צריכה לספק:

```js
window.AdarPushBackend = {
  async registerDevice(payload) {
    // Firebase Auth user is already signed in by SMS.
    // Call the registerPushDevice callable with payload.
  },
  async unregisterDevice(payload) {
    // Call unregisterPushDevice before Firebase Auth signOut.
  }
};
window.dispatchEvent(new Event('adar:push-backend-ready'));
```

אסור לחבר את ה-FID ל-DB הישן או לזהות לקוחה לפי שם+טלפון בלבד.

כדי שאדר תקבל התראות native על תור חדש, היא מתקינה את אותה אפליקציה
בטלפון שלה ונכנסת במצב מנהלת מאומת (`admin: true`); אז קוראים
`AdarNative.registerPush({ role: 'admin' })`. פאנל הניהול עצמו נשאר
ווב/PWA ומשמש לניהול היומן, וה-inbox בפאנל הוא גיבוי. בלי מצב מנהלת
באפליקציה או אפליקציית ניהול native נפרדת, אין יעד APNs/FCM אמין
לטלפון של אדר.

## 4. שרת ואירועים

ב-`firebase/functions-draft/src/push.ts` וב-`index.ts` מומשו כטיוטה:

- `registerPushDevice` / `unregisterPushDevice` מאומתים.
- מכשירים מרובים לכל משתמש ומנהלת.
- מניעת שיוך אותו FID לשני חשבונות.
- שליחה ב-FCM multicast עד 500 יעדים, high priority, TTL ו-collapse key.
- payload ל-Android channel ול-APNs alert.
- deep link: `adarsasinail://appointments/{appointmentId}` וגם
  `data.page = "m"` עבור ה-WebView הנוכחי.
- ניקוי FID/token כאשר FCM מחזיר target לא רשום/לא תקף.
- `pushDeliveries` ל-idempotency ולביקורת, בלי שמירת FID בלוג.
- inbox בתוך האפליקציה כגיבוי אם Push נדחה/לא הגיע.
- אירועים: תור חדש למנהלות; אישור/דחייה/ביטול/שינוי מועד ללקוחה.
- תזכורות מתוזמנות בשרת כל 15 דקות, 24 שעות ושעתיים לפני תור מאושר,
  לפי `Asia/Jerusalem`.

לפני production חייבים להוסיף/לבדוק ב-staging:

- מיגרציית פאנל הניהול כך שכל אישור/ביטול/שינוי קורא ל-Functions.
- waitlist events, אם רשימת ההמתנה נשארת בגרסה הראשונה.
- מדיניות ביטול בשרת.
- App Check / rate limiting ל-callables.
- התראות על כשל Functions ומעקב `pushDeliveries.status = failed`.
- מחיקת חשבון מלאה, כולל תורים עתידיים ונעילות.

## 5. בדיקות חובה במכשירים אמיתיים

לכל פלטפורמה, ב-staging ואז ב-TestFlight/Play testing:

- [ ] כניסה ב-SMS, אישור הרשאת Push, קבלת FID ושמירתו תחת המשתמש הנכון.
- [ ] דחיית הרשאה: האפליקציה ממשיכה לעבוד וה-inbox מתעדכן.
- [ ] תור חדש מגיע לכל מכשירי המנהלת הרשומים.
- [ ] אישור/דחייה/ביטול/שינוי מועד מגיעים ללקוחה הנכונה בלבד.
- [ ] foreground, background, אפליקציה סגורה/נהרגה, מכשיר נעול.
- [ ] לחיצה פותחת את התור הספציפי, גם כשהאפליקציה הייתה סגורה.
- [ ] תזכורת 24 שעות ושעתיים; שינוי מועד מאפס תזכורות.
- [ ] logout מסיר שיוך; כניסת חשבון אחר באותו טלפון לא מקבלת הודעות
      של החשבון הקודם.
- [ ] הסרת אפליקציה/יעד לא תקף מנקה את הרשומה בשרת.
- [ ] Android 13+ permission, ערוצי התראות, Doze/חיסכון סוללה.
- [ ] iPhone Focus/Do Not Disturb, badge, צליל, APNs production build.
- [ ] אין כפילות כאשר scheduler או callable רצים פעמיים.

Push הוא best-effort: Apple/Google אינם מבטיחים מסירה מיידית בכל מצב.
השילוב של FCM/APNs, high priority, TTL מתאים, inbox ו-delivery log הוא
הבסיס האמין ביותר בלי להבטיח 100%.

## 6. מצב קבצי staging ומה עדיין חסר

קבצי staging הבאים כבר הורדו מ-Firebase, הועתקו למקומם ונבדקו מול
`adar-sasi-nail-staging` ו-`com.adarsasinail.app`:

- `android/app/google-services.json`
- `ios/App/App/GoogleService-Info.plist` (כולל App Resources ב-Xcode)

עדיין חסרים:

- APNs `.p8` שהועלה ל-Firebase (לא נשמר בריפו)
- חתימות Apple/Google
- Firebase production בבעלות אדר/העסק והרשאות צוות
- פריסת Rules/seed/Functions ל-staging והפעלת v2 לפי
  `docs/staging-deploy-checklist.md`
