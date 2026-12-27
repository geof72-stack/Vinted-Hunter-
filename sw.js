self.addEventListener("install", event => { self.skipWaiting(); });
self.addEventListener("activate", event => { event.waitUntil(self.clients.claim()); });

self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { body: event.data ? event.data.text() : "" };
  }

  const title = String(payload.title || "CotePop — Nouvelle annonce");
  const options = {
    body: String(payload.body || "Une nouvelle annonce correspond à ta recherche active."),
    icon: "./icons/icon-192.png",
    badge: "./icons/icon-192.png",
    tag: String(payload.tag || payload.listingId || "cotepop-new-listing"),
    renotify: false,
    data: { url: String(payload.url || "https://geof72-stack.github.io/Vinted-Hunter/") }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.notification.data && event.notification.data.url;
  if (!target || !/^https:\/\//i.test(target)) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const request = new Request(event.request, { cache: "no-store" });
  event.respondWith(fetch(request).catch(() => caches.match(event.request)));
});
