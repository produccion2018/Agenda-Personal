/* Mi Agenda — Service Worker
 * - Instalación como PWA y pantalla sin conexión.
 * - Caché de recursos estáticos (nunca de datos personales ni de /api o funciones del servidor).
 * - Recepción de Web Push y acciones de las notificaciones (posponer / atendido).
 */
const VERSION = "miagenda-v5";
const STATIC_CACHE = `${VERSION}-static`;
const PRECACHE = [
  "/offline.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/badge-72.png",
  "/logo-mark.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((c) => c.addAll(PRECACHE)),
    // No se activa solo: la app muestra "Nueva versión disponible" y el usuario decide
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_serverFn")) return;

  // Navegación: siempre red primero (datos frescos); sin conexión → pantalla offline
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html")));
    return;
  }

  // Recursos con hash (JS/CSS) e íconos: caché primero
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Mi Agenda", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Mi Agenda";
  const options = {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-72.png",
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    silent: false, // siempre con el sonido de notificación del sistema
    requireInteraction: Boolean(data.requireInteraction),
    vibrate: data.vibrate === false ? undefined : [500, 200, 500, 200, 500, 200, 500],
    data: { url: data.url || "/dashboard", reminderId: data.reminderId || null },
    actions: data.reminderId
      ? [
          { action: "snooze", title: "Posponer 10 min" },
          { action: "done", title: "Atendido" },
        ]
      : [],
  };
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      // Si la app está abierta, que suene y vibre también desde la página
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clients) =>
          clients.forEach((c) =>
            c.postMessage({ type: "push", title, reminderId: data.reminderId || null }),
          ),
        ),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const { url, reminderId } = n.data || {};
  n.close();

  if (reminderId && (event.action === "snooze" || event.action === "done")) {
    event.waitUntil(
      fetch("/api/reminder-action", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: reminderId,
          action: event.action,
          minutes: event.action === "snooze" ? 10 : undefined,
        }),
      }).catch(() => undefined),
    );
    return;
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const c of clients) {
        if ("focus" in c) {
          c.navigate(url || "/dashboard").catch(() => undefined);
          return c.focus();
        }
      }
      return self.clients.openWindow(url || "/dashboard");
    }),
  );
});
