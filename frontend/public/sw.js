const CACHE = "krikbuzz-shell-v1";
const SHELL = ["/", "/index.html", "/offline.html", "/manifest.webmanifest", "/favicon.svg", "/pwa-icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put("/index.html", copy));
      return response;
    }).catch(async () => (await caches.match("/index.html")) || caches.match("/offline.html")));
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(caches.match(request).then((cached) => {
      const fresh = fetch(request).then((response) => {
        if (response.ok) caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
        return response;
      });
      return cached || fresh;
    }));
  }
});

self.addEventListener("push", (event) => {
  const payload = (() => {
    try { return event.data?.json() || {}; }
    catch { return { body: event.data?.text() || "A wicket has fallen." }; }
  })();
  event.waitUntil(self.registration.showNotification(payload.title || "Krikbuzz Live wicket alert", {
    body: payload.body || "A wicket has fallen in your match.",
    icon: "/pwa-icon.svg",
    badge: "/pwa-icon.svg",
    data: { url: payload.url || "/#overview" }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/#overview", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) { existing.navigate(target); return existing.focus(); }
    return self.clients.openWindow(target);
  }));
});
