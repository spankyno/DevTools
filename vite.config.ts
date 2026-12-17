import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { swPlugin } from './build/sw-plugin.ts';
import { sandboxHeadersPlugin } from './build/headers.ts';
import { markdownPlugin } from './build/markdown-plugin.ts';
import { preloadAppPlugin } from './build/preload-plugin.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  plugins: [markdownPlugin(), react(), preloadAppPlugin(), swPlugin(), sandboxHeadersPlugin()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Las librerías pesadas (Prettier/TypeScript, SVGO, Terser…) son trozos diferidos: solo se descargan al usarlas.
  // El aviso se sube a 1 MB para no tapar un crecimiento real del trozo de entrada (hoy ≈ 520 kB; hay un presupuesto en build/integration.test.ts).
  build: {
    chunkSizeWarningLimit: 1000,
    // Tres páginas: la aplicación y dos páginas estáticas (Acerca de, Privacidad y Licencia). Cada una con su URL real (/about/, /legal/) para poder indexarse.
    rollupOptions: { input: { main: 'index.html', about: 'about/index.html', legal: 'legal/index.html' } },
  },
  // Workers como módulos ES (el del motor SQL importa sql.js y su WASM).
  worker: {
    format: 'es',
    rollupOptions: {
      output: {
        // Nombres EXPLÍCITOS para los trozos de librerías del Worker: los paquetes del modo sin conexión (build/offline-packages.ts) se reconocen por
        // ellos. Con los nombres por defecto («main», «libesm», «estree»…) una actualización de la librería los cambiaría en silencio.
        chunkFileNames: (chunk: { moduleIds?: string[]; name: string }) => {
          const ids = (chunk.moduleIds ?? []).map((m) => m.replace(/\\/g, '/'));
          const has = (re: RegExp) => ids.some((m) => re.test(m));
          if (has(/\/src\/tools\/engines\/_shared\./)) return 'assets/pkg-engine-shared-[hash].js'; // lo comparten los motores de Terser y SVGO
          if (has(/\/node_modules\/terser\//)) return 'assets/pkg-terser-[hash].js';
          if (has(/\/node_modules\/svgo\//)) return 'assets/pkg-svgo-[hash].js';
          if (has(/\/node_modules\/diff\//)) return 'assets/pkg-diff-[hash].js';
          if (has(/\/node_modules\/prettier\/standalone/)) return 'assets/pkg-prettier-standalone-[hash].js';
          const plugin = ids.map((m) => /\/node_modules\/prettier\/plugins\/([a-z]+)/.exec(m)?.[1]).find(Boolean);
          if (plugin) return `assets/pkg-prettier-${plugin}-[hash].js`;
          return 'assets/[name]-[hash].js';
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts'] },
});
