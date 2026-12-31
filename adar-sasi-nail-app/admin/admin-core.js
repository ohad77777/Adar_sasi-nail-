(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AdarAdminCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  function entries(value) {
    if (!value || typeof value !== 'object') return [];
    return Object.keys(value).map((id) => ({ id, ...(value[id] || {}) }));
  }

  function isLegacyUid(uid) {
    return typeof uid === 'string' && uid.startsWith('legacy-');
  }

  function segmentKeys(date, time, durationMinutes) {
    if (!DATE_RE.test(String(date || '')) || !TIME_RE.test(String(time || ''))) {
      throw new Error('תאריך או שעה לא תקינים');
    }
    const duration = Number(durationMinutes);
    if (!Number.isFinite(duration) || duration < 5 || duration > 600) {
      throw new Error('משך טיפול לא תקין');
    }
    const [hour, minute] = String(time).split(':').map(Number);
    const start = hour * 60 + minute;
    const keys = [];
    for (let offset = 0; offset < duration; offset += 5) {
      const value = start + offset;
      if (value >= 24 * 60) throw new Error('הטיפול חורג מסוף היום');
      keys.push(`${date}_${String(Math.floor(value / 60)).padStart(2, '0')}-${String(value % 60).padStart(2, '0')}`);
    }
    return keys;
  }

  function notificationId(prefix, id, nowIso) {
    const stamp = String(nowIso || new Date().toISOString()).replace(/[^0-9]/g, '').slice(0, 14);
    return `${prefix}-${id}-${stamp}`;
  }

  function statusText(status) {
    return {
      pending: 'ממתין לאישור',
      approved: 'אושר',
      rejected: 'נדחה',
      cancelled: 'בוטל',
      completed: 'הושלם',
    }[status] || status || '';
  }

  function buildAppointmentStatusUpdates({ appointment, status, nowIso = new Date().toISOString(), adminUid = '' }) {
    if (!appointment?.id) throw new Error('חסר מזהה תור');
    if (!['approved', 'rejected', 'cancelled'].includes(status)) throw new Error('סטטוס תור לא תקין');
    const updated = {
      ...appointment,
      status,
      updatedAt: nowIso,
      statusChangedBy: adminUid || 'admin',
      statusChangedAt: nowIso,
    };
    delete updated.id;
    const updates = { [`appointments/${appointment.id}`]: updated };
    const locks = Array.isArray(appointment.lockKeys) && appointment.lockKeys.length
      ? appointment.lockKeys
      : segmentKeys(appointment.date, appointment.time, appointment.durationMinutes);
    if (status === 'approved') {
      locks.forEach((key) => {
        updates[`scheduleLocks/${key}`] = {
          uid: appointment.uid,
          appointmentId: appointment.id,
          date: appointment.date,
          time: appointment.time,
          status,
          createdAt: appointment.createdAt || nowIso,
          updatedAt: nowIso,
        };
        updates[`occupiedSlots/${key}`] = true;
      });
    } else {
      locks.forEach((key) => {
        updates[`scheduleLocks/${key}`] = null;
        updates[`occupiedSlots/${key}`] = null;
      });
    }
    const title = status === 'approved' ? 'התור אושר ✅' : status === 'rejected' ? 'בקשת התור נדחתה' : 'התור בוטל';
    const body = `${appointment.serviceName || 'טיפול'} · ${appointment.date} ${appointment.time}`;
    if (!isLegacyUid(appointment.uid)) {
      updates[`users/${appointment.uid}/appointments/${appointment.id}`] = updated;
      updates[`users/${appointment.uid}/notifications/${notificationId('appointment', appointment.id, nowIso)}`] = {
        type: `appointment-${status}`,
        title,
        body,
        appointmentId: appointment.id,
        read: false,
        createdAt: nowIso,
      };
    }
    updates[`adminNotifications/${notificationId('admin-appointment', appointment.id, nowIso)}`] = {
      type: `appointment-${status}`,
      appointmentId: appointment.id,
      uid: appointment.uid,
      title,
      body: `${appointment.displayName || 'לקוחה'} · ${body}`,
      read: true,
      createdAt: nowIso,
    };
    return updates;
  }

  function buildWaitlistDecisionUpdates({
    item,
    decision,
    service,
    date,
    time,
    priceIls,
    nowIso = new Date().toISOString(),
    adminUid = '',
    appointmentId,
  }) {
    if (!item?.id) throw new Error('חסר מזהה רשימת המתנה');
    if (!['approved', 'rejected', 'cancelled'].includes(decision)) throw new Error('החלטת המתנה לא תקינה');
    const updatedItem = {
      ...item,
      status: decision,
      updatedAt: nowIso,
      statusChangedBy: adminUid || 'admin',
      statusChangedAt: nowIso,
    };
    delete updatedItem.id;
    const updates = { [`waitlist/${item.id}`]: updatedItem };
    if (!isLegacyUid(item.uid)) {
      updates[`users/${item.uid}/waitlist/${item.id}`] = updatedItem;
    }

    let appointment = null;
    if (decision === 'approved') {
      if (!service?.id) throw new Error('יש לבחור טיפול לאישור רשימת ההמתנה');
      const duration = Number(service.durationMinutes);
      const locks = segmentKeys(date, time, duration);
      const id = appointmentId || `waitlist-${item.id}`;
      appointment = {
        uid: item.uid,
        displayName: item.displayName || '',
        phoneE164: item.phoneE164 || '',
        phoneVerified: false,
        serviceId: String(service.id),
        serviceName: String(service.name || item.serviceName || ''),
        durationMinutes: duration,
        priceIls: Number(priceIls ?? service.priceIls ?? 0),
        date,
        time,
        status: 'approved',
        notes: item.notes || '',
        hasArt: false,
        hasExtension: false,
        extensionCount: 0,
        lockKeys: locks,
        sourceWaitlistId: item.id,
        createdAt: nowIso,
        updatedAt: nowIso,
        statusChangedBy: adminUid || 'admin',
        statusChangedAt: nowIso,
      };
      if (item.legacyClientId) appointment.legacyClientId = item.legacyClientId;
      if (item.legacyWaitlistId) appointment.legacyWaitlistId = item.legacyWaitlistId;
      updates[`appointments/${id}`] = appointment;
      if (!isLegacyUid(item.uid)) updates[`users/${item.uid}/appointments/${id}`] = appointment;
      locks.forEach((key) => {
        updates[`scheduleLocks/${key}`] = {
          uid: item.uid,
          appointmentId: id,
          date,
          time,
          status: 'approved',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        updates[`occupiedSlots/${key}`] = true;
      });
      updatedItem.approvedAppointmentId = id;
      updatedItem.approvedDate = date;
      updatedItem.approvedTime = time;
      updates[`waitlist/${item.id}`] = updatedItem;
      if (!isLegacyUid(item.uid)) updates[`users/${item.uid}/waitlist/${item.id}`] = updatedItem;
    }

    const title = decision === 'approved' ? 'נקבע לך תור מרשימת ההמתנה 🎉' : decision === 'rejected' ? 'בקשת ההמתנה נדחתה' : 'בקשת ההמתנה בוטלה';
    const body = decision === 'approved'
      ? `${appointment.serviceName} · ${date} ${time}`
      : `${item.serviceName || 'טיפול'} · ${item.date}`;
    if (!isLegacyUid(item.uid)) {
      updates[`users/${item.uid}/notifications/${notificationId('waitlist', item.id, nowIso)}`] = {
        type: `waitlist-${decision}`,
        title,
        body,
        appointmentId: appointment ? (appointmentId || `waitlist-${item.id}`) : '',
        read: false,
        createdAt: nowIso,
      };
    }
    updates[`adminNotifications/${notificationId('admin-waitlist', item.id, nowIso)}`] = {
      type: `waitlist-${decision}`,
      appointmentId: appointment ? (appointmentId || `waitlist-${item.id}`) : '',
      uid: item.uid,
      title,
      body: `${item.displayName || 'לקוחה'} · ${body}`,
      read: true,
      createdAt: nowIso,
    };
    return updates;
  }

  function buildBroadcastUpdates({ users, title, body, nowIso = new Date().toISOString(), broadcastId }) {
    const cleanTitle = String(title || '').trim().slice(0, 120);
    const cleanBody = String(body || '').trim().slice(0, 1000);
    if (!cleanTitle || !cleanBody) throw new Error('יש לכתוב כותרת והודעה');
    const id = broadcastId || notificationId('broadcast', 'all', nowIso);
    const updates = {};
    let recipients = 0;
    entries(users).forEach((user) => {
      if (!user.profile || isLegacyUid(user.id)) return;
      recipients += 1;
      updates[`users/${user.id}/notifications/${id}`] = {
        type: 'broadcast',
        title: cleanTitle,
        body: cleanBody,
        appointmentId: '',
        read: false,
        createdAt: nowIso,
      };
    });
    updates[`adminNotifications/${id}`] = {
      type: 'broadcast',
      appointmentId: '',
      uid: 'all-customers',
      title: cleanTitle,
      body: cleanBody,
      read: true,
      createdAt: nowIso,
      recipientCount: recipients,
    };
    return { updates, recipients, broadcastId: id };
  }

  function normalizeAvailability({ blocked, startTimesText }) {
    const times = String(startTimesText || '')
      .split(/[\s,]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    const unique = [...new Set(times)].sort();
    unique.forEach((time) => {
      if (!TIME_RE.test(time)) throw new Error(`שעה לא תקינה: ${time}`);
    });
    const startTimes = {};
    if (!blocked) unique.forEach((time) => { startTimes[time] = true; });
    return { blocked: !!blocked, startTimes };
  }

  function clientRows({ users, legacyClients }) {
    const rows = [];
    entries(users).forEach((user) => {
      if (!user.profile) return;
      rows.push({
        id: user.id,
        source: 'new',
        displayName: user.profile.displayName || '',
        phone: user.profile.phoneE164 || '',
        createdAt: user.profile.createdAt || '',
        appointments: entries(user.appointments).length,
      });
    });
    entries(legacyClients).forEach((client) => {
      rows.push({
        id: client.id,
        source: 'legacy',
        displayName: client.displayName || '',
        phone: client.phoneE164 || client.phone || '',
        createdAt: client.createdAt || '',
        appointments: Number(client.appointmentCount || 0),
      });
    });
    return rows.sort((a, b) => a.displayName.localeCompare(b.displayName, 'he'));
  }

  function filterClients(rows, query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return rows;
    const digits = needle.replace(/\D/g, '');
    return rows.filter((row) => row.displayName.toLowerCase().includes(needle)
      || (digits && String(row.phone).replace(/\D/g, '').includes(digits)));
  }

  return {
    entries,
    isLegacyUid,
    segmentKeys,
    statusText,
    buildAppointmentStatusUpdates,
    buildWaitlistDecisionUpdates,
    buildBroadcastUpdates,
    normalizeAvailability,
    clientRows,
    filterClients,
  };
});
