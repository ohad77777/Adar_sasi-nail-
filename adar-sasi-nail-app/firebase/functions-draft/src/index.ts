/**
 * Draft only. Review and test in the Firebase emulator/staging before any
 * deployment. No production project is referenced here.
 *
 * Push is server-only: FCM on Android and FCM -> APNs on iPhone.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  registerDevice,
  sendPushToAdmins,
  sendPushToUser,
  targetHash,
  targetValue,
  unregisterDevice,
  validateDeviceRegistration,
  type PushEventType,
} from './push';
import { TIME_ZONE, jerusalemDateTimeToEpoch } from './time';
import {
  assertIsraeliE164,
  canCustomerCancel,
  idempotencyRecordId,
  normalizeDisplayName,
  segments as bookingSegments,
  validateBookingLead,
  validateWaitlistWindow,
} from './domain';

initializeApp();
function db() { return getDatabase(); }

type BookingRequest = {
  serviceId: string;
  date: string; // yyyy-mm-dd, Asia/Jerusalem business date
  time: string; // HH:mm
  notes?: string;
  hasArt?: boolean;
  hasExtension?: boolean;
  extensionCount?: number;
  idempotencyKey: string;
};

type AppointmentStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed';

function requireAuth(auth: { uid: string; token: Record<string, unknown> } | undefined) {
  if (!auth) throw new HttpsError('unauthenticated', 'Sign-in required.');
  return auth;
}

function requireAdmin(auth: { uid: string; token: Record<string, unknown> } | undefined) {
  const verified = requireAuth(auth);
  if (verified.token.admin !== true) {
    throw new HttpsError('permission-denied', 'Admin access required.');
  }
  return verified;
}

function assertDateTime(date: unknown, time: unknown): asserts date is string {
  try {
    // Reuse the pure validator, translating its error to a callable error.
    jerusalemDateTimeToEpoch(String(date), String(time));
  } catch {
    throw new HttpsError('invalid-argument', 'Invalid date or time.');
  }
}

function segments(time: string, durationMinutes: number): string[] {
  try { return bookingSegments(time, durationMinutes); }
  catch (error) { throw new HttpsError('invalid-argument', error instanceof Error ? error.message : 'Invalid appointment time.'); }
}

function reminderFields(date: string, time: string) {
  const startsAt = jerusalemDateTimeToEpoch(date, time);
  return {
    startsAt,
    reminder24At: startsAt - 24 * 60 * 60 * 1000,
    reminder2At: startsAt - 2 * 60 * 60 * 1000,
    reminder24SentAt: null,
    reminder2SentAt: null,
  };
}

function appointmentBody(appointment: Record<string, unknown>): string {
  return `${String(appointment.serviceName ?? 'טיפול')} · ${String(appointment.date)} בשעה ${String(appointment.time)}`;
}

async function notifyAppointmentEvent(
  appointmentId: string,
  appointment: Record<string, unknown>,
  eventType: PushEventType,
  audience: 'customer' | 'admins',
  title: string,
  version: string,
): Promise<void> {
  const content = {
    eventType,
    title,
    body: appointmentBody(appointment),
    appointmentId,
    page: 'm' as const,
    channelId: 'appointments' as const,
    collapseKey: `appointment-${appointmentId}`,
    ttlSeconds: 24 * 60 * 60,
    idempotencyKey: `${appointmentId}:${eventType}:${version}`,
  };
  try {
    if (audience === 'admins') await sendPushToAdmins(content);
    else await sendPushToUser(String(appointment.uid), content);
  } catch (error) {
    // Booking state is already committed. The in-app inbox + delivery log
    // remain available; do not roll back a valid appointment for push.
    console.error('Appointment push failed', { appointmentId, eventType, error });
  }
}

export const registerPushDevice = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  let registration;
  try {
    registration = validateDeviceRegistration(request.data);
  } catch (error) {
    throw new HttpsError('invalid-argument', error instanceof Error ? error.message : 'Invalid device.');
  }
  const role = auth.token.admin === true && request.data?.role === 'admin' ? 'admin' : 'customer';
  const device = await registerDevice(auth.uid, role, registration);
  return { registered: true, deviceId: device.deviceId, platform: device.platform, role };
});

export const unregisterPushDevice = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  const deviceId = String(request.data?.deviceId ?? '');
  if (!/^[A-Za-z0-9._-]{8,128}$/.test(deviceId)) {
    throw new HttpsError('invalid-argument', 'Invalid deviceId.');
  }
  const role = auth.token.admin === true && request.data?.role === 'admin' ? 'admin' : 'customer';
  return { unregistered: await unregisterDevice(auth.uid, role, deviceId) };
});


export const upsertMyProfile = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  let displayName: string;
  let phoneE164: string;
  try {
    displayName = normalizeDisplayName(request.data?.displayName);
    phoneE164 = assertIsraeliE164(auth.token.phone_number);
  } catch (error) {
    throw new HttpsError('invalid-argument', error instanceof Error ? error.message : 'Invalid profile.');
  }
  const ref = db().ref(`users/${auth.uid}/profile`);
  const existing = (await ref.get()).val() as Record<string, unknown> | null;
  const now = new Date().toISOString();
  const profile = {
    displayName,
    phoneE164,
    createdAt: typeof existing?.createdAt === 'string' ? existing.createdAt : now,
    updatedAt: now,
  };
  await ref.set(profile);
  return { profile, isAdmin: auth.token.admin === true };
});

export const createWaitlist = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  const serviceId = String(request.data?.serviceId ?? '');
  const date = String(request.data?.date ?? '');
  const timeFrom = String(request.data?.timeFrom ?? '');
  const timeTo = String(request.data?.timeTo ?? '');
  assertDateTime(date, timeFrom);
  try { validateWaitlistWindow(timeFrom, timeTo); }
  catch (error) { throw new HttpsError('invalid-argument', error instanceof Error ? error.message : 'Invalid waitlist window.'); }
  const [serviceSnap, profileSnap] = await Promise.all([
    db().ref(`public/services/${serviceId}`).get(),
    db().ref(`users/${auth.uid}/profile`).get(),
  ]);
  const service = serviceSnap.val();
  if (!service?.active) throw new HttpsError('not-found', 'Service is unavailable.');
  if (!profileSnap.exists()) throw new HttpsError('failed-precondition', 'Complete your profile first.');
  const ref = db().ref('waitlist').push();
  if (!ref.key) throw new HttpsError('internal', 'Could not allocate waitlist entry.');
  const now = new Date().toISOString();
  const entry = {
    uid: auth.uid,
    serviceId,
    serviceName: String(service.name ?? ''),
    date,
    timeFrom,
    timeTo,
    notes: String(request.data?.notes ?? '').slice(0, 1000),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  await db().ref().update({
    [`waitlist/${ref.key}`]: entry,
    [`users/${auth.uid}/waitlist/${ref.key}`]: {
      serviceId, serviceName: entry.serviceName, date, timeFrom, timeTo,
      status: entry.status, createdAt: now, updatedAt: now,
    },
  });
  try {
    await sendPushToAdmins({
      eventType: 'waitlist_created',
      title: 'בקשה חדשה לרשימת ההמתנה ⏰',
      body: `${entry.serviceName} · ${date} · ${timeFrom}-${timeTo}`,
      waitlistId: ref.key,
      page: 'w',
      channelId: 'appointments',
      collapseKey: `waitlist-${ref.key}`,
      ttlSeconds: 24 * 60 * 60,
      idempotencyKey: `${ref.key}:waitlist_created:${now}`,
    });
  } catch (error) { console.error('Waitlist push failed', { waitlistId: ref.key, error }); }
  return { waitlistId: ref.key, status: entry.status };
});

export const cancelWaitlist = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  const waitlistId = String(request.data?.waitlistId ?? '');
  if (!waitlistId) throw new HttpsError('invalid-argument', 'Missing waitlistId.');
  const snap = await db().ref(`waitlist/${waitlistId}`).get();
  const entry = snap.val();
  if (!entry) throw new HttpsError('not-found', 'Waitlist entry not found.');
  if (auth.token.admin !== true && entry.uid !== auth.uid) {
    throw new HttpsError('permission-denied', 'This is not your waitlist entry.');
  }
  const now = new Date().toISOString();
  await db().ref().update({
    [`waitlist/${waitlistId}/status`]: 'cancelled',
    [`waitlist/${waitlistId}/updatedAt`]: now,
    [`users/${entry.uid}/waitlist/${waitlistId}/status`]: 'cancelled',
    [`users/${entry.uid}/waitlist/${waitlistId}/updatedAt`]: now,
  });
  return { waitlistId, status: 'cancelled' };
});


export const markMyNotificationsRead = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  const snap = await db().ref(`users/${auth.uid}/notifications`).get();
  const value = snap.val() as Record<string, { read?: boolean }> | null;
  if (!value) return { updated: 0 };
  const updates: Record<string, unknown> = {};
  for (const [id, notification] of Object.entries(value)) {
    if (!notification.read) updates[`users/${auth.uid}/notifications/${id}/read`] = true;
  }
  if (Object.keys(updates).length) await db().ref().update(updates);
  return { updated: Object.keys(updates).length };
});

export const createBooking = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  const input = request.data as BookingRequest;
  assertDateTime(input?.date, input?.time);
  if (!input.serviceId || !input.idempotencyKey || input.idempotencyKey.length > 128) {
    throw new HttpsError('invalid-argument', 'Missing service or idempotency key.');
  }

  const requestId = idempotencyRecordId(auth.uid, input.idempotencyKey);
  const requestRef = db().ref(`users/${auth.uid}/bookingRequests/${requestId}`);
  const priorRequest = (await requestRef.get()).val() as { appointmentId?: string; status?: string } | null;
  if (priorRequest?.appointmentId && priorRequest.status === 'created') {
    const prior = (await db().ref(`appointments/${priorRequest.appointmentId}`).get()).val();
    if (prior) return { appointmentId: priorRequest.appointmentId, status: prior.status, duplicate: true };
  }

  const [serviceSnap, availabilitySnap, profileSnap, businessSnap] = await Promise.all([
    db().ref(`public/services/${input.serviceId}`).get(),
    db().ref(`public/availability/${input.date}`).get(),
    db().ref(`users/${auth.uid}/profile`).get(),
    db().ref('public/business').get(),
  ]);
  const service = serviceSnap.val();
  const availability = availabilitySnap.val();
  if (!service?.active) throw new HttpsError('not-found', 'Service is unavailable.');
  if (!profileSnap.exists()) throw new HttpsError('failed-precondition', 'Complete your profile first.');
  if (availability?.blocked || availability?.startTimes?.[input.time] !== true) {
    throw new HttpsError('failed-precondition', 'That start time is not open.');
  }

  try {
    validateBookingLead(
      jerusalemDateTimeToEpoch(input.date, input.time),
      Date.now(),
      Number(businessSnap.val()?.bookingLeadMinutes ?? 30),
    );
  } catch (error) {
    throw new HttpsError('failed-precondition', error instanceof Error ? error.message : 'That time is unavailable.');
  }
  const durationMinutes = Number(service.durationMinutes);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
    throw new HttpsError('internal', 'Service duration is misconfigured.');
  }
  const wanted = segments(input.time, durationMinutes);
  const appointmentRef = db().ref('appointments').push();
  const appointmentId = appointmentRef.key;
  if (!appointmentId) throw new HttpsError('internal', 'Could not allocate appointment.');

  const claim = await requestRef.transaction((current) => {
    if (current?.status === 'created' || current?.status === 'processing') return;
    return { appointmentId, status: 'processing', createdAt: new Date().toISOString() };
  });
  if (!claim.committed) {
    const existing = claim.snapshot.val() as { appointmentId?: string; status?: string } | null;
    if (existing?.appointmentId) {
      const prior = (await db().ref(`appointments/${existing.appointmentId}`).get()).val();
      if (prior) return { appointmentId: existing.appointmentId, status: prior.status, duplicate: true };
    }
    throw new HttpsError('aborted', 'This booking request is already being processed.');
  }

  const lockRef = db().ref(`scheduleLocks/${input.date}`);
  const transaction = await lockRef.transaction((current) => {
    const next = current ?? { segments: {} };
    next.segments = next.segments ?? {};
    if (wanted.some((segment) => next.segments[segment])) return;
    for (const segment of wanted) next.segments[segment] = appointmentId;
    next.updatedAt = new Date().toISOString();
    return next;
  });
  if (!transaction.committed) {
    await requestRef.update({ status: 'failed', updatedAt: new Date().toISOString() });
    throw new HttpsError('already-exists', 'That time was just taken. Please choose another time.');
  }

  const now = new Date().toISOString();
  const appointment = {
    uid: auth.uid,
    serviceId: input.serviceId,
    serviceName: String(service.name ?? ''),
    date: input.date,
    time: input.time,
    durationMinutes,
    priceIls: Number(service.priceIls ?? 0),
    status: 'pending' as AppointmentStatus,
    notes: String(input.notes ?? '').slice(0, 1000),
    hasArt: input.hasArt === true,
    hasExtension: input.hasExtension === true,
    extensionCount: Math.max(0, Math.min(10, Number(input.extensionCount ?? 0))),
    idempotencyKey: input.idempotencyKey,
    ...reminderFields(input.date, input.time),
    createdAt: now,
    updatedAt: now,
    statusChangedBy: auth.uid,
  };

  try {
    await db().ref().update({
      [`appointments/${appointmentId}`]: appointment,
      [`users/${auth.uid}/appointments/${appointmentId}`]: {
        serviceName: appointment.serviceName,
        date: appointment.date,
        time: appointment.time,
        durationMinutes,
        priceIls: appointment.priceIls,
        status: appointment.status,
        updatedAt: now,
      },
    });
  } catch (error) {
    await lockRef.transaction((current) => {
      if (!current?.segments) return current;
      for (const segment of wanted) {
        if (current.segments[segment] === appointmentId) delete current.segments[segment];
      }
      current.updatedAt = new Date().toISOString();
      return current;
    });
    await requestRef.update({ status: 'failed', updatedAt: new Date().toISOString() });
    throw error;
  }
  await requestRef.update({ status: 'created', updatedAt: now });

  await notifyAppointmentEvent(
    appointmentId,
    appointment,
    'appointment_created',
    'admins',
    'תור חדש ממתין לאישור 📅',
    now,
  );
  return { appointmentId, status: appointment.status };
});

async function releaseLocks(appointmentId: string, appointment: Record<string, unknown>): Promise<void> {
  const wanted = segments(String(appointment.time), Number(appointment.durationMinutes));
  await db().ref(`scheduleLocks/${String(appointment.date)}`).transaction((current) => {
    if (!current?.segments) return current;
    for (const segment of wanted) {
      if (current.segments[segment] === appointmentId) delete current.segments[segment];
    }
    current.updatedAt = new Date().toISOString();
    return current;
  });
}

export const cancelBooking = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  const appointmentId = String(request.data?.appointmentId ?? '');
  if (!appointmentId) throw new HttpsError('invalid-argument', 'Missing appointmentId.');

  const snap = await db().ref(`appointments/${appointmentId}`).get();
  const appointment = snap.val();
  if (!appointment) throw new HttpsError('not-found', 'Appointment not found.');
  const isAdmin = auth.token.admin === true;
  if (!isAdmin && appointment.uid !== auth.uid) {
    throw new HttpsError('permission-denied', 'This is not your appointment.');
  }
  if (appointment.status === 'cancelled') return { appointmentId, status: 'cancelled' };

  if (!isAdmin) {
    const business = (await db().ref('public/business').get()).val() ?? {};
    const decision = canCustomerCancel(
      Number(appointment.startsAt ?? jerusalemDateTimeToEpoch(String(appointment.date), String(appointment.time))),
      Date.now(),
      Number(business.cancellationHours ?? 24),
      appointment.status as AppointmentStatus,
    );
    if (!decision.allowed) throw new HttpsError('failed-precondition', decision.reason ?? 'Cancellation is not allowed now.');
  } else if (!['pending', 'approved'].includes(String(appointment.status))) {
    throw new HttpsError('failed-precondition', 'This appointment can no longer be cancelled.');
  }
  const statusClaim = await db().ref(`appointments/${appointmentId}/status`).transaction((current) => {
    if (current === 'cancelled') return;
    if (current !== 'pending' && current !== 'approved') return;
    return 'cancelled';
  });
  if (!statusClaim.committed) {
    const current = (await db().ref(`appointments/${appointmentId}/status`).get()).val();
    if (current === 'cancelled') return { appointmentId, status: 'cancelled' };
    throw new HttpsError('failed-precondition', 'Appointment status changed. Refresh and try again.');
  }
  await releaseLocks(appointmentId, appointment);
  const now = new Date().toISOString();
  await db().ref().update({
    [`appointments/${appointmentId}/status`]: 'cancelled',
    [`appointments/${appointmentId}/updatedAt`]: now,
    [`appointments/${appointmentId}/statusChangedBy`]: auth.uid,
    [`users/${appointment.uid}/appointments/${appointmentId}/status`]: 'cancelled',
    [`users/${appointment.uid}/appointments/${appointmentId}/updatedAt`]: now,
  });

  await notifyAppointmentEvent(
    appointmentId,
    appointment,
    'appointment_cancelled',
    isAdmin ? 'customer' : 'admins',
    isAdmin ? 'התור שלך בוטל' : 'לקוחה ביטלה תור',
    now,
  );
  return { appointmentId, status: 'cancelled' };
});

/** Admin approval/rejection/reschedule. All state changes go through here. */
export const updateAppointment = onCall(async (request) => {
  const auth = requireAdmin(request.auth);
  const appointmentId = String(request.data?.appointmentId ?? '');
  const requestedStatus = request.data?.status ? String(request.data.status) as AppointmentStatus : undefined;
  const newDate = request.data?.date ? String(request.data.date) : undefined;
  const newTime = request.data?.time ? String(request.data.time) : undefined;
  if (!appointmentId) throw new HttpsError('invalid-argument', 'Missing appointmentId.');
  if (requestedStatus && !['approved', 'rejected', 'completed'].includes(requestedStatus)) {
    throw new HttpsError('invalid-argument', 'Use cancelBooking for cancellation.');
  }
  if ((newDate && !newTime) || (!newDate && newTime)) {
    throw new HttpsError('invalid-argument', 'Reschedule requires date and time.');
  }
  if (newDate && newTime) assertDateTime(newDate, newTime);

  const snap = await db().ref(`appointments/${appointmentId}`).get();
  const appointment = snap.val();
  if (!appointment) throw new HttpsError('not-found', 'Appointment not found.');
  if (appointment.status === 'cancelled') {
    throw new HttpsError('failed-precondition', 'Cancelled appointments cannot be updated.');
  }

  const now = new Date().toISOString();
  const next = { ...appointment };
  let eventType: PushEventType = 'appointment_updated';
  let title = 'התור שלך עודכן';

  if (newDate && newTime && (newDate !== appointment.date || newTime !== appointment.time)) {
    const availabilitySnap = await db().ref(`public/availability/${newDate}`).get();
    const availability = availabilitySnap.val();
    if (availability?.blocked || availability?.startTimes?.[newTime] !== true) {
      throw new HttpsError('failed-precondition', 'That start time is not open.');
    }
    const wanted = segments(newTime, Number(appointment.durationMinutes));
    const lockRef = db().ref(`scheduleLocks/${newDate}`);
    const transaction = await lockRef.transaction((current) => {
      const locks = current ?? { segments: {} };
      locks.segments = locks.segments ?? {};
      if (wanted.some((segment) => locks.segments[segment] && locks.segments[segment] !== appointmentId)) return;
      for (const segment of wanted) locks.segments[segment] = appointmentId;
      locks.updatedAt = now;
      return locks;
    });
    if (!transaction.committed) {
      throw new HttpsError('already-exists', 'That time was just taken.');
    }
    await releaseLocks(appointmentId, appointment);
    next.date = newDate;
    next.time = newTime;
    Object.assign(next, reminderFields(newDate, newTime));
    eventType = 'appointment_rescheduled';
    title = 'מועד התור שלך שונה';
  }

  if (requestedStatus) {
    next.status = requestedStatus;
    if (requestedStatus === 'approved') {
      eventType = 'appointment_approved';
      title = 'התור שלך אושר ✨';
    } else if (requestedStatus === 'rejected') {
      eventType = 'appointment_rejected';
      title = 'התור לא אושר';
      await releaseLocks(appointmentId, next);
    }
  }

  if (request.data?.priceIls !== undefined) {
    const priceIls = Number(request.data.priceIls);
    if (!Number.isFinite(priceIls) || priceIls < 0) {
      throw new HttpsError('invalid-argument', 'Invalid price.');
    }
    next.priceIls = priceIls;
  }

  next.updatedAt = now;
  next.statusChangedBy = auth.uid;
  await db().ref().update({
    [`appointments/${appointmentId}`]: next,
    [`users/${appointment.uid}/appointments/${appointmentId}`]: {
      serviceName: next.serviceName,
      date: next.date,
      time: next.time,
      durationMinutes: next.durationMinutes,
      priceIls: next.priceIls,
      status: next.status,
      updatedAt: now,
    },
  });

  await notifyAppointmentEvent(appointmentId, next, eventType, 'customer', title, now);
  return { appointmentId, status: next.status, date: next.date, time: next.time };
});

async function sendDueReminders(
  field: 'reminder24At' | 'reminder2At',
  sentField: 'reminder24SentAt' | 'reminder2SentAt',
  eventType: 'reminder_24h' | 'reminder_2h',
  title: string,
): Promise<number> {
  const nowMs = Date.now();
  // 20-minute look-back: the scheduler runs every 15 minutes and delivery
  // idempotency prevents duplicates if a run overlaps.
  const snap = await db()
    .ref('appointments')
    .orderByChild(field)
    .startAt(nowMs - 20 * 60 * 1000)
    .endAt(nowMs)
    .get();

  let sent = 0;
  const jobs: Promise<void>[] = [];
  snap.forEach((child) => {
    const appointment = child.val();
    const appointmentId = child.key;
    if (!appointmentId || appointment.status !== 'approved' || appointment[sentField]) return;
    jobs.push((async () => {
      const claim = await db().ref(`appointments/${appointmentId}/${sentField}`).transaction((current) => {
        if (current) return;
        return new Date().toISOString();
      });
      if (!claim.committed) return;
      const result = await sendPushToUser(String(appointment.uid), {
        eventType,
        title,
        body: appointmentBody(appointment),
        appointmentId,
        page: 'm',
        channelId: 'reminders',
        collapseKey: `appointment-${appointmentId}`,
        ttlSeconds: eventType === 'reminder_2h' ? 2 * 60 * 60 : 12 * 60 * 60,
        idempotencyKey: `${appointmentId}:${eventType}:${String(appointment.startsAt)}`,
      });
      if (!result.duplicate) sent += 1;
    })());
  });
  await Promise.all(jobs);
  return sent;
}

export const sendAppointmentReminders = onSchedule(
  {
    schedule: 'every 15 minutes',
    timeZone: TIME_ZONE,
    region: 'europe-west1',
  },
  async () => {
    const [day, twoHours] = await Promise.all([
      sendDueReminders('reminder24At', 'reminder24SentAt', 'reminder_24h', 'תזכורת: התור שלך מחר 💅'),
      sendDueReminders('reminder2At', 'reminder2SentAt', 'reminder_2h', 'תזכורת: התור שלך בעוד שעתיים 💅'),
    ]);
    console.info('Appointment reminders processed', { day, twoHours });
  },
);

export const deleteMyAccount = onCall(async (request) => {
  const auth = requireAuth(request.auth);
  const authTime = Number(auth.token.auth_time ?? 0);
  if (!authTime || Date.now() / 1000 - authTime > 10 * 60) {
    throw new HttpsError('failed-precondition', 'Please sign in again before deleting your account.');
  }

  const [appointmentsSnap, waitlistSnap, devicesSnap, adminDevicesSnap] = await Promise.all([
    db().ref('appointments').orderByChild('uid').equalTo(auth.uid).get(),
    db().ref('waitlist').orderByChild('uid').equalTo(auth.uid).get(),
    db().ref(`users/${auth.uid}/devices`).get(),
    db().ref(`adminDevices/${auth.uid}/devices`).get(),
  ]);
  const now = new Date().toISOString();
  const updates: Record<string, unknown> = {
    [`users/${auth.uid}`]: null,
    [`adminDevices/${auth.uid}`]: null,
  };

  for (const snap of [devicesSnap, adminDevicesSnap]) {
    const devices = snap.val() as Record<string, { targetType?: string; installationId?: string; token?: string }> | null;
    if (!devices) continue;
    for (const device of Object.values(devices)) {
      const target = targetValue({
        targetType: device.targetType === 'token' ? 'token' : 'fid',
        installationId: device.installationId,
        token: device.token,
      });
      if (target) updates[`pushTargets/${targetHash(target)}`] = null;
    }
  }

  const futureAppointments: Array<{ id: string; value: Record<string, unknown> }> = [];
  appointmentsSnap.forEach((child) => {
    const appointment = child.val() as Record<string, unknown>;
    const isFuture = Number(appointment.startsAt ?? 0) > Date.now() &&
      (appointment.status === 'pending' || appointment.status === 'approved');
    if (isFuture && child.key) futureAppointments.push({ id: child.key, value: appointment });
    updates[`appointments/${child.key}/uid`] = null;
    updates[`appointments/${child.key}/notes`] = null;
    updates[`appointments/${child.key}/idempotencyKey`] = null;
    updates[`appointments/${child.key}/deletedAccountAt`] = now;
    if (isFuture) {
      updates[`appointments/${child.key}/status`] = 'cancelled';
      updates[`appointments/${child.key}/updatedAt`] = now;
      updates[`appointments/${child.key}/statusChangedBy`] = 'account-deletion';
    }
  });

  waitlistSnap.forEach((child) => {
    updates[`waitlist/${child.key}/uid`] = null;
    updates[`waitlist/${child.key}/notes`] = null;
    updates[`waitlist/${child.key}/status`] = 'cancelled';
    updates[`waitlist/${child.key}/deletedAccountAt`] = now;
    updates[`waitlist/${child.key}/updatedAt`] = now;
  });

  await db().ref().update(updates);
  await Promise.all(futureAppointments.map(({ id, value }) => releaseLocks(id, value)));
  await getAuth().revokeRefreshTokens(auth.uid);
  await getAuth().deleteUser(auth.uid);
  return { deleted: true, cancelledFutureAppointments: futureAppointments.length };
});
