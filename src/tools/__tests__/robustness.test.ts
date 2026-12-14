import { describe, expect, it } from 'vitest';
import { toolById, tools } from '../registry';
import type { Opts } from '../types';
import { friendlyError, TOO_DEEP_MESSAGE } from '../../lib/errors';

const defaults = (id: string): Opts => Object.fromEntries((toolById.get(id)!.options ?? []).map((o) => [o.id, o.default]));
const run = (id: string, input: string, extra = '', opts: Opts = {}) => toolById.get(id)!.run(input, extra, { ...defaults(id), ...opts });
const timed = async <T>(job: () => T | Promise<T>) => {
  const t0 = performance.now();
  try {
    await job();
  } catch {
    /* aquí solo importa cuánto tarda */
  }
  return performance.now() - t0;
};

describe('friendlyError', () => {
  it('traduce el desbordamiento de pila en cualquiera de sus formas', () => {
    expect(friendlyError(new RangeError('Maximum call stack size exceeded'))).toBe(
      'El documento está anidado a demasiada profundidad para procesarlo.',
    );
    expect(friendlyError(new Error('Línea 1, columna 800: Maximum call stack size exceeded'))).toBe(
      'Línea 1, columna 800: ' + TOO_DEEP_MESSAGE,
    );
    expect(friendlyError(new Error('too much recursion'))).toContain('anidado');
  });
  it('explica los fallos de descarga de trozos diferidos', () => {
    expect(friendlyError(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'))).toMatch(/recarga la página/i);
  });
  it('deja pasar el resto de mensajes y valores que no son Error', () => {
    expect(friendlyError(new Error('JSON no válido'))).toBe('JSON no válido');
    expect(friendlyError('texto')).toBe('texto');
  });
});

describe('entradas anidadas en exceso', () => {
  const deep = '['.repeat(20000);
  it.each(['json', 'json-viewer', 'json-diff', 'jsonpath', 'xml', 'yaml-json', 'yaml-format', 'js-minify'])(
    '%s: error comprensible, no una traza del motor',
    async (id) => {
      const t = toolById.get(id)!;
      const err = await (async () => run(id, deep, t.secondSample ?? ''))().then(
        () => null,
        (e: unknown) => e,
      );
      // Algunas herramientas pueden tolerarlo; ninguna debe mostrar el mensaje técnico.
      if (err) expect(friendlyError(err), id).not.toMatch(/call stack|recursion/i);
    },
  );
});

describe('YAML con anidamiento extremo (la librería yaml llegaba a cerrar el proceso)', () => {
  const docs: Record<string, string> = {
    corchetes: '['.repeat(1500),
    secuencias: Array.from({ length: 1500 }, (_, i) => ' '.repeat(i) + '- ').join('\n'),
  };
  it.each(Object.keys(docs))('se rechaza con un mensaje claro, también si se repite (%s)', async (k) => {
    for (const id of ['yaml-json', 'yaml-format'])
      for (let i = 0; i < 3; i++) {
        await expect((async () => run(id, docs[k]))(), `${id} #${i}`).rejects.toThrow(/anidado a demasiada profundidad/);
      }
  });
  it('un YAML normal no se ve afectado', async () => {
    expect(await run('yaml-json', 'a:\n  b: [1, 2, {c: 3}]\n  d:\n    - x\n    - y')).toContain('"c": 3');
  });
});

describe('rendimiento frente a entradas grandes (300 KB)', () => {
  it('Text Extractor: una línea larga sin «@» ya no es cuadrática (antes ≈ 46 s)', async () => {
    const ms = await timed(() => run('text-extractor', 'x'.repeat(300_000), '', { type: 'emails' }));
    expect(ms).toBeLessThan(1000);
  });
  it('Text Extractor sigue encontrando correos tras la corrección', async () => {
    const out = (await run('text-extractor', 'a@b.es, x.y+z@host.example.com; !!n@q.io', '', { type: 'emails' })) as string;
    expect(out).toContain('3 resultado(s)');
    expect(out).toContain('x.y+z@host.example.com');
  });

  // Red de seguridad general: nada debe tardar órdenes de magnitud más de lo normal con entradas hostiles.
  // El límite es holgado a propósito (las pruebas corren en máquinas lentas): detecta regresiones cuadráticas, no milisegundos.
  const BUDGET_MS = 6000;
  const inputs: Record<string, string> = {
    'una línea': 'x'.repeat(300_000),
    'muchas líneas': 'a1,b2;{[(\n'.repeat(30_000),
  };
  it('ninguna herramienta supera el presupuesto con entradas de 300 KB', async () => {
    const slow: string[] = [];
    for (const t of tools.filter((t) => !t.browserOnly)) {
      for (const [name, input] of Object.entries(inputs)) {
        const ms = await timed(() => run(t.id, input, t.secondSample ?? ''));
        if (ms > BUDGET_MS) slow.push(`${t.id} (${name}): ${Math.round(ms)} ms`);
      }
    }
    expect(slow).toEqual([]);
  }, 120_000);
});
