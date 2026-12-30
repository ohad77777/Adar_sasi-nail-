import { createHash } from 'node:crypto';

export type AppointmentStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed';

export function normalizeDisplayName(input: unknown): string {
  const name = String(input ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) throw new Error('Display name must be 2-80 characters.');
  if (/[<>{}]/.test(name)) throw new Error('Display name contains invalid characters.');
  return name;
}

export function assertIsraeliE164(phone: unknown): string {
  const value = String(phone ?? '');
  if (!/^\+972\d{8,9}$/.test(value)) throw new Error('A verified Israeli phone number is required.');
  return value;
}

export function idempotencyRecordId(uid: string, key: string): string {
  return createHash('sha256').update(`${uid}:${key}`).digest('hex');
}

export function segments(time: string, durationMinutes: number): string[] {
  if (!/^\d{2}:\d{2}$/.test(time)) throw new Error('Invalid time.');
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480 || durationMinutes % 5 !== 0) {
    throw new Error('Invalid duration.');
  }
  const [h, m] = time.split(':').map(Number);
  if (h > 23 || m > 59 || m % 5 !== 0) throw new Error('Invalid time.');
  const start = h * 60 + m;
  const result: string[] = [];
  for (let offset = 0; offset < durationMinutes; offset += 5) {
    const value = start + offset;
    if (value >= 24 * 60) throw new Error('Appointment crosses midnight.');
    result.push(`${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`);
  }
  return result;
}

export function canCustomerCancel(
  startsAt: number,
  now: number,
  cancellationHours: number,
  status: AppointmentStatus,
): { allowed: boolean; reason?: string } {
  if (status === 'cancelled') return { allowed: true };
  if (status !== 'pending' && status !== 'approved') {
    return { allowed: false, reason: 'This appointment can no longer be cancelled.' };
  }
  const hours = Number.isFinite(cancellationHours) ? Math.max(0, Math.min(168, cancellationHours)) : 24;
  if (startsAt - now < hours * 60 * 60 * 1000) {
    return { allowed: false, reason: `Cancellation is allowed until ${hours} hours before the appointment.` };
  }
  return { allowed: true };
}

export function validateBookingLead(startsAt: number, now: number, leadMinutes: number): void {
  const lead = Number.isFinite(leadMinutes) ? Math.max(0, Math.min(7 * 24 * 60, leadMinutes)) : 30;
  if (startsAt < now + lead * 60 * 1000) throw new Error('That start time is too soon or in the past.');
}

export function validateWaitlistWindow(timeFrom: string, timeTo: string): void {
  const pattern = /^\d{2}:\d{2}$/;
  if (!pattern.test(timeFrom) || !pattern.test(timeTo) || timeFrom >= timeTo) {
    throw new Error('Invalid waitlist time window.');
  }
}
