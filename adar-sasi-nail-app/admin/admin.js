(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const core = window.AdarAdminCore;
  const demoMode = new URLSearchParams(location.search).get('demo') === '1';
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const imageSrc = (url) => url && url.startsWith('assets/') ? '../www/' + url : url;
  let auth = null;
  let db = null;
  let user = null;
  let isAdmin = false;
  let state = emptyState();
  let loadWarnings = [];

  function emptyState() {
    return { publicData: {}, appointments: {}, waitlist: {}, users: {}, legacyClients: {}, legacyAppointments: {}, legacyWaitlist: {}, adminNotifications: {} };
  }

  function setStatus(text) { $('status').textContent = text; }
  function busy(button, value) { if (button) button.disabled = !!value; }

  function demoState() {
    const date = today();
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    return {
      publicData: {
        business: { name: 'Adar Sasi Nail', phone: '050-0000000', instagram: '', tiktok: '', facebook: '', logoUrl: 'assets/images/logo.jpg', cancellationHours: 24, bookingLeadMinutes: 30, timezone: 'Asia/Jerusalem' },
        services: {
          'service-1': { name: 'מניקור + לק ג׳ל', durationMinutes: 60, priceIls: 100, color: '#d4af37', imageUrl: 'assets/images/services/service-1.jpg', active: true, sortOrder: 1 },
          'service-2': { name: 'מניקור + מבנה אנטומי', durationMinutes: 60, priceIls: 100, color: '#ff69b4', imageUrl: 'assets/images/services/service-2.jpg', active: true, sortOrder: 2 },
        },
        gallery: { 'imported-1': { caption: 'עבודה לדוגמה', imageUrl: 'assets/images/gallery/gallery-1.jpg', active: true, sortOrder: 1 } },
        availability: { [tomorrow]: { blocked: false, startTimes: { '09:00': true, '10:30': true, '12:00': true } } },
      },
      appointments: {
        'demo-apt-1': { uid: 'demo-customer', displayName: 'לקוחת דמו', phoneE164: '+972500000001', phoneVerified: false, serviceId: 'service-1', serviceName: 'מניקור + לק ג׳ל', durationMinutes: 60, priceIls: 100, date: tomorrow, time: '09:00', status: 'pending', notes: 'דמו בלבד', lockKeys: core.segmentKeys(tomorrow, '09:00', 60), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        'legacy-apt-1': { uid: 'legacy-1', legacyClientId: 'legacy-client-1', displayName: 'לקוחת עבר לדוגמה', phoneE164: '+972500000002', phoneVerified: false, serviceId: 'service-2', serviceName: 'מניקור + מבנה אנטומי', durationMinutes: 60, priceIls: 100, date, time: '12:00', status: 'approved', notes: '', lockKeys: core.segmentKeys(date, '12:00', 60), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      },
      waitlist: {
        'demo-wait-1': { uid: 'demo-customer', displayName: 'לקוחת דמו', phoneE164: '+972500000001', phoneVerified: false, serviceId: 'service-1', serviceName: 'מניקור + לק ג׳ל', date: tomorrow, timeFrom: '09:00', timeTo: '13:00', notes: '', status: 'pending', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      },
      users: { 'demo-customer': { profile: { displayName: 'לקוחת דמו', phoneE164: '+972500000001', createdAt: new Date().toISOString() }, appointments: {}, waitlist: {}, notifications: {} } },
      legacyClients: { 'legacy-client-1': { legacyId: 1, displayName: 'לקוחת עבר לדוגמה', phone: '050-0000002', phoneE164: '+972500000002', source: 'legacy', importedAt: new Date().toISOString(), appointmentCount: 1 } },
      legacyAppointments: {}, legacyWaitlist: {},
      adminNotifications: { 'demo-note': { type: 'booking-created', appointmentId: 'demo-apt-1', uid: 'demo-customer', title: 'בקשת תור חדשה', body: 'לקוחת דמו', read: false, createdAt: new Date().toISOString() } },
    };
  }

  let demoData = demoMode ? demoState() : null;
  function demoPath(path) {
    const map = { public: 'publicData' };
    return path.split('/').filter(Boolean).map((part) => map[part] || part);
  }
  function demoGet(path) {
    let value = demoData;
    for (const part of demoPath(path)) value = value?.[part];
    return structuredClone(value ?? null);
  }
  function demoSet(path, value) {
    const parts = demoPath(path);
    let target = demoData;
    parts.slice(0, -1).forEach((part) => { target[part] ||= {}; target = target[part]; });
    if (value === null) delete target[parts.at(-1)];
    else target[parts.at(-1)] = structuredClone(value);
  }

  const store = {
    async get(path) {
      if (demoMode) return demoGet(path);
      return (await db.ref(path).once('value')).val();
    },
    async set(path, value) {
      if (demoMode) return demoSet(path, value);
      return db.ref(path).set(value);
    },
    async remove(path) {
      if (demoMode) return demoSet(path, null);
      return db.ref(path).remove();
    },
    async push(path, value) {
      if (demoMode) {
        const id = 'demo-' + Date.now().toString(36);
        demoSet(`${path}/${id}`, value);
        return id;
      }
      const ref = db.ref(path).push();
      await ref.set(value);
      return ref.key;
    },
    async update(updates) {
      if (demoMode) {
        Object.entries(updates).forEach(([path, value]) => demoSet(path, value));
        return;
      }
      try {
        await db.ref().update(updates);
      } catch (error) {
        const occupancy = Object.keys(updates).filter((key) => key.startsWith('occupiedSlots/'));
        if (!occupancy.length || !String(error?.message || error).toLowerCase().includes('permission')) throw error;
        const retry = { ...updates };
        occupancy.forEach((key) => delete retry[key]);
        await db.ref().update(retry);
        loadWarnings.push('ה-Rules בסביבה עדיין לא כוללים occupiedSlots; הפעולה נשמרה בלי מראה התפוסה עד פרסום ה-Rules המעודכנים.');
      }
    },
  };

  async function init() {
    $('appointmentDate').value = today();
    $('availabilityDate').value = today();
    bindEvents();
    if (demoMode) {
      user = { uid: 'demo-admin' };
      isAdmin = true;
      $('demoBanner').classList.remove('hidden');
      $('uid').textContent = user.uid;
      $('adminArea').classList.remove('hidden');
      $('reloadBtn').classList.remove('hidden');
      setStatus('מחוברת כמנהלת דמו. אפשר לבדוק את כל המסכים בלי לגעת בנתונים אמיתיים.');
      await loadAll();
      return;
    }
    const cfg = window.ADAR_FIREBASE_V2_CONFIG;
    if (!cfg?.enabled || !cfg.firebaseConfig) throw new Error('קונפיג Firebase לא נטען. יש לפרסם את admin לצד www/assets/firebase-config.js.');
    const app = firebase.apps.find((item) => item.name === 'adar-admin') || firebase.initializeApp(cfg.firebaseConfig, 'adar-admin');
    auth = app.auth();
    db = app.database();
    await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
    auth.onAuthStateChanged(async (nextUser) => {
      user = nextUser;
      $('uid').textContent = user?.uid || '—';
      $('loginBtn').classList.toggle('hidden', !!user);
      $('refreshBtn').classList.toggle('hidden', !user);
      $('copyUidBtn').classList.toggle('hidden', !user);
      $('logoutBtn').classList.toggle('hidden', !user);
      if (!user) {
        isAdmin = false;
        $('adminArea').classList.add('hidden');
        $('reloadBtn').classList.add('hidden');
        setStatus('יש להיכנס פעם אחת. אחר כך החיבור נשמר במכשיר.');
        return;
      }
      const token = await user.getIdTokenResult(true);
      isAdmin = token.claims.admin === true;
      $('adminArea').classList.toggle('hidden', !isAdmin);
      $('reloadBtn').classList.toggle('hidden', !isAdmin);
      if (!isAdmin) {
        setStatus('החשבון מחובר אבל אין לו עדיין הרשאת מנהלת. שלחי את מזהה המשתמש לאוהד כדי שייתן admin claim. לא נטענו נתוני לקוחות.');
        return;
      }
      setStatus('מחוברת כמנהלת. טוען נתונים…');
      await loadAll();
    });
  }

  async function loadOptional(path, label) {
    try {
      return await store.get(path) || {};
    } catch (error) {
      loadWarnings.push(`${label} לא נטען (${error.message || error}). ייתכן שצריך לפרסם את ה-Rules המעודכנים ב-staging.`);
      return {};
    }
  }

  async function loadAll() {
    if (!isAdmin) return;
    loadWarnings = [];
    const [publicData, appointments, waitlist, users, legacyClients, legacyAppointments, legacyWaitlist, adminNotifications] = await Promise.all([
      loadOptional('public', 'נתוני ציבור'),
      loadOptional('appointments', 'תורים'),
      loadOptional('waitlist', 'רשימת המתנה'),
      loadOptional('users', 'לקוחות חדשות'),
      loadOptional('legacyClients', 'לקוחות legacy'),
      loadOptional('legacyAppointments', 'ארכיון תורי legacy'),
      loadOptional('legacyWaitlist', 'ארכיון המתנה legacy'),
      loadOptional('adminNotifications', 'התראות ניהול'),
    ]);
    state = { publicData, appointments, waitlist, users, legacyClients, legacyAppointments, legacyWaitlist, adminNotifications };
    $('loadWarnings').innerHTML = loadWarnings.map((warning) => `<div>⚠ ${esc(warning)}</div>`).join('');
    renderAll();
    setStatus(demoMode ? 'מצב דמו פעיל. שינויים נשמרים רק בזיכרון הדפדפן.' : 'מחוברת כמנהלת. הנתונים מעודכנים.');
  }

  function appointmentCard(appointment) {
    const legacy = core.isLegacyUid(appointment.uid);
    return `<article class="item">
      <div class="row"><strong>${esc(appointment.displayName || 'לקוחה')}</strong>
      <span class="badge ${esc(appointment.status)}">${esc(core.statusText(appointment.status))}</span>
      ${legacy ? '<span class="badge legacy">legacy</span>' : ''}</div>
      <div class="meta">${esc(appointment.serviceName || '')} · ${esc(appointment.date)} ${esc(appointment.time)} · ${esc(appointment.durationMinutes || '')} דק׳ · ${esc(appointment.priceIls ?? '')}₪<br>
      <span dir="ltr">${esc(appointment.phoneE164 || '')}</span>${appointment.notes ? `<br>${esc(appointment.notes)}` : ''}</div>
      <div class="actions">
        ${appointment.status !== 'approved' ? `<button class="ok" data-action="appointment-status" data-id="${esc(appointment.id)}" data-status="approved">אישור</button>` : ''}
        ${appointment.status === 'pending' ? `<button class="danger" data-action="appointment-status" data-id="${esc(appointment.id)}" data-status="rejected">דחייה</button>` : ''}
        ${appointment.status !== 'cancelled' ? `<button class="danger" data-action="appointment-status" data-id="${esc(appointment.id)}" data-status="cancelled">ביטול</button>` : ''}
      </div></article>`;
  }

  function renderDashboard() {
    const appointments = core.entries(state.appointments);
    const waitlist = core.entries(state.waitlist);
    $('statPending').textContent = appointments.filter((item) => item.status === 'pending').length;
    $('statToday').textContent = appointments.filter((item) => item.date === today() && !['cancelled', 'rejected'].includes(item.status)).length;
    $('statWaitlist').textContent = waitlist.filter((item) => item.status === 'pending').length;
    $('statClients').textContent = core.clientRows(state).length;
    const pending = appointments.filter((item) => item.status === 'pending').sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    $('pendingList').innerHTML = pending.length ? pending.map(appointmentCard).join('') : '<p class="muted">אין תורים ממתינים.</p>';
    const notes = core.entries(state.adminNotifications).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 10);
    $('adminNotifications').innerHTML = notes.length ? notes.map((note) => `<div class="item"><strong>${esc(note.title || '')}</strong><div class="meta">${esc(note.body || '')}<br>${esc(note.createdAt || '')}</div></div>`).join('') : '<p class="muted">אין התראות.</p>';
  }

  function renderAppointments() {
    const date = $('appointmentDate').value;
    const status = $('appointmentStatus').value;
    const rows = core.entries(state.appointments)
      .filter((item) => (!date || item.date === date) && (!status || item.status === status))
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    $('appointmentsList').innerHTML = rows.length ? rows.map(appointmentCard).join('') : '<p class="muted">אין תורים בתאריך הזה.</p>';
  }

  function serviceOptions(selectedId) {
    return core.entries(state.publicData.services)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      .map((service) => `<option value="${esc(service.id)}" ${service.id === selectedId ? 'selected' : ''}>${esc(service.name)} · ${esc(service.durationMinutes)} דק׳ · ${esc(service.priceIls)}₪</option>`)
      .join('');
  }

  function renderWaitlist() {
    const rows = core.entries(state.waitlist).sort((a, b) => `${a.date} ${a.timeFrom}`.localeCompare(`${b.date} ${b.timeFrom}`));
    $('waitlistList').innerHTML = rows.length ? rows.map((item) => `<article class="item">
      <div class="row"><strong>${esc(item.displayName || 'לקוחה')}</strong><span class="badge ${esc(item.status)}">${esc(core.statusText(item.status))}</span>${core.isLegacyUid(item.uid) ? '<span class="badge legacy">legacy</span>' : ''}</div>
      <div class="meta">${esc(item.serviceName || '')} · ${esc(item.date)} · ${esc(item.timeFrom)}–${esc(item.timeTo)}<br><span dir="ltr">${esc(item.phoneE164 || '')}</span>${item.notes ? `<br>${esc(item.notes)}` : ''}</div>
      ${item.status === 'pending' ? `<div class="form-grid">
        <label>טיפול<select id="wait-service-${esc(item.id)}">${serviceOptions(item.serviceId)}</select></label>
        <label>תאריך אישור<input id="wait-date-${esc(item.id)}" type="date" value="${esc(item.date)}"></label>
        <label>שעת אישור<input id="wait-time-${esc(item.id)}" type="time" value="${esc(item.timeFrom || '09:00')}"></label>
        <label>מחיר ₪<input id="wait-price-${esc(item.id)}" type="number" min="0" placeholder="לפי הטיפול"></label>
      </div><div class="actions">
        <button class="ok" data-action="waitlist-decision" data-id="${esc(item.id)}" data-status="approved">אישור וקביעת תור</button>
        <button class="danger" data-action="waitlist-decision" data-id="${esc(item.id)}" data-status="rejected">דחייה</button>
      </div>` : ''}
    </article>`).join('') : '<p class="muted">אין בקשות המתנה.</p>';
  }

  function renderClients() {
    const rows = core.filterClients(core.clientRows(state), $('clientSearch').value);
    $('clientsList').innerHTML = rows.length ? rows.map((client) => `<div class="item">
      <div class="row"><strong>${esc(client.displayName)}</strong><span class="badge ${client.source === 'legacy' ? 'legacy' : ''}">${client.source === 'legacy' ? 'legacy' : 'חדשה'}</span></div>
      <div class="meta"><span dir="ltr">${esc(client.phone)}</span> · ${esc(client.appointments)} תורים</div>
    </div>`).join('') : '<p class="muted">לא נמצאו לקוחות.</p>';
  }

  function renderServices() {
    const rows = core.entries(state.publicData.services).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    $('servicesList').innerHTML = rows.length ? rows.map((service) => `<article class="item">
      ${service.imageUrl ? `<img src="${esc(imageSrc(service.imageUrl))}" alt="">` : ''}
      <h3>${esc(service.name)}</h3><div class="meta">${esc(service.durationMinutes)} דק׳ · ${esc(service.priceIls)}₪ · ${service.active ? 'מוצג' : 'מוסתר'}</div>
      <div class="actions">
        <button class="secondary" data-action="edit-service" data-id="${esc(service.id)}">עריכה</button>
        <button class="secondary" data-action="toggle-service" data-id="${esc(service.id)}">${service.active ? 'הסתרה' : 'הצגה'}</button>
        <button class="danger" data-action="delete-service" data-id="${esc(service.id)}">מחיקה</button>
      </div></article>`).join('') : '<p class="muted">אין טיפולים.</p>';
  }

  function renderGallery() {
    const rows = core.entries(state.publicData.gallery).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    $('galleryList').innerHTML = rows.length ? rows.map((item) => `<article class="item">
      <img src="${esc(imageSrc(item.imageUrl))}" alt="">
      <label>כיתוב<input id="gallery-caption-${esc(item.id)}" maxlength="120" value="${esc(item.caption || '')}"></label>
      <label>סדר<input id="gallery-sort-${esc(item.id)}" type="number" value="${esc(item.sortOrder || 0)}"></label>
      <label><input id="gallery-active-${esc(item.id)}" type="checkbox" ${item.active !== false ? 'checked' : ''} style="width:auto"> מוצגת</label>
      <div class="actions"><button class="secondary" data-action="save-gallery" data-id="${esc(item.id)}">שמירה</button>
      <button class="danger" data-action="delete-gallery" data-id="${esc(item.id)}">מחיקה</button></div>
    </article>`).join('') : '<p class="muted">אין תמונות.</p>';
  }

  function renderAvailability() {
    const rows = core.entries(state.publicData.availability).sort((a, b) => a.id.localeCompare(b.id));
    $('availabilityList').innerHTML = rows.length ? rows.map((day) => `<div class="item row">
      <strong>${esc(day.id)}</strong><span>${day.blocked ? 'חסום' : esc(Object.keys(day.startTimes || {}).sort().join(', ') || 'אין שעות')}</span>
      <button class="secondary" data-action="edit-availability" data-id="${esc(day.id)}">עריכה</button>
    </div>`).join('') : '<p class="muted">לא הוגדרה זמינות. לקוחות לא יוכלו לקבוע תור עד שתוגדר.</p>';
    fillAvailabilityForm();
  }

  function fillAvailabilityForm() {
    const date = $('availabilityDate').value;
    const day = state.publicData.availability?.[date];
    $('availabilityBlocked').checked = !!day?.blocked;
    $('availabilityTimes').value = Object.keys(day?.startTimes || {}).sort().join(', ');
  }

  function renderBusiness() {
    const business = state.publicData.business || {};
    $('businessName').value = business.name || 'Adar Sasi Nail';
    $('businessPhone').value = business.phone || '';
    $('businessInstagram').value = business.instagram || '';
    $('businessTiktok').value = business.tiktok || '';
    $('businessFacebook').value = business.facebook || '';
    $('businessCancellation').value = business.cancellationHours ?? 24;
    $('businessLead').value = business.bookingLeadMinutes ?? 30;
    $('businessLogoPreview').innerHTML = business.logoUrl ? `<img src="${esc(imageSrc(business.logoUrl))}" alt="לוגו" style="max-width:160px;border-radius:12px">` : '';
  }

  function renderAll() {
    renderDashboard();
    renderAppointments();
    renderWaitlist();
    renderClients();
    renderServices();
    renderGallery();
    renderAvailability();
    renderBusiness();
  }

  async function run(button, action, success) {
    busy(button, true);
    try {
      await action();
      await loadAll();
      if (success) setStatus(success);
    } catch (error) {
      setStatus('הפעולה נכשלה: ' + (error.message || error));
    } finally {
      busy(button, false);
    }
  }

  function clearServiceForm() {
    $('serviceFormTitle').textContent = 'הוספת טיפול';
    ['serviceId', 'serviceName', 'serviceDuration', 'servicePrice', 'serviceSort'].forEach((id) => { $(id).value = ''; });
    $('serviceColor').value = '#d4af37';
    $('serviceActive').checked = true;
    $('serviceFile').value = '';
  }

  function bindEvents() {
    $('tabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-tab]');
      if (!button) return;
      document.querySelectorAll('#tabs button').forEach((item) => item.classList.toggle('active', item === button));
      document.querySelectorAll('[data-panel]').forEach((panel) => panel.classList.toggle('hidden', panel.dataset.panel !== button.dataset.tab));
    });
    $('loginBtn').onclick = async () => {
      try { await auth.signInAnonymously(); } catch (error) { setStatus('שגיאת כניסה: ' + error.message); }
    };
    $('refreshBtn').onclick = async () => { await user?.getIdToken(true); location.reload(); };
    $('copyUidBtn').onclick = async () => {
      await navigator.clipboard?.writeText(user?.uid || '');
      setStatus('מזהה המשתמש הועתק.');
    };
    $('logoutBtn').onclick = async () => { if (confirm('להתנתק מפאנל הניהול?')) await auth.signOut(); };
    $('reloadBtn').onclick = () => loadAll();
    $('appointmentDate').onchange = renderAppointments;
    $('appointmentStatus').onchange = renderAppointments;
    $('clientSearch').oninput = renderClients;
    $('availabilityDate').onchange = fillAvailabilityForm;
    $('clearService').onclick = clearServiceForm;

    document.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-action]');
      if (!button || !isAdmin) return;
      const { action, id, status } = button.dataset;
      if (action === 'appointment-status') {
        const appointment = { id, ...(state.appointments[id] || {}) };
        if (!confirm(`לעדכן את התור לסטטוס ${core.statusText(status)}?`)) return;
        await run(button, async () => {
          await store.update(core.buildAppointmentStatusUpdates({ appointment, status, adminUid: user.uid }));
        }, 'התור עודכן והלקוחה קיבלה הודעה בתוך האפליקציה, אם יש לה חשבון חדש.');
      }
      if (action === 'waitlist-decision') {
        const item = { id, ...(state.waitlist[id] || {}) };
        const serviceId = $(`wait-service-${id}`)?.value || item.serviceId;
        const service = { id: serviceId, ...(state.publicData.services?.[serviceId] || {}) };
        const priceValue = $(`wait-price-${id}`)?.value;
        await run(button, async () => {
          await store.update(core.buildWaitlistDecisionUpdates({
            item,
            decision: status,
            service,
            date: $(`wait-date-${id}`)?.value || item.date,
            time: $(`wait-time-${id}`)?.value || item.timeFrom,
            priceIls: priceValue === '' ? undefined : Number(priceValue),
            adminUid: user.uid,
          }));
        }, status === 'approved' ? 'הבקשה אושרה ונקבע תור.' : 'בקשת ההמתנה עודכנה.');
      }
      if (action === 'edit-service') {
        const service = state.publicData.services[id];
        $('serviceFormTitle').textContent = 'עריכת טיפול';
        $('serviceId').value = id;
        $('serviceName').value = service.name || '';
        $('serviceDuration').value = service.durationMinutes || '';
        $('servicePrice').value = service.priceIls ?? '';
        $('serviceColor').value = service.color || '#d4af37';
        $('serviceSort').value = service.sortOrder ?? '';
        $('serviceActive').checked = service.active !== false;
        document.querySelector('[data-tab="services"]').click();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (action === 'toggle-service') {
        const service = state.publicData.services[id];
        await run(button, () => store.set(`public/services/${id}/active`, !service.active), 'מצב הטיפול עודכן.');
      }
      if (action === 'delete-service') {
        if (!confirm('למחוק את הטיפול? תורים קיימים לא יימחקו.')) return;
        await run(button, () => store.remove(`public/services/${id}`), 'הטיפול נמחק.');
      }
      if (action === 'save-gallery') {
        const item = state.publicData.gallery[id];
        await run(button, () => store.set(`public/gallery/${id}`, {
          ...item,
          caption: $(`gallery-caption-${id}`).value.trim().slice(0, 120),
          sortOrder: Number($(`gallery-sort-${id}`).value || 0),
          active: $(`gallery-active-${id}`).checked,
          updatedAt: Date.now(),
        }), 'התמונה עודכנה.');
      }
      if (action === 'delete-gallery') {
        if (!confirm('למחוק את התמונה מהגלריה?')) return;
        await run(button, () => store.remove(`public/gallery/${id}`), 'התמונה נמחקה.');
      }
      if (action === 'edit-availability') {
        $('availabilityDate').value = id;
        fillAvailabilityForm();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });

    $('saveService').onclick = (event) => run(event.currentTarget, async () => {
      const existingId = $('serviceId').value;
      const existing = existingId ? state.publicData.services[existingId] : null;
      let imageUrl = existing?.imageUrl || '';
      if ($('serviceFile').files[0]) {
        imageUrl = await AdarAdminImages.compressImageFile($('serviceFile').files[0]);
      }
      const service = {
        name: $('serviceName').value.trim(),
        durationMinutes: Number($('serviceDuration').value),
        priceIls: Number($('servicePrice').value),
        color: $('serviceColor').value,
        imageUrl,
        active: $('serviceActive').checked,
        sortOrder: Number($('serviceSort').value || (core.entries(state.publicData.services).length + 1)),
        updatedAt: Date.now(),
      };
      if (service.name.length < 2 || service.durationMinutes < 5 || service.durationMinutes > 600 || service.priceIls < 0) {
        throw new Error('יש למלא שם, משך ומחיר תקינים');
      }
      if (existingId) await store.set(`public/services/${existingId}`, service);
      else await store.push('public/services', service);
      clearServiceForm();
    }, 'הטיפול נשמר.');

    $('uploadGallery').onclick = (event) => run(event.currentTarget, async () => {
      const dataUrl = await AdarAdminImages.compressImageFile($('galleryFile').files[0]);
      const item = AdarAdminImages.galleryItem(dataUrl, $('galleryCaption').value, Date.now());
      await store.push('public/gallery', item);
      $('galleryFile').value = '';
      $('galleryCaption').value = '';
    }, 'התמונה נוספה לגלריה.');

    $('saveAvailability').onclick = (event) => run(event.currentTarget, async () => {
      const date = $('availabilityDate').value;
      if (!date) throw new Error('יש לבחור תאריך');
      const availability = core.normalizeAvailability({
        blocked: $('availabilityBlocked').checked,
        startTimesText: $('availabilityTimes').value,
      });
      await store.set(`public/availability/${date}`, availability);
    }, 'הזמינות נשמרה.');

    $('deleteAvailability').onclick = (event) => {
      if (!confirm('למחוק את הגדרת הזמינות לתאריך הזה?')) return;
      run(event.currentTarget, () => store.remove(`public/availability/${$('availabilityDate').value}`), 'הזמינות נמחקה.');
    };

    $('saveBusiness').onclick = (event) => run(event.currentTarget, async () => {
      const existing = state.publicData.business || {};
      let logoUrl = existing.logoUrl || '';
      if ($('businessLogoFile').files[0]) {
        logoUrl = await AdarAdminImages.compressImageFile($('businessLogoFile').files[0]);
      }
      await store.set('public/business', {
        name: $('businessName').value.trim() || 'Adar Sasi Nail',
        phone: $('businessPhone').value.trim(),
        instagram: $('businessInstagram').value.trim(),
        tiktok: $('businessTiktok').value.trim(),
        facebook: $('businessFacebook').value.trim(),
        logoUrl,
        cancellationHours: Number($('businessCancellation').value || 24),
        bookingLeadMinutes: Number($('businessLead').value || 30),
        timezone: 'Asia/Jerusalem',
        updatedAt: Date.now(),
      });
    }, 'פרטי העסק נשמרו.');

    $('sendBroadcast').onclick = (event) => {
      if (!confirm('לשלוח את ההודעה לכל הלקוחות החדשות?')) return;
      run(event.currentTarget, async () => {
        const result = core.buildBroadcastUpdates({
          users: state.users,
          title: $('broadcastTitle').value,
          body: $('broadcastBody').value,
        });
        await store.update(result.updates);
        $('broadcastTitle').value = '';
        $('broadcastBody').value = '';
        setStatus(`ההודעה נשלחה ל-${result.recipients} לקוחות חדשות בתוך האפליקציה.`);
      });
    };
  }

  init().catch((error) => setStatus('שגיאה: ' + (error.message || error)));
})();
