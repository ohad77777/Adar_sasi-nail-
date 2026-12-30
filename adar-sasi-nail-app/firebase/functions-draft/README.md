# Cloud Functions draft — optional paid draft, do not deploy on free plan

> Not used in the Spark/free plan. Deploying production Cloud Functions
> requires Blaze; Ohad chose no Blaze and no SMS. See `docs/free-plan.md`.

This folder is a separated implementation draft for the security migration.
It was **not** deployed and does not change production.

Before deployment:

1. Create/select a Firebase staging project.
2. Enable Firebase Authentication (phone for customers; admin account with
   custom claim `admin: true`).
3. Create the v2 data model from `../data-model.md`.
4. Review `../database.rules.draft.json` in the Rules Playground / emulator.
5. Install dependencies in this folder, run TypeScript checks and emulator
   tests, including two simultaneous bookings for the same slot.
6. Add Android/iOS Firebase apps, upload the APNs key to Firebase, and test
   FCM/APNs delivery on physical devices. See `../../docs/push-setup.md`.
7. Only then plan the production migration with a backup and maintenance
   window.

Callable functions implemented for staging here:

- `registerPushDevice` / `unregisterPushDevice` — authenticated FID device
  registration per user/device, including account-switch cleanup.
- `createBooking` — authenticated booking with a transaction over 5-minute
  schedule-lock segments; sends a new-appointment push to admin devices.
- `cancelBooking` — owner/admin cancellation with lock release and push.
- `updateAppointment` — admin approval/rejection/reschedule with push.
- `sendAppointmentReminders` — scheduled 24-hour and 2-hour reminders.
- `upsertMyProfile` — profile name with phone derived from the verified token.
- `createWaitlist` / `cancelWaitlist` — authenticated waitlist flow.
- `markMyNotificationsRead` — owner-only inbox read state.
- `deleteMyAccount` — recent-auth deletion, future-appointment cancellation,
  lock release, waitlist/device/push-target cleanup and Auth user deletion.

Push sending lives in `src/push.ts`: FCM multicast, APNs payload, deep links,
in-app inbox fallback, delivery idempotency and invalid-target cleanup.

The draft intentionally contains no credentials, project IDs, tokens, or
customer data.
