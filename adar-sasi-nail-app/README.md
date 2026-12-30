# Adar Sasi Nail — אפליקציית לקוחות ל-Android ול-iPhone

פרויקט Capacitor שעוטף את ממשק הלקוחות הקיים של Adar Sasi Nail. פאנל הניהול
של אדר **אינו** כלול באפליקציית החנות ונשאר אתר/PWA נפרד.

> **סטטוס:** בסיס native נוצר ומסונכרן, אבל האפליקציה עדיין לא מוכנה להגשה
> לחנויות. לפני פרסום חייבים להשלים אבטחת Firebase, Push native, חשבונות
> מפתח וחתימות, ולבנות/לבדוק במכשירים אמיתיים. ראו
> [`docs/security-plan.md`](docs/security-plan.md),
> [`docs/push-diagnosis.md`](docs/push-diagnosis.md),
> [`docs/push-setup.md`](docs/push-setup.md) ו-
> [`docs/release-checklist.md`](docs/release-checklist.md) ו-
> [`docs/readiness-report.md`](docs/readiness-report.md).

## מה יש כאן

```text
www/                         ממשק הלקוחות (HTML/CSS/JS) + native bridge
android/                     פרויקט Android של Capacitor
ios/                         פרויקט iOS/Xcode של Capacitor
resources/                   אייקון 1024 ו-splash source
firebase/                    מודל נתונים ו-Rules למסלול Spark חינמי
docs/                        תוכנית אבטחה וצ׳קליסט שחרור
store/                       טיוטות מדיניות פרטיות ודף חנות
scripts/check.mjs            בדיקות סטטיות
capacitor.config.json        שם, מזהה אפליקציה והגדרות Capacitor
```

מזהה האפליקציה בטיוטה הוא `com.adarsasinail.app`. יש לאשר אותו לפני יצירת
רשומות בחנויות, כי אחרי פרסום קשה/אי אפשר לשנות אותו.

החלטות מוצר: אדר עוסק זעיר — Apple Individual על שמה, Google Play Organization עם D-U-N-S אם יאושר ואחרת Personal; כניסת לקוחות בשם וטלפון בלבד בלי קוד, עם Anonymous Auth ו-persistent login, במסלול Spark חינמי בלי Blaze ובלי SMS;
ו-Push באמצעות FCM/APNs בלבד. OneSignal הוסר מאפליקציית הלקוחות החדשה
לאחר אבחון כשל ה-Web Push.

## הרצה ובדיקות

דרישות בסיס: Node.js ו-npm. לבניית Android צריך גם JDK ו-Android SDK;
לבניית iOS צריך macOS עם Xcode.

```bash
npm install
npm run check
npx cap sync
```

פתיחה בסביבת הפיתוח:

```bash
npm run open:android   # Android Studio
npm run open:ios       # Xcode, macOS בלבד
```

אחרי שינוי ב-`www/` או בתוספי Capacitor:

```bash
npx cap sync
npm run check
```

## מה נבדק בסביבת Linux הנוכחית

- הותקנו תלויות npm.
- נוצרו פרויקטי `android/` ו-`ios/` באמצעות Capacitor CLI.
- `npx cap sync` מעתיק את `www/` ומזהה את התוספים.
- `npm run check` בודק מבנה, JSON, תחביר JavaScript, היעדר פאנל ניהול
  מה-bundle והיעדר דפוס סיסמת מנהלת בקוד הלקוחות.
- לא בוצעה בניית Gradle/AAB כי אין Java/Android SDK בסביבה.
- לא בוצעה בניית Xcode/Archive כי הסביבה היא Linux ואין Xcode.

התוצאות המדויקות של הריצה האחרונה מתועדות בדיווח המסירה; אין לטעון שהאפליקציה
נבנתה לחנות עד שייווצרו AAB ו-IPA/Archive וייבדקו.

## אבטחה — לא לדלג

שכבת Firebase v2 מופעלת מול `adar-sasi-nail-staging` במסלול החינמי:
Anonymous Auth, שם+טלפון בלי SMS, Rules ו-seed פורסמו ל-staging. נתיב
ה-legacy production הוסר מה-bundle של אפליקציית החנות. ראו
`docs/staging-deploy-checklist.md`. אין להגיש לחנויות לפני בדיקות מכשיר:

1. Firebase Anonymous Auth ללקוחות והרשאת מנהלת נפרדת ב-custom claim; הטלפון אינו מאומת ולכן תור ממתין לאישור אדר.
2. מעבר למודל הנתונים וה-Rules שבתיקיית `firebase/`.
3. קביעה/ביטול תור בכתיבת RTDB אטומית מוגבלת Rules עם נעילות נגד כפילויות ומגבלת בקשות יומית.
4. מחיקת חשבון ומדיניות פרטיות ציבורית.
5. חיבור Push native שכבר הוכן בקוד: FCM לאנדרואיד ו-FCM→APNs לאייפון,
   עם רישום FID אחרי כניסת שם+טלפון ושליחה משרת חינמי אמין בלבד.

לא שונה Firebase production במהלך יצירת הפרויקט.

## קבצי Firebase native שחסרים בכוונה בריפו הציבורי

הקבצים הבאים **אינם** נכללים ב-branch הזה ואינם מועלים ל-GitHub הציבורי:

```text
android/app/google-services.json
ios/App/App/GoogleService-Info.plist
```

הם קבצי תצורת סביבה של פרויקט Firebase staging. אף שאינם מפתחות שרת,
הם נשמרים מחוץ לריפו הציבורי כדי למנוע ערבוב בין staging ל-production
וחשיפה מיותרת של תצורת הפרויקט. ה-`.gitignore` חוסם אותם במפורש.

כדי לבנות מקומית, מורידים את הקבצים מ-Firebase Console של הפרויקט
המתאים (`adar-sasi-nail-staging` לבדיקות) ושמים אותם בנתיבים שלמעלה.
אין להעלות במקומם מפתח שרת, service-account JSON, מפתח APNs `.p8`,
keystore או סיסמאות.

## מה נשאר לפני חנויות

- פתיחת Apple Individual על שם אדר (עוסק זעיר) ו-Google Play Organization עם D-U-N-S או Personal אם ייתקע; תשלום דמי מפתח רק כשאדר זמינה.
- חתימות Android/iOS וגיבוי בטוח של מפתחות.
- העלאת APNs key ל-Firebase; קבצי staging של Android/iOS חוברו מקומית בלבד ואינם בריפו הציבורי.
- אייקונים סופיים, צילומי מסך, feature graphic וטקסטי חנות סופיים.
- מדיניות פרטיות ודף מחיקת חשבון בכתובות ציבוריות.
- בדיקות TestFlight ו-Google Play testing במכשירים אמיתיים.
- הוראות סקירה עם שם וטלפון בדיקה, בלי קוד.

---

## English summary

Capacitor customer app for Adar Sasi Nail on Android and iOS. The admin panel
stays on the web. The native projects and static checks are in place, but the
app is **not store-ready** until Firebase Auth/data separation, transactional
booking, FCM/APNs configuration, developer accounts/signing, store assets, and physical
device builds are completed. Production Firebase was not modified.
