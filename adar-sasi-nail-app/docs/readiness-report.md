# דוח מוכנות — Adar Sasi Nail

> **עדכון מסלול חינמי (2026-12-30):** בלי Blaze, בלי SMS/OTP ובלי Cloud Functions production בתשלום. כניסה בשם+טלפון עם Anonymous Auth; ראו `docs/free-plan.md`. הוראות OTP/Blaze/Functions ישנות במסמך זה אינן בתוקף.


עודכן: 2026-12-30. מטרה: להכין הכול לפני פתיחת חשבונות Apple/Google/Firebase
production. לא נפתחו חשבונות, לא שולם דבר, לא נגעו ב-production ולא נדחף ל-GitHub.

## עובד ונבדק מקומית

- פרויקט Capacitor ל-Android ול-iOS, ממשק לקוחות בלבד; פאנל ניהול נשאר ווב/PWA.
- תוסף `@capacitor-firebase/authentication` הותקן וסונכרן לשתי הפלטפורמות,
  עם provider טלפון בלבד.
- שכבת Firebase v2 בלקוח: נרמול טלפון ישראלי ל-E.164, שליחת OTP, אישור קוד,
  פרופיל, קריאת נתונים מופרדים, Callable Functions, Push registration אחרי OTP,
  מצב מנהלת לפי custom claim, מחיקת חשבון עם OTP מחדש.
- **Persistent login:** אחרי OTP ראשון ה-session נשמר על ידי Firebase Auth
  במכשיר (native persistence ב-Capacitor, LOCAL persistence בווב). פתיחה מחדש
  משחזרת session בלי SMS, מרעננת ID token/claims, ורושמת Push מחדש.
  תקלת רשת/offline לא מוציאה למסך כניסה; מוצג cache אחרון של אותה לקוחה.
  יציאה רק ב-logout ידני, מחיקת חשבון או ביטול/כשל אבטחה אמיתי.
  לא נשמר קוד SMS/סיסמה/token ב-localStorage; נשמר רק metadata לא רגיש.
- שרת Functions כטיוטת staging: פרופיל מטלפון מאומת, קביעת תור עם
  transaction על מקטעי 5 דקות, idempotency נגד שליחה כפולה, מדיניות ביטול,
  רשימת המתנה, סימון הודעות כנקראו, אישור/דחייה/שינוי מנהלת, תזכורות,
  Push FCM/APNs, מחיקת חשבון עם ביטול תורים עתידיים ושחרור נעילות.
- Rules מופרדות: אין קריאת root, לקוחה רואה רק את עצמה, מנהלת לפי
  `admin: true`, כתיבות תורים/נעילות/מכשירים רק מהשרת.
- בדיקות מקומיות שעברו:
  - לקוח/מוקים: 5/5 — OTP, restart בלי SMS, logout/חשבון אחר, admin claim,
    callable retry אחרי token refresh.
  - שרת/domain/push: 10/10 — פרופיל, segments, idempotency, ביטול,
    lead time, המתנה, כפילות/חפיפת תור במוק, FID, payload, זמן ישראל.
  - TypeScript check ובדיקות סטטיות של הפרויקט.
- Firebase Emulator config, seed דמו, יצירת זמינות דמו ובדיקות Rules
  מוכנים להרצה כשיש Java/firebase-tools וסביבת emulator.
- חומרי חנות: תיאור עברית, מילות מפתח, קטגוריה, הערות סקירה, חשבון דמו,
  תוכנית צילומי מסך, Data Safety/Privacy Labels, פרטיות ותנאים כטיוטות.

## מוכן אבל דורש חשבון/מפתח/מכשיר

- Apple Developer Individual על שם אדר (עוסק זעיר), App Store Connect,
  Bundle ID, Push capability, APNs key, חתימה ו-TestFlight.
- Google Play: ניסיון Organization עם D-U-N-S; אם ייתקע, Personal על שם אדר.
  Play App Signing, upload keystore ובדיקות פנימיות/סגורות לפי סוג החשבון.
- Firebase staging `adar-sasi-nail-staging` כבר נוצר: Phone Auth הופעל בלי
  SMS, RTDB ב-`europe-west1` במצב Locked/private, וקבצי Android/iOS חוברו.
  נשארו מספרי בדיקה, SMS region/quota/עלויות, Rules, seed ו-Functions;
  production נפרד בבעלות אדר/העסק יוקם רק אחרי אימות staging.
- העלאת APNs `.p8` ל-Firebase אחרי פתיחת Apple Developer.
- מתן custom claim `admin: true` לאדר בסקריפט המוכן, אחרי כניסת OTP ראשונה.
- `www/assets/firebase-config.js` כבר מצביע ל-staging; הפעלת
  `enabled: true` רק אחרי פריסת Rules/seed/Functions, ואז ממשק הלקוחה
  עובר מה-legacy ל-v2 בלי קריאה/כתיבה למסד ה-legacy.
- בניית AAB/IPA ובדיקות במכשירי Android/iPhone אמיתיים: OTP, persistent
  login אחרי סגירה/restart/עדכון, Push foreground/background/killed,
  הרשאה נדחית, החלפת חשבון, מחיקה, offline.
- צילומי מסך סופיים ממכשירים/סימולטורים עם נתוני דמו, feature graphic,
  כתובות ציבוריות לפרטיות/מחיקה/תמיכה.

## חסום / החלטות שעדיין צריך

- אין כאן Java/Android SDK, לכן לא נוצר APK/AAB.
- אין כאן macOS/Xcode, לכן לא נוצר IPA/Archive ולא נבדק APNs אמיתי.
- RTDB Emulator דורש Java; בלי Java אי אפשר להריץ כאן את בדיקות ה-Rules
  מול emulator אמיתי. הקוד והסקריפטים מוכנים.
- צריך לאשר: מזהה אפליקציה סופי, מדיניות ביטול/איחור/מקדמה, גיל מינימלי,
  פרטי קשר ופרטיות, לוגו/צילומים סופיים, תקציב SMS.
- פאנל הניהול עדיין צריך מיגרציה מלאה לקריאת Functions/Rules של v2 לפני
  production; באפליקציה אדר נכנסת במצב מנהלת להתראות, אבל ניהול היומן
  המלא נשאר בפאנל הווב.
- אין להגיש לחנויות עם ה-legacy root access פעיל. ההגשה רק אחרי staging
  מאומת, החלפת config, בדיקות מכשיר והסרת/ניתוק נתיב ה-legacy מה-bundle.

## סדר הפעלה כשאדר זמינה

1. פתיחת Apple Individual ו-Google Play לפי סוג העוסק.
2. מספרי בדיקה ב-Firebase staging והחלטת Blaze/תקציב SMS.
3. APNs, פריסת Rules/seed/Functions ל-staging והפעלת v2 לפי
   `docs/staging-deploy-checklist.md`.
4. בדיקות emulator ומכשירים אמיתיים, כולל persistent login ו-Push.
5. מיגרציית פאנל ניהול ונתונים, גיבוי, חלון מעבר.
6. צילומים, טפסי פרטיות, TestFlight/Play testing, ואז הגשה.


## עדכון staging חינמי — 2026-12-30

v2 מופעל מול `adar-sasi-nail-staging`, legacy production הוסר מה-bundle,
וה-smoke החי עבר ונוקה. עדיין חסרות בדיקות Push ובנייה במכשירי
Android/iPhone אמיתיים, APNs/חתימות וחשבונות חנות.
