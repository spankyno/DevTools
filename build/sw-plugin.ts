import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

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
export function buildSwSource(template: string, core: string[], all: string[], id: string): string {
  const uniq = (l: string[]) => [...new Set(l)].sort();
  const coreSet = new Set(core);
  return template
    .replace('__BUILD_ID__', id)
    .replace('__CORE__', JSON.stringify(uniq(core)))
    .replace('__ALL__', JSON.stringify(uniq(all.filter((f) => !coreSet.has(f)))));
}

type Item = { type: 'chunk' | 'asset'; fileName: string; isEntry?: boolean; imports?: string[]; source?: string | Uint8Array };

/** Clasifica los archivos del build: núcleo (entrada + CSS + HTML + estáticos) y resto (trozos diferidos, fuentes…). */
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
    // Las fuentes (woff2) las pide el CSS de entrada en el primer pintado: deben estar en el núcleo para que la app se vea igual sin conexión.
    if (item.fileName.endsWith('.css') || item.fileName.endsWith('.woff2') || item.fileName === 'index.html') core.add(item.fileName);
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
      const { core, all } = classify(bundle as unknown as Record<string, Item>);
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
        source: buildSwSource(readFileSync(templatePath, 'utf8'), [...core, ...pub], all, id),
      });
    },
  };
}
