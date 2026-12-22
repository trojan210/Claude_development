// 通知には本文が付かないので、届いてから文面を取りにいく
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let body = 'アプリを開いて確認してください。';
      try {
        const r = await fetch('/api/alerts', { credentials: 'same-origin' });
        const { alerts } = await r.json();
        if (alerts?.length) body = alerts.map((a) => a.text).join('\n');
      } catch {}
      await self.registration.showNotification('航空券くらべ', { body, icon: '/icon-192.png', tag: 'price' });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window' });
      if (open) return open.focus();
      return self.clients.openWindow('/#watch');
    })(),
  );
});
