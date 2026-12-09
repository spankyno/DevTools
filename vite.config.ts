import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { swPlugin } from './build/sw-plugin.ts';
import { sandboxHeadersPlugin } from './build/headers.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  plugins: [react(), swPlugin(), sandboxHeadersPlugin()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Las librerías pesadas (Prettier/TypeScript, SVGO, Terser…) son trozos diferidos: solo se descargan al usarlas.
  // El aviso se sube a 1 MB para no tapar un crecimiento real del trozo de entrada (hoy ≈ 520 kB; hay un presupuesto en build/integration.test.ts).
  build: { chunkSizeWarningLimit: 1000 },
  // Workers como módulos ES (el del motor SQL importa sql.js y su WASM).
  worker: { format: 'es' },
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts'] },
});
