import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { headersFor, parseHeaders } from './headers';

const TEXT = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
const rules = parseHeaders(TEXT);
const csp = (path: string) => headersFor(rules, path)['content-security-policy'] ?? '';
const directive = (policy: string, name: string) =>
  policy
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith(name + ' ')) ?? '';

describe('semántica de _headers (como Cloudflare Pages)', () => {
  const t = parseHeaders('/*\n  X-A: 1\n  X-B: x\n/a/*\n  X-A: 2\n/a/b\n  ! X-B\n  X-B: y\n# comentario\n');
  it('suma valores con coma, desconecta con «!» y respeta el orden', () => {
    expect(headersFor(t, '/a/c')).toEqual({ 'x-a': '1, 2', 'x-b': 'x' });
    expect(headersFor(t, '/a/b')).toEqual({ 'x-a': '1, 2', 'x-b': 'y' });
    expect(headersFor(t, '/z')).toEqual({ 'x-a': '1', 'x-b': 'x' });
  });
});

describe('public/_headers', () => {
  it('respeta los límites de Cloudflare (100 reglas, 2000 caracteres por línea)', () => {
    expect(rules.length).toBeLessThanOrEqual(100);
    for (const l of TEXT.split('\n')) expect(l.length).toBeLessThanOrEqual(2000);
  });

  describe('página principal', () => {
    for (const path of ['/', '/index.html', '/assets/index-ABC.js']) {
      it(`CSP estricta en ${path}: sin scripts en línea, sin más script externo que el de analítica propia, sin plugins ni marcos ajenos`, () => {
        const p = csp(path);
        expect(p.match(/Content-Security/gi) ?? []).toHaveLength(0);
        const script = directive(p, 'script-src');
        expect(script).toContain("'self'");
        expect(script).not.toContain("'unsafe-inline'");
        expect(script).toContain("'wasm-unsafe-eval'"); // SQLite (sql.js) en un Worker
        expect(directive(p, 'worker-src')).toBe("worker-src 'self' blob:");
        // único origen externo permitido: el script de analítica propia (tracker.js); ni comodines ni otros orígenes
        expect(script.match(/https?:\/\/[^\s;]+/g)).toEqual(['https://aitors-hub-dashboard.asanchezgu.workers.dev']);
        expect(script).not.toContain('*');
        expect(directive(p, 'default-src')).toBe("default-src 'self'");
        expect(directive(p, 'object-src')).toBe("object-src 'none'");
        expect(directive(p, 'frame-ancestors')).toBe("frame-ancestors 'none'");
        expect(directive(p, 'base-uri')).toBe("base-uri 'self'");
      });
    }
    it('no permite cargar fuentes ni scripts de otros orígenes (las fuentes son locales)', () => {
      const p = csp('/');
      expect(directive(p, 'font-src')).toBe("font-src 'self'");
      expect(p).not.toMatch(/googleapis|gstatic/);
    });
    it('cabeceras de seguridad básicas', () => {
      const h = headersFor(rules, '/');
      expect(h['x-content-type-options']).toBe('nosniff');
      expect(h['referrer-policy']).toBe('no-referrer');
      expect(h['permissions-policy']).toMatch(/camera=\(\)/);
    });
  });

  describe('sandbox del Playground', () => {
    it('cada página tiene UNA sola CSP (la general se desconecta; si se sumaran, se aplicarían ambas y no podría ejecutar nada)', () => {
      for (const path of ['/sandbox/run.htm', '/sandbox/run-net.htm']) {
        const p = csp(path);
        expect(p, path).not.toContain("script-src 'self'");
        expect(p.split(/;\s*/).filter((d) => d.startsWith('default-src'))).toHaveLength(1);
        expect(directive(p, 'sandbox'), path).toBe('sandbox allow-scripts'); // origen opaco, sin allow-same-origin
        expect(p).not.toContain('allow-same-origin');
        expect(directive(p, 'frame-ancestors')).toBe("frame-ancestors 'self'");
      }
    });
    it('sin red: no permite conexiones; con red: sí', () => {
      expect(directive(csp('/sandbox/run.htm'), 'default-src')).toBe("default-src 'none'");
      expect(directive(csp('/sandbox/run-net.htm'), 'default-src')).toMatch(/^default-src \*/);
    });
    it('conserva las cabeceras generales (nosniff, etc.)', () => {
      expect(headersFor(rules, '/sandbox/run.htm')['x-content-type-options']).toBe('nosniff');
    });
  });

  it('las rutas concretas que menciona existen en /public (si no, la regla no serviría de nada)', () => {
    for (const r of rules.filter((r) => !r.pattern.includes('*') && /\.\w+$/.test(r.pattern) && r.pattern !== '/sw.js')) {
      expect(existsSync(new URL('../public' + r.pattern, import.meta.url)), r.pattern).toBe(true);
    }
  });

  it('caché: archivos con huella inmutables; el service worker siempre se revalida (sin sumar valores)', () => {
    expect(headersFor(rules, '/assets/x-123.js')['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(headersFor(rules, '/sw.js')['cache-control']).toBe('no-cache');
    expect(headersFor(rules, '/')['cache-control']).toBeUndefined();
  });
});
