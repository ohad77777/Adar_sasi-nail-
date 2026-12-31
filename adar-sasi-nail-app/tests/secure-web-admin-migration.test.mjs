import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { migrateLegacyExport } from '../firebase/scripts/migrate-legacy-export.mjs';

const require = createRequire(import.meta.url);
const core = require('../admin/admin-core.js');

function syntheticLegacy() {
  return {
    admin: {
      user: 'synthetic-user', pass: 'synthetic-password', biz: 'Adar Sasi Nail',
      phone: '050-0000000', instagram: '', tiktok: '', facebook: '', logo: null, cH: 24,
    },
    svcs: {
      0: { id: 1, name: 'טיפול דמו', dur: 60, price: 100, color: '#d4af37', img: null, on: 1 },
      1: { id: 1, name: 'כפילות דמו', dur: 60, price: 100, color: '#ffffff', img: null, on: 1 },
    },
    gal: [{ id: 1, img: 'assets/images/gallery/gallery-1.jpg', cap: 'דמו' }],
    openSlots: { '2027-01-10': { '09:00': true, '10:30': true, bad: true }, invalid: { '09:00': true } },
    bl: ['2027-01-11'],
    cls: [{ id: 7, name: 'לקוחת דמו סינתטית', phone: '050-0000007', created: '2026-01-01T00:00:00.000Z' }],
    apts: [
      { id: 1, cid: 7, sid: 1, sn: 'טיפול דמו', date: '2027-01-10', time: '09:00', dur: 60, price: 100, st: 'confirmed', notes: 'synthetic', created: '2026-01-01T00:00:00.000Z' },
      { id: 2, cid: 7, sid: 1, sn: 'טיפול דמו', date: '2027-01-10', time: '09:30', dur: 60, price: 100, st: 'pending', created: '2026-01-01T00:00:00.000Z' },
      { id: 3, cid: 7, sid: 1, sn: 'טיפול דמו', date: '2026-01-10', time: '09:00', dur: 60, price: 100, st: 'confirmed', created: '2026-01-01T00:00:00.000Z' },
      { id: 4, cid: 99, sid: 1, sn: 'טיפול דמו', date: 'bad', time: '99:99', dur: 60, price: 100, st: 'mystery', created: '2026-01-01T00:00:00.000Z' },
    ],
    waitlist: [
      { id: 1, cid: 7, sid: 1, sn: 'טיפול דמו', date: '2027-01-10', timeFrom: '09:00', timeTo: '12:00', st: 'pending', created: '2026-01-01T00:00:00.000Z' },
      { id: 2, cid: 7, sid: 1, sn: 'טיפול דמו', date: '2026-01-10', timeFrom: '09:00', timeTo: '12:00', st: 'pending', created: '2026-01-01T00:00:00.000Z' },
    ],
    ntf: [{ id: 1, cid: 7, msg: 'הודעת דמו', time: '2026-01-01T00:00:00.000Z', read: 0 }],
  };
}

test('legacy migration is local, deterministic, and omits credentials/private report data', () => {
  const options = { today: '2027-01-01', importedAt: '2027-01-01T00:00:00.000Z' };
  const first = migrateLegacyExport(syntheticLegacy(), options);
  const second = migrateLegacyExport(syntheticLegacy(), options);
  assert.deepEqual(first, second);
  assert.equal(first.target.public.business.name, 'Adar Sasi Nail');
  assert.equal(first.target.public.business.user, undefined);
  assert.equal(first.target.public.business.pass, undefined);
  assert.equal(first.report.counts.services, 1);
  assert.equal(first.report.counts.appointments, 1);
  assert.equal(first.report.counts.legacyAppointments, 3);
  assert.equal(first.report.counts.waitlist, 1);
  assert.equal(first.report.counts.legacyWaitlist, 1);
  assert.equal(first.report.counts.legacyNotifications, 1);
  assert.equal(first.target.appointments['legacy-apt-1'].status, 'approved');
  assert.equal(first.target.appointments['legacy-apt-1'].uid, 'legacy-7');
  assert.equal(Object.keys(first.target.scheduleLocks).length, 12);
  assert.equal(Object.keys(first.target.occupiedSlots).length, 12);
  assert.equal(first.target.public.availability['2027-01-11'].blocked, true);
  const reportText = JSON.stringify(first.report);
  assert.doesNotMatch(reportText, /לקוחת דמו סינתטית|050-0000007|synthetic-password|synthetic-user/);
  assert.ok(first.report.warnings.some((warning) => warning.code === 'duplicate-id'));
  assert.ok(first.report.warnings.some((warning) => warning.code === 'appointment-lock-conflict-archived'));
});

test('admin appointment updates keep canonical, mirror, locks, occupancy, and notifications consistent', () => {
  const appointment = {
    id: 'apt-demo', uid: 'customer-demo', displayName: 'לקוחת דמו', phoneE164: '+972500000001',
    serviceId: 'service-1', serviceName: 'טיפול דמו', durationMinutes: 60, priceIls: 100,
    date: '2027-01-10', time: '09:00', status: 'pending', lockKeys: core.segmentKeys('2027-01-10', '09:00', 60),
    createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
  };
  const approved = core.buildAppointmentStatusUpdates({
    appointment, status: 'approved', nowIso: '2027-01-02T00:00:00.000Z', adminUid: 'admin-demo',
  });
  assert.equal(approved['appointments/apt-demo'].status, 'approved');
  assert.equal(approved['users/customer-demo/appointments/apt-demo'].status, 'approved');
  assert.equal(Object.keys(approved).filter((key) => key.startsWith('scheduleLocks/')).length, 12);
  assert.equal(Object.keys(approved).filter((key) => key.startsWith('occupiedSlots/')).length, 12);
  assert.ok(Object.keys(approved).some((key) => key.startsWith('users/customer-demo/notifications/')));
  assert.ok(Object.keys(approved).some((key) => key.startsWith('adminNotifications/')));

  const legacyCancelled = core.buildAppointmentStatusUpdates({
    appointment: { ...appointment, id: 'legacy-apt-1', uid: 'legacy-7' },
    status: 'cancelled', nowIso: '2027-01-02T00:00:00.000Z', adminUid: 'admin-demo',
  });
  assert.equal(Object.values(legacyCancelled).filter((value) => value === null).length, 24);
  assert.ok(!Object.keys(legacyCancelled).some((key) => key.startsWith('users/legacy-7/')));
});

test('admin waitlist approval creates an approved appointment and broadcast targets only new profiles', () => {
  const updates = core.buildWaitlistDecisionUpdates({
    item: {
      id: 'wait-demo', uid: 'customer-demo', displayName: 'לקוחת דמו', phoneE164: '+972500000001',
      serviceId: 'service-1', serviceName: 'טיפול דמו', date: '2027-01-10', timeFrom: '09:00', timeTo: '12:00',
      status: 'pending', createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
    },
    decision: 'approved',
    service: { id: 'service-1', name: 'טיפול דמו', durationMinutes: 60, priceIls: 100 },
    date: '2027-01-10', time: '10:30', nowIso: '2027-01-02T00:00:00.000Z', adminUid: 'admin-demo',
  });
  assert.equal(updates['waitlist/wait-demo'].status, 'approved');
  assert.equal(updates['appointments/waitlist-wait-demo'].status, 'approved');
  assert.equal(updates['users/customer-demo/appointments/waitlist-wait-demo'].time, '10:30');
  assert.equal(Object.keys(updates).filter((key) => key.startsWith('scheduleLocks/')).length, 12);

  const broadcast = core.buildBroadcastUpdates({
    users: {
      one: { profile: { displayName: 'אחת' } },
      two: { profile: { displayName: 'שתיים' } },
      empty: {},
    },
    title: 'עדכון', body: 'הודעת דמו', nowIso: '2027-01-02T00:00:00.000Z', broadcastId: 'broadcast-demo',
  });
  assert.equal(broadcast.recipients, 2);
  assert.ok(broadcast.updates['users/one/notifications/broadcast-demo']);
  assert.ok(broadcast.updates['adminNotifications/broadcast-demo']);
});

test('admin helpers normalize availability and search new plus legacy clients', () => {
  assert.deepEqual(core.normalizeAvailability({ blocked: false, startTimesText: '10:30, 09:00, 09:00' }), {
    blocked: false, startTimes: { '09:00': true, '10:30': true },
  });
  assert.throws(() => core.normalizeAvailability({ blocked: false, startTimesText: '25:00' }), /לא תקינה/);
  const rows = core.clientRows({
    users: { u1: { profile: { displayName: 'לקוחה חדשה', phoneE164: '+972500000001' }, appointments: { a: {} } } },
    legacyClients: { l1: { displayName: 'לקוחת עבר', phone: '050-0000002', appointmentCount: 3 } },
  });
  assert.equal(rows.length, 2);
  assert.equal(core.filterClients(rows, '0000002').length, 1);
  assert.equal(core.filterClients(rows, 'חדשה')[0].source, 'new');
});

test('target rules are identical, root-closed, legacy-admin-only, and credential-free', () => {
  const draft = readFileSync(new URL('../firebase/database.rules.draft.json', import.meta.url), 'utf8');
  const target = readFileSync(new URL('../docs/live-db-security/target-after-migration.rules.json', import.meta.url), 'utf8');
  assert.equal(draft, target);
  const rules = JSON.parse(target).rules;
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
  assert.equal(rules.public['.read'], true);
  assert.match(rules.public['.write'], /auth\.token\.admin === true/);
  assert.equal(rules.public.business.pass['.validate'], false);
  assert.match(rules.users['.read'], /auth\.token\.admin === true/);
  for (const node of ['legacyClients', 'legacyAppointments', 'legacyWaitlist', 'legacyNotifications']) {
    assert.match(rules[node]['.read'], /auth\.token\.admin === true/);
    assert.match(rules[node]['.write'], /auth\.token\.admin === true/);
  }
  assert.equal(rules.occupiedSlots['.read'], true);
  assert.match(rules.appointments.$appointmentId['.validate'], /legacy-/);
});

test('full admin panel is claim-gated, demo-capable, and stores no admin password', () => {
  const html = readFileSync(new URL('../admin/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../admin/admin.js', import.meta.url), 'utf8');
  assert.match(html, /data-tab="appointments"/);
  assert.match(html, /data-tab="waitlist"/);
  assert.match(html, /data-tab="clients"/);
  assert.match(html, /data-tab="availability"/);
  assert.match(html, /data-tab="broadcast"/);
  assert.match(js, /signInAnonymously/);
  assert.match(js, /claims\.admin === true/);
  assert.match(js, /demoMode/);
  assert.doesNotMatch(js, /localStorage|admin\.pass|db\.ref\('\/'\)\.set|signInWithPhoneNumber|OneSignal/);
});
