import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Intérprete de `public/_headers` con la semántica documentada de Cloudflare Pages:
 * las reglas se aplican en orden de archivo, las cabeceras de varias reglas que coinciden se SUMAN (valores unidos con coma)
 * y «! Nombre» quita lo que hubieran añadido reglas anteriores. Sirve para probar el archivo y para dar las mismas cabeceras
 * al sandbox del Playground en `npm run dev` / `npm run preview`.
 */
export type HeaderRule = { pattern: string; lines: string[] };

export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let cur: HeaderRule | null = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      cur = { pattern: raw.trim(), lines: [] };
      rules.push(cur);
    } else cur?.lines.push(raw.trim());
  }
  return rules;
}

// Una sola «*» (splat) como en Cloudflare; el resto es literal.
const matches = (pattern: string, path: string) => {
  if (!pattern.includes('*')) return pattern === path;
  const [a, b] = pattern.split('*');
  return path.length >= a.length + b.length && path.startsWith(a) && path.endsWith(b);
};

/** Cabeceras (nombres en minúsculas) que recibiría una petición a `path`. */
export function headersFor(rules: HeaderRule[], path: string): Record<string, string> {
  const h: Record<string, string> = {};
  for (const r of rules) {
    if (!matches(r.pattern, path)) continue;
    for (const l of r.lines) {
      if (l.startsWith('! ')) {
        delete h[l.slice(2).trim().toLowerCase()];
        continue;
      }
      const i = l.indexOf(':');
      const k = l.slice(0, i).trim().toLowerCase(),
        v = l.slice(i + 1).trim();
      h[k] = h[k] ? `${h[k]}, ${v}` : v;
    }
  }
  return h;
}

/**
 * Solo en desarrollo/vista previa: aplica a /sandbox/* las cabeceras de `public/_headers`, sin lo cual el Playground
 * no estaría aislado (y su página se negaría a ejecutar nada). No toca el build de producción.
 */
export function sandboxHeadersPlugin(): Plugin {
  let file = '';
  type Server = {
    middlewares: {
      use: (fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void }, next: () => void) => void) => void;
    };
  };
  const install = (server: Server): void => {
    server.middlewares.use((req, res, next) => {
      const path = (req.url ?? '').split('?')[0];
      if (file && path.startsWith('/sandbox/'))
        for (const [k, v] of Object.entries(headersFor(parseHeaders(readFileSync(file, 'utf8')), path))) res.setHeader(k, v);
      next();
    });
  }; // sin devolver nada: Vite interpretaría una función devuelta como hook posterior
  return {
    name: 'dt-sandbox-headers',
    configResolved(c) {
      file = join(c.publicDir, '_headers');
    },
    configureServer: install,
    configurePreviewServer: install,
  };
}
