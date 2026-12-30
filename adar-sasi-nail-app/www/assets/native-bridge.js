/*
 * Adar Sasi Nail — Capacitor native bridge.
 *
 * Push architecture:
 * - @capacitor-firebase/messaging returns a Firebase Installation ID (FID)
 *   on Android and iOS. FCM delivers on Android and through APNs on iOS.
 * - FCM auto-init is disabled in the native projects. registerPush() is
 *   called only after name + phone sign-in creates/restores the anonymous UID.
 * - The FID is uploaded through window.AdarPushBackend, which the secure
 *   Firebase v2 layer provides (Rules-limited RTDB write on Spark). Until that layer is connected,
 *   the latest registration is kept in a local outbox and retried when a
 *   backend adapter appears. It is never written to the legacy shared DB.
 */
(function () {
  'use strict';

  var cap = window.Capacitor || null;
  var plugins = (cap && cap.Plugins) || {};
  var isNative = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  var platform = cap && typeof cap.getPlatform === 'function' ? cap.getPlatform() : 'web';
  var listenersReady = false;
  var registrationWaiters = [];
  var CHANNELS = [
    {
      id: 'appointments',
      name: 'עדכוני תורים',
      description: 'אישור, ביטול ושינוי של תורים',
      importance: 4,
      visibility: 0,
      vibration: true
    },
    {
      id: 'reminders',
      name: 'תזכורות לתורים',
      description: 'תזכורת לפני תור שנקבע',
      importance: 4,
      visibility: 0,
      vibration: true
    },
    {
      id: 'general',
      name: 'הודעות מהעסק',
      description: 'עדכונים כלליים מאדר',
      importance: 3,
      visibility: 0,
      vibration: true
    }
  ];

  function plugin(name) {
    return plugins[name] || null;
  }

  function dispatch(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail: detail }));
    } catch (e) { /* Native features must never break booking. */ }
  }

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function storageSet(key, value) {
    try {
      if (value === null || value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (e) { /* Storage may be unavailable. */ }
  }

  function deviceId() {
    var existing = storageGet('adarPushDeviceId');
    if (existing) return existing;
    var id;
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      id = window.crypto.randomUUID();
    } else {
      id = 'device-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14);
    }
    storageSet('adarPushDeviceId', id);
    return id;
  }

  function appVersion() {
    var meta = document.querySelector('meta[name="adar-app-version"]');
    return meta && meta.content ? meta.content : '0.1.0';
  }

  function registrationPayload(installationId, role) {
    return {
      role: role === 'admin' ? 'admin' : 'customer',
      deviceId: deviceId(),
      targetType: 'fid',
      installationId: installationId,
      platform: platform,
      appVersion: appVersion(),
      locale: navigator.language || 'he-IL',
      timezone: (Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem')
    };
  }

  async function uploadRegistration(payload) {
    storageSet('adarPendingPushRegistration', JSON.stringify(payload));
    var backend = window.AdarPushBackend;
    if (!backend || typeof backend.registerDevice !== 'function') {
      dispatch('adar:push-registration-pending', payload);
      return { status: 'pending-backend', payload: payload };
    }
    await backend.registerDevice(payload);
    storageSet('adarPendingPushRegistration', null);
    storageSet('adarRegisteredPushInstallationId', payload.installationId);
    dispatch('adar:push-registered', payload);
    return { status: 'registered', payload: payload };
  }

  async function flushPendingRegistration() {
    var raw = storageGet('adarPendingPushRegistration');
    if (!raw) return { status: 'nothing-pending' };
    try {
      return await uploadRegistration(JSON.parse(raw));
    } catch (error) {
      dispatch('adar:push-registration-error', { error: String(error && error.message || error) });
      return { status: 'pending-backend', error: String(error && error.message || error) };
    }
  }

  function resolveRegistrationWaiters(result) {
    var waiters = registrationWaiters.splice(0);
    waiters.forEach(function (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(result);
    });
  }

  function notificationData(notification) {
    var data = notification && notification.data;
    if (!data) return {};
    if (typeof data === 'string') {
      try { return JSON.parse(data); } catch (e) { return {}; }
    }
    return data;
  }

  function openAppointmentFromPush(data) {
    if (!data) return;
    var page = data.page || (data.appointmentId ? 'm' : null);
    if (page && typeof window.go === 'function') window.go(page);
    if (data.appointmentId) {
      dispatch('adar:open-appointment', { appointmentId: String(data.appointmentId), data: data });
      // Legacy customer data uses numeric IDs. The v2 UI listens for the
      // event above and opens its own appointment record by string ID.
      var numericId = Number(data.appointmentId);
      if (Number.isInteger(numericId) && typeof window.shDt === 'function') {
        setTimeout(function () { window.shDt(numericId); }, 250);
      }
    }
  }

  async function setupChrome() {
    if (!isNative) return;
    var statusBar = plugin('StatusBar');
    if (statusBar) {
      try {
        if (statusBar.setStyle) await statusBar.setStyle({ style: 'DARK' });
        if (statusBar.setBackgroundColor) await statusBar.setBackgroundColor({ color: '#0a0a0a' });
      } catch (e) { /* Non-fatal. */ }
    }
    var splash = plugin('SplashScreen');
    if (splash && splash.hide) {
      try { await splash.hide(); } catch (e) { /* Non-fatal. */ }
    }
  }

  function setupBackButton() {
    var app = plugin('App');
    if (!isNative || !app || !app.addListener) return;
    app.addListener('backButton', function (event) {
      var lightbox = document.querySelector('.lb.sh');
      if (lightbox) {
        lightbox.classList.remove('sh');
        return;
      }
      var modal = document.querySelector('.md.sh');
      if (modal) {
        modal.classList.remove('sh');
        return;
      }
      var home = document.getElementById('pgH');
      if (home && !home.classList.contains('on') && typeof window.go === 'function') {
        window.go('h');
        return;
      }
      if (event && event.canGoBack && window.history.length > 1) {
        window.history.back();
        return;
      }
      if (platform === 'android' && app.exitApp) app.exitApp();
    });
  }

  async function createChannels(messaging) {
    if (platform !== 'android' || !messaging.createChannel) return;
    for (var i = 0; i < CHANNELS.length; i += 1) {
      try { await messaging.createChannel(CHANNELS[i]); } catch (e) { /* Channel may already exist. */ }
    }
  }

  function setupPushListeners(messaging) {
    if (listenersReady || !messaging || !messaging.addListener) return;
    listenersReady = true;

    messaging.addListener('registered', function (event) {
      var installationId = event && event.installationId ? String(event.installationId) : '';
      if (!installationId) return;
      var payload = registrationPayload(installationId, storageGet('adarPushRole') || 'customer');
      uploadRegistration(payload)
        .then(resolveRegistrationWaiters)
        .catch(function (error) {
          var result = { status: 'pending-backend', payload: payload, error: String(error && error.message || error) };
          dispatch('adar:push-registration-error', result);
          resolveRegistrationWaiters(result);
        });
    });

    messaging.addListener('unregistered', function (event) {
      var installationId = event && event.installationId ? String(event.installationId) : '';
      storageSet('adarRegisteredPushInstallationId', null);
      storageSet('adarPendingPushRegistration', null);
      dispatch('adar:push-unregistered', { installationId: installationId, deviceId: deviceId(), platform: platform });
    });

    messaging.addListener('notificationReceived', function (event) {
      var notification = event && event.notification ? event.notification : {};
      dispatch('adar:push-received', notification);
      if (platform === 'ios' && notification.id && messaging.completeNotification) {
        messaging.completeNotification({ id: notification.id }).catch(function () {});
      }
      if (typeof window.chR === 'function') window.chR();
    });

    messaging.addListener('notificationActionPerformed', function (event) {
      var notification = event && event.notification ? event.notification : {};
      var data = notificationData(notification);
      dispatch('adar:push-action', { actionId: event && event.actionId, notification: notification, data: data });
      openAppointmentFromPush(data);
    });
  }

  async function registerPush(options) {
    storageSet('adarPushRole', options && options.role === 'admin' ? 'admin' : 'customer');
    if (!isNative) return { status: 'web', platform: platform };
    var messaging = plugin('FirebaseMessaging');
    if (!messaging) return { status: 'unavailable', platform: platform };

    setupPushListeners(messaging);
    await createChannels(messaging);

    if (messaging.isAvailable) {
      var availability = await messaging.isAvailable();
      if (availability && availability.isAvailable === false) {
        return { status: 'unavailable', platform: platform, reason: 'google-play-services' };
      }
    }

    var permission = await messaging.checkPermissions();
    if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') {
      permission = await messaging.requestPermissions();
    }
    if (permission.receive !== 'granted') {
      return { status: permission.receive || 'denied', platform: platform };
    }

    var resultPromise = new Promise(function (resolve) {
      var waiter = { resolve: resolve, timer: null };
      waiter.timer = setTimeout(function () {
        registrationWaiters = registrationWaiters.filter(function (item) { return item !== waiter; });
        resolve({ status: 'registration-timeout', platform: platform });
      }, 15000);
      registrationWaiters.push(waiter);
    });

    await messaging.register();
    return resultPromise;
  }

  async function unregisterPush() {
    var payload = {
      role: storageGet('adarPushRole') === 'admin' ? 'admin' : 'customer',
      deviceId: deviceId(),
      installationId: storageGet('adarRegisteredPushInstallationId') || undefined,
      platform: platform
    };
    var backend = window.AdarPushBackend;
    if (backend && typeof backend.unregisterDevice === 'function') {
      try { await backend.unregisterDevice(payload); } catch (e) { /* Continue local unregister. */ }
    }
    storageSet('adarPendingPushRegistration', null);
    if (!isNative) return { status: 'web', platform: platform };
    var messaging = plugin('FirebaseMessaging');
    if (!messaging) return { status: 'unavailable', platform: platform };
    setupPushListeners(messaging);
    await messaging.unregister();
    return { status: 'unregistered', platform: platform };
  }

  window.AdarNative = {
    isNative: isNative,
    platform: platform,
    deviceId: deviceId,
    registerPush: registerPush,
    unregisterPush: unregisterPush,
    flushPendingPushRegistration: flushPendingRegistration,
    openAppointmentFromPush: openAppointmentFromPush
  };

  document.addEventListener('DOMContentLoaded', function () {
    setupChrome();
    setupBackButton();
    var messaging = plugin('FirebaseMessaging');
    if (isNative && messaging) setupPushListeners(messaging);
  });

  window.addEventListener('adar:push-backend-ready', function () {
    flushPendingRegistration();
  });
})();
