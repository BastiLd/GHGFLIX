// Nur die App-Huelle speichern. Medien, API-Antworten und Anmeldedaten bleiben
// bewusst ausserhalb des Cache; sie werden vom angemeldeten Server geladen.
const CACHE = "ghgflix-shell-20261223-1";
self.addEventListener("install", event => {
  // Sofort übernehmen: Bereits installierte Web-Apps behielten sonst den alten Worker,
  // der keine Benachrichtigungen kennt.
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(["./offline.html", "./icon-192.png", "./icon-512.png"])));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("ghgflix-shell-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.search) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("./offline.html")));
  } else if (/\/assets\/|\.(png|svg|woff2|css|js)$/.test(url.pathname) && !url.pathname.endsWith("/sw.js")) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    }));
  }
});

/* Benachrichtigungen für neue Kanalbeiträge. Vorher lagen sie in einem zweiten Worker
   (push-sw.js) für denselben Bereich. Der Browser lässt nur einen zu — dieser hier
   gewann immer, und eine eingeschaltete Meldung kam nie an. */
self.addEventListener("push", event => {
  let data;
  try { data = event.data.json(); } catch { data = {}; }
  event.waitUntil(self.registration.showNotification("GHGFlix", {
    body: typeof data.body === "string" ? data.body : "Neue Beiträge in deinen Kanälen",
    icon: "./icon-192.png", tag: "ghgflix-feeds",
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL("./#/kanaele", self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: "window" }).then(open => {
    const client = open.find(c => "focus" in c);
    return client ? client.navigate(target).then(c => (c || client).focus()).catch(() => self.clients.openWindow(target)) : self.clients.openWindow(target);
  }));
});
