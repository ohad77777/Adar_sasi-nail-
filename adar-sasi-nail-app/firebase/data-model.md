# Firebase data model v2 — secure web/store target

This model replaces the legacy single-root object. It is the staging and
planned-cutover target, not a description of the still-exposed live database.

```text
public/
  business/
    name, phone, instagram, tiktok, facebook, logoUrl,
    cancellationHours, bookingLeadMinutes, timezone: "Asia/Jerusalem"
    # user/pass/password are explicitly rejected by Rules
  services/{serviceId}/
    name, durationMinutes, priceIls, color, imageUrl, active, sortOrder
  gallery/{imageId}/
    imageUrl, caption, active, sortOrder
  availability/{yyyy-mm-dd}/
    blocked: boolean
    startTimes/{HH:mm}: true

occupiedSlots/{yyyy-mm-dd_HH-mm}: true
  # Display-only public occupancy mirror. It contains no customer identity.
  # scheduleLocks below remain the authoritative double-booking protection.

users/{uid}/
  profile/
    displayName, phoneE164, phoneVerified: false,
    authProvider: "anonymous", role: "customer", createdAt, updatedAt
  appointments/{appointmentId}/       # mirror of appointments/{id}
  waitlist/{waitlistId}/              # mirror of waitlist/{id}
  notifications/{notificationId}/
    type, title, body, appointmentId, read, createdAt
  bookingRate/{yyyy-mm-dd}/
    count (1..5), lastAt
  devices/{deviceId}/
    deviceId, platform, targetType: "fid", installationId,
    role: "customer", appVersion, locale, timezone, updatedAt

appointments/{appointmentId}/
  uid, displayName, phoneE164, phoneVerified: false,
  serviceId, serviceName, durationMinutes, priceIls, date, time,
  status: "pending" | "approved" | "rejected" | "cancelled",
  notes, hasArt, hasExtension, extensionCount, lockKeys[],
  createdAt, updatedAt, statusChangedBy, statusChangedAt
  # Migrated active records use uid="legacy-{legacyClientId}" plus
  # legacyAppointmentId and legacyClientId. Only admin can read/write them.

waitlist/{waitlistId}/
  uid, displayName, phoneE164, phoneVerified: false,
  serviceId, serviceName, date, timeFrom, timeTo, notes,
  status: "pending" | "approved" | "rejected" | "cancelled",
  approvedAppointmentId, approvedDate, approvedTime,
  createdAt, updatedAt
  # Migrated active records use a legacy-* uid and are admin-only in practice.

scheduleLocks/{yyyy-mm-dd_HH-mm}/
  uid, appointmentId, date, time, status, createdAt, updatedAt

adminNotifications/{notificationId}/
  type, appointmentId, uid, title, body, read, createdAt

adminDevices/{adminUid}/{deviceId}/
  deviceId, targetType: "fid", installationId, platform,
  role: "admin", updatedAt

legacyClients/{legacy-client-id}/
  legacyId, displayName, phone, phoneE164, phoneVerified: false,
  createdAt, appointmentCount, source: "legacy", importedAt

legacyAppointments/{legacy-appointment-id}/
  # Past/cancelled/rejected/completed/invalid/conflicting legacy archive.
  legacyId, legacyClientId, legacyServiceId, displayName, phoneE164,
  serviceId, serviceName, durationMinutes, priceIls, date, time, status,
  notes, createdAt, updatedAt, source: "legacy", importedAt

legacyWaitlist/{legacy-waitlist-id}/
  # Past/rejected/cancelled/invalid legacy archive.
  legacyId, legacyClientId, legacyServiceId, displayName, phoneE164,
  serviceId, serviceName, date, timeFrom, timeTo, notes, status,
  createdAt, updatedAt, source: "legacy", importedAt

legacyNotifications/{legacy-notification-id}/
  legacyId, legacyClientId, message, createdAt, read,
  source: "legacy", importedAt
```

## Invariants

- Root read/write are closed. `public` and `occupiedSlots` are readable;
  only an `admin: true` custom claim can write `public`.
- Free Spark plan: customers write only their own subtree plus Rules-limited
  pending appointments, waitlist items, schedule locks, occupancy mirror,
  booking-rate counters, and admin inbox records.
- Booking, customer cancellation, admin status changes, and waitlist approval
  are atomic multi-path RTDB updates across the canonical record, customer
  mirror when one exists, `scheduleLocks`, `occupiedSlots`, and notifications.
- A lock segment is every 5 minutes covered by the appointment. Existing
  locks make Rules reject the whole booking update, preventing double booking.
- Price and duration are copied from `public/services` by the client and are
  not trusted until Adar approves the pending request.
- Availability and occupancy contain no customer names, phone numbers, notes,
  UIDs, appointment IDs, or Push targets.
- Admin access is a Firebase Auth custom claim (`admin: true`), never a
  password in the database, client code, or localStorage.
- Legacy clients are **not** linked to new anonymous accounts by unverified
  phone. Legacy archive nodes are readable/writable only by the admin claim.
- Push targets are private per UID/device. FCM sending and invalid-FID cleanup
  still require a trusted free server; no service-account key belongs in the
  client. In-app notifications are the reliable record until Push is proven
  on real iPhone/Android devices.
