import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

function loadClient({ persistedUser = null, admin = false } = {}) {
  const listeners = {};
  const calls = [];
  const storage = new Map();
  const plugin = {
    user: persistedUser,
    async addListener(name, fn) { listeners[name] = fn; return { remove() {} }; },
    async signInAnonymously() {
      calls.push(['signInAnonymously']);
      this.user = { uid: admin ? 'admin-demo' : 'customer-demo', isAnonymous: true };
      return { user: this.user };
    },
    async getCurrentUser() { return { user: this.user }; },
    async getIdToken({ forceRefresh }) { calls.push(['getIdToken', forceRefresh]); return { token: 'demo-id-token' }; },
    async getIdTokenResult() { return { claims: admin ? { admin: true } : {} }; },
    async signOut() { this.user = null; calls.push(['signOut']); },
    async deleteUser() { this.user = null; calls.push(['deleteUser']); },
  };
  globalThis.window = globalThis;
  globalThis.localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'ios',
    Plugins: { FirebaseAuthentication: plugin },
  };
  globalThis.ADAR_FIREBASE_V2_CONFIG = {
    enabled: true,
    environment: 'staging',
    firebaseConfig: {
      apiKey: 'demo', authDomain: 'demo.firebaseapp.com',
      databaseURL: 'https://demo-default-rtdb.firebaseio.com',
      projectId: 'demo-adar', appId: 'demo',
    },
    emulators: { enabled: false },
  };
  const path = require.resolve('../www/assets/firebase-v2.js');
  delete require.cache[path];
  const client = require(path);
  return { client, plugin, calls, storage };
}

function mockDatabase(handler) {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const request = { url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined };
    requests.push(request);
    const result = handler(request);
    return {
      ok: result?.ok !== false,
      status: result?.status || 200,
      json: async () => result?.body ?? null,
    };
  };
  return requests;
}

test('name + Israeli phone validation, no OTP API', () => {
  const { client } = loadClient();
  assert.equal(client.normalizeIsraeliPhone('050-123-4567'), '+972501234567');
  assert.equal(client.validateDisplayName('  לקוחת   בדיקה '), 'לקוחת בדיקה');
  assert.throws(() => client.normalizeIsraeliPhone('123'), /לא תקין/);
  assert.equal(client.sendOtp, undefined);
  assert.equal(client.confirmOtp, undefined);
});

test('anonymous name+phone login persists across restart without SMS', async () => {
  const first = loadClient();
  const requests = mockDatabase((request) => {
    if (request.method === 'GET' && request.url.includes('/profile.json')) return { body: null };
    return { body: request.body };
  });
  await first.client.init();
  const user = await first.client.signInWithNamePhone('לקוחת בדיקה', '0501234567');
  assert.equal(user.uid, 'customer-demo');
  assert.equal(user.phoneNumber, '+972501234567');
  const profileWrite = requests.find((r) => r.method === 'PUT' && r.url.includes('/profile.json'));
  assert.equal(profileWrite.body.phoneVerified, false);
  assert.equal(profileWrite.body.authProvider, 'anonymous');
  assert.equal(profileWrite.body.role, 'customer');
  assert.ok(!first.storage.get('adarV2SessionMeta').includes('demo-id-token'));

  const reopened = loadClient({ persistedUser: first.plugin.user });
  reopened.storage.set('adarV2SessionMeta', first.storage.get('adarV2SessionMeta'));
  const restored = await reopened.client.refreshSession({ forceRefresh: true });
  assert.equal(restored.uid, 'customer-demo');
  assert.equal(reopened.calls.filter(([name]) => name === 'signInAnonymously').length, 0);
});

test('manual logout clears session; next login gets a fresh anonymous UID flow', async () => {
  const { client, plugin, storage } = loadClient({
    persistedUser: { uid: 'customer-demo', isAnonymous: true },
  });
  mockDatabase(() => ({ body: null }));
  await client.refreshSession();
  await client.signOut();
  assert.equal(plugin.user, null);
  assert.equal(storage.get('adarV2SessionMeta'), undefined);
  const next = await client.signInWithNamePhone('לקוחה אחרת', '0507654321');
  assert.equal(next.uid, 'customer-demo');
});

test('admin claim only controls admin push registration', async () => {
  const { client } = loadClient({
    persistedUser: { uid: 'admin-demo', isAnonymous: true },
    admin: true,
  });
  const requests = mockDatabase(() => ({ body: {} }));
  const user = await client.refreshSession({ forceRefresh: true });
  assert.equal(user.isAdmin, true);
  const result = await client.registerPushDevice({
    role: 'customer', deviceId: 'device-1', installationId: 'fid-demo-123456', platform: 'ios',
  });
  assert.equal(result.role, 'admin');
  assert.ok(requests.some((r) => r.url.includes('/users/admin-demo/devices/device-1.json') && r.body.role === 'customer'));
  assert.ok(requests.some((r) => r.url.includes('/adminDevices/admin-demo/device-1.json') && r.body.role === 'admin'));
});

test('customer cannot create admin device by claiming admin role', async () => {
  const { client } = loadClient({
    persistedUser: { uid: 'customer-demo', isAnonymous: true },
  });
  const requests = mockDatabase(() => ({ body: {} }));
  const result = await client.registerPushDevice({
    role: 'admin', deviceId: 'device-1', installationId: 'fid-demo-123456', platform: 'android',
  });
  assert.equal(result.role, 'customer');
  assert.ok(!requests.some((r) => r.url.includes('/adminDevices/')));
});

test('free booking uses one atomic multi-path update with locks and daily rate', async () => {
  const { client } = loadClient({
    persistedUser: { uid: 'customer-demo', isAnonymous: true },
  });
  const requests = mockDatabase((request) => {
    if (request.url.includes('/public.json')) {
      return { body: {
        services: { gel: { name: 'לק ג׳ל', durationMinutes: 60, priceIls: 120, active: true } },
        availability: { '2027-01-10': { startTimes: { '10:00': true } } },
        business: { cancellationHours: 24 },
      } };
    }
    if (request.url.includes('/profile.json')) {
      return { body: { displayName: 'לקוחת בדיקה', phoneE164: '+972501234567' } };
    }
    return { body: null };
  });
  const result = await client.createBooking({
    serviceId: 'gel', date: '2027-01-10', time: '10:00', idempotencyKey: 'booking-demo-1',
  });
  assert.equal(result.status, 'pending');
  const patch = requests.find((r) => r.method === 'PATCH');
  assert.ok(patch);
  assert.equal(patch.body['appointments/booking-demo-1'].phoneVerified, false);
  assert.equal(Object.keys(patch.body).filter((k) => k.startsWith('scheduleLocks/')).length, 12);
  assert.equal(Object.values(patch.body).find((v) => v && v.count === 1).count, 1);
  assert.ok(patch.body['adminNotifications/booking-demo-1']);
});
