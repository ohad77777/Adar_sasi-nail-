/*
 * Adar Sasi Nail — secure Firebase v2 client.
 *
 * Free Spark plan: Firebase Anonymous Auth owns a persistent UID on the
 * device. The customer enters only name + phone; the phone is NOT verified
 * and no SMS/OTP is sent. RTDB Rules scope every record to that UID.
 * Push registration is stored under the UID; sending Push still requires a
 * trusted free server (never a service-account key in the client).
 *
 * The layer is disabled until assets/firebase-config.js points at Adar's
 * staging project. It never falls back to the legacy shared-root database.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root || {});
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AdarFirebaseV2 = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  var state = {
    config: null,
    app: null,
    auth: null,
    database: null,
    functions: null,
    pendingProfile: null,
    nativeListenersReady: false,
    authListeners: []
  };

  function normalizeIsraeliPhone(input) {
    var raw = String(input || '').trim().replace(/[\s().-]/g, '');
    if (raw.indexOf('00') === 0) raw = '+' + raw.slice(2);
    if (/^0\d{8,9}$/.test(raw)) raw = '+972' + raw.slice(1);
    if (/^972\d{8,9}$/.test(raw)) raw = '+' + raw;
    if (!/^\+972\d{8,9}$/.test(raw)) {
      throw new Error('מספר הטלפון לא תקין. הזיני מספר ישראלי, למשל 050-1234567.');
    }
    return raw;
  }

  function isNative() {
    return !!(root.Capacitor && typeof root.Capacitor.isNativePlatform === 'function' &&
      root.Capacitor.isNativePlatform());
  }

  function nativeAuthPlugin() {
    return root.Capacitor && root.Capacitor.Plugins &&
      root.Capacitor.Plugins.FirebaseAuthentication;
  }

  function config() {
    return state.config || root.ADAR_FIREBASE_V2_CONFIG || { enabled: false };
  }

  function isEnabled() {
    var cfg = config();
    return !!(cfg.enabled && cfg.firebaseConfig && cfg.firebaseConfig.projectId &&
      cfg.firebaseConfig.databaseURL && cfg.firebaseConfig.apiKey);
  }

  function assertEnabled() {
    if (!isEnabled()) {
      throw new Error('הכניסה המאובטחת עדיין לא חוברה לסביבת staging.');
    }
  }

  function friendlyError(error) {
    var code = String(error && (error.code || error.message) || error || '');
    var messages = [
      ['invalid-phone-number', 'מספר הטלפון לא תקין.'],
      ['missing-phone-number', 'חסר מספר טלפון.'],
      ['too-many-requests', 'נשלחו יותר מדי בקשות. חכי כמה דקות ונסי שוב.'],
      ['network-request-failed', 'אין חיבור לאינטרנט. בדקי את החיבור ונסי שוב.'],
      ['already-exists', 'השעה הזו נתפסה הרגע. בחרי שעה אחרת.'],
      ['operation-not-allowed', 'הכניסה עדיין לא הופעלה ב-Firebase staging.'],
      ['failed-precondition', 'אי אפשר להשלים את הפעולה במצב הנוכחי.'],
      ['permission-denied', 'אין הרשאה לבצע את הפעולה.'],
      ['unauthenticated', 'צריך להתחבר מחדש.']
    ];
    for (var i = 0; i < messages.length; i += 1) {
      if (code.indexOf(messages[i][0]) !== -1) return new Error(messages[i][1]);
    }
    return error instanceof Error ? error : new Error(code || 'משהו השתבש. נסי שוב.');
  }

  var SESSION_CACHE_KEY = 'adarV2SessionMeta';
  function storage() {
    try { return root.localStorage || null; } catch (e) { return null; }
  }
  function cacheSessionMeta(user) {
    var store = storage();
    if (!store) return;
    if (!user) { store.removeItem(SESSION_CACHE_KEY); return; }
    // Metadata only: never cache ID tokens or passwords.
    store.setItem(SESSION_CACHE_KEY, JSON.stringify({
      uid: user.uid,
      phoneNumber: user.phoneNumber || null,
      displayName: user.displayName || null,
      isAdmin: !!user.isAdmin,
      lastSeenAt: new Date().toISOString()
    }));
  }
  function cachedSessionMeta() {
    var store = storage();
    if (!store) return null;
    try { return JSON.parse(store.getItem(SESSION_CACHE_KEY) || 'null'); }
    catch (e) { return null; }
  }

  function emitAuth(user) {
    state.authListeners.slice().forEach(function (listener) {
      try { listener(user); } catch (e) { /* UI listener errors are isolated. */ }
    });
    if (root.dispatchEvent && typeof CustomEvent !== 'undefined') {
      root.dispatchEvent(new CustomEvent('adar:auth-state', { detail: { user: user } }));
    }
  }

  function publicUser(user, claims) {
    if (!user) return null;
    return {
      uid: user.uid,
      phoneNumber: user.phoneNumber || null,
      displayName: user.displayName || null,
      isAdmin: !!(claims && claims.admin === true)
    };
  }

  async function init(overrideConfig) {
    if (overrideConfig) state.config = overrideConfig;
    if (!isEnabled()) return { enabled: false };
    var cfg = config();

    if (isNative()) {
      var plugin = nativeAuthPlugin();
      if (!plugin) throw new Error('תוסף Firebase Authentication לא נטען באפליקציה.');
      if (cfg.emulators && cfg.emulators.enabled && plugin.useEmulator) {
        await plugin.useEmulator({
          host: cfg.emulators.host || '127.0.0.1',
          port: cfg.emulators.authPort || 9099
        });
      }
      if (!state.nativeListenersReady && plugin.addListener) {
        state.nativeListenersReady = true;
        plugin.addListener('authStateChange', function (event) {
          emitAuth(publicUser(event && event.user));
        });
      }
      return { enabled: true, native: true };
    }

    if (!root.firebase || !root.firebase.initializeApp || !root.firebase.auth) {
      throw new Error('Firebase Auth לא נטען בדפדפן.');
    }
    if (!state.app) {
      try { state.app = root.firebase.app('adar-v2'); }
      catch (e) { state.app = root.firebase.initializeApp(cfg.firebaseConfig, 'adar-v2'); }
      state.auth = state.app.auth();
      state.database = state.app.database();
      state.functions = typeof state.app.functions === 'function'
        ? state.app.functions(cfg.functionsRegion || 'europe-west1')
        : null;
      await state.auth.setPersistence(root.firebase.auth.Auth.Persistence.LOCAL);
      if (cfg.emulators && cfg.emulators.enabled) {
        state.auth.useEmulator('http://' + (cfg.emulators.host || '127.0.0.1') + ':' + (cfg.emulators.authPort || 9099));
        state.database.useEmulator(cfg.emulators.host || '127.0.0.1', cfg.emulators.databasePort || 9000);
        if (state.functions) state.functions.useEmulator(cfg.emulators.host || '127.0.0.1', cfg.emulators.functionsPort || 5001);
      }
      state.auth.onAuthStateChanged(function (user) { emitAuth(publicUser(user)); });
    }
    return { enabled: true, native: false };
  }

  function onAuthStateChanged(listener) {
    state.authListeners.push(listener);
    return function () {
      state.authListeners = state.authListeners.filter(function (item) { return item !== listener; });
    };
  }

  async function getIdToken(forceRefresh) {
    assertEnabled();
    await init();
    if (isNative()) {
      var result = await nativeAuthPlugin().getIdToken({ forceRefresh: !!forceRefresh });
      return result && result.token;
    }
    var user = state.auth && state.auth.currentUser;
    if (!user) throw new Error('unauthenticated');
    return user.getIdToken(!!forceRefresh);
  }

  async function getClaims(forceRefresh) {
    assertEnabled();
    await init();
    if (isNative()) {
      var plugin = nativeAuthPlugin();
      if (plugin.getIdTokenResult) {
        var result = await plugin.getIdTokenResult({ forceRefresh: !!forceRefresh });
        return (result && result.claims) || {};
      }
      return {};
    }
    var user = state.auth && state.auth.currentUser;
    if (!user) return {};
    var tokenResult = await user.getIdTokenResult(!!forceRefresh);
    return tokenResult.claims || {};
  }

  async function currentUser() {
    if (!isEnabled()) return null;
    await init();
    var user = null;
    if (isNative()) {
      var result = await nativeAuthPlugin().getCurrentUser();
      user = result && result.user;
    } else {
      user = state.auth && state.auth.currentUser;
      if (!user) {
        user = await new Promise(function (resolve) {
          var done = false;
          var unsubscribe = state.auth.onAuthStateChanged(function (value) {
            if (!done) { done = true; unsubscribe(); resolve(value); }
          });
          setTimeout(function () { if (!done) { done = true; unsubscribe(); resolve(null); } }, 3000);
        });
      }
    }
    if (!user) return null;
    var session = publicUser(user, await getClaims(false).catch(function () { return {}; }));
    cacheSessionMeta(session);
    return session;
  }

  async function refreshSession(options) {
    if (!isEnabled()) return null;
    await init();
    var attempts = options && options.attempts ? options.attempts : 3;
    var lastError = null;
    for (var attempt = 0; attempt < attempts; attempt += 1) {
      try {
        var user = await currentUser();
        if (!user) {
          if (attempt < attempts - 1) await new Promise(function (resolve) { setTimeout(resolve, 350 * (attempt + 1)); });
          continue;
        }
        // Force-refresh on app resume/startup so admin claims and revoked
        // sessions are noticed, while Firebase keeps the refresh token in
        // native secure storage / browser LOCAL persistence.
        try {
          await getIdToken(!!(options && options.forceRefresh));
          user = publicUser(user, await getClaims(!!(options && options.forceRefresh)));
          cacheSessionMeta(user);
        } catch (tokenError) {
          // Offline is not a logout. Keep the locally persisted session and
          // let data calls retry when connectivity returns.
          user.offline = true;
        }
        return user;
      } catch (error) {
        lastError = error;
        await new Promise(function (resolve) { setTimeout(resolve, 350 * (attempt + 1)); });
      }
    }
    if (lastError) throw friendlyError(lastError);
    cacheSessionMeta(null);
    return null;
  }

  function validateDisplayName(name) {
    var value = String(name || '').trim().replace(/\s+/g, ' ');
    if (value.length < 2 || value.length > 80) throw new Error('הזיני שם מלא.');
    return value;
  }

  async function signInWithNamePhone(nameInput, phoneInput) {
    assertEnabled();
    await init();
    var displayName = validateDisplayName(nameInput);
    var phone = normalizeIsraeliPhone(phoneInput);
    state.pendingProfile = { displayName: displayName, phoneE164: phone };
    try {
      var existing = await currentUser().catch(function () { return null; });
      var user = existing;
      if (!user) {
        var result;
        if (isNative()) {
          result = await nativeAuthPlugin().signInAnonymously();
          user = publicUser(result && result.user, await getClaims(true).catch(function () { return {}; }));
        } else {
          var credential = await state.auth.signInAnonymously();
          user = publicUser(credential && credential.user, await getClaims(true).catch(function () { return {}; }));
        }
      }
      if (!user || !user.uid) throw new Error('unauthenticated');
      user.displayName = displayName;
      user.phoneNumber = phone;
      var previous = cachedSessionMeta();
      if (previous && previous.uid !== user.uid && root.AdarNative && root.AdarNative.unregisterPush) {
        try { await root.AdarNative.unregisterPush(); } catch (e) { /* New registration reassigns device. */ }
      }
      await upsertProfile(displayName, phone);
      cacheSessionMeta(user);
      emitAuth(user);
      return user;
    } catch (error) {
      throw friendlyError(error);
    }
  }

  async function signOut() {
    if (!isEnabled()) return;
    await init();
    if (window.AdarNative && window.AdarNative.unregisterPush) {
      try { await window.AdarNative.unregisterPush(); } catch (e) { /* Continue sign-out. */ }
    }
    if (isNative()) await nativeAuthPlugin().signOut();
    else if (state.auth) await state.auth.signOut();
    cacheSessionMeta(null);
    state.pendingProfile = null;
    emitAuth(null);
  }

  function databaseUrl(path) {
    var cfg = config();
    var clean = String(path || '').replace(/^\/+|\/+$/g, '');
    if (cfg.emulators && cfg.emulators.enabled) {
      return 'http://' + (cfg.emulators.host || '127.0.0.1') + ':' +
        (cfg.emulators.databasePort || 9000) + '/' + clean + '.json?ns=' +
        encodeURIComponent(cfg.firebaseConfig.projectId + '-default-rtdb');
    }
    return String(cfg.firebaseConfig.databaseURL || '').replace(/\/$/, '') + '/' + clean + '.json';
  }

  async function databaseRequest(method, path, body) {
    assertEnabled();
    await init();
    var token = await getIdToken(false).catch(function () { return null; });
    var url = databaseUrl(path);
    if (token) url += (url.indexOf('?') === -1 ? '?' : '&') + 'auth=' + encodeURIComponent(token);
    var response = await fetch(url, {
      method: method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    var payload = await response.json().catch(function () { return null; });
    if (!response.ok) {
      var error = new Error(response.status === 401 || response.status === 403 ? 'permission-denied' : 'database-request-failed');
      error.status = response.status;
      throw friendlyError(error);
    }
    return payload;
  }

  async function readPath(path) {
    if (!isNative() && state.database && state.auth && state.auth.currentUser) {
      await init();
      var snap = await state.database.ref(path).once('value');
      return snap.val();
    }
    return databaseRequest('GET', path);
  }

  function writePath(path, value) { return databaseRequest('PUT', path, value); }
  function deletePath(path) { return databaseRequest('DELETE', path); }
  function multiPathUpdate(updates) { return databaseRequest('PATCH', '', updates); }
  async function multiPathUpdateWithOccupancyFallback(updates) {
    try {
      return await multiPathUpdate(updates);
    } catch (error) {
      var keys = Object.keys(updates).filter(function (key) { return key.indexOf('occupiedSlots/') === 0; });
      if (!keys.length || String(error && error.message).indexOf('הרשאה') === -1) throw error;
      // Staging may still have the previous Rules until the updated file is
      // published there. scheduleLocks remain authoritative, so retry the
      // same atomic update without the display-only occupancy mirror.
      var retry = Object.assign({}, updates);
      keys.forEach(function (key) { delete retry[key]; });
      return multiPathUpdate(retry);
    }
  }

  function nowIso() { return new Date().toISOString(); }
  function safeId(value, fallbackPrefix) {
    var id = String(value || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
    if (id) return id;
    if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
    return fallbackPrefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  async function upsertProfile(displayName, phoneInput) {
    var user = await currentUser();
    if (!user) throw new Error('unauthenticated');
    var pending = state.pendingProfile || {};
    var name = validateDisplayName(displayName || pending.displayName || user.displayName);
    var phone = normalizeIsraeliPhone(phoneInput || pending.phoneE164 || user.phoneNumber);
    var existing = await readPath('users/' + user.uid + '/profile').catch(function () { return null; });
    var profile = {
      displayName: name,
      phoneE164: phone,
      phoneVerified: false,
      authProvider: 'anonymous',
      role: 'customer',
      createdAt: existing && existing.createdAt ? existing.createdAt : nowIso(),
      updatedAt: nowIso()
    };
    await writePath('users/' + user.uid + '/profile', profile);
    state.pendingProfile = { displayName: name, phoneE164: phone };
    return profile;
  }

  async function loadCustomerData() {
    var user = await currentUser();
    if (!user) throw new Error('unauthenticated');
    var values = await Promise.all([
      readPath('public'),
      readPath('users/' + user.uid + '/profile'),
      readPath('users/' + user.uid + '/appointments'),
      readPath('users/' + user.uid + '/waitlist'),
      readPath('users/' + user.uid + '/notifications'),
      readPath('occupiedSlots').catch(function () { return {}; })
    ]);
    if (values[1]) {
      user.displayName = values[1].displayName || user.displayName;
      user.phoneNumber = values[1].phoneE164 || user.phoneNumber;
      cacheSessionMeta(user);
    }
    return {
      user: user,
      publicData: values[0] || {},
      profile: values[1],
      appointments: values[2] || {},
      waitlist: values[3] || {},
      notifications: values[4] || {},
      occupiedSlots: values[5] || {}
    };
  }

  function segmentKeys(date, time, durationMinutes) {
    var parts = String(time).split(':').map(Number);
    var start = parts[0] * 60 + parts[1];
    var keys = [];
    for (var offset = 0; offset < durationMinutes; offset += 5) {
      var minute = start + offset;
      keys.push(date + '_' + String(Math.floor(minute / 60)).padStart(2, '0') + '-' + String(minute % 60).padStart(2, '0'));
    }
    return keys;
  }

  async function createBooking(data) {
    var user = await currentUser();
    if (!user) throw new Error('unauthenticated');
    var appointmentId = safeId(data && data.idempotencyKey, 'apt');
    var existing = await readPath('users/' + user.uid + '/appointments/' + appointmentId).catch(function () { return null; });
    if (existing) return { appointmentId: appointmentId, status: existing.status };
    var publicData = await readPath('public');
    var service = publicData && publicData.services && publicData.services[data.serviceId];
    if (!service || service.active === false) throw new Error('הטיפול לא זמין.');
    var availability = publicData.availability && publicData.availability[data.date];
    if (!availability || availability.blocked || !availability.startTimes || availability.startTimes[data.time] !== true) {
      throw new Error('השעה לא זמינה.');
    }
    var profile = await readPath('users/' + user.uid + '/profile');
    if (!profile) throw new Error('צריך להשלים שם וטלפון לפני קביעת תור.');
    var duration = Number(service.durationMinutes);
    var locks = segmentKeys(data.date, data.time, duration);
    var createdAt = nowIso();
    var appointment = {
      uid: user.uid,
      displayName: profile.displayName,
      phoneE164: profile.phoneE164,
      phoneVerified: false,
      serviceId: String(data.serviceId),
      serviceName: String(service.name || ''),
      durationMinutes: duration,
      priceIls: Number(service.priceIls || 0),
      date: String(data.date),
      time: String(data.time),
      status: 'pending',
      notes: String(data.notes || '').slice(0, 500),
      hasArt: !!data.hasArt,
      hasExtension: !!data.hasExtension,
      extensionCount: Number(data.extensionCount || 0),
      lockKeys: locks,
      createdAt: createdAt,
      updatedAt: createdAt
    };
    var day = createdAt.slice(0, 10);
    var ratePath = 'users/' + user.uid + '/bookingRate/' + day;
    var rate = await readPath(ratePath).catch(function () { return null; });
    var updates = {};
    updates['appointments/' + appointmentId] = appointment;
    updates['users/' + user.uid + '/appointments/' + appointmentId] = appointment;
    updates[ratePath] = { count: Number(rate && rate.count || 0) + 1, lastAt: createdAt };
    updates['adminNotifications/' + appointmentId] = {
      type: 'booking-created', appointmentId: appointmentId, uid: user.uid,
      title: 'בקשת תור חדשה', body: profile.displayName + ' · ' + data.date + ' ' + data.time,
      createdAt: createdAt, read: false
    };
    locks.forEach(function (key) {
      updates['scheduleLocks/' + key] = {
        uid: user.uid, appointmentId: appointmentId, date: data.date, time: data.time,
        status: 'pending', createdAt: createdAt
      };
      updates['occupiedSlots/' + key] = true;
    });
    try {
      await multiPathUpdateWithOccupancyFallback(updates);
    } catch (error) {
      throw new Error('השעה הזו נתפסה הרגע או שהגעת למגבלת בקשות היום. בחרי שעה אחרת או נסי מחר.');
    }
    return { appointmentId: appointmentId, status: 'pending' };
  }

  async function cancelBooking(data) {
    var user = await currentUser();
    var id = safeId(data && data.appointmentId, 'apt');
    var appointment = await readPath('users/' + user.uid + '/appointments/' + id);
    if (!appointment) throw new Error('התור לא נמצא.');
    if (appointment.status === 'cancelled') return { appointmentId: id, status: 'cancelled' };
    var startsAt = new Date(appointment.date + 'T' + appointment.time + ':00');
    var publicData = await readPath('public').catch(function () { return {}; });
    var cancellationHours = Number(publicData && publicData.business && publicData.business.cancellationHours || 24);
    if (startsAt.getTime() - Date.now() < cancellationHours * 3600000) {
      throw new Error('לא ניתן לבטל פחות מ-' + cancellationHours + ' שעות לפני התור.');
    }
    var updated = Object.assign({}, appointment, { status: 'cancelled', updatedAt: nowIso() });
    var updates = {};
    updates['appointments/' + id] = updated;
    updates['users/' + user.uid + '/appointments/' + id] = updated;
    (appointment.lockKeys || []).forEach(function (key) {
      updates['scheduleLocks/' + key] = null;
      updates['occupiedSlots/' + key] = null;
    });
    updates['adminNotifications/cancel-' + id] = {
      type: 'booking-cancelled', appointmentId: id, uid: user.uid,
      title: 'תור בוטל', body: appointment.displayName + ' · ' + appointment.date + ' ' + appointment.time,
      createdAt: nowIso(), read: false
    };
    await multiPathUpdateWithOccupancyFallback(updates);
    return { appointmentId: id, status: 'cancelled' };
  }

  async function createWaitlist(data) {
    var user = await currentUser();
    var publicData = await readPath('public');
    var service = publicData && publicData.services && publicData.services[data.serviceId];
    var profile = await readPath('users/' + user.uid + '/profile');
    if (!service || !profile) throw new Error('הטיפול או הפרופיל לא זמינים.');
    var id = safeId(data.idempotencyKey, 'wait');
    var item = {
      uid: user.uid, displayName: profile.displayName, phoneE164: profile.phoneE164, phoneVerified: false,
      serviceId: String(data.serviceId), serviceName: String(service.name || ''),
      date: String(data.date), timeFrom: String(data.timeFrom || ''), timeTo: String(data.timeTo || ''),
      notes: String(data.notes || '').slice(0, 500), status: 'pending', createdAt: nowIso(), updatedAt: nowIso()
    };
    var updates = {};
    updates['waitlist/' + id] = item;
    updates['users/' + user.uid + '/waitlist/' + id] = item;
    updates['adminNotifications/waitlist-' + id] = {
      type: 'waitlist-created', appointmentId: '', uid: user.uid,
      title: 'בקשת רשימת המתנה חדשה',
      body: profile.displayName + ' · ' + item.serviceName + ' · ' + item.date,
      createdAt: item.createdAt, read: false
    };
    await multiPathUpdate(updates);
    return { waitlistId: id, status: 'pending' };
  }

  async function cancelWaitlist(data) {
    var user = await currentUser();
    var id = safeId(data && data.waitlistId, 'wait');
    var item = await readPath('users/' + user.uid + '/waitlist/' + id);
    if (!item) return { waitlistId: id, status: 'cancelled' };
    var updated = Object.assign({}, item, { status: 'cancelled', updatedAt: nowIso() });
    var updates = {};
    updates['waitlist/' + id] = updated;
    updates['users/' + user.uid + '/waitlist/' + id] = updated;
    updates['adminNotifications/waitlist-cancel-' + id] = {
      type: 'waitlist-cancelled', appointmentId: '', uid: user.uid,
      title: 'בקשת המתנה בוטלה',
      body: (item.displayName || 'לקוחה') + ' · ' + (item.serviceName || '') + ' · ' + item.date,
      createdAt: nowIso(), read: false
    };
    await multiPathUpdate(updates);
    return { waitlistId: id, status: 'cancelled' };
  }

  async function markMyNotificationsRead() {
    var user = await currentUser();
    var notifications = await readPath('users/' + user.uid + '/notifications') || {};
    var updates = {};
    Object.keys(notifications).forEach(function (id) {
      if (!notifications[id].read) updates['users/' + user.uid + '/notifications/' + id + '/read'] = true;
    });
    if (Object.keys(updates).length) await multiPathUpdate(updates);
    return { updated: Object.keys(updates).length };
  }

  async function registerPushDevice(payload) {
    var user = await currentUser();
    if (!user) throw new Error('unauthenticated');
    var deviceId = safeId(payload && payload.deviceId, 'device');
    var device = {
      deviceId: deviceId,
      targetType: 'fid',
      installationId: String(payload.installationId || ''),
      platform: String(payload.platform || 'web'),
      appVersion: String(payload.appVersion || ''),
      locale: String(payload.locale || 'he-IL'),
      timezone: String(payload.timezone || 'Asia/Jerusalem'),
      role: 'customer',
      updatedAt: nowIso()
    };
    if (!device.installationId) throw new Error('חסר מזהה התקנה להתראות.');
    await writePath('users/' + user.uid + '/devices/' + deviceId, device);
    if (user.isAdmin) {
      // Admin is only the server-issued custom claim. A client-supplied
      // role can never create this record because Rules require the claim.
      await writePath('adminDevices/' + user.uid + '/' + deviceId,
        Object.assign({}, device, { role: 'admin' }));
    }
    return { status: 'registered', role: user.isAdmin ? 'admin' : 'customer' };
  }

  async function unregisterPushDevice(payload) {
    var user = await currentUser().catch(function () { return null; });
    if (!user) return { status: 'signed-out' };
    var deviceId = safeId(payload && payload.deviceId, 'device');
    var updates = {};
    updates['users/' + user.uid + '/devices/' + deviceId] = null;
    if (user.isAdmin) updates['adminDevices/' + user.uid + '/' + deviceId] = null;
    await multiPathUpdate(updates).catch(function () { return null; });
    return { status: 'unregistered' };
  }

  async function callFunction(name, data) {
    // Compatibility shim for the UI. On the free Spark plan these are
    // Rules-limited RTDB writes, not paid Cloud Functions.
    var handlers = {
      upsertMyProfile: function () { return upsertProfile(data.displayName, data.phoneE164); },
      createBooking: function () { return createBooking(data || {}); },
      cancelBooking: function () { return cancelBooking(data || {}); },
      createWaitlist: function () { return createWaitlist(data || {}); },
      cancelWaitlist: function () { return cancelWaitlist(data || {}); },
      markMyNotificationsRead: function () { return markMyNotificationsRead(); },
      registerPushDevice: function () { return registerPushDevice(data || {}); },
      unregisterPushDevice: function () { return unregisterPushDevice(data || {}); },
      deleteMyAccount: function () { return deleteMyAccount(); }
    };
    if (!handlers[name]) throw new Error('הפעולה לא זמינה במסלול החינמי.');
    try { return await handlers[name](); } catch (error) { throw friendlyError(error); }
  }

  function installPushBackend() {
    root.AdarPushBackend = {
      registerDevice: function (payload) { return registerPushDevice(payload); },
      unregisterDevice: function (payload) { return unregisterPushDevice(payload); }
    };
    if (root.dispatchEvent && typeof CustomEvent !== 'undefined') {
      root.dispatchEvent(new CustomEvent('adar:push-backend-ready'));
    }
  }

  async function registerPushForSession(user) {
    installPushBackend();
    if (!user || !root.AdarNative || !root.AdarNative.registerPush) return { status: 'web' };
    return root.AdarNative.registerPush({ role: user.isAdmin ? 'admin' : 'customer' });
  }

  async function deleteMyAccount() {
    var user = await currentUser();
    if (!user) return { deleted: true };
    var data = await loadCustomerData().catch(function () { return { appointments: {}, waitlist: {} }; });
    var updates = {};
    Object.keys(data.appointments || {}).forEach(function (id) {
      var appointment = data.appointments[id];
      updates['appointments/' + id] = null;
      (appointment.lockKeys || []).forEach(function (key) {
        updates['scheduleLocks/' + key] = null;
        updates['occupiedSlots/' + key] = null;
      });
    });
    Object.keys(data.waitlist || {}).forEach(function (id) { updates['waitlist/' + id] = null; });
    updates['users/' + user.uid] = null;
    if (user.isAdmin) updates['adminDevices/' + user.uid] = null;
    await multiPathUpdateWithOccupancyFallback(updates);
    if (root.AdarNative && root.AdarNative.unregisterPush) {
      try { await root.AdarNative.unregisterPush(); } catch (e) { /* Continue deletion. */ }
    }
    try {
      if (isNative() && nativeAuthPlugin().deleteUser) await nativeAuthPlugin().deleteUser();
      else if (!isNative() && state.auth && state.auth.currentUser) await state.auth.currentUser.delete();
      else if (isNative()) await nativeAuthPlugin().signOut();
    } catch (e) {
      if (isNative()) await nativeAuthPlugin().signOut().catch(function () {});
      else if (state.auth) await state.auth.signOut().catch(function () {});
    }
    cacheSessionMeta(null);
    state.pendingProfile = null;
    emitAuth(null);
    return { deleted: true };
  }


  return {
    normalizeIsraeliPhone: normalizeIsraeliPhone,
    validateDisplayName: validateDisplayName,
    friendlyError: friendlyError,
    isEnabled: isEnabled,
    isNative: isNative,
    init: init,
    onAuthStateChanged: onAuthStateChanged,
    currentUser: currentUser,
    refreshSession: refreshSession,
    cachedSessionMeta: cachedSessionMeta,
    signInWithNamePhone: signInWithNamePhone,
    signOut: signOut,
    getIdToken: getIdToken,
    getClaims: getClaims,
    callFunction: callFunction,
    readPath: readPath,
    upsertProfile: upsertProfile,
    loadCustomerData: loadCustomerData,
    installPushBackend: installPushBackend,
    registerPushForSession: registerPushForSession,
    deleteMyAccount: deleteMyAccount,
    createBooking: createBooking,
    cancelBooking: cancelBooking,
    registerPushDevice: registerPushDevice,
    unregisterPushDevice: unregisterPushDevice,
    _state: state
  };
});
