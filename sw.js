/* Aji Radar bildirimleri. Sayfayı önbelleğe almaz, yalnız bildirime dokununca uygulamayı açar. */
self.addEventListener('install', function() { self.skipWaiting(); });
self.addEventListener('activate', function(e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('notificationclick', function(e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(c) {
    return c.length ? c[0].focus() : self.clients.openWindow('./');
  }));
});
self.addEventListener('push', function(e) {
  var m = {}; try { m = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(m.baslik || 'Aji Radar', { body: m.metin || 'Alarmın çaldı, skora bak.', tag: m.etiket || 'aji', lang: 'tr', icon: 'icon-192.png' }));
});
