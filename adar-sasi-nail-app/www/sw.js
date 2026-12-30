// Service Worker - PWA בלבד (Push native מנוהל באפליקציה; ה-PWA אינה שולחת Push)

const CACHE_NAME = 'adar-nail-v1';

// התקנה
self.addEventListener('install', () => {
  self.skipWaiting();
});

// הפעלה
self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

// טעינת רשת
self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});

// לחיצה על התראת PWA, אם תופיע בעתיד
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow('./index.html'));
});