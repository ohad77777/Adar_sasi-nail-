#!/usr/bin/env node
/*
 * Run only against the local Firebase Emulator Suite:
 *   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *   FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9000 \
 *   GCLOUD_PROJECT=demo-adar-sasi-nail node tests/emulator-rules.mjs
 *
 * Creates demo users only. Refuses to run without emulator env vars.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

if (!process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
  console.error('Refusing to run: emulator env vars are required.');
  process.exit(2);
}
const require = createRequire(import.meta.url);
const admin = require('../firebase/functions-draft/node_modules/firebase-admin');
const projectId = process.env.GCLOUD_PROJECT || 'demo-adar-sasi-nail';
admin.initializeApp({
  projectId,
  databaseURL: `https://${projectId}-default-rtdb.firebaseio.com`,
});
const auth = admin.auth();
const db = admin.database();

async function demoUser(uid, phoneNumber, adminClaim = false) {
  try { await auth.deleteUser(uid); } catch {}
  await auth.createUser({ uid, phoneNumber });
  if (adminClaim) await auth.setCustomUserClaims(uid, { admin: true });
  const customToken = await auth.createCustomToken(uid, adminClaim ? { admin: true } : {});
  const response = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );
  const payload = await response.json();
  assert.ok(payload.idToken, `custom-token exchange failed for ${uid}`);
  return payload.idToken;
}

async function rest(path, token, method = 'GET', body) {
  const url = `http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}/${path}.json?ns=${projectId}-default-rtdb${token ? `&auth=${token}` : ''}`;
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return response.status;
}

const customer = await demoUser('demo-customer', '+972501111111');
const other = await demoUser('demo-other', '+972502222222');
const manager = await demoUser('demo-admin', '+972503333333', true);

await db.ref().set({
  public: { business: { name: 'Adar Sasi Nail', timezone: 'Asia/Jerusalem' } },
  users: {
    'demo-customer': { profile: { displayName: 'לקוחת דמו', phoneE164: '+972501111111', createdAt: 'x', updatedAt: 'x' } },
    'demo-other': { profile: { displayName: 'אחרת', phoneE164: '+972502222222', createdAt: 'x', updatedAt: 'x' } },
  },
  appointments: { 'apt-demo': { uid: 'demo-customer', status: 'pending' } },
  scheduleLocks: { '2027-01-01': { segments: { '10:00': 'apt-demo' } } },
});

assert.equal(await rest('public', null), 200, 'public data is readable');
assert.equal(await rest('users/demo-customer/profile', customer), 200, 'owner reads profile');
assert.equal(await rest('users/demo-customer/profile', other), 401, 'other customer cannot read profile');
assert.equal(await rest('users/demo-customer/profile', manager), 200, 'admin reads profile');
assert.equal(await rest('appointments/apt-demo', customer), 200, 'owner reads appointment');
assert.equal(await rest('appointments/apt-demo', other), 401, 'other cannot read appointment');
assert.equal(await rest('scheduleLocks', customer), 401, 'customer cannot read locks');
assert.equal(await rest('appointments/apt-demo/status', customer, 'PUT', 'approved'), 401, 'customer cannot approve own appointment');
assert.equal(await rest('', customer), 401, 'root is never readable');
console.log('Emulator Rules checks passed (9/9).');
process.exit(0);
