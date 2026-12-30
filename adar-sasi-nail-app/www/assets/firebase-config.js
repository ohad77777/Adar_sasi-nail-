/*
 * Firebase staging configuration for the secure v2 layer.
 *
 * Native Android/iOS use android/app/google-services.json and
 * ios/App/App/GoogleService-Info.plist respectively. The values below point
 * the shared web layer at the same staging project. No Web app has been
 * registered in the local native files, so appId is intentionally empty.
 * Native Android/iOS use their exact registered app IDs from the files
 * above; do not substitute a guessed or placeholder Web appId.
 *
 * Free Spark plan: Anonymous Auth + name/phone profile, no SMS/OTP and no
 * Blaze/Cloud Functions. Anonymous Auth is enabled, Phone/SMS is disabled,
 * Rules are deployed, and public staging data is seeded, so v2 is enabled.
 * The store bundle contains no legacy production database configuration or
 * root read/write path.
 *
 * Firebase client config values identify the project and are not server
 * secrets. Never put service-account keys, APNs keys, or passwords here.
 */
window.ADAR_FIREBASE_V2_CONFIG = {
  enabled: true,
  environment: 'staging',
  plan: 'spark-free',
  authMode: 'anonymous-name-phone',
  firebaseConfig: {
    "apiKey": "AIzaSyDbzeOiOAlLNg3K_r-Okx-FAJwlTQeMukM",
    "authDomain": "adar-sasi-nail-staging.firebaseapp.com",
    "databaseURL": "https://adar-sasi-nail-staging-default-rtdb.europe-west1.firebasedatabase.app",
    "projectId": "adar-sasi-nail-staging",
    "storageBucket": "adar-sasi-nail-staging.firebasestorage.app",
    "messagingSenderId": "219465581630",
    "appId": ""
  },
  emulators: {
    enabled: false,
    host: '127.0.0.1',
    authPort: 9099,
    databasePort: 9000,
    functionsPort: 5001
  }
};
