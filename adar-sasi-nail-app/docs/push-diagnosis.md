# אבחון Push קיים — OneSignal/Web Push

תאריך בדיקה: 2026-12-30. הבדיקה נעשתה מהקוד המקומי בלבד, בלי גישה
ל-OneSignal, Firebase, Render או production ובלי חשיפת מזהים/סודות.

## מסקנה

אין צורך להמשיך לתקן את שרשרת ה-Web Push כבסיס לאפליקציית החנות.
הארכיטקטורה שנבחרה היא **Firebase Cloud Messaging native**:

- Android: FCM.
- iPhone: FCM מעל APNs, עם APNs Authentication Key שהועלה ל-Firebase.
- רישום מכשיר באמצעות Firebase Installation ID (FID), לא OneSignal
  Subscription ID ולא APNs token גולמי.
- שליחה רק מ-Cloud Functions באמצעות Firebase Admin SDK.
- פאנל הניהול נשאר ווב/PWA, אבל אירועי תור עוברים דרך Functions; הדפדפן
  אינו שולח Push ישירות ואינו מחזיק מפתח שליחה.

## ממצאים מאומתים מהקוד

### 1. ה-Service Worker של OneSignal לא מוגדר במקום שה-SDK מחפש

באתר GitHub Pages האפליקציה נמצאת תחת תת־נתיב של הדומיין, לא בשורש
הדומיין. בקוד הלקוחות והניהול `OneSignal.init()` כולל רק App ID,
`notifyButton` ו-`allowLocalhostAsSecureOrigin`; אין
`serviceWorkerPath` ואין `serviceWorkerParam.scope`.

לפי תיעוד OneSignal Custom Code, בלי שני הפרמטרים האלה ה-Web SDK מחפש
`OneSignalSDKWorker.js` בשורש הדומיין. אם הקובץ אינו שם, רישום ה-Service
Worker נכשל. בנוסף, שם הקובץ בריפו הישן הוא `OneSignalSDKWorker.JS`
עם סיומת באותיות גדולות, בעוד הנתיב הצפוי מסתיים ב-`.js`; בשרתים
רגישים לאותיות זה נתיב אחר.

מקור: https://documentation.onesignal.com/docs/en/web-push-custom-code-setup

### 2. שני Service Workers מתחרים על אותו scope

גם `index.html` וגם `admin.html` רושמים ידנית את `sw.js` בלי scope
מפורש. זהו ה-PWA worker של האתר. OneSignal צריך worker נפרד ו-scope
שאינו מתנגש עם worker ששולט בדפים. בקוד אין הפרדה כזו, ולכן גם אם
הקובץ היה נמצא, הרישומים עלולים להחליף זה את זה או להיכשל לפי סדר
הטעינה וה-cache.

### 3. מזהה מנוי אחד לכל לקוחה/מנהלת, בלי מודל מכשירים

הקוד שומר `onesignalPlayers/{clientId}` ו-`onesignalPlayers/admin`
עם `playerId` יחיד. כניסה ממכשיר/דפדפן נוסף דורסת את הקודם. אין:

- רשימת מכשירים למשתמש;
- platform/app version/last seen;
- טיפול בשינוי Subscription ID אחרי רישום ראשון;
- ניקוי מנוי לא תקף לפי תשובת השרת;
- הפרדה בין מכשיר לקוחה למכשיר מנהלת מעבר למפתח `admin` יחיד.

### 4. הדפדפן מבקש מהשרת לשלוח, אבל מתעלם מכשל

`sendPushToAdmin`, `sendPushToClient`, `sendPushToAll` ו-`sendReminder`
קוראים לשרת Render מהדפדפן, אך אינם בודקים `response.ok`, אינם קוראים
גוף תשובה ואינם שומרים delivery status. חלקם מדפיסים הצלחה ל-console
מיד אחרי `fetch`, גם אם השרת החזיר 4xx/5xx. לכן מהממשק אי אפשר לדעת
אם ההודעה התקבלה ב-OneSignal, נדחתה, או שהשרת היה כבוי/ב-cold start.

בנוסף, נקודות הקצה נקראות בלי אימות משתמש מהלקוח. זה גם סיכון אבטחה
וגם מקשה על rate limiting, audit ומניעת שליחות כפולות.

### 5. תזכורות תלויות בפאנל ניהול פתוח

`checkAndSendReminders()` רץ ב-`setInterval` בתוך `admin.html`.
אם פאנל הניהול סגור, הטלפון/מחשב ישן, הדפדפן חוסם timers או האינטרנט
מנותק — לא נשלחת תזכורת. הקוד גם מסמן `reminder24Sent` /
`reminder1hSent` בלי לוודא שהשליחה הצליחה, כך שכשל חד־פעמי עלול
למנוע ניסיון נוסף.

### 6. אין idempotency, inbox או deep link אמין

אין מפתח אירוע ייחודי שמונע כפילות, אין רישום delivery לכל מכשיר,
והודעות בתוך האפליקציה (`db.ntf`) אינן קשורות לתוצאת ה-Push.
לחיצה על התראה ב-`sw.js` פותחת `/`, לא את מסך התור הספציפי; בנתיב
GitHub Pages זה אפילו עלול לפתוח את שורש הדומיין ולא את האפליקציה.

### 7. מגבלות iOS Web Push לא מטופלות במפורש

ב-iPhone, Web Push דורש בין היתר התקנת PWA למסך הבית ותנאי Safari
מתאימים. הקוד אינו בודק/מסביר מצב זה ואינו מציג חלופה. זו אינה בהכרח
הסיבה היחידה לכשל, אבל היא הופכת Web Push לבחירה חלשה במיוחד עבור
לקוחות iPhone. אפליקציה native עם APNs מסירה את התלות הזו.

## דברים שחייבים לבדוק בקונסולות לפני סגירת האבחון הישן

אלה אינם מאומתים מהקוד:

1. **OneSignal:** האם ה-App ID בקוד שייך לאפליקציה הנכונה; האם Web
   platform מוגדר לאותו origin/path; האם יש subscriptions פעילים;
   מה סטטוס delivery/errors בהודעות האחרונות.
2. **Render:** האם שירות `adar-push` פעיל, מה ה-health/logs, האם
   משתני הסביבה של OneSignal קיימים, והאם הבקשות מהאתר מגיעות בכלל.
   לא לשלוח מפתחות בצ׳אט.
3. **Firebase:** האם Rules מאפשרים את הקריאות/כתיבות של
   `onesignalPlayers`, והאם נרשמו שגיאות permission.
4. **דפדפן/מכשיר בדיקה:** הרשאת notifications, PWA מותקנת ב-iOS,
   Service Worker פעיל, ו-Subscription ID זהה לזה ששמור ב-DB.

## מה הוחלף בפרויקט החדש

- הוסר `@capacitor/push-notifications`, שמחזיר APNs token גולמי ב-iOS.
- נוסף `@capacitor-firebase/messaging` 9.x, שמחזיר FID לשתי הפלטפורמות.
- הופעל FID ב-Android וב-iOS; auto-init כבוי כדי לרשום רק אחרי כניסה
  מאומתת ב-SMS ולמנוע רישום מחדש אחרי logout.
- נוצרו ערוצי Android לתורים ולתזכורות.
- הלקוח מעביר FID ל-Callable Function מאומתת; השרת שומר מכשירים לפי
  משתמש, מנקה targets לא תקפים ושולח אירועים ותזכורות.
- לחיצה על Push פותחת את מסך התורים ואת התור הספציפי כאשר הוא זמין.

ההגדרות שעדיין דורשות חשבונות וקבצים מ-Firebase/Apple מפורטות ב-
[`push-setup.md`](push-setup.md).
