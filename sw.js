// Service worker : met l'app en cache pour qu'elle fonctionne hors ligne.
// Pensez à changer VERSION à chaque mise à jour des fichiers.
const VERSION = 'mon-budget-v16';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './fonts/schibsted-grotesk.woff2',
  './vendor/chart.umd.min.js',
  './js/app.js',
  './js/utils.js',
  './js/store.js',
  './js/sample.js',
  './js/ui.js',
  './js/icons.js',
  './js/charts.js',
  './js/cloud.js',
  './js/files.js',
  './js/views/series.js',
  './js/views/variable.js',
  './js/views/evolution.js',
  './js/views/goals.js',
  './js/views/categories.js',
  './js/views/invoices.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/logo-mark.png',
  './img/splash.jpg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Réseau d'abord (pour récupérer les mises à jour), cache en secours hors ligne.
// Si le réseau est très lent (plus de 4 s), on affiche la version en cache sans attendre.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const fromCache = () => caches.match(e.request, { ignoreSearch: true })
    .then((r) => r || (e.request.mode === 'navigate' ? caches.match('./index.html') : undefined));
  // `no-cache` : on revérifie toujours auprès du serveur, pour ne jamais mélanger deux versions de l'app.
  const network = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      return caches.open(VERSION).then((c) => c.put(e.request, copy)).catch(() => {}).then(() => res);
    }
    return res;
  });
  e.waitUntil(network.catch(() => {}));
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => fromCache().then(finish), 4000);
    network.then((res) => { clearTimeout(timer); finish(res); })
      .catch(() => { clearTimeout(timer); fromCache().then((r) => (r ? finish(r) : finish(Response.error()))); });
  }));
});
