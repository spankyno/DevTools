/* DevTools Toolbox · service worker (generado en el build; no editar el resultado en dist/).
 *
 * Estrategia:
 *  - Instalación: precachea el «núcleo» (HTML, JS de entrada, CSS, manifiesto e iconos).
 *  - Los archivos con hash de /assets/ (inmutables) se sirven primero de la caché y se guardan al usarse.
 *  - Navegación: red primero, con el HTML cacheado de esa misma página como respaldo sin conexión (index.html, about/index.html,
 *    legal/index.html…); cualquier otra ruta recibe el index.html (la aplicación).
 *  - Cada build usa su propia caché y la activación borra las anteriores (no se acumulan archivos viejos).
 *  - No se activa una versión nueva por sorpresa: espera a que el usuario pulse «Actualizar» (mensaje SKIP_WAITING),
 *    para no romper una página abierta que aún pida los trozos de código de la versión anterior.
 *  - Mensajes: CACHE_STATUS, PRECACHE_ALL (descarga todo para uso sin conexión, con progreso), PACKAGES_STATUS (paquetes opcionales con su
 *    tamaño y estado) y SET_PACKAGES (deja guardados exactamente los paquetes indicados: descarga lo que falta y quita lo que sobra;
 *    nunca toca el núcleo ni los archivos que otro paquete guardado sigue necesitando).
 */
const VERSION = '__BUILD_ID__';
const CACHE = 'dt-' + VERSION;
const CORE = __CORE__;
const ALL = __ALL__;
// Paquetes opcionales: { id, label, desc, tools, files: [[ruta, bytes en disco, bytes de descarga], …] }. Un archivo puede estar en varios.
const PACKAGES = __PACKAGES__;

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

// Páginas HTML propias además de la aplicación: «about/», «legal/»… (toda carpeta con su index.html en el núcleo).
const PAGES = CORE.filter((p) => /^[^/]+\/index\.html$/.test(p)).map((p) => p.slice(0, -'index.html'.length));

// Archivo guardado que corresponde a una navegación: la página propia si la URL es suya y, para el resto, la aplicación.
function pageKey(url) {
  const scope = new URL(self.registration.scope).pathname;
  const rel = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : '';
  const dir = PAGES.find((d) => rel === d || rel === d.slice(0, -1) || rel === d + 'index.html');
  return abs(dir ? dir + 'index.html' : 'index.html');
}

async function navigate(req) {
  const cache = await caches.open(CACHE);
  const key = pageKey(new URL(req.url));
  try {
    const res = await fetch(req);
    if (cacheable(res) && (res.headers.get('content-type') || '').includes('text/html')) await cache.put(key, res.clone());
    return res;
  } catch {
    return (
      (await cache.match(key)) ||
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

// Descarga (de 4 en 4) las URL que aún no están en la caché, informando del progreso por el puerto.
async function download(urls, port) {
  const cache = await caches.open(CACHE);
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
  return { done, total, failed };
}

async function precacheAll(port) {
  const r = await download(KNOWN(), port);
  if (port) port.postMessage({ type: 'result', value: r });
}

async function packagesStatus() {
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  return {
    version: VERSION,
    packages: PACKAGES.map((p) => ({
      id: p.id,
      label: p.label,
      desc: p.desc,
      tools: p.tools,
      files: p.files.map(([f, raw, br]) => ({ f, raw, br, cached: have.has(abs(f)) })),
    })),
  };
}

// Deja guardados EXACTAMENTE los paquetes pedidos (la unión de sus archivos): descarga lo que falta y quita lo opcional que sobra.
async function setPackages(ids, port, prune = true) {
  // Una petición mal formada NO debe interpretarse como «ninguno» (vaciaría la caché opcional).
  if (!Array.isArray(ids)) throw new Error('SET_PACKAGES necesita la lista de paquetes que se quieren guardar.');
  const wanted = new Set(ids.filter((x) => typeof x === 'string'));
  const want = new Set(PACKAGES.filter((p) => wanted.has(p.id)).flatMap((p) => p.files.map(([f]) => abs(f))));
  const optional = new Set(ALL.map(abs)); // el núcleo nunca se quita
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  // prune=false (resincronización silenciosa tras una actualización): solo descarga, nunca quita lo que el usuario guardó al usarlo.
  const stale = prune ? [...have].filter((u) => optional.has(u) && !want.has(u)) : [];
  await Promise.all(stale.map((u) => cache.delete(u)));
  const r = await download(
    [...want].filter((u) => !have.has(u)),
    port,
  );
  if (port)
    port.postMessage({
      type: 'result',
      value: { ...r, removed: stale.length, unknown: [...wanted].filter((x) => !PACKAGES.some((p) => p.id === x)) },
    });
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
  else if (d.type === 'PACKAGES_STATUS')
    event.waitUntil(
      reply(
        packagesStatus().then((value) => {
          if (port) port.postMessage({ type: 'result', value });
        }),
      ),
    );
  else if (d.type === 'SET_PACKAGES') event.waitUntil(reply(setPackages(d.ids, port, d.prune !== false)));
});
