import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMulticastMessage,
  isInvalidTargetError,
  targetHash,
  validateDeviceRegistration,
  type StoredDevice,
} from './push';

const device: StoredDevice = {
  uid: 'user-1',
  role: 'customer',
  deviceId: 'device-123456',
  targetType: 'fid',
  installationId: 'fid-example-123456',
  platform: 'ios',
  createdAt: '2026-12-30T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
  lastSeenAt: '2026-12-30T00:00:00.000Z',
};

test('validates FID device registration', () => {
  const result = validateDeviceRegistration({
    deviceId: 'device-123456',
    targetType: 'fid',
    installationId: 'fid-example-123456',
    platform: 'android',
  });
  assert.equal(result.installationId, 'fid-example-123456');
  assert.throws(() => validateDeviceRegistration({ deviceId: 'x', platform: 'ios' }));
});

test('builds high-priority FCM/APNs appointment payload with deep link', () => {
  const message = buildMulticastMessage([device], {
    eventType: 'appointment_approved',
    title: 'התור אושר',
    body: 'לק ג׳ל · 2027-01-01 בשעה 10:00',
    appointmentId: 'apt-1',
    idempotencyKey: 'apt-1:approved:v1',
  }, new Date('2026-12-30T00:00:00.000Z')) as any;
  assert.deepEqual(message.fids, ['fid-example-123456']);
  assert.equal(message.android.priority, 'high');
  assert.equal(message.android.notification.channelId, 'appointments');
  assert.equal(message.apns.headers['apns-priority'], '10');
  assert.equal(message.data.deepLink, 'adarsasinail://appointments/apt-1');
  assert.equal(message.data.page, 'm');
});

test('classifies only dead-target errors for cleanup', () => {
  assert.equal(isInvalidTargetError('messaging/installation-id-not-registered'), true);
  assert.equal(isInvalidTargetError('messaging/registration-token-not-registered'), true);
  assert.equal(isInvalidTargetError('messaging/internal-error'), false);
  assert.equal(targetHash('abc').length, 64);
});

import { jerusalemDateTimeToEpoch } from './time';

test('converts Asia/Jerusalem winter and summer times', () => {
  assert.equal(new Date(jerusalemDateTimeToEpoch('2026-01-15', '10:00')).toISOString(), '2026-01-15T08:00:00.000Z');
  assert.equal(new Date(jerusalemDateTimeToEpoch('2026-07-15', '10:00')).toISOString(), '2026-07-15T07:00:00.000Z');
});
