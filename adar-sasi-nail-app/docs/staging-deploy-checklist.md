# פריסת Firebase staging — Adar Sasi Nail

> **עדכון מסלול חינמי (2026-12-30):** בלי Blaze, בלי SMS/OTP ובלי Cloud Functions production בתשלום. כניסה בשם+טלפון עם Anonymous Auth; ראו `docs/free-plan.md`. הוראות OTP/Blaze/Functions ישנות במסמך זה אינן בתוקף.


מטרה: להפעיל את שכבת v2 רק בפרויקט `adar-sasi-nail-staging`, לבדוק OTP,
תורים, הרשאות ו-Push, ורק אחר כך להחליט על production. אין לפרוס לפרויקט
החי ואין להפעיל חיוב בלי אישור מפורש של אוהד/אדר.

## מצב נוכחי מאומת

- פרויקט staging: `adar-sasi-nail-staging`.
- Android package ו-iOS bundle: `com.adarsasinail.app`.
- `android/app/google-services.json` ו-
  `ios/App/App/GoogleService-Info.plist` הועתקו מקבצי Firebase שהורדו,
  נבדקו מול project/package/bundle, וה-plist נוסף ל-App Resources ב-Xcode.
  שני הקבצים ב-`.gitignore` כקבצי סביבה.
- Phone Auth הופעל ב-staging; לא נשלח SMS.
- Realtime Database נוצר ב-`europe-west1` במצב Locked/private:
  `https://adar-sasi-nail-staging-default-rtdb.europe-west1.firebasedatabase.app`
- `www/assets/firebase-config.js` מצביע ל-staging, אבל `enabled: false`.
- לא הופעל Blaze ולא הוזן אמצעי תשלום.
- עדיין אין Firebase Web app רשום ל-staging, ולכן `appId` בקובץ הווב ריק.
  לאפליקציות native זה לא מחליף את קבצי Android/iOS; לבדיקת דפדפן/PWA
  צריך לרשום Web app ולהעתיק את ה-config הרשמי שלו.

## למה v2 עדיין כבוי

הפעלת `enabled: true` עכשיו תשבור את הזרימה:

1. ה-RTDB עדיין Locked/private, ולכן קריאות `public`, פרופיל, תורים,
   המתנה והודעות יידחו.
2. `firebase/database.rules.draft.json` עדיין לא פורסם ל-staging.
3. אין seed ציבורי של עסק/שירותים/זמינות ב-staging.
4. Cloud Functions עדיין לא פורסמו, ולכן פרופיל, קביעה/ביטול תור,
   רשימת המתנה, מחיקת חשבון ורישום Push ייכשלו.
5. פריסת Functions (כולל scheduled reminders) דורשת תוכנית Blaze עם
   אמצעי תשלום. גם אם השימוש בפועל קטן, זו החלטת חיוב נפרדת.
6. SMS אמיתי ב-Phone Auth עלול לעלות כסף לפי מדינה/כמות ומכסות.
   לבדיקות ראשונות עדיף מספרי בדיקה עם קוד קבוע ב-staging, בלי SMS אמיתי.

כאשר v2 יופעל, `www/index.html` כבר מגודר: הוא לא מאתחל את מסד ה-legacy,
לא קורא ממנו ולא כותב אליו. כל עוד v2 כבוי, נתיב ה-legacy עדיין קיים
ב-bundle ולכן אסור להגיש כך לחנויות.

## צעדי פריסה ל-staging בלבד

### 1. אישור חיוב וגבולות עלות

- להחליט במפורש אם מפעילים Blaze ל-staging.
- להגדיר budget alert נמוך ב-Google Cloud Billing לפני פריסת Functions.
- לבדוק ב-Firebase Authentication את מכסות/עלויות SMS לישראל ולהגדיר
  SMS region policy מצומצמת ככל האפשר.
- להוסיף מספרי טלפון לבדיקה עם קוד קבוע רק ב-staging. לא לשלוח SMS
  אמיתי ולא להשתמש במספרי לקוחות בלי אישור ותקציב.

### 2. בדיקות מקומיות לפני פריסה

```bash
npm test
npm run check
npx cap sync
cd firebase/functions-draft && npm test
```

אם Java זמין, להריץ גם Auth/Database/Functions Emulator ובדיקות Rules,
כולל שני ניסיונות קביעה לאותה שעה. בלי Java אי אפשר להריץ כאן את
RTDB Emulator.

### 3. בחירת פרויקט בצורה מפורשת

```bash
npx firebase use adar-sasi-nail-staging
npx firebase projects:list
```

לוודא שהפרויקט הפעיל הוא staging לפני כל deploy. לא להשתמש ב-alias
לא ברור ולא לפרוס לפרויקט החי.

### 4. פריסת Rules ו-seed ל-staging

- לבדוק את `firebase/database.rules.draft.json` ב-Rules Playground/emulator.
- לפרוס Rules רק ל-staging:

```bash
npx firebase deploy --only database --project adar-sasi-nail-staging
```

- להזין seed דמו/ציבורי בלבד (עסק, שירותים, גלריה, זמינות) ל-staging.
  לא להעתיק נתוני לקוחות מה-production.
- לוודא שלקוחה לא יכולה לקרוא root, משתמשת אחרת, `scheduleLocks` או
  נתוני מנהלת; ושהכתיבות הרגישות חסומות מהלקוח.

### 5. פריסת Functions ל-staging

רק אחרי אישור Blaze:

```bash
cd firebase/functions-draft
npm ci
npm test
cd ../..
npx firebase deploy --only functions --project adar-sasi-nail-staging
```

הפונקציות הצפויות: `upsertMyProfile`, `createBooking`, `cancelBooking`,
`updateAppointment`, `createWaitlist`, `cancelWaitlist`,
`markMyNotificationsRead`, `registerPushDevice`, `unregisterPushDevice`,
`deleteMyAccount`, ו-`sendAppointmentReminders` המתוזמנת ב-`europe-west1`.
לבדוק logs בלי להדפיס tokens, קודי OTP או פרטי לקוחות.

### 6. מנהלת, APNs ו-Web app לפי צורך

- ליצור משתמשת בדיקה לאדר ב-staging ולהעניק `admin: true` רק אחרי
  dry-run של `firebase/scripts/set-admin-claim.mjs`.
- להעלות APNs `.p8` ל-Firebase Cloud Messaging אחרי פתיחת Apple Developer;
  לא לשמור את המפתח בריפו ולא לשלוח אותו בצ׳אט.
- אם בודקים בדפדפן/PWA, לרשום Firebase Web app ב-staging ולהחליף את
  `appId` הריק ב-config הרשמי. לא להשתמש ב-appId של production.

### 7. הפעלת v2 ובדיקות קבלה

רק אחרי Rules + seed + Functions עובדים ב-staging:

1. לשנות ב-`www/assets/firebase-config.js` ל-`enabled: true`.
2. להריץ שוב `npm test`, `npm run check`, `npx cap sync`.
3. לבנות/להתקין על Android ו-iPhone אמיתיים.
4. לבדוק: OTP במספר בדיקה, persistent login אחרי סגירה/פתיחה,
   פרופיל, קביעת תור, מניעת כפילות, ביטול, המתנה, הודעות,
   מחיקת חשבון, מצב מנהלת ו-Push foreground/background/killed.
5. לוודא שאין קריאות למסד ה-legacy של production ואין נתוני לקוחות
   אמיתיים ב-staging.
6. רק אחרי מעבר מלא להסיר את נתיב ה-legacy מה-bundle ולהכין production
   נפרד בבעלות אדר/העסק.

## עצירה בטוחה

אם אחד השלבים מבקש תשלום, SMS אמיתי, שינוי בפרויקט החי או מפתח סודי —
עוצרים ומבקשים אישור מפורש. Push עצמו דרך FCM/APNs אינו מחייב תשלום
לפי הודעה, אבל Functions, SMS, חשבונות חנות וחריגה ממכסות עלולים לעלות.


## עדכון הפעלה — 2026-12-30

- Anonymous Auth הופעל, Phone/SMS כובה, Rules פורסמו ו-`public` seed יובא.
- `www/assets/firebase-config.js` מופעל (`enabled: true`) מול staging.
- אין Web appId מדויק בקבצים המקומיים; לא הומצא ערך. Android/iOS משתמשים
  בקבצי native המדויקים. לבדיקת Web/PWA מלאה עדיין צריך config רשמי.
- נתיב legacy production הוסר מה-bundle.
- Smoke מול staging עבר: קריאת `public`, כניסה אנונימית, יצירת/קריאת
  פרופיל בדיקה, מחיקת נתוני המשתמש ומחיקת משתמש Auth.
- לא הופעל Blaze, לא נשלח SMS, לא נשלח Push ולא נוצר תור.
