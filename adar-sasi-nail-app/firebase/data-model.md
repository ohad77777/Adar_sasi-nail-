# Firebase data model v2 (draft)

This model replaces the legacy single-root object. It is a migration target,
not a description of production today.

```text
public/
  business/
    name, phone, instagram, tiktok, facebook, logoUrl,
    cancellationHours, bookingLeadMinutes, timezone: "Asia/Jerusalem"
  services/{serviceId}/
    name, durationMinutes, priceIls, color, imageUrl, active, sortOrder
  gallery/{imageId}/
    imageUrl, caption, active, sortOrder
  availability/{yyyy-mm-dd}/
    blocked: boolean
    startTimes/{HH:mm}: true

users/{uid}/
  profile/
    displayName, phoneE164, phoneVerified: false,
    authProvider: "anonymous", role: "customer", createdAt, updatedAt
  appointments/{appointmentId}/
    serviceName, date, time, durationMinutes, priceIls, status, updatedAt
  waitlist/{waitlistId}/
    serviceId, serviceName, date, timeFrom, timeTo, status, createdAt
  notifications/{notificationId}/
    title, body, appointmentId, read, createdAt
  bookingRate/{yyyy-mm-dd}/
    count (1..5), lastAt
  devices/{deviceId}/
    uid, role: "customer", deviceId
    platform: "android" | "ios" | "web"
    targetType: "fid" (new clients) | "token" (legacy migration only)
    installationId (FID) or token (legacy only)
    appVersion, locale, timezone, createdAt, updatedAt, lastSeenAt

appointments/{appointmentId}/
  uid, serviceId, serviceName, date, time, durationMinutes, priceIls,
  status: "pending" | "approved" | "rejected" | "cancelled" | "completed",
  notes, hasArt, hasExtension, extensionCount,
  startsAt, reminder24At, reminder2At, reminder24SentAt, reminder2SentAt,
  createdAt, updatedAt, statusChangedBy, idempotencyKey

waitlist/{waitlistId}/
  uid, serviceId, serviceName, date, timeFrom, timeTo, notes,
  status, createdAt, updatedAt

scheduleLocks/{yyyy-mm-dd_HH-mm}/
  uid, appointmentId, date, time, status, createdAt

adminNotifications/{notificationId}/
  title, body, appointmentId, read, createdAt
```

## Invariants

- Free Spark plan: clients write only their own subtree plus Rules-limited
  pending appointments, waitlist items, schedule locks, and admin inbox
  records. They never write `public` or another user's subtree.
- Booking/cancellation are atomic multi-path RTDB updates. Existing locks
  make Rules reject the whole update, preventing double booking.
- Price and duration are copied from `public/services` by the client and are
  not trusted until Adar approves the pending request.
- A lock segment is every 5 minutes covered by the appointment.
- Availability contains no customer names, phone numbers, notes, or tokens.
- Admin access is a Firebase Auth custom claim (`admin: true`), not a field a
  client can set.
- Push targets are private per UID/device. A customer writes only
  `users/{uid}/devices`; `adminDevices` requires the `admin: true` claim.
- FCM sending and invalid-FID cleanup require a trusted free server; no
  service-account key is ever placed in the client.
- Push is best-effort transport, so every customer/admin event also creates an
  in-app inbox record.
