import type { Plugin } from 'vite';

type Chunk = {
  type: 'chunk' | 'asset';
  fileName: string;
  name?: string;
  isEntry?: boolean;
  facadeModuleId?: string | null;
  imports?: string[];
};

/**
 * Mejora el LCP de la página principal. main.tsx fija el idioma y DESPUÉS hace `import('./App')`: sin ayuda, el navegador no
 * descubre ese trozo (ni sus dependencias) hasta ejecutar la entrada, y la descarga queda en cascada tras ella.
 * Aquí se añaden `<link rel="modulepreload">` en index.html para bajarlos en paralelo. El código se sigue evaluando en el mismo orden
 * (el idioma se fija antes de importar la aplicación); solo cambia cuándo se descarga.
 */
export function preloadAppPlugin(): Plugin {
  return {
    name: 'dt-preload-app',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (ctx.path !== '/index.html' || !ctx.bundle) return;
        const bundle = ctx.bundle as unknown as Record<string, Chunk>;
        const app = Object.values(bundle).find(
          (c) => c.type === 'chunk' && !c.isEntry && /[\\/]src[\\/]App\.tsx$/.test(c.facadeModuleId ?? ''),
        );
        if (!app) return;
        // Lo que la entrada ya importa de forma estática lo precarga Vite por su cuenta: no se repite.
        const main = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry && c.name === 'main');
        const already = new Set<string>();
        const mark = (name: string) => {
          const c = bundle[name];
          if (!c || c.type !== 'chunk' || already.has(name)) return;
          already.add(name);
          (c.imports ?? []).forEach(mark);
        };
        if (main) mark(main.fileName);
        const files = new Set<string>();
        const visit = (name: string) => {
          const c = bundle[name];
          if (!c || c.type !== 'chunk' || c.isEntry || already.has(name) || files.has(name)) return;
          files.add(name);
          (c.imports ?? []).forEach(visit);
        };
        visit(app.fileName);
        return [...files].map((f) => ({
          tag: 'link',
          attrs: { rel: 'modulepreload', crossorigin: '', href: `./${f}` },
          injectTo: 'head' as const,
        }));
      },
    },
  };
}
