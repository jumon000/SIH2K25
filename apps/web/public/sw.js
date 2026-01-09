// Web-push receiver: shows the alert even when the app is closed; tap opens the alert screen.
self.addEventListener('push', e => {
  const d = e.data?.json() ?? {}
  e.waitUntil(self.registration.showNotification(d.title ?? 'Bhraman', { body: d.body, tag: d.incidentId, requireInteraction: true, vibrate: [200, 100, 200, 100, 400] }))
})
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.openWindow('/#/m/alert')) })
