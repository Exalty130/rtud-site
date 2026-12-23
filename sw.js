// Mode hors-ligne : l'appli et les horaires restent disponibles après une première visite.
// Pour forcer une mise à jour du code, changer le numéro de VERSION.
const VERSION = "rtud-v8";
const DATA_TIMEOUT = 3000; // réseau faible : mieux vaut les horaires en cache qu'un écran vide

// Indispensables : l'installation échoue si l'un manque
const CORE = ["./", "index.html", "css/style.css",
  "js/boot.js", "js/app.js", "js/trip.js", "js/lines.js", "js/combo.js", "js/engine.js", "js/util.js", "js/ads.js", "js/i18n.js", "js/settings.js", "js/plan.js", "js/map.js",
  "data/network.json", "manifest.webmanifest"];
// Facultatifs (vendor/maplibre, lourd, est mis en cache à la première utilisation) : une absence ne bloque pas l'installation
const OPTIONAL = ["fonts/bricolage.woff2", "fonts/atkinson.woff2",
  "data/ads.json", "data/alerts.json", "data/school.json", "data/map.json", "data/map-config.json",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

// "reload" : ne pas précacher une vieille copie du cache HTTP du navigateur
const fresh = (u) => new Request(u, { cache: "reload" });

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(CORE.map(fresh)).then(() => Promise.allSettled(OPTIONAL.map((u) => c.add(fresh(u))))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // d'autres applis peuvent partager le même domaine : ne toucher qu'à nos caches
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith("rtud-") && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== location.origin) return;
  const cache = caches.open(VERSION);
  const cached = (k) => cache.then((c) => c.match(k));
  const download = () => fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(cache.then((c) => c.put(req, copy))); }
    return r;
  });
  if (u.pathname.includes("/data/")) {
    // Données : réseau d'abord (horaires à jour), cache si réseau absent, lent ou en erreur
    const net = download();
    e.waitUntil(net.catch(() => {})); // une réponse tardive met quand même le cache à jour
    const slow = new Promise((res) => setTimeout(res, DATA_TIMEOUT));
    e.respondWith(Promise.race([net, slow]).catch(() => {})
      .then(async (r) => (r && r.ok ? r : (await cached(req)) || net)));
  } else {
    e.respondWith(cached(req).then((r) => r || download().catch(async (err) => {
      const page = req.mode === "navigate" && (await cached("index.html"));
      if (page) return page;
      throw err;
    })));
  }
});
