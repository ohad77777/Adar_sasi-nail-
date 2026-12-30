/**
 * Server-side native push for Adar Sasi Nail.
 *
 * Delivery path: Cloud Functions -> Firebase Cloud Messaging -> Android,
 * and Cloud Functions -> FCM -> APNs -> iPhone.
 * Clients register a Firebase Installation ID (FID). Legacy FCM tokens are
 * accepted in stored device records only to make migration/cleanup explicit;
 * new clients must use FIDs.
 */
import { createHash } from 'node:crypto';
import { getDatabase } from 'firebase-admin/database';
import { getMessaging, type FidMulticastMessage, type MulticastMessage } from 'firebase-admin/messaging';

export type PushPlatform = 'android' | 'ios' | 'web';
export type PushTargetType = 'fid' | 'token';
export type PushEventType =
  | 'appointment_created'
  | 'appointment_approved'
  | 'appointment_rejected'
  | 'appointment_cancelled'
  | 'appointment_rescheduled'
  | 'appointment_updated'
  | 'waitlist_created'
  | 'waitlist_approved'
  | 'reminder_24h'
  | 'reminder_2h'
  | 'general';

export interface DeviceRegistration {
  deviceId: string;
  targetType: PushTargetType;
  installationId?: string;
  token?: string;
  platform: PushPlatform;
  appVersion?: string;
  locale?: string;
  timezone?: string;
}

export interface StoredDevice extends DeviceRegistration {
  uid: string;
  role: 'customer' | 'admin';
  createdAt: string;
  updatedAt: string;
  lastSeenAt: string;
  invalidAt?: string;
  invalidReason?: string;
}

export interface PushContent {
  eventType: PushEventType;
  title: string;
  body: string;
  appointmentId?: string;
  waitlistId?: string;
  page?: 'h' | 'b' | 'w' | 'm' | 'g';
  channelId?: 'appointments' | 'reminders' | 'general';
  collapseKey?: string;
  ttlSeconds?: number;
  /** Stable key for one logical event, e.g. appointmentId:approved:updatedAt. */
  idempotencyKey: string;
}

export interface PushSendResult {
  attempted: number;
  delivered: number;
  invalidRemoved: number;
  failed: number;
  duplicate: boolean;
}

function db() { return getDatabase(); }
const INVALID_TARGET_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/installation-id-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-recipient',
]);

export function targetValue(device: Pick<DeviceRegistration, 'targetType' | 'installationId' | 'token'>): string {
  return device.targetType === 'fid' ? String(device.installationId ?? '') : String(device.token ?? '');
}

export function targetHash(target: string): string {
  return createHash('sha256').update(target).digest('hex');
}

export function isInvalidTargetError(code: string | undefined): boolean {
  return !!code && INVALID_TARGET_CODES.has(code);
}

export function validateDeviceRegistration(input: unknown): DeviceRegistration {
  const value = (input ?? {}) as Record<string, unknown>;
  const deviceId = String(value.deviceId ?? '');
  const platform = String(value.platform ?? '') as PushPlatform;
  const targetType = String(value.targetType ?? 'fid') as PushTargetType;
  const installationId = value.installationId ? String(value.installationId) : undefined;
  const token = value.token ? String(value.token) : undefined;

  if (!/^[A-Za-z0-9._-]{8,128}$/.test(deviceId)) throw new Error('Invalid deviceId.');
  if (!['android', 'ios', 'web'].includes(platform)) throw new Error('Invalid platform.');
  if (!['fid', 'token'].includes(targetType)) throw new Error('Invalid targetType.');
  const target = targetType === 'fid' ? installationId : token;
  if (!target || target.length < 10 || target.length > 4096) throw new Error('Missing push target.');

  return {
    deviceId,
    targetType,
    installationId: targetType === 'fid' ? installationId : undefined,
    token: targetType === 'token' ? token : undefined,
    platform,
    appVersion: value.appVersion ? String(value.appVersion).slice(0, 64) : undefined,
    locale: value.locale ? String(value.locale).slice(0, 32) : undefined,
    timezone: value.timezone ? String(value.timezone).slice(0, 64) : undefined,
  };
}

function devicePath(uid: string, role: 'customer' | 'admin', deviceId: string): string {
  return role === 'admin'
    ? `adminDevices/${uid}/devices/${deviceId}`
    : `users/${uid}/devices/${deviceId}`;
}

/**
 * Registers one installation under the authenticated user. The pushTargets
 * index prevents the same phone from continuing to receive another account's
 * appointment notifications after an account switch.
 */
export async function registerDevice(
  uid: string,
  role: 'customer' | 'admin',
  registration: DeviceRegistration,
): Promise<StoredDevice> {
  const target = targetValue(registration);
  const hash = targetHash(target);
  const now = new Date().toISOString();
  const path = devicePath(uid, role, registration.deviceId);
  const existingSnap = await db().ref(path).get();
  const existing = existingSnap.val() as StoredDevice | null;
  const previousOwnerSnap = await db().ref(`pushTargets/${hash}`).get();
  const previousOwner = previousOwnerSnap.val() as
    | { uid: string; role: 'customer' | 'admin'; deviceId: string }
    | null;

  const stored: StoredDevice = {
    ...registration,
    uid,
    role,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    lastSeenAt: now,
  };

  const updates: Record<string, unknown> = {
    [path]: stored,
    [`pushTargets/${hash}`]: {
      uid,
      role,
      deviceId: registration.deviceId,
      targetType: registration.targetType,
      platform: registration.platform,
      updatedAt: now,
    },
  };

  if (
    previousOwner &&
    (previousOwner.uid !== uid || previousOwner.role !== role || previousOwner.deviceId !== registration.deviceId)
  ) {
    updates[devicePath(previousOwner.uid, previousOwner.role, previousOwner.deviceId)] = null;
  }

  // If this device record previously pointed at another target, remove the
  // stale reverse index when it still points back to this record.
  if (existing) {
    const oldTarget = targetValue(existing);
    if (oldTarget && oldTarget !== target) {
      const oldHash = targetHash(oldTarget);
      const oldIndexSnap = await db().ref(`pushTargets/${oldHash}`).get();
      const oldIndex = oldIndexSnap.val();
      if (oldIndex?.uid === uid && oldIndex?.deviceId === registration.deviceId) {
        updates[`pushTargets/${oldHash}`] = null;
      }
    }
  }

  await db().ref().update(updates);
  return stored;
}

export async function unregisterDevice(
  uid: string,
  role: 'customer' | 'admin',
  deviceId: string,
): Promise<boolean> {
  const path = devicePath(uid, role, deviceId);
  const snap = await db().ref(path).get();
  const device = snap.val() as StoredDevice | null;
  if (!device) return false;
  const updates: Record<string, unknown> = { [path]: null };
  const target = targetValue(device);
  if (target) {
    const hash = targetHash(target);
    const indexSnap = await db().ref(`pushTargets/${hash}`).get();
    const index = indexSnap.val();
    if (index?.uid === uid && index?.deviceId === deviceId) updates[`pushTargets/${hash}`] = null;
  }
  await db().ref().update(updates);
  return true;
}

async function loadDevices(uid: string, role: 'customer' | 'admin'): Promise<StoredDevice[]> {
  const parent = role === 'admin' ? `adminDevices/${uid}/devices` : `users/${uid}/devices`;
  const snap = await db().ref(parent).get();
  const value = snap.val() as Record<string, StoredDevice> | null;
  if (!value) return [];
  return Object.values(value).filter((device) => !!targetValue(device) && !device.invalidAt);
}

async function loadAdminDevices(): Promise<StoredDevice[]> {
  const snap = await db().ref('adminDevices').get();
  const value = snap.val() as Record<string, { devices?: Record<string, StoredDevice> }> | null;
  if (!value) return [];
  return Object.values(value)
    .flatMap((admin) => Object.values(admin.devices ?? {}))
    .filter((device) => !!targetValue(device) && !device.invalidAt);
}

export function buildMulticastMessage(
  devices: StoredDevice[],
  content: PushContent,
  now = new Date(),
): MulticastMessage | FidMulticastMessage {
  const fids = devices.filter((d) => d.targetType === 'fid').map(targetValue).filter(Boolean);
  const tokens = devices.filter((d) => d.targetType === 'token').map(targetValue).filter(Boolean);
  const ttlSeconds = Math.max(60, Math.min(content.ttlSeconds ?? 24 * 60 * 60, 28 * 24 * 60 * 60));
  const collapseKey = (content.collapseKey ?? content.appointmentId ?? content.eventType).slice(0, 64);
  const channelId = content.channelId ??
    (content.eventType.startsWith('reminder_') ? 'reminders' : 'appointments');

  const base: Omit<FidMulticastMessage, 'fids'> = {
    notification: {
      title: content.title,
      body: content.body,
    },
    data: {
      eventType: content.eventType,
      appointmentId: content.appointmentId ?? '',
      waitlistId: content.waitlistId ?? '',
      page: content.page ?? (content.appointmentId ? 'm' : 'h'),
      deepLink: content.appointmentId
        ? `adarsasinail://appointments/${encodeURIComponent(content.appointmentId)}`
        : 'adarsasinail://home',
    },
    android: {
      priority: 'high',
      ttl: ttlSeconds * 1000,
      collapseKey,
      notification: {
        channelId,
        icon: 'ic_stat_adar_nail',
        color: '#C9A96E',
        sound: 'default',
        tag: collapseKey,
      },
    },
    apns: {
      headers: {
        'apns-priority': '10',
        'apns-push-type': 'alert',
        'apns-expiration': String(Math.floor(now.getTime() / 1000) + ttlSeconds),
        'apns-collapse-id': collapseKey,
      },
      payload: {
        aps: {
          alert: { title: content.title, body: content.body },
          sound: 'default',
          badge: 1,
          'thread-id': collapseKey,
        },
      },
    },
  };
  if (tokens.length) return { ...base, tokens, ...(fids.length ? { fids } : {}) };
  return { ...base, fids };
}

async function removeInvalidDevice(device: StoredDevice, code: string): Promise<void> {
  const target = targetValue(device);
  const updates: Record<string, unknown> = {
    [devicePath(device.uid, device.role, device.deviceId)]: null,
  };
  if (target) updates[`pushTargets/${targetHash(target)}`] = null;
  await db().ref().update(updates);
  console.info('Removed invalid push target', {
    uid: device.uid,
    deviceId: device.deviceId,
    platform: device.platform,
    code,
  });
}

async function claimDelivery(content: PushContent, audienceKey: string): Promise<string | null> {
  const key = targetHash(`${audienceKey}:${content.idempotencyKey}`);
  const ref = db().ref(`pushDeliveries/${key}`);
  const now = new Date().toISOString();
  const transaction = await ref.transaction((current) => {
    if (current?.status === 'sent' || current?.status === 'sending') return;
    return {
      eventType: content.eventType,
      appointmentId: content.appointmentId ?? null,
      audienceKey,
      status: 'sending',
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
      attempts: Number(current?.attempts ?? 0) + 1,
    };
  });
  return transaction.committed ? key : null;
}

async function finishDelivery(
  key: string,
  status: 'sent' | 'failed' | 'no-devices',
  result: Omit<PushSendResult, 'duplicate'>,
): Promise<void> {
  await db().ref(`pushDeliveries/${key}`).update({
    status,
    ...result,
    updatedAt: new Date().toISOString(),
  });
}

async function sendToDevices(
  devices: StoredDevice[],
  content: PushContent,
  audienceKey: string,
): Promise<PushSendResult> {
  const deliveryKey = await claimDelivery(content, audienceKey);
  if (!deliveryKey) {
    return { attempted: 0, delivered: 0, invalidRemoved: 0, failed: 0, duplicate: true };
  }

  if (!devices.length) {
    const result = { attempted: 0, delivered: 0, invalidRemoved: 0, failed: 0 };
    await finishDelivery(deliveryKey, 'no-devices', result);
    return { ...result, duplicate: false };
  }

  let delivered = 0;
  let invalidRemoved = 0;
  let failed = 0;

  try {
    // FCM multicast accepts up to 500 targets. Keep device order aligned
    // with response order; buildMulticastMessage puts tokens before FIDs in
    // the Admin SDK, so send each target type in its own ordered batch.
    for (const targetType of ['fid', 'token'] as const) {
      const batchDevices = devices.filter((device) => device.targetType === targetType);
      for (let offset = 0; offset < batchDevices.length; offset += 500) {
        const chunk = batchDevices.slice(offset, offset + 500);
        const message = buildMulticastMessage(chunk, content);
        const response = targetType === 'fid'
          ? await getMessaging().sendEachForMulticast(message as FidMulticastMessage)
          : await getMessaging().sendEachForMulticast(message as MulticastMessage);
        delivered += response.successCount;
        failed += response.failureCount;
        await Promise.all(
          response.responses.map(async (item, index) => {
            const code = item.error?.code;
            if (!item.success && isInvalidTargetError(code)) {
              invalidRemoved += 1;
              await removeInvalidDevice(chunk[index], code ?? 'invalid-target');
            } else if (!item.success) {
              console.warn('Push delivery failed', {
                uid: chunk[index].uid,
                deviceId: chunk[index].deviceId,
                platform: chunk[index].platform,
                code: code ?? 'unknown',
              });
            }
          }),
        );
      }
    }

    const result = { attempted: devices.length, delivered, invalidRemoved, failed };
    await finishDelivery(deliveryKey, delivered > 0 || invalidRemoved === devices.length ? 'sent' : 'failed', result);
    return { ...result, duplicate: false };
  } catch (error) {
    const result = { attempted: devices.length, delivered, invalidRemoved, failed: devices.length - delivered };
    await finishDelivery(deliveryKey, 'failed', result);
    throw error;
  }
}

export async function sendPushToUser(uid: string, content: PushContent): Promise<PushSendResult> {
  const devices = await loadDevices(uid, 'customer');
  // In-app inbox is the durable fallback if push permission is denied or a
  // device is offline beyond the TTL.
  const notificationRef = db().ref(`users/${uid}/notifications`).push();
  await notificationRef.set({
    title: content.title,
    body: content.body,
    eventType: content.eventType,
    appointmentId: content.appointmentId ?? null,
    read: false,
    createdAt: new Date().toISOString(),
    idempotencyKey: content.idempotencyKey,
  });
  return sendToDevices(devices, content, `user:${uid}`);
}

export async function sendPushToAdmins(content: PushContent): Promise<PushSendResult> {
  const devices = await loadAdminDevices();
  const notificationRef = db().ref('adminNotifications').push();
  await notificationRef.set({
    title: content.title,
    body: content.body,
    eventType: content.eventType,
    appointmentId: content.appointmentId ?? null,
    waitlistId: content.waitlistId ?? null,
    read: false,
    createdAt: new Date().toISOString(),
    idempotencyKey: content.idempotencyKey,
  });
  return sendToDevices(devices, content, 'admins');
}
