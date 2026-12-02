/* ROCKS service worker: shows push notifications and keeps the app-icon badge in sync.
   It deliberately does not cache anything, so a new deploy is always picked up. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function updateBadge(count) {
  if (typeof count !== 'number' || !self.navigator.setAppBadge) return;
  try {
    if (count > 0) await self.navigator.setAppBadge(count);
    else await self.navigator.clearAppBadge();
  } catch {
    // Badging is optional.
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'ROCKS';
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    lang: data.lang,
    dir: data.dir || 'auto',
    data: { url: data.url || '/?notifications=1' }
  };
  if (data.tag) options.tag = `${data.tag}-${Date.now()}`;

  // iOS requires every push to show a notification, so it is always shown.
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    updateBadge(data.badge)
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/?notifications=1';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.focus();
      existing.postMessage({ type: 'open-notifications' });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
