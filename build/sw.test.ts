import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildId, buildSwSource, classify, PUBLIC_CORE, swPlugin } from './sw-plugin';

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
function boot(opts: { files?: Net['files']; template?: string; core?: string[]; all?: string[]; id?: string } = {}) {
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
  const source = buildSwSource(opts.template ?? TEMPLATE, opts.core ?? CORE, opts.all ?? ALL, opts.id ?? 'v1abc');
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
      expect(a.source).not.toMatch(/__BUILD_ID__|__CORE__|__ALL__/);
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
});
