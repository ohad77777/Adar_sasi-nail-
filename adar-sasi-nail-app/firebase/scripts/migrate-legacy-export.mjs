#!/usr/bin/env node
/*
 * Local-only legacy export converter.
 *
 * It never connects to Firebase and never writes to a database. It reads one
 * local JSON export, writes a target JSON file plus a counts/warnings report,
 * and refuses to overwrite the input file. Reports contain counts and record
 * IDs only, never customer names, phones, notes, passwords, or image data.
 *
 * Usage:
 *   node firebase/scripts/migrate-legacy-export.mjs \
 *     --input /private/path/legacy-export.json \
 *     --output /private/path/target.json \
 *     --report /private/path/report.json \
 *     [--today YYYY-MM-DD] [--imported-at ISO_DATE]
 */
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function argValue(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}

function todayIsrael(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function asArray(value) {
  if (Array.isArray(value)) return value.filter((item) => item && typeof item === 'object');
  if (!value || typeof value !== 'object') return [];
  return Object.keys(value)
    .sort((a, b) => {
      const na = Number(a); const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.localeCompare(b);
    })
    .map((key) => value[key])
    .filter((item) => item && typeof item === 'object');
}

function safeLegacyId(value, fallback) {
  const raw = String(value ?? fallback).replace(/[^A-Za-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return raw || String(fallback);
}

function validDate(value) {
  if (!DATE_RE.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validTime(value) {
  return TIME_RE.test(String(value || ''));
}

function normalizePhone(value) {
  let raw = String(value || '').trim().replace(/[\s().-]/g, '');
  if (raw.startsWith('00')) raw = `+${raw.slice(2)}`;
  if (/^0\d{8,9}$/.test(raw)) raw = `+972${raw.slice(1)}`;
  if (/^972\d{8,9}$/.test(raw)) raw = `+${raw}`;
  return /^\+972\d{8,9}$/.test(raw) ? raw : '';
}

function cleanString(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function cleanImageUrl(value) {
  const image = String(value || '');
  if (!image) return '';
  if (image.length > 400000) return null;
  if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) return image;
  if (/^assets\/images\/[A-Za-z0-9_./-]+\.jpg$/.test(image)) return image;
  if (/^https:\/\/[^\s]+$/.test(image)) return image;
  return null;
}

function segmentKeys(date, time, durationMinutes) {
  const [hour, minute] = time.split(':').map(Number);
  const start = hour * 60 + minute;
  const keys = [];
  for (let offset = 0; offset < durationMinutes; offset += 5) {
    const value = start + offset;
    if (value >= 24 * 60) return null;
    keys.push(`${date}_${String(Math.floor(value / 60)).padStart(2, '0')}-${String(value % 60).padStart(2, '0')}`);
  }
  return keys;
}

function mapStatus(value) {
  const status = String(value || '').toLowerCase();
  if (status === 'confirmed' || status === 'approved') return 'approved';
  if (status === 'pending') return 'pending';
  if (status === 'rejected') return 'rejected';
  if (status === 'cancelled' || status === 'canceled') return 'cancelled';
  if (status === 'completed' || status === 'done') return 'completed';
  return null;
}

function dedupeById(items, warnings, label) {
  const seen = new Set();
  const result = [];
  items.forEach((item, index) => {
    const id = safeLegacyId(item.id, index + 1);
    if (seen.has(id)) {
      warnings.push({ code: 'duplicate-id', collection: label, legacyId: id });
      return;
    }
    seen.add(id);
    result.push({ ...item, __legacyId: id });
  });
  return result;
}

export function migrateLegacyExport(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('קובץ הייצוא חייב להיות אובייקט JSON');
  }
  const today = options.today || todayIsrael();
  if (!validDate(today)) throw new Error('--today חייב להיות YYYY-MM-DD תקין');
  const importedAt = options.importedAt || new Date().toISOString();
  const warnings = [];
  const counts = {};
  const target = {
    public: { business: {}, services: {}, gallery: {}, availability: {} },
    appointments: {},
    waitlist: {},
    scheduleLocks: {},
    occupiedSlots: {},
    legacyClients: {},
    legacyAppointments: {},
    legacyWaitlist: {},
    legacyNotifications: {},
    adminNotifications: {},
  };

  const admin = input.admin && typeof input.admin === 'object' ? input.admin : {};
  const logoUrl = cleanImageUrl(admin.logo);
  if (admin.logo && logoUrl === null) warnings.push({ code: 'invalid-or-oversized-logo' });
  target.public.business = {
    name: cleanString(admin.biz || 'Adar Sasi Nail', 100) || 'Adar Sasi Nail',
    phone: cleanString(admin.phone, 30),
    instagram: cleanString(admin.instagram, 300),
    tiktok: cleanString(admin.tiktok, 300),
    facebook: cleanString(admin.facebook, 300),
    logoUrl: logoUrl || '',
    cancellationHours: Number.isFinite(Number(admin.cH)) ? Number(admin.cH) : 24,
    bookingLeadMinutes: 30,
    timezone: 'Asia/Jerusalem',
    updatedAt: importedAt,
  };
  counts.business = 1;
  if ('user' in admin || 'pass' in admin || 'password' in admin) {
    warnings.push({ code: 'legacy-admin-credentials-omitted' });
  }

  const services = dedupeById(asArray(input.svcs), warnings, 'services');
  const serviceByLegacyId = new Map();
  services.forEach((service, index) => {
    const id = `service-${service.__legacyId}`;
    const imageUrl = cleanImageUrl(service.img);
    if (service.img && imageUrl === null) warnings.push({ code: 'invalid-or-oversized-service-image', legacyId: service.__legacyId });
    const duration = Number(service.dur);
    const price = Number(service.price);
    if (!cleanString(service.name) || !Number.isFinite(duration) || duration < 5 || duration > 600 || !Number.isFinite(price) || price < 0) {
      warnings.push({ code: 'invalid-service-skipped', legacyId: service.__legacyId });
      return;
    }
    target.public.services[id] = {
      name: cleanString(service.name, 100),
      durationMinutes: duration,
      priceIls: price,
      color: /^#[0-9A-Fa-f]{6}$/.test(String(service.color || '')) ? service.color : '#d4af37',
      imageUrl: imageUrl || '',
      active: service.on === undefined ? true : !!service.on,
      sortOrder: index + 1,
      legacyServiceId: service.__legacyId,
      updatedAt: importedAt,
    };
    serviceByLegacyId.set(service.__legacyId, { id, ...target.public.services[id] });
  });
  counts.services = Object.keys(target.public.services).length;

  const gallery = dedupeById(asArray(input.gal), warnings, 'gallery');
  gallery.forEach((item, index) => {
    const imageUrl = cleanImageUrl(item.img);
    if (!imageUrl) {
      warnings.push({ code: 'invalid-or-oversized-gallery-image-skipped', legacyId: item.__legacyId });
      return;
    }
    target.public.gallery[`imported-${item.__legacyId}`] = {
      caption: cleanString(item.cap, 120),
      imageUrl,
      active: true,
      sortOrder: index + 1,
      legacyGalleryId: item.__legacyId,
      updatedAt: importedAt,
    };
  });
  counts.gallery = Object.keys(target.public.gallery).length;

  const openSlots = input.openSlots && typeof input.openSlots === 'object' ? input.openSlots : {};
  Object.keys(openSlots).sort().forEach((date) => {
    if (!validDate(date)) {
      warnings.push({ code: 'invalid-availability-date-skipped', date: String(date).slice(0, 20) });
      return;
    }
    const rawTimes = openSlots[date] && typeof openSlots[date] === 'object' ? openSlots[date] : {};
    const startTimes = {};
    Object.keys(rawTimes).sort().forEach((time) => {
      if (rawTimes[time] === true && validTime(time)) startTimes[time] = true;
      else if (rawTimes[time] === true) warnings.push({ code: 'invalid-availability-time-skipped', date, time: String(time).slice(0, 10) });
    });
    target.public.availability[date] = { blocked: false, startTimes };
  });
  asArray(input.bl).forEach((entry) => {
    const date = typeof entry === 'string' ? entry : entry.date;
    if (!validDate(date)) {
      warnings.push({ code: 'invalid-blocked-date-skipped' });
      return;
    }
    target.public.availability[date] = { blocked: true, startTimes: {} };
  });
  // Legacy bl may be an array of strings, which asArray intentionally drops.
  if (Array.isArray(input.bl)) {
    input.bl.forEach((date) => {
      if (typeof date === 'string' && validDate(date)) {
        target.public.availability[date] = { blocked: true, startTimes: {} };
      }
    });
  } else if (input.bl && typeof input.bl === 'object') {
    Object.values(input.bl).forEach((date) => {
      if (typeof date === 'string' && validDate(date)) {
        target.public.availability[date] = { blocked: true, startTimes: {} };
      }
    });
  }
  counts.availabilityDates = Object.keys(target.public.availability).length;

  const clients = dedupeById(asArray(input.cls), warnings, 'clients');
  const clientByLegacyId = new Map();
  clients.forEach((client) => {
    const id = `legacy-client-${client.__legacyId}`;
    const phoneE164 = normalizePhone(client.phone);
    if (client.phone && !phoneE164) warnings.push({ code: 'unnormalised-client-phone', legacyId: client.__legacyId });
    const record = {
      legacyId: client.__legacyId,
      displayName: cleanString(client.name, 80),
      phone: cleanString(client.phone, 30),
      phoneE164,
      phoneVerified: false,
      createdAt: cleanString(client.created, 40) || importedAt,
      source: 'legacy',
      importedAt,
      appointmentCount: 0,
    };
    target.legacyClients[id] = record;
    clientByLegacyId.set(client.__legacyId, { id, ...record });
  });
  counts.legacyClients = Object.keys(target.legacyClients).length;

  const appointments = dedupeById(asArray(input.apts), warnings, 'appointments');
  appointments.forEach((appointment) => {
    const legacyClientId = safeLegacyId(appointment.cid, 'unknown');
    const client = clientByLegacyId.get(legacyClientId);
    if (client && target.legacyClients[client.id]) target.legacyClients[client.id].appointmentCount += 1;
    const status = mapStatus(appointment.st);
    const service = serviceByLegacyId.get(safeLegacyId(appointment.sid, ''));
    const duration = Number(appointment.dur || service?.durationMinutes);
    const base = {
      legacyId: appointment.__legacyId,
      legacyClientId: client?.id || `legacy-client-${legacyClientId}`,
      legacyServiceId: safeLegacyId(appointment.sid, ''),
      displayName: client?.displayName || '',
      phoneE164: client?.phoneE164 || '',
      serviceId: service?.id || `service-${safeLegacyId(appointment.sid, 'unknown')}`,
      serviceName: cleanString(appointment.sn || service?.name, 100),
      durationMinutes: Number.isFinite(duration) ? duration : 60,
      priceIls: Number.isFinite(Number(appointment.price)) ? Number(appointment.price) : Number(service?.priceIls || 0),
      date: String(appointment.date || ''),
      time: String(appointment.time || ''),
      status: status || 'pending',
      notes: cleanString(appointment.notes, 500),
      hasArt: !!appointment.hasArt,
      hasExtension: !!appointment.hasExt,
      extensionCount: Number(appointment.extCount || 0),
      createdAt: cleanString(appointment.created, 40) || importedAt,
      updatedAt: importedAt,
      source: 'legacy',
      importedAt,
    };
    if (!status) warnings.push({ code: 'unknown-appointment-status-archived', legacyId: appointment.__legacyId });
    if (!client) warnings.push({ code: 'appointment-client-not-found', legacyId: appointment.__legacyId, legacyClientId });
    const active = status && ['pending', 'approved'].includes(status) && validDate(base.date) && base.date >= today && validTime(base.time);
    if (!active) {
      target.legacyAppointments[`legacy-appointment-${appointment.__legacyId}`] = base;
      return;
    }
    const locks = segmentKeys(base.date, base.time, base.durationMinutes);
    if (!locks) {
      warnings.push({ code: 'appointment-exceeds-day-archived', legacyId: appointment.__legacyId });
      target.legacyAppointments[`legacy-appointment-${appointment.__legacyId}`] = base;
      return;
    }
    const conflict = locks.find((key) => target.scheduleLocks[key]);
    if (conflict) {
      warnings.push({ code: 'appointment-lock-conflict-archived', legacyId: appointment.__legacyId, lockId: conflict });
      target.legacyAppointments[`legacy-appointment-${appointment.__legacyId}`] = { ...base, migrationConflict: conflict };
      return;
    }
    const id = `legacy-apt-${appointment.__legacyId}`;
    const uid = `legacy-${legacyClientId}`;
    target.appointments[id] = {
      uid,
      displayName: base.displayName,
      phoneE164: base.phoneE164,
      phoneVerified: false,
      serviceId: base.serviceId,
      serviceName: base.serviceName,
      durationMinutes: base.durationMinutes,
      priceIls: base.priceIls,
      date: base.date,
      time: base.time,
      status: base.status,
      notes: base.notes,
      hasArt: base.hasArt,
      hasExtension: base.hasExtension,
      extensionCount: base.extensionCount,
      lockKeys: locks,
      legacyAppointmentId: appointment.__legacyId,
      legacyClientId: base.legacyClientId,
      createdAt: base.createdAt,
      updatedAt: importedAt,
      source: 'legacy',
    };
    locks.forEach((key) => {
      target.scheduleLocks[key] = {
        uid,
        appointmentId: id,
        date: base.date,
        time: base.time,
        status: base.status,
        createdAt: base.createdAt,
        updatedAt: importedAt,
      };
      target.occupiedSlots[key] = true;
    });
  });
  counts.appointments = Object.keys(target.appointments).length;
  counts.legacyAppointments = Object.keys(target.legacyAppointments).length;
  counts.scheduleLocks = Object.keys(target.scheduleLocks).length;
  counts.occupiedSlots = Object.keys(target.occupiedSlots).length;

  const waitlist = dedupeById(asArray(input.waitlist), warnings, 'waitlist');
  waitlist.forEach((item) => {
    const legacyClientId = safeLegacyId(item.cid, 'unknown');
    const client = clientByLegacyId.get(legacyClientId);
    const service = serviceByLegacyId.get(safeLegacyId(item.sid, ''));
    const status = mapStatus(item.st);
    const base = {
      legacyId: item.__legacyId,
      legacyClientId: client?.id || `legacy-client-${legacyClientId}`,
      legacyServiceId: safeLegacyId(item.sid, ''),
      displayName: client?.displayName || '',
      phoneE164: client?.phoneE164 || '',
      serviceId: service?.id || `service-${safeLegacyId(item.sid, 'unknown')}`,
      serviceName: cleanString(item.sn || service?.name, 100),
      date: String(item.date || ''),
      timeFrom: String(item.timeFrom || ''),
      timeTo: String(item.timeTo || ''),
      notes: cleanString(item.notes, 500),
      status: status || 'pending',
      createdAt: cleanString(item.created, 40) || importedAt,
      updatedAt: importedAt,
      source: 'legacy',
      importedAt,
    };
    if (!status) warnings.push({ code: 'unknown-waitlist-status-archived', legacyId: item.__legacyId });
    if (!client) warnings.push({ code: 'waitlist-client-not-found', legacyId: item.__legacyId, legacyClientId });
    const active = status === 'pending' && validDate(base.date) && base.date >= today
      && validTime(base.timeFrom) && validTime(base.timeTo) && base.timeFrom < base.timeTo;
    if (!active) {
      target.legacyWaitlist[`legacy-waitlist-${item.__legacyId}`] = base;
      return;
    }
    target.waitlist[`legacy-wait-${item.__legacyId}`] = {
      uid: `legacy-${legacyClientId}`,
      displayName: base.displayName,
      phoneE164: base.phoneE164,
      phoneVerified: false,
      serviceId: base.serviceId,
      serviceName: base.serviceName,
      date: base.date,
      timeFrom: base.timeFrom,
      timeTo: base.timeTo,
      notes: base.notes,
      status: 'pending',
      legacyWaitlistId: item.__legacyId,
      legacyClientId: base.legacyClientId,
      createdAt: base.createdAt,
      updatedAt: importedAt,
      source: 'legacy',
    };
  });
  counts.waitlist = Object.keys(target.waitlist).length;
  counts.legacyWaitlist = Object.keys(target.legacyWaitlist).length;

  const notifications = dedupeById(asArray(input.ntf), warnings, 'notifications');
  notifications.forEach((notification) => {
    const legacyClientId = safeLegacyId(notification.cid, 'unknown');
    const client = clientByLegacyId.get(legacyClientId);
    target.legacyNotifications[`legacy-notification-${notification.__legacyId}`] = {
      legacyId: notification.__legacyId,
      legacyClientId: client?.id || `legacy-client-${legacyClientId}`,
      message: cleanString(notification.msg, 1200),
      createdAt: cleanString(notification.time, 40) || importedAt,
      read: !!notification.read,
      source: 'legacy',
      importedAt,
    };
  });
  counts.legacyNotifications = Object.keys(target.legacyNotifications).length;

  target.adminNotifications[`migration-${today}`] = {
    type: 'legacy-migration',
    appointmentId: '',
    uid: 'legacy-migration',
    title: 'מיגרציית legacy הושלמה',
    body: `תורים פעילים: ${counts.appointments}; רשימת המתנה פעילה: ${counts.waitlist}; לקוחות legacy: ${counts.legacyClients}`,
    read: false,
    createdAt: importedAt,
  };
  counts.adminNotifications = 1;

  const report = {
    generatedAt: importedAt,
    today,
    counts,
    warnings,
    notes: [
      'Legacy admin credentials were omitted.',
      'Legacy clients were not linked to new accounts by unverified phone.',
      'Past, cancelled, rejected, invalid, and conflicting records were archived under admin-only legacy nodes.',
      'This tool did not connect to Firebase or write to any database.',
    ],
  };
  return { target, report };
}

function samePath(a, b) {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return resolve(a) === resolve(b);
  }
}

function main() {
  const args = process.argv.slice(2);
  const inputPath = argValue(args, '--input');
  const outputPath = argValue(args, '--output');
  const reportPath = argValue(args, '--report');
  if (!inputPath || !outputPath || !reportPath) {
    console.error('Usage: --input legacy.json --output target.json --report report.json [--today YYYY-MM-DD] [--imported-at ISO]');
    process.exit(2);
  }
  if (samePath(inputPath, outputPath) || samePath(inputPath, reportPath) || samePath(outputPath, reportPath)) {
    console.error('Refusing to overwrite the input file or reuse the same output/report path.');
    process.exit(2);
  }
  const input = JSON.parse(readFileSync(inputPath, 'utf8'));
  const { target, report } = migrateLegacyExport(input, {
    today: argValue(args, '--today') || undefined,
    importedAt: argValue(args, '--imported-at') || undefined,
  });
  writeFileSync(outputPath, `${JSON.stringify(target, null, 2)}\n`, { flag: 'w' });
  try {
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'w' });
  } catch (error) {
    console.error(`Target was written, but report failed: ${error.message}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ counts: report.counts, warnings: report.warnings.length }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
