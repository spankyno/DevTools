import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
// Presupuesto del trozo de entrada (bytes sin comprimir). Súbelo solo a propósito: es lo que se descarga siempre.
// Hoy ≈ 327 kB (v1.6.4). Antes de las «definiciones diferidas» (fase B) llegó a 544 kB porque TODAS las definiciones (textos, muestras, consejos…)
// vivían en la entrada. Ahora solo va el índice ligero (src/tools/index.generated.ts); cada herramienta se carga al abrirla. Un tope tan cercano
// a la cifra real hace que cualquier regresión (p. ej. importar tools/registry desde la interfaz) falle de inmediato.
const ENTRY_BUDGET = 345_000;

type Out = {
  fileName: string;
  name?: string;
  type: 'chunk' | 'asset';
  isEntry?: boolean;
  code?: string;
  moduleIds?: string[];
  source?: string | Uint8Array;
};

async function realBuild() {
  // vitest fuerza NODE_ENV=test, lo que metería React en modo desarrollo y falsearía el tamaño.
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const res = (await build({
      root,
      mode: 'production',
      logLevel: 'silent',
      build: { write: false, outDir: join(root, 'dist-test') },
    })) as unknown as { output: Out[] } | { output: Out[] }[];
    return summarize((Array.isArray(res) ? res[0] : res).output);
  } finally {
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;
  }
}
function summarize(out: Out[]) {
  const get = (n: string) => out.find((o) => o.fileName === n);
  return { out, sw: String(get('sw.js')?.source ?? ''), get };
}
const isMain = (o: Out) => o.type === 'chunk' && !!o.isEntry && o.name === 'main';
const list = (src: string, name: 'CORE' | 'ALL'): string[] => JSON.parse(new RegExp(`const ${name} = (\\[.*?\\]);`).exec(src)![1]);

describe('build real de Vite', () => {
  it('genera un sw.js coherente con los archivos reales', async () => {
    const { out, sw, get } = await realBuild();
    expect(sw).not.toBe('');
    expect(sw).not.toMatch(/__BUILD_ID__|__CORE__|__ALL__/);
    const core = list(sw, 'CORE'),
      all = list(sw, 'ALL');
    const names = new Set(out.map((o) => o.fileName));

    // el HTML debe estar en el núcleo (el plugin corre después del plugin HTML de Vite)
    expect(core).toContain('index.html');
    expect(core).toContain('manifest.webmanifest');
    for (const icon of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) expect(core).toContain(icon);
    const entry = out.find(isMain)!;
    expect(core).toContain(entry.fileName);
    expect(core.some((f) => f.endsWith('.css'))).toBe(true);
    // las fuentes son locales y forman parte del núcleo (la app se ve igual sin conexión)
    expect(core.filter((f) => f.endsWith('.woff2')).length).toBeGreaterThanOrEqual(4);
    // las páginas del sandbox del Playground se precachean (el iframe debe cargar sin conexión)
    for (const f of ['sandbox/run.htm', 'sandbox/run-net.htm']) expect(core).toContain(f);

    // privacidad: ninguna referencia a servidores de fuentes ni a otros orígenes de recursos en el HTML, el CSS o los trozos
    const external = out.flatMap((o) => {
      const text = o.type === 'chunk' ? String(o.code ?? '') : String(o.source);
      return /fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs\./.test(text) ? [o.fileName] : [];
    });
    expect(external, 'archivos que referencian CDNs o servidores de fuentes').toEqual([]);

    // todo lo listado existe (en el bundle o en /public) y no se lista nada dos veces
    for (const f of [...core, ...all]) expect(names.has(f) || existsSync(join(root, 'public', f)), f).toBe(true);
    expect(new Set([...core, ...all]).size).toBe(core.length + all.length);
    expect(core.filter((f) => all.includes(f))).toEqual([]);

    // definiciones diferidas: un trozo por archivo de src/tools/defs, FUERA de la entrada pero DENTRO del núcleo del service worker
    // (así ninguna herramienta deja de abrir sin conexión, y la primera carga solo descarga el índice ligero)
    const defsChunks = out.filter(
      (o) => o.type === 'chunk' && !o.isEntry && (o.moduleIds ?? []).some((m) => /[\\/]src[\\/]tools[\\/]defs[\\/]/.test(m)),
    );
    expect(defsChunks.length).toBe(12);
    for (const c of defsChunks) expect(core, c.fileName).toContain(c.fileName);
    const ssh = 'AAAAC3NzaC1lZDI1NTE5AAAAIDrBnFuKios1aEkIYTjkvnQQ32JzKJZ'; // muestra del SSH Key Inspector: vive en la definición, no en el índice
    expect(entry.code).not.toContain(ssh);
    expect(defsChunks.some((c) => c.code?.includes(ssh))).toBe(true);

    // Workers de motores: el Worker y el motor regex son núcleo (el Regex Tester sigue funcionando sin conexión nada más instalar);
    // los motores con librería diferida no, igual que antes. Ninguna librería pesada está duplicada entre la app y el Worker.
    const files = out.map((o) => o.fileName);
    const worker = out.find((o) => /assets\/engine\.worker-[^/]+\.js$/.test(o.fileName));
    expect(worker, 'engine.worker').toBeDefined();
    for (const re of [/engine\.worker-/, /regex\.engine-/])
      expect(
        core.some((f) => re.test(f)),
        String(re),
      ).toBe(true);
    for (const n of ['prettier', 'terser', 'svgo', 'diff']) {
      expect(
        files.some((f) => new RegExp(`${n}\\.engine-`).test(f)),
        n,
      ).toBe(true);
      expect(
        core.some((f) => new RegExp(`${n}\\.engine-`).test(f)),
        n + ' no es núcleo',
      ).toBe(false);
    }
    expect(String(worker!.source ?? '')).not.toMatch(/\bfrom\s*["']\.\//); // el Worker no importa estáticamente otros archivos (si no, faltarían en el núcleo)
    const heavy = (n: string) => files.filter((f) => new RegExp(`/${n}-[^/]+\\.js$`).test(f)).length;
    for (const n of ['standalone', 'svgo.browser', 'estree']) expect(heavy(n), `${n} duplicado`).toBeLessThanOrEqual(1);
    // ni Prettier, Terser, SVGO ni diff están en el código de la entrada ni de las definiciones
    for (const c of out.filter(
      (o) => o.type === 'chunk' && !/engine|standalone|svgo|terser|babel|estree|postcss|typescript/.test(o.fileName) && o.code,
    ))
      expect(c.code, c.fileName).not.toMatch(/createTwoFilesPatch|SvgoParserError|prettier\.format/);

    // Paquetes del modo sin conexión (build/offline-packages.ts): TODO archivo opcional pertenece a algún paquete y ningún paquete incluye núcleo.
    const swSrc = String(out.find((o) => o.fileName === 'sw.js')?.source ?? '');
    const optional: string[] = JSON.parse(/const ALL = (\[.*?\]);/s.exec(swSrc)![1]);
    type Pk = { id: string; label: string; files: [string, number, number][] };
    const pkgs: Pk[] = JSON.parse(/const PACKAGES = (\[.*?\]);\n/s.exec(swSrc)![1]);
    const claimed = new Set(pkgs.flatMap((p) => p.files.map((f) => f[0])));
    expect(
      optional.filter((f) => !claimed.has(f)),
      'archivos opcionales sin paquete: clasifícalos en build/offline-packages.ts',
    ).toEqual([]);
    for (const p of pkgs)
      for (const [f, raw, br] of p.files) {
        expect(optional, `${p.id}: ${f} no es opcional`).toContain(f);
        expect(raw, `${p.id}: ${f} sin tamaño`).toBeGreaterThan(0);
        expect(br, `${p.id}: ${f} descarga > disco`).toBeLessThanOrEqual(raw);
      }
    // los archivos compartidos de Prettier están en sus seis paquetes de lenguaje
    const std = pkgs.filter((p) => p.files.some((f) => /pkg-prettier-standalone-/.test(f[0])));
    expect(std.map((p) => p.id).sort()).toEqual([
      'prettier-css',
      'prettier-html',
      'prettier-js',
      'prettier-md',
      'prettier-ts',
      'prettier-yaml',
    ]);
    // presupuesto del peso total opcional (hoy ≈ 4,9 MB en disco y ≈ 1,4 MB de descarga): subirlo debe ser una decisión consciente
    const uniq = new Map(pkgs.flatMap((p) => p.files).map((f) => [f[0], f] as const));
    const disk = [...uniq.values()].reduce((a, f) => a + f[1], 0);
    const download = [...uniq.values()].reduce((a, f) => a + f[2], 0);
    expect(disk, 'MB en disco de todos los paquetes').toBeLessThan(5_600_000);
    expect(download, 'MB de descarga de todos los paquetes').toBeLessThan(1_700_000);

    // los trozos de librerías pesadas son diferidos, no núcleo
    for (const heavy of ['prettier', 'svgo', 'terser', 'typescript', 'yaml'])
      expect(all.some((f) => f.includes(heavy)) || out.every((o) => !o.fileName.includes(heavy)), heavy).toBe(true);
    expect(core.every((f) => !/prettier|svgo|typescript/.test(f))).toBe(true);
    expect(all.length).toBeGreaterThan(15);

    // las páginas estáticas (Acerca de, Privacidad y Licencia) son núcleo y se sirven desde su propia carpeta
    for (const page of ['about/index.html', 'legal/index.html']) {
      expect(core, page).toContain(page);
      const pageHtml = String(get(page)!.source);
      // los recursos se piden con ruta relativa desde la carpeta de la página (base './')
      expect(pageHtml, page).toMatch(/src="\.\.\/assets\/[^"]+\.js"/);
      expect(pageHtml, page).not.toMatch(/(?:src|href)="\/assets\//);
      for (const m of pageHtml.matchAll(/(?:src|href)="\.\.\/(assets\/[^"]+)"/g)) expect(names.has(m[1]), `${page} → ${m[1]}`).toBe(true);
    }
    // el HTML enlaza lo que se precachea
    const html = String(get('index.html')!.source);
    expect(html).toContain(entry.fileName);
    expect(html).toContain('manifest.webmanifest');
    expect(html).toContain('icon-192.png');
    // LCP: el trozo de la aplicación (que la entrada importa dinámicamente tras fijar el idioma) se precarga desde el HTML
    const appChunk = out.find(
      (o) => o.type === 'chunk' && !o.isEntry && /[\\/]src[\\/]App\.tsx$/.test((o as { facadeModuleId?: string }).facadeModuleId ?? ''),
    )!;
    expect(html).toContain(`rel="modulepreload" crossorigin="" href="./${appChunk.fileName}"`);
    // y las fuentes principales también, con el nombre con hash real
    expect(html).toMatch(/rel="preload" href="\.\/assets\/dm-sans-[^"]+\.woff2" as="font"/);

    // el id de versión es estable entre builds idénticos
    const again = await realBuild();
    expect(/const VERSION = '([0-9a-f]{12})'/.exec(again.sw)![1]).toBe(/const VERSION = '([0-9a-f]{12})'/.exec(sw)![1]);
  }, 120_000);

  it('el trozo de entrada respeta el presupuesto de tamaño', async () => {
    const { out } = await realBuild();
    const entry = out.find(isMain)!;
    expect(Buffer.byteLength(entry.code!)).toBeLessThan(ENTRY_BUDGET);
    // ninguna librería pesada debe colarse en la entrada (marcadores internos de cada librería, no nombres de nuestras herramientas)
    const markers: Record<string, string> = {
      terser: 'reduce_vars',
      prettier: 'printDocToString',
      svgo: 'convertPathData',
      yaml: 'YAMLParseError',
      'sql-formatter': 'logicalOperatorNewline',
    };
    // el marcador debe existir en algún trozo diferido; si no, la comprobación sería vacía (los minificadores renombran identificadores)
    // (el código de los motores del Worker lo emite Vite como assets, no como chunks: se mira también su texto)
    const textOf = (o: Out) => o.code ?? (typeof o.source === 'string' ? o.source : o.source ? Buffer.from(o.source).toString('utf8') : '');
    const unseen = Object.entries(markers)
      .filter(([, m]) => !out.some((o) => o !== entry && !o.fileName.endsWith('.wasm') && textOf(o).includes(m)))
      .map(([lib]) => lib);
    expect(unseen, `marcadores que ya no existen en ningún trozo diferido: ${unseen.join(', ')}`).toEqual([]);
    // Prettier, Terser y SVGO viven SOLO en el paquete del Worker: si aparecieran también como chunks de la app irían duplicados en la caché sin conexión
    const duplicated = ['terser', 'prettier', 'svgo'].filter((lib) =>
      out.some((o) => o.type === 'chunk' && o.code?.includes(markers[lib])),
    );
    expect(duplicated, `librerías duplicadas entre la app y el Worker: ${duplicated.join(', ')}`).toEqual([]);
    const leaked = Object.entries(markers)
      .filter(([, m]) => entry.code!.includes(m))
      .map(([lib]) => lib);
    expect(leaked, `librerías pesadas dentro del trozo de entrada: ${leaked.join(', ')}`).toEqual([]);
  }, 120_000);
});
