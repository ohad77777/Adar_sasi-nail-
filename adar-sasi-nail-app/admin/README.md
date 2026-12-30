# פאנל ניהול תמונות — Adar Sasi Nail

פאנל ווב נפרד, לא חלק מחבילת החנות (`www` של Capacitor). הוא מאפשר לאדר להעלות/למחוק תמונות גלריה עם כיתוב ולעדכן תמונת טיפול במסלול Firebase Spark חינמי.

## איך זה עובד

- כניסה: Firebase Anonymous Auth, בלי SMS. החיבור נשמר במכשיר.
- הרשאה: רק משתמש עם custom claim `admin: true` רואה את כלי הניהול, וה-Rules דוחים כתיבה ל-`public` בלי ה-claim.
- דחיסה: התמונה מוקטנת עד 1200px, מומרת ל-JPEG ומוגבלת ל-data URL של עד 350,000 תווים לפני שמירה ב-RTDB.
- שמירה: `public/gallery/{pushId}` ו-`public/services/{serviceId}/imageUrl`.
- לקוחות קוראים את `public` בלבד; תמונות מיובאות ראשוניות נמצאות כנכסים דחוסים תחת `www/assets/images/`.

## פרסום

יש לפרסם את `admin/` יחד עם `www/assets/firebase-config.js` באותו מבנה יחסי, למשל GitHub Pages מה-branch או Firebase Hosting staging. הפאנל טוען את הקונפיג מ-`../www/assets/firebase-config.js`. לפני שימוש ב-staging יש לפרסם את `firebase/database.rules.draft.json` ולזרוע/לעדכן את `public` מה-seed.

## מתן הרשאת מנהלת לאדר

1. אדר פותחת את הפאנל ולוחצת "כניסה אנונימית".
2. הפאנל מציג את ה-UID שלה; היא שולחת אותו לאוהד. לא לתת admin לפי מספר טלפון לא מאומת.
3. בעל הפרויקט מריץ dry-run ואז apply עם Application Default Credentials:

```bash
cd firebase/functions-draft && npm install
cd ../..
FIREBASE_PROJECT_ID=adar-sasi-nail-staging node firebase/scripts/set-admin-claim.mjs --uid ADAR_UID
FIREBASE_PROJECT_ID=adar-sasi-nail-staging node firebase/scripts/set-admin-claim.mjs --uid ADAR_UID --apply
```

4. אדר לוחצת "רענון הרשאה" בפאנל, בלי להתנתק.
