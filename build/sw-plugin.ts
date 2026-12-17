import { createHash } from 'node:crypto';
import { brotliCompressSync, constants as zc } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { assignPackages, type AssignedPackage } from './offline-packages';

/** Archivos de /public que forman parte del núcleo (si existen). */
export const PUBLIC_CORE = [
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  // Páginas del sandbox del JavaScript Playground (se cargan en un iframe; ver src/components/SandboxFrame.tsx).
  'sandbox/run.htm',
  'sandbox/run-net.htm',
];

export const buildId = (files: string[], extra: string): string =>
  createHash('sha1')
    .update([...files].sort().join('\n'))
    .update('\0')
    .update(extra)
    .digest('hex')
    .slice(0, 12);

/** Sustituye los marcadores de la plantilla. Los archivos deben ser rutas relativas a la raíz del sitio. */
export type SwPackage = AssignedPackage & { files: string[] };
/** Tamaño de cada archivo opcional: [bytes en disco, bytes de descarga estimados con Brotli]. */
export type FileSizes = Record<string, [number, number]>;

export function buildSwSource(
  template: string,
  core: string[],
  all: string[],
  id: string,
  packages: SwPackage[] = [],
  sizes: FileSizes = {},
): string {
  const uniq = (l: string[]) => [...new Set(l)].sort();
  const coreSet = new Set(core);
  return template
    .replace('__BUILD_ID__', id)
    .replace('__CORE__', JSON.stringify(uniq(core)))
    .replace('__ALL__', JSON.stringify(uniq(all.filter((f) => !coreSet.has(f)))))
    .replace(
      '__PACKAGES__',
      // Cada archivo lleva su tamaño: [ruta, bytes en disco, bytes de descarga]. Ajustes calcula con ellos la unión de los paquetes elegidos.
      JSON.stringify(
        packages.map((p) => ({
          id: p.id,
          label: p.label,
          desc: p.desc,
          tools: p.tools,
          files: p.files.map((f) => [f, sizes[f]?.[0] ?? 0, sizes[f]?.[1] ?? 0]),
        })),
      ),
    );
}

const bytesOf = (it: Item | undefined): Uint8Array =>
  !it
    ? new Uint8Array()
    : it.type === 'chunk'
      ? Buffer.from((it as unknown as { code?: string }).code ?? '')
      : typeof it.source === 'string'
        ? Buffer.from(it.source)
        : (it.source ?? new Uint8Array());

/** Tamaño en disco y estimación de descarga (Brotli, que es lo que sirve Cloudflare Pages) de cada archivo. */
export function sizesOf(bundle: Record<string, Item>, files: string[]): FileSizes {
  const out: FileSizes = {};
  for (const f of files) {
    const b = bytesOf(bundle[f]);
    out[f] = [b.length, brotliCompressSync(b, { params: { [zc.BROTLI_PARAM_QUALITY]: 9, [zc.BROTLI_PARAM_SIZE_HINT]: b.length } }).length];
  }
  return out;
}

type Item = {
  type: 'chunk' | 'asset';
  fileName: string;
  isEntry?: boolean;
  imports?: string[];
  moduleIds?: string[];
  source?: string | Uint8Array;
};

/** Los trozos con las definiciones de herramientas (src/tools/defs/*) no pesan en la primera carga, pero sin ellos ninguna herramienta abre sin conexión. */
const isDefsChunk = (i: Item) =>
  i.type === 'chunk' && (i.moduleIds ?? []).some((m) => /[\\/]src[\\/]tools[\\/]defs[\\/][^\\/]+\.ts$/.test(m));

/**
 * Las páginas estáticas (src/about/About.tsx, src/legal/Legal.tsx) las carga su entrada con `import()` tras fijar el idioma: sin esta regla
 * quedarían como archivos opcionales y «Acerca de» o «Privacidad y Licencia» no abrirían sin conexión aunque su HTML sí esté guardado.
 */
const isPageChunk = (i: Item) =>
  i.type === 'chunk' && (i.moduleIds ?? []).some((m) => /[\\/]src[\\/](?:about|legal)[\\/](?:About|Legal)\.tsx$/.test(m));

/**
 * El Worker de motores y los motores SIN librería externa (hoy solo `regex`) van en el núcleo: esas herramientas funcionaban sin conexión
 * nada más instalar la app y deben seguir haciéndolo. Los motores con librería diferida (prettier, terser, svgo, diff) conservan su
 * comportamiento anterior: sin conexión tras usarlos una vez o con «Descargar todo». Los archivos del Worker son assets (no chunks) con
 * el nombre del módulo: `engine.worker-HASH.js`, `regex.engine-HASH.js`.
 */
export const CORE_ENGINE_FILE = /(^|\/)(engine\.worker|regex\.engine)-[^/]+\.js$/;

/** Clasifica los archivos del build: núcleo (entradas + definiciones de herramientas + CSS + todas las páginas HTML + estáticos) y resto (librerías pesadas diferidas…). */
export function classify(bundle: Record<string, Item>): { core: string[]; all: string[] } {
  const core = new Set<string>();
  const visit = (name: string) => {
    const c = bundle[name];
    if (!c || core.has(name)) return;
    core.add(name);
    (c.imports ?? []).forEach(visit);
  };
  for (const item of Object.values(bundle)) {
    if (item.type === 'chunk' && item.isEntry) visit(item.fileName);
    if (isDefsChunk(item) || isPageChunk(item)) visit(item.fileName);
    if (CORE_ENGINE_FILE.test(item.fileName)) core.add(item.fileName);
    // Las fuentes (woff2) las pide el CSS de entrada en el primer pintado: deben estar en el núcleo para que la app se vea igual sin conexión.
    if (item.fileName.endsWith('.css') || item.fileName.endsWith('.woff2') || item.fileName.endsWith('.html')) core.add(item.fileName);
  }
  const all = Object.keys(bundle).filter((f) => !core.has(f) && f !== 'sw.js' && !f.endsWith('.map'));
  return { core: [...core].filter((f) => f !== 'sw.js' && !f.endsWith('.map')), all };
}

export function swPlugin(templatePath = fileURLToPath(new URL('./sw.template.js', import.meta.url))): Plugin {
  let publicDir = '';
  return {
    name: 'dt-service-worker',
    apply: 'build',
    enforce: 'post', // después del plugin HTML de Vite: así index.html ya está en el bundle
    configResolved(c) {
      publicDir = c.publicDir;
    },
    generateBundle(_o, bundle) {
      const items = bundle as unknown as Record<string, Item>;
      const { core, all } = classify(items);
      const { packages } = assignPackages(all, (f) => items[f]?.moduleIds ?? []);
      const sizes = sizesOf(items, all);
      const pub = PUBLIC_CORE.filter((f) => publicDir && existsSync(join(publicDir, f)));
      const html = bundle['index.html'] as unknown as Item | undefined;
      const extra = [
        String(html?.source ?? ''),
        ...pub.map((f) =>
          createHash('sha1')
            .update(readFileSync(join(publicDir, f)))
            .digest('hex'),
        ),
      ].join('|');
      const id = buildId([...core, ...all, ...pub], extra);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildSwSource(readFileSync(templatePath, 'utf8'), [...core, ...pub], all, id, packages, sizes),
      });
    },
  };
}
