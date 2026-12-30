import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertIsraeliE164,
  canCustomerCancel,
  idempotencyRecordId,
  normalizeDisplayName,
  segments,
  validateBookingLead,
  validateWaitlistWindow,
} from './domain';

test('profile validation derives phone from verified token shape', () => {
  assert.equal(normalizeDisplayName('  לקוחה   לדוגמה '), 'לקוחה לדוגמה');
  assert.equal(assertIsraeliE164('+972501234567'), '+972501234567');
  assert.throws(() => assertIsraeliE164('0501234567'));
  assert.throws(() => normalizeDisplayName('<script>'));
});

test('booking segments prevent overlap and midnight crossing', () => {
  assert.deepEqual(segments('10:00', 60), [
    '10:00', '10:05', '10:10', '10:15', '10:20', '10:25',
    '10:30', '10:35', '10:40', '10:45', '10:50', '10:55',
  ]);
  assert.throws(() => segments('23:30', 60), /midnight/);
  assert.throws(() => segments('10:03', 60), /Invalid time/);
});

test('idempotency record is stable per user and request', () => {
  assert.equal(idempotencyRecordId('u1', 'key'), idempotencyRecordId('u1', 'key'));
  assert.notEqual(idempotencyRecordId('u1', 'key'), idempotencyRecordId('u2', 'key'));
});

test('cancellation policy and booking lead time', () => {
  const now = Date.parse('2027-01-01T10:00:00Z');
  assert.equal(canCustomerCancel(now + 25 * 3600_000, now, 24, 'approved').allowed, true);
  assert.equal(canCustomerCancel(now + 23 * 3600_000, now, 24, 'approved').allowed, false);
  assert.equal(canCustomerCancel(now + 72 * 3600_000, now, 24, 'completed').allowed, false);
  assert.doesNotThrow(() => validateBookingLead(now + 31 * 60_000, now, 30));
  assert.throws(() => validateBookingLead(now + 10 * 60_000, now, 30));
});

test('waitlist window validation', () => {
  assert.doesNotThrow(() => validateWaitlistWindow('10:00', '12:00'));
  assert.throws(() => validateWaitlistWindow('12:00', '10:00'));
});

test('mock end-to-end booking contract: duplicate request and slot conflict', () => {
  const locks = new Set<string>();
  const requests = new Map<string, string>();
  const book = (uid: string, key: string, time: string) => {
    const record = idempotencyRecordId(uid, key);
    if (requests.has(record)) return { appointmentId: requests.get(record), duplicate: true };
    const wanted = segments(time, 60);
    if (wanted.some((segment) => locks.has(segment))) throw new Error('already-exists');
    wanted.forEach((segment) => locks.add(segment));
    const appointmentId = `apt-${requests.size + 1}`;
    requests.set(record, appointmentId);
    return { appointmentId, duplicate: false };
  };
  assert.equal(book('u1', 'same-key', '10:00').appointmentId, 'apt-1');
  assert.equal(book('u1', 'same-key', '10:00').duplicate, true);
  assert.throws(() => book('u2', 'other-key', '10:30'), /already-exists/);
  assert.equal(book('u2', 'later-key', '11:00').appointmentId, 'apt-2');
});
