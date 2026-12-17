import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildId, buildSwSource, classify, CORE_ENGINE_FILE, PUBLIC_CORE, swPlugin, type FileSizes, type SwPackage } from './sw-plugin';

const TEMPLATE = readFileSync(new URL('./sw.template.js', import.meta.url), 'utf8');
const ORIGIN = 'https://app.test';
const CORE = ['index.html', 'assets/index-AAA.js', 'assets/index-AAA.css', 'manifest.webmanifest', 'icon-192.png'];
const ALL = ['assets/prettier-BBB.js', 'assets/svgo-CCC.js'];

// ---------- arnés: ejecuta el sw.js real con una CacheStorage en memoria ----------
type Stored = { body: string; status: number; headers: [string, string][] };
function makeCaches() {
  const stores = new Map<string, Map<string, Stored>>();
  const keyOf = (r: Request | string) => (typeof r === 'string' ? r : r.url);
  const rebuild = (s: Stored) => new Response(s.body, { status: s.status, headers: s.headers });
  const cacheObj = (name: string, fetcher: (r: Request) => Promise<Response>) => ({
    async match(r: Request | string) {
      const s = stores.get(name)?.get(keyOf(r));
      return s ? rebuild(s) : undefined;
    },
    async put(r: Request | string, res: Response) {
      stores.get(name)!.set(keyOf(r), { body: await res.clone().text(), status: res.status, headers: [...res.headers.entries()] });
    },
    async addAll(reqs: (Request | string)[]) {
      const got = await Promise.all(
        reqs.map(async (r) => {
          const res = await fetcher(typeof r === 'string' ? new Request(r) : r);
          if (!res.ok) throw new TypeError(`addAll: ${keyOf(r)} → ${res.status}`);
          return [r, res] as const;
        }),
      );
      for (const [r, res] of got) await this.put(r, res);
    },
    async keys() {
      return [...(stores.get(name)?.keys() ?? [])].map((u) => new Request(u));
    },
    async delete(r: Request | string) {
      return stores.get(name)?.delete(keyOf(r)) ?? false;
    },
  });
  return {
    stores,
    make(fetcher: (r: Request) => Promise<Response>) {
      return {
        async open(name: string) {
          if (!stores.has(name)) stores.set(name, new Map());
          return cacheObj(name, fetcher);
        },
        async keys() {
          return [...stores.keys()];
        },
        async delete(name: string) {
          return stores.delete(name);
        },
      };
    },
  };
}

type Net = { files: Record<string, { status?: number; type?: string; body?: string }>; offline: boolean; log: string[] };
function boot(
  opts: {
    files?: Net['files'];
    template?: string;
    core?: string[];
    all?: string[];
    id?: string;
    packages?: SwPackage[];
    sizes?: FileSizes;
  } = {},
) {
  const net: Net = {
    files:
      opts.files ??
      Object.fromEntries(
        [...CORE, ...ALL].map((f) => [f, { body: `contenido de ${f}`, type: f.endsWith('.html') ? 'text/html' : 'text/plain' }]),
      ),
    offline: false,
    log: [],
  };
  const fetcher = async (r: Request | string): Promise<Response> => {
    const req = typeof r === 'string' ? new Request(r) : r;
    net.log.push(req.url);
    if (net.offline) throw new TypeError('Failed to fetch');
    const path = new URL(req.url).pathname.replace(/^\//, '') || 'index.html';
    const f = net.files[path];
    if (!f) return new Response('no existe', { status: 404 });
    return new Response(f.body ?? '', { status: f.status ?? 200, headers: { 'content-type': f.type ?? 'text/plain' } });
  };
  const store = makeCaches();
  const handlers: Record<string, (e: unknown) => void> = {};
  const claimed: string[] = [];
  const self = {
    registration: { scope: ORIGIN + '/' },
    location: { origin: ORIGIN, href: ORIGIN + '/sw.js' },
    clients: {
      claim: async () => {
        claimed.push('claim');
      },
    },
    skipWaiting: () => {
      claimed.push('skipWaiting');
    },
    addEventListener: (n: string, f: (e: unknown) => void) => {
      handlers[n] = f;
    },
  };
  const source = buildSwSource(
    opts.template ?? TEMPLATE,
    opts.core ?? CORE,
    opts.all ?? ALL,
    opts.id ?? 'v1abc',
    opts.packages,
    opts.sizes,
  );
  new Function('self', 'caches', 'fetch', 'Request', 'Response', 'URL', source)(self, store.make(fetcher), fetcher, Request, Response, URL);
  const wait = async (e: { _p: Promise<unknown>[] }) => {
    await Promise.all(e._p);
  };
  const run = async (name: string, extra: Record<string, unknown> = {}) => {
    const e = {
      _p: [] as Promise<unknown>[],
      waitUntil(p: Promise<unknown>) {
        this._p.push(p);
      },
      ...extra,
    };
    handlers[name](e);
    await wait(e);
    return e;
  };
  const nav = async (
    url: string,
    o: { method?: string; mode?: string; destination?: string; headers?: Record<string, string> } = {},
  ): Promise<Response | null> => {
    const request = new Request(url, { method: o.method ?? 'GET', headers: o.headers });
    Object.defineProperty(request, 'mode', { value: o.mode ?? 'cors' });
    Object.defineProperty(request, 'destination', { value: o.destination ?? '' });
    let responded: Promise<Response> | null = null as Promise<Response> | null;
    handlers.fetch({
      request,
      respondWith: (p: Promise<Response>) => {
        responded = p;
      },
    });
    return responded;
  };
  const send = async (data: unknown, withPort = true) => {
    const msgs: { type: string; [k: string]: unknown }[] = [];
    const port = { postMessage: (m: { type: string }) => msgs.push(m) };
    await run('message', { data, ports: withPort ? [port] : [] });
    return msgs;
  };
  return { net, store, handlers, claimed, run, nav, send, cacheName: `dt-${opts.id ?? 'v1abc'}` };
}
const text = async (r: Response | null) => (await r!).text();

describe('service worker', () => {
  it('la plantilla no deja marcadores sin sustituir', () => {
    const s = buildSwSource(TEMPLATE, CORE, ALL, 'abc123');
    expect(s).not.toMatch(/__BUILD_ID__|__CORE__|__ALL__/);
    expect(s).toContain("const VERSION = 'abc123';");
    expect(() => new Function(s)).not.toThrow();
  });

  it('install: precachea el núcleo en la caché de su versión', async () => {
    const sw = boot();
    await sw.run('install');
    const cached = [...sw.store.stores.get(sw.cacheName)!.keys()].sort();
    expect(cached).toEqual(CORE.map((f) => `${ORIGIN}/${f}`).sort());
    expect(sw.net.log.some((u) => u.includes('prettier'))).toBe(false);
    expect(sw.claimed).toEqual([]);
  });
  it('install falla (y se reintentará) si falta un archivo del núcleo', async () => {
    const files = Object.fromEntries(CORE.map((f) => [f, { body: 'x' }]));
    delete files['assets/index-AAA.css'];
    const sw = boot({ files });
    await expect(sw.run('install')).rejects.toThrow(/addAll/);
  });

  it('activate: borra cachés de versiones anteriores y respeta las ajenas', async () => {
    const sw = boot();
    for (const n of ['dt-old1', 'dt-old2', sw.cacheName, 'otra-app'])
      await sw.run('install').then(() => sw.store.stores.set(n, sw.store.stores.get(n) ?? new Map()));
    await sw.run('activate');
    expect([...sw.store.stores.keys()].sort()).toEqual([sw.cacheName, 'otra-app'].sort());
    expect(sw.claimed).toContain('claim');
  });

  it('navegación: red primero, y sin conexión sirve el index guardado', async () => {
    const sw = boot();
    await sw.run('install');
    sw.net.files['index.html'].body = 'HTML NUEVO';
    expect(await text(await sw.nav(`${ORIGIN}/`, { mode: 'navigate' }))).toBe('HTML NUEVO');
    expect(await sw.store.stores.get(sw.cacheName)!.get(`${ORIGIN}/index.html`)!.body).toBe('HTML NUEVO');
    sw.net.offline = true;
    for (const url of [`${ORIGIN}/`, `${ORIGIN}/?x=1`, `${ORIGIN}/index.html`, `${ORIGIN}/#json`])
      expect(await text(await sw.nav(url, { mode: 'navigate' })), url).toBe('HTML NUEVO');
  });
  it('páginas propias (Acerca de, Privacidad y Licencia): cada una se guarda y se sirve sin conexión desde su propio archivo, sin pisar el index', async () => {
    const core = [...CORE, 'about/index.html', 'legal/index.html'];
    const files = Object.fromEntries(
      [...core, ...ALL].map((f) => [f, { body: `contenido de ${f}`, type: f.endsWith('.html') ? 'text/html' : 'text/plain' }]),
    );
    // el servidor falso busca «about/» → «about/», así que se registra también con la barra final
    files['about/'] = files['about/index.html'];
    files['legal/'] = files['legal/index.html'];
    const sw = boot({ core, files });
    await sw.run('install');
    files['about/'] = files['about/index.html'] = { body: 'ACERCA NUEVO', type: 'text/html' };
    expect(await text(await sw.nav(`${ORIGIN}/about/`, { mode: 'navigate' }))).toBe('ACERCA NUEVO');
    const stored = sw.store.stores.get(sw.cacheName)!;
    expect(stored.get(`${ORIGIN}/about/index.html`)!.body).toBe('ACERCA NUEVO');
    expect(stored.get(`${ORIGIN}/index.html`)!.body).toBe('contenido de index.html'); // la app no queda sustituida por la página
    sw.net.offline = true;
    for (const url of [`${ORIGIN}/about/`, `${ORIGIN}/about`, `${ORIGIN}/about/index.html`, `${ORIGIN}/about/#que-es`])
      expect(await text(await sw.nav(url, { mode: 'navigate' })), url).toBe('ACERCA NUEVO');
    expect(await text(await sw.nav(`${ORIGIN}/legal/`, { mode: 'navigate' }))).toBe('contenido de legal/index.html');
    // cualquier otra ruta sigue recibiendo la app
    expect(await text(await sw.nav(`${ORIGIN}/ruta/desconocida`, { mode: 'navigate' }))).toBe('contenido de index.html');
    expect(await text(await sw.nav(`${ORIGIN}/`, { mode: 'navigate' }))).toBe('contenido de index.html');
  });
  it('un iframe (sandbox del Playground) no se confunde con la app: ni sustituye al index guardado ni recibe el index sin conexión', async () => {
    const core = [...CORE, 'sandbox/run.htm'];
    const files = Object.fromEntries(
      [...core, ...ALL].map((f) => [f, { body: `contenido de ${f}`, type: f.endsWith('.html') ? 'text/html' : 'text/plain' }]),
    );
    const sw = boot({ core, files });
    await sw.run('install');
    const frame = `${ORIGIN}/sandbox/run.htm`;
    expect(await text(await sw.nav(frame, { mode: 'navigate', destination: 'iframe' }))).toBe('contenido de sandbox/run.htm');
    // con conexión no pisa el index.html guardado…
    expect(sw.store.stores.get(sw.cacheName)!.get(`${ORIGIN}/index.html`)!.body).toBe('contenido de index.html');
    // …y sin conexión sirve su propio archivo precacheado, no la app
    sw.net.offline = true;
    expect(await text(await sw.nav(frame, { mode: 'navigate', destination: 'iframe' }))).toBe('contenido de sandbox/run.htm');
    expect(await text(await sw.nav(`${ORIGIN}/`, { mode: 'navigate', destination: 'document' }))).toBe('contenido de index.html');
  });
  it('navegación sin conexión y sin nada guardado: 503 legible', async () => {
    const sw = boot();
    sw.net.offline = true;
    const res = (await sw.nav(`${ORIGIN}/`, { mode: 'navigate' }))!;
    expect((await res).status).toBe(503);
    expect(await (await res).text()).toContain('Sin conexión');
  });
  it('navegación: una respuesta de error no sustituye al index guardado', async () => {
    const sw = boot();
    await sw.run('install');
    sw.net.files['index.html'] = { status: 500, body: 'ERROR', type: 'text/html' };
    expect((await (await sw.nav(`${ORIGIN}/`, { mode: 'navigate' }))!).status).toBe(500);
    expect(sw.store.stores.get(sw.cacheName)!.get(`${ORIGIN}/index.html`)!.body).toBe('contenido de index.html');
    sw.net.files['index.html'] = { body: '{"no":"html"}', type: 'application/json' };
    await sw.nav(`${ORIGIN}/`, { mode: 'navigate' });
    expect(sw.store.stores.get(sw.cacheName)!.get(`${ORIGIN}/index.html`)!.body).toBe('contenido de index.html');
  });

  it('assets: caché primero y se guardan al usarse', async () => {
    const sw = boot();
    await sw.run('install');
    const before = sw.net.log.length;
    expect(await text(await sw.nav(`${ORIGIN}/assets/index-AAA.js`))).toBe('contenido de assets/index-AAA.js');
    expect(sw.net.log.length).toBe(before); // del núcleo ya cacheado: sin red
    expect(await text(await sw.nav(`${ORIGIN}/assets/prettier-BBB.js`))).toBe('contenido de assets/prettier-BBB.js');
    expect(sw.net.log.length).toBe(before + 1);
    sw.net.offline = true;
    expect(await text(await sw.nav(`${ORIGIN}/assets/prettier-BBB.js`))).toBe('contenido de assets/prettier-BBB.js');
    await expect(sw.nav(`${ORIGIN}/assets/svgo-CCC.js`)).rejects.toThrow(); // no usado antes y sin red
  });
  it('assets desconocidos o con error no se guardan', async () => {
    const sw = boot();
    sw.net.files['assets/viejo-ZZZ.js'] = { body: 'viejo' };
    sw.net.files['assets/svgo-CCC.js'] = { status: 500, body: 'fallo' };
    await sw.run('install');
    await sw.nav(`${ORIGIN}/assets/viejo-ZZZ.js`);
    await sw.nav(`${ORIGIN}/assets/svgo-CCC.js`);
    const keys = [...sw.store.stores.get(sw.cacheName)!.keys()];
    expect(keys).not.toContain(`${ORIGIN}/assets/viejo-ZZZ.js`);
    expect(keys).not.toContain(`${ORIGIN}/assets/svgo-CCC.js`);
  });

  it('otros archivos: red primero con respaldo, solo guarda los conocidos', async () => {
    const sw = boot();
    sw.net.files['api/datos'] = { body: 'datos' };
    await sw.run('install');
    sw.net.files['manifest.webmanifest'].body = 'manifiesto nuevo';
    expect(await text(await sw.nav(`${ORIGIN}/manifest.webmanifest`))).toBe('manifiesto nuevo');
    sw.net.offline = true;
    expect(await text(await sw.nav(`${ORIGIN}/manifest.webmanifest`))).toBe('manifiesto nuevo');
    sw.net.offline = false;
    await sw.nav(`${ORIGIN}/api/datos`);
    expect([...sw.store.stores.get(sw.cacheName)!.keys()]).not.toContain(`${ORIGIN}/api/datos`);
    sw.net.offline = true;
    await expect(sw.nav(`${ORIGIN}/api/datos`)).rejects.toThrow();
  });

  it('ignora lo que no le corresponde', async () => {
    const sw = boot();
    expect(await sw.nav(`${ORIGIN}/x`, { method: 'POST' })).toBeNull();
    expect(await sw.nav('https://otro.test/x.js')).toBeNull();
    expect(await sw.nav(`${ORIGIN}/assets/index-AAA.js`, { headers: { range: 'bytes=0-9' } })).toBeNull();
    expect(await sw.nav(`${ORIGIN}/assets/index-AAA.js`)).not.toBeNull();
  });

  it('mensajes: SKIP_WAITING solo cuando se pide', async () => {
    const sw = boot();
    await sw.run('install');
    expect(sw.claimed).not.toContain('skipWaiting');
    await sw.send({ type: 'SKIP_WAITING' });
    expect(sw.claimed).toContain('skipWaiting');
    expect(await sw.send({ type: 'DESCONOCIDO' })).toEqual([]);
    await expect(sw.send(undefined as never)).resolves.toEqual([]);
    await expect(sw.send({ type: 'CACHE_STATUS' }, false)).resolves.toEqual([]);
  });
  it('CACHE_STATUS cuenta lo guardado', async () => {
    const sw = boot({ id: 'zz9' });
    await sw.run('install');
    expect(await sw.send({ type: 'CACHE_STATUS' })).toEqual([{ type: 'result', value: { version: 'zz9', cached: 5, total: 7 } }]);
  });
  it('PRECACHE_ALL descarga lo que falta con progreso, y no repite lo ya guardado', async () => {
    const sw = boot();
    await sw.run('install');
    const before = sw.net.log.length;
    const msgs = await sw.send({ type: 'PRECACHE_ALL' });
    expect(sw.net.log.length - before).toBe(2); // solo los dos trozos diferidos
    const progress = msgs.filter((m) => m.type === 'progress') as unknown as { done: number; total: number; failed: number }[];
    expect(progress).toHaveLength(7);
    expect(progress.map((p) => p.done)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(progress.every((p) => p.total === 7 && p.failed === 0)).toBe(true);
    expect(msgs[msgs.length - 1]).toEqual({ type: 'result', value: { done: 7, total: 7, failed: 0 } });
    expect((await sw.send({ type: 'CACHE_STATUS' }))[0]).toMatchObject({ value: { cached: 7, total: 7 } });
    sw.net.offline = true;
    expect(await text(await sw.nav(`${ORIGIN}/assets/svgo-CCC.js`))).toBe('contenido de assets/svgo-CCC.js');
    const again = await sw.send({ type: 'PRECACHE_ALL' });
    expect(again[again.length - 1]).toEqual({ type: 'result', value: { done: 7, total: 7, failed: 0 } });
  });
  it('PRECACHE_ALL cuenta los fallos y sigue con el resto', async () => {
    const sw = boot();
    await sw.run('install');
    sw.net.files['assets/prettier-BBB.js'] = { status: 404 };
    const msgs = await sw.send({ type: 'PRECACHE_ALL' });
    expect(msgs[msgs.length - 1]).toEqual({ type: 'result', value: { done: 7, total: 7, failed: 1 } });
    expect((await sw.send({ type: 'CACHE_STATUS' }))[0]).toMatchObject({ value: { cached: 6, total: 7 } });
    sw.net.offline = true;
    const off = await sw.send({ type: 'PRECACHE_ALL' });
    expect(off[off.length - 1]).toMatchObject({ value: { failed: 1 } });
  });
  it('PRECACHE_ALL sin red desde cero: todo falla pero no se cuelga', async () => {
    const sw = boot();
    await sw.run('install');
    sw.net.offline = true;
    sw.store.stores.get(sw.cacheName)!.delete(`${ORIGIN}/icon-192.png`);
    const msgs = await sw.send({ type: 'PRECACHE_ALL' });
    expect(msgs[msgs.length - 1]).toEqual({ type: 'result', value: { done: 7, total: 7, failed: 3 } });
  });
});

describe('plugin de build', () => {
  it('buildId depende del contenido y no del orden', () => {
    expect(buildId(['a', 'b'], 'x')).toBe(buildId(['b', 'a'], 'x'));
    expect(buildId(['a', 'b'], 'x')).not.toBe(buildId(['a', 'b'], 'y'));
    expect(buildId(['a', 'b'], 'x')).not.toBe(buildId(['a', 'c'], 'x'));
    expect(buildId(['a'], 'x')).toMatch(/^[0-9a-f]{12}$/);
  });
  it('buildSwSource separa núcleo y resto sin duplicados', () => {
    const s = buildSwSource(
      'const CORE = __CORE__; const ALL = __ALL__; const V = "__BUILD_ID__";',
      ['b', 'a', 'a'],
      ['c', 'a', 'd'],
      'id1',
    );
    expect(s).toBe('const CORE = ["a","b"]; const ALL = ["c","d"]; const V = "id1";');
  });
  it('classify: núcleo = entrada + sus importaciones estáticas + CSS + fuentes + HTML; lo demás es diferido', () => {
    const bundle = {
      'index.html': { type: 'asset', fileName: 'index.html' },
      'assets/index-A.js': { type: 'chunk', fileName: 'assets/index-A.js', isEntry: true, imports: ['assets/vendor-V.js'] },
      'assets/vendor-V.js': { type: 'chunk', fileName: 'assets/vendor-V.js', imports: ['assets/deep-D.js'] },
      'assets/deep-D.js': { type: 'chunk', fileName: 'assets/deep-D.js', imports: [] },
      'assets/index-A.css': { type: 'asset', fileName: 'assets/index-A.css' },
      'assets/prettier-P.js': { type: 'chunk', fileName: 'assets/prettier-P.js', imports: ['assets/vendor-V.js'] },
      'assets/prettier-P.js.map': { type: 'asset', fileName: 'assets/prettier-P.js.map' },
      'assets/font-F.woff2': { type: 'asset', fileName: 'assets/font-F.woff2' },
      'sw.js': { type: 'asset', fileName: 'sw.js' },
    } as const;
    const r = classify(bundle as never);
    expect(r.core.sort()).toEqual([
      'assets/deep-D.js',
      'assets/font-F.woff2',
      'assets/index-A.css',
      'assets/index-A.js',
      'assets/vendor-V.js',
      'index.html',
    ]);
    expect(r.all.sort()).toEqual(['assets/prettier-P.js']);
  });
  it('classify: los trozos con definiciones de herramientas (src/tools/defs) son núcleo aunque no los importe la entrada, con sus dependencias', () => {
    const bundle = {
      'assets/index-A.js': { type: 'chunk', fileName: 'assets/index-A.js', isEntry: true, imports: [], moduleIds: ['/p/src/main.tsx'] },
      'assets/text-T.js': {
        type: 'chunk',
        fileName: 'assets/text-T.js',
        imports: ['assets/bytes-B.js'],
        moduleIds: ['/p/src/tools/defs/text.ts'],
      },
      'assets/win-W.js': { type: 'chunk', fileName: 'assets/win-W.js', imports: [], moduleIds: ['C:\\p\\src\\tools\\defs\\dates.ts'] }, // rutas de Windows
      'assets/bytes-B.js': { type: 'chunk', fileName: 'assets/bytes-B.js', imports: [], moduleIds: ['/p/src/tools/lib/bytes.ts'] },
      // una librería de herramienta (diferida con await import) NO es una definición: sigue siendo diferida
      'assets/ssh-S.js': { type: 'chunk', fileName: 'assets/ssh-S.js', imports: [], moduleIds: ['/p/src/tools/lib/ssh.ts'] },
      // un archivo cualquiera dentro de una carpeta que solo se llama «defs» fuera de src/tools no cuenta
      'assets/other-O.js': { type: 'chunk', fileName: 'assets/other-O.js', imports: [], moduleIds: ['/p/node_modules/x/defs/y.ts'] },
    } as const;
    const r = classify(bundle as never);
    expect(r.core.sort()).toEqual(['assets/bytes-B.js', 'assets/index-A.js', 'assets/text-T.js', 'assets/win-W.js']);
    expect(r.all.sort()).toEqual(['assets/other-O.js', 'assets/ssh-S.js']);
  });
  it('classify: el Worker de motores y el motor regex son núcleo; los motores con librería diferida, no', () => {
    const asset = (fileName: string) => [fileName, { type: 'asset', fileName }];
    const bundle = Object.fromEntries([
      ['assets/index-A.js', { type: 'chunk', fileName: 'assets/index-A.js', isEntry: true, imports: [], moduleIds: [] }],
      asset('assets/engine.worker-W1.js'),
      asset('assets/regex.engine-R1.js'),
      asset('assets/prettier.engine-P1.js'),
      asset('assets/terser.engine-T1.js'),
      asset('assets/diff.engine-D1.js'),
      asset('assets/standalone-S1.js'),
      asset('assets/sql.worker-Q1.js'),
    ]);
    const r = classify(bundle as never);
    expect(r.core.sort()).toEqual(['assets/engine.worker-W1.js', 'assets/index-A.js', 'assets/regex.engine-R1.js']);
    expect(r.all.sort()).toEqual([
      'assets/diff.engine-D1.js',
      'assets/prettier.engine-P1.js',
      'assets/sql.worker-Q1.js',
      'assets/standalone-S1.js',
      'assets/terser.engine-T1.js',
    ]);
    // no confunde con otros archivos de nombre parecido
    expect(CORE_ENGINE_FILE.test('assets/regexlib-X.js')).toBe(false);
    expect(CORE_ENGINE_FILE.test('assets/myengine.worker-X.js')).toBe(false);
  });
  it('generateBundle emite sw.js con la lista real y cambia el id si cambia un icono', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swp-'));
    try {
      for (const f of PUBLIC_CORE.slice(0, 2)) writeFileSync(join(dir, f), 'icono-1');
      const bundle = {
        'index.html': { type: 'asset', fileName: 'index.html', source: '<html>1</html>' },
        'assets/index-A.js': { type: 'chunk', fileName: 'assets/index-A.js', isEntry: true, imports: [] },
        'assets/lazy-L.js': { type: 'chunk', fileName: 'assets/lazy-L.js', imports: [] },
      };
      const gen = () => {
        const p = swPlugin() as unknown as {
          configResolved: (c: unknown) => void;
          generateBundle: (this: unknown, o: unknown, b: unknown) => void;
        };
        const emitted: { fileName: string; source: string }[] = [];
        p.configResolved({ publicDir: dir });
        p.generateBundle.call({ emitFile: (f: { fileName: string; source: string }) => emitted.push(f) }, {}, bundle);
        return emitted;
      };
      const [a] = gen();
      expect(a.fileName).toBe('sw.js');
      expect(a.source).not.toMatch(/__BUILD_ID__|__CORE__|__ALL__|__PACKAGES__/);
      const core = JSON.parse(/const CORE = (\[.*\]);/.exec(a.source)![1]);
      const all = JSON.parse(/const ALL = (\[.*\]);/.exec(a.source)![1]);
      expect(core).toEqual(['assets/index-A.js', 'icon-192.png', 'index.html', 'manifest.webmanifest']);
      expect(all).toEqual(['assets/lazy-L.js']);
      const id1 = /const VERSION = '([0-9a-f]{12})'/.exec(a.source)![1];
      expect(/const VERSION = '([0-9a-f]{12})'/.exec(gen()[0].source)![1]).toBe(id1);
      writeFileSync(join(dir, 'icon-192.png'), 'icono-2');
      expect(/const VERSION = '([0-9a-f]{12})'/.exec(gen()[0].source)![1]).not.toBe(id1);
      bundle['index.html'].source = '<html>2</html>';
      expect(/const VERSION = '([0-9a-f]{12})'/.exec(gen()[0].source)![1]).not.toBe(id1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('paquetes opcionales (PACKAGES_STATUS y SET_PACKAGES)', () => {
    // Prettier en miniatura: «std» lo comparten dos paquetes, como el núcleo de Prettier entre sus lenguajes.
    const ALLP = ['assets/std-1.js', 'assets/ts-2.js', 'assets/css-3.js', 'assets/svgo-4.js'];
    const PKGS: SwPackage[] = [
      { id: 'fmt-ts', label: 'TS', desc: 'd', tools: 't', files: ['assets/std-1.js', 'assets/ts-2.js'] },
      { id: 'fmt-css', label: 'CSS', desc: 'd', tools: 't', files: ['assets/std-1.js', 'assets/css-3.js'] },
      { id: 'svgo', label: 'SVGO', desc: 'd', tools: 't', files: ['assets/svgo-4.js'] },
    ];
    const SIZES: FileSizes = {
      'assets/std-1.js': [1000, 300],
      'assets/ts-2.js': [5000, 1200],
      'assets/css-3.js': [2000, 500],
      'assets/svgo-4.js': [3000, 800],
    };
    const files = Object.fromEntries([...CORE, ...ALLP].map((f) => [f, { body: `contenido de ${f}`, type: 'text/plain' }]));
    const setup = async () => {
      const sw = boot({ all: ALLP, packages: PKGS, sizes: SIZES, files });
      await sw.run('install');
      return sw;
    };
    const cached = (sw: Awaited<ReturnType<typeof setup>>) =>
      [...sw.store.stores.get(sw.cacheName)!.keys()].map((u) => u.replace(ORIGIN + '/', '')).sort();
    const set = async (sw: Awaited<ReturnType<typeof setup>>, ids: unknown) => {
      const msgs = await sw.send({ type: 'SET_PACKAGES', ids });
      return { msgs, last: msgs[msgs.length - 1] as { type: string; value?: Record<string, unknown>; message?: string } };
    };

    it('PACKAGES_STATUS: lista los paquetes con el tamaño y el estado de cada archivo', async () => {
      const sw = await setup();
      const [m] = await sw.send({ type: 'PACKAGES_STATUS' });
      const v = m.value as {
        version: string;
        packages: { id: string; files: { f: string; raw: number; br: number; cached: boolean }[] }[];
      };
      expect(v.version).toBe('v1abc');
      expect(v.packages.map((p) => p.id)).toEqual(['fmt-ts', 'fmt-css', 'svgo']);
      expect(v.packages[0].files).toEqual([
        { f: 'assets/std-1.js', raw: 1000, br: 300, cached: false },
        { f: 'assets/ts-2.js', raw: 5000, br: 1200, cached: false },
      ]);
      // lo que se guarda por haberlo usado también cuenta como guardado
      await sw.nav(ORIGIN + '/assets/svgo-4.js');
      const [m2] = await sw.send({ type: 'PACKAGES_STATUS' });
      expect((m2.value as typeof v).packages[2].files[0].cached).toBe(true);
    });

    it('SET_PACKAGES descarga solo la unión de los paquetes pedidos, con progreso', async () => {
      const sw = await setup();
      const { msgs, last } = await set(sw, ['fmt-ts']);
      expect(cached(sw)).toEqual([...CORE, 'assets/std-1.js', 'assets/ts-2.js'].sort());
      expect(last).toEqual({ type: 'result', value: { done: 2, total: 2, failed: 0, removed: 0, unknown: [] } });
      const prog = msgs.filter((x) => x.type === 'progress') as unknown as { done: number; total: number }[];
      expect(prog.map((p) => p.done)).toEqual([1, 2]);
      expect(prog.every((p) => p.total === 2)).toBe(true);
    });

    it('un archivo compartido solo se quita cuando ya no lo necesita ningún paquete guardado', async () => {
      const sw = await setup();
      await set(sw, ['fmt-ts', 'fmt-css']);
      expect(cached(sw)).toEqual([...CORE, 'assets/css-3.js', 'assets/std-1.js', 'assets/ts-2.js'].sort());
      const r1 = await set(sw, ['fmt-css']); // se quita TS: ts-2 sale, std-1 se queda (lo usa CSS)
      expect(cached(sw)).toEqual([...CORE, 'assets/css-3.js', 'assets/std-1.js'].sort());
      expect(r1.last.value).toMatchObject({ removed: 1, total: 0, failed: 0 });
      const r2 = await set(sw, []);
      expect(cached(sw)).toEqual([...CORE].sort());
      expect(r2.last.value).toMatchObject({ removed: 2 });
    });

    it('nunca toca el núcleo, ni siquiera con una lista vacía', async () => {
      const sw = await setup();
      await set(sw, []);
      expect(cached(sw)).toEqual([...CORE].sort());
    });

    it('lo guardado «por uso» de un paquete no elegido se quita (es lo que significa desmarcarlo)', async () => {
      const sw = await setup();
      await sw.nav(ORIGIN + '/assets/svgo-4.js');
      expect(cached(sw)).toContain('assets/svgo-4.js');
      await set(sw, ['fmt-css']);
      expect(cached(sw)).not.toContain('assets/svgo-4.js');
    });

    it('es idempotente: repetir la misma petición no vuelve a descargar nada', async () => {
      const sw = await setup();
      await set(sw, ['fmt-ts']);
      sw.net.log.length = 0;
      const r = await set(sw, ['fmt-ts']);
      expect(sw.net.log).toEqual([]);
      expect(r.last.value).toMatchObject({ done: 0, total: 0, removed: 0 });
    });

    it('ids desconocidos se ignoran y se informa; una petición mal formada NO vacía la caché', async () => {
      const sw = await setup();
      await set(sw, ['svgo']);
      const r = await set(sw, ['svgo', 'no-existe']);
      expect(r.last.value).toMatchObject({ unknown: ['no-existe'], removed: 0 });
      for (const bad of [undefined, null, 'svgo', { 0: 'svgo' }, 7]) {
        const e = await set(sw, bad);
        expect(e.last.type).toBe('error');
        expect(e.last.message).toMatch(/lista de paquetes/);
      }
      expect(cached(sw)).toContain('assets/svgo-4.js');
    });

    it('sin conexión: cuenta los fallos, no guarda nada a medias y conserva lo ya guardado', async () => {
      const sw = await setup();
      await set(sw, ['svgo']);
      sw.net.offline = true;
      const r = await set(sw, ['svgo', 'fmt-ts']);
      expect(r.last.value).toMatchObject({ done: 2, total: 2, failed: 2, removed: 0 });
      expect(cached(sw)).toEqual([...CORE, 'assets/svgo-4.js'].sort());
    });

    it('un archivo que da 404 cuenta como fallo y los demás se guardan', async () => {
      const f = { ...files, 'assets/ts-2.js': { status: 404, body: 'no' } };
      const sw = boot({ all: ALLP, packages: PKGS, sizes: SIZES, files: f });
      await sw.run('install');
      const r = await set(sw, ['fmt-ts']);
      expect(r.last.value).toMatchObject({ done: 2, total: 2, failed: 1 });
      expect(cached(sw)).toContain('assets/std-1.js');
      expect(cached(sw)).not.toContain('assets/ts-2.js');
    });

    it('prune:false solo descarga y no quita lo guardado por uso (resincronización silenciosa tras actualizar)', async () => {
      const sw = await setup();
      await sw.nav(ORIGIN + '/assets/svgo-4.js'); // guardado por uso, fuera de los paquetes pedidos
      const msgs = await sw.send({ type: 'SET_PACKAGES', ids: ['fmt-css'], prune: false });
      expect(msgs[msgs.length - 1]).toMatchObject({ value: { done: 2, total: 2, failed: 0, removed: 0 } });
      expect(cached(sw)).toEqual([...CORE, 'assets/css-3.js', 'assets/std-1.js', 'assets/svgo-4.js'].sort());
    });

    it('PRECACHE_ALL sigue funcionando como antes (todo, también lo que ningún paquete reclama)', async () => {
      const sw = await setup();
      const msgs = await sw.send({ type: 'PRECACHE_ALL' });
      expect((msgs[msgs.length - 1] as unknown as { value: unknown }).value).toMatchObject({ failed: 0 });
      expect(cached(sw)).toEqual([...CORE, ...ALLP].sort());
    });

    it('sin paquetes definidos (build antiguo o sin librerías) responde con listas vacías', async () => {
      const sw = boot();
      await sw.run('install');
      const [m] = await sw.send({ type: 'PACKAGES_STATUS' });
      expect((m.value as { packages: unknown[] }).packages).toEqual([]);
      const r = await sw.send({ type: 'SET_PACKAGES', ids: ['x'] });
      expect(r[r.length - 1]).toMatchObject({ type: 'result', value: { total: 0, removed: 0, unknown: ['x'] } });
    });
  });
});
