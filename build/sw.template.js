/* DevTools Toolbox · service worker (generado en el build; no editar el resultado en dist/).
 *
 * Estrategia:
 *  - Instalación: precachea el «núcleo» (HTML, JS de entrada, CSS, manifiesto e iconos).
 *  - Los archivos con hash de /assets/ (inmutables) se sirven primero de la caché y se guardan al usarse.
 *  - Navegación: red primero, con el index.html cacheado como respaldo sin conexión.
 *  - Cada build usa su propia caché y la activación borra las anteriores (no se acumulan archivos viejos).
 *  - No se activa una versión nueva por sorpresa: espera a que el usuario pulse «Actualizar» (mensaje SKIP_WAITING),
 *    para no romper una página abierta que aún pida los trozos de código de la versión anterior.
 *  - Mensajes: CACHE_STATUS y PRECACHE_ALL (descarga todo para uso sin conexión, con progreso).
 */
const VERSION = '__BUILD_ID__';
const CACHE = 'dt-' + VERSION;
const CORE = __CORE__;
const ALL = __ALL__;

const abs = (p) => new URL(p, self.registration.scope).href;
const KNOWN = () => [...new Set([...CORE, ...ALL].map(abs))];
const isKnown = (url) => KNOWN().includes(url);
const cacheable = (res) => res && res.ok && (res.type === 'basic' || res.type === 'default');

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(CORE.map((p) => new Request(abs(p), { cache: 'reload' })));
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('dt-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function navigate(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (cacheable(res) && (res.headers.get('content-type') || '').includes('text/html')) await cache.put(abs('index.html'), res.clone());
    return res;
  } catch {
    return (
      (await cache.match(abs('index.html'))) ||
      new Response('Sin conexión y la aplicación aún no está guardada.', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    );
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (cacheable(res) && isKnown(req.url)) await cache.put(req.url, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (cacheable(res) && isKnown(req.url)) await cache.put(req.url, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(req.url);
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // Un iframe (p. ej. el sandbox del Playground) también es una «navegación», pero no es la app: si se tratara como tal,
    // sin conexión devolvería el index.html y, con conexión, su HTML sobrescribiría el index.html guardado.
    if (req.destination === 'iframe' || req.destination === 'frame') return event.respondWith(networkFirst(req));
    return event.respondWith(navigate(req));
  }
  if (url.pathname.includes('/assets/')) return event.respondWith(cacheFirst(req));
  return event.respondWith(networkFirst(req));
});

async function status() {
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  const urls = KNOWN();
  return { version: VERSION, cached: urls.filter((u) => have.has(u)).length, total: urls.length };
}

async function precacheAll(port) {
  const cache = await caches.open(CACHE);
  const urls = KNOWN();
  const total = urls.length;
  let done = 0,
    failed = 0;
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(
      urls.slice(i, i + 4).map(async (u) => {
        try {
          if (!(await cache.match(u))) {
            const res = await fetch(new Request(u, { cache: 'reload' }));
            if (!cacheable(res)) throw new Error('respuesta no válida');
            await cache.put(u, res);
          }
        } catch {
          failed++;
        }
        done++;
        if (port) port.postMessage({ type: 'progress', done, total, failed });
      }),
    );
  }
  if (port) port.postMessage({ type: 'result', value: { done, total, failed } });
}

self.addEventListener('message', (event) => {
  const d = event.data || {};
  const port = event.ports && event.ports[0];
  if (d.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  const reply = (p) =>
    p.catch((e) => {
      if (port) port.postMessage({ type: 'error', message: String((e && e.message) || e) });
    });
  if (d.type === 'CACHE_STATUS')
    event.waitUntil(
      reply(
        status().then((value) => {
          if (port) port.postMessage({ type: 'result', value });
        }),
      ),
    );
  else if (d.type === 'PRECACHE_ALL') event.waitUntil(reply(precacheAll(port)));
});
