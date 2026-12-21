// Spaces v2 — Minimal Web Push Service Worker.
// Respects OS sound, vibration, silent mode and Do Not Disturb settings.
// SECURITY: Does NOT cache any private application pages, API responses, or user data.

self.addEventListener('push', event => {
  let payload = {
    title: 'Spaces',
    body: 'You have an update inside Spaces.',
    url: '/notifications',
    tag: `spaces-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = {
        title: String(parsed.title || 'Spaces').slice(0, 120),
        body: String(parsed.body || 'Open Spaces to view details.').slice(0, 240),
        url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/notifications',
        tag: parsed.tag ? String(parsed.tag).slice(0, 80) : `spaces-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      };
    }
  } catch {
    // Keep privacy-preserving fallback text
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: payload.tag,
      renotify: true,
      vibrate: [180, 80, 180],
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = event.notification.data?.url || '/notifications';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ('focus' in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return clients.openWindow(target);
    })
  );
});
