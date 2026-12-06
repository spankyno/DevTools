// @vitest-environment jsdom
// Herramientas que antes solo cubría la prueba genérica de muestra.
import { describe, expect, it } from 'vitest';
import { toolById } from '../registry';
import type { Opts } from '../types';

const defaults = (id: string): Opts => Object.fromEntries((toolById.get(id)!.options ?? []).map((o) => [o.id, o.default]));
const run = async (id: string, input = '', extra = '', opts: Opts = {}) => {
  const r = await toolById.get(id)!.run(input, extra, { ...defaults(id), ...opts });
  return typeof r === 'string' ? r : r.text;
};
const fails = (id: string, input: string, extra: string, re: RegExp) => expect((async () => run(id, input, extra))()).rejects.toThrow(re);

describe('fake-data', () => {
  type Row = { id: number; nombre: string; email: string; edad: number; activo: boolean };
  const rows = async (opts: Opts = {}) => JSON.parse(await run('fake-data', '', '', opts)) as Row[];

  it('genera por defecto 10 registros JSON válidos con la forma esperada', async () => {
    const r = await rows();
    expect(r).toHaveLength(10);
    r.forEach((x, i) => {
      expect(x.id).toBe(i + 1);
      expect(typeof x.nombre).toBe('string');
      expect(x.nombre.length).toBeGreaterThan(0);
      expect(x.edad).toBeGreaterThanOrEqual(18);
      expect(x.edad).toBeLessThan(68);
      expect(typeof x.activo).toBe('boolean');
    });
  });
  it('usa solo el dominio reservado example.test (nunca correos reales)', async () => {
    for (const x of await rows({ count: 100 })) expect(x.email).toMatch(/^usuario\d+@example\.test$/);
  });
  it('limita la cantidad a 1–500 y tolera valores absurdos', async () => {
    expect(await rows({ count: 3 })).toHaveLength(3);
    expect(await rows({ count: 0 })).toHaveLength(1);
    expect(await rows({ count: 99999 })).toHaveLength(500);
    expect(await rows({ count: Number.NaN })).toHaveLength(10);
  });
});

describe('selector-tester (necesita DOMParser: jsdom)', () => {
  const tool = toolById.get('selector-tester')!;
  it('encuentra los elementos de la muestra', async () => {
    const out = await run('selector-tester', tool.sample, tool.secondSample ?? '');
    expect(out).toContain('2 coincidencia(s)');
    expect(out).toContain('1. <li class="activo">Uno</li>');
    expect(out).toContain('2. <li class="activo">Tres</li>');
    expect(out).not.toContain('Dos');
  });
  it('informa de cero coincidencias', async () => {
    expect(await run('selector-tester', 'table', tool.secondSample)).toBe('0 coincidencias.');
  });
  it('rechaza un selector inválido con un mensaje claro', async () => {
    await fails('selector-tester', 'ul >> [', tool.secondSample ?? '', /Selector CSS no válido/);
  });
  it('limita a 50 resultados e indica que hay más', async () => {
    const html = '<p>x</p>'.repeat(80);
    const out = await run('selector-tester', 'p', html);
    expect(out).toContain('80 coincidencia(s)');
    expect(out).toContain('50. <p>x</p>');
    expect(out).not.toContain('51. ');
    expect(out.trimEnd().endsWith('…')).toBe(true);
  });
  it('no ejecuta scripts del HTML analizado', async () => {
    (globalThis as { __pwned?: boolean }).__pwned = false;
    await run('selector-tester', 'img', '<img src=x onerror="globalThis.__pwned=true"><script>globalThis.__pwned=true</script>');
    expect((globalThis as { __pwned?: boolean }).__pwned).toBe(false);
  });
});

describe('preview (HTML Live Preview)', () => {
  const tool = toolById.get('preview')!;
  it('devuelve el HTML tal cual y se muestra como vista «html» (iframe sin permisos)', async () => {
    expect(tool.view).toBe('html');
    const html = '<h1>Hola</h1><script>alert(1)</script>';
    expect(await run('preview', html)).toBe(html);
  });
  it('avisa de que los scripts no se ejecutan', () => {
    expect(tool.hint).toMatch(/scripts no se ejecutan/);
  });
});

describe('gradient (CSS Gradient Generator)', () => {
  it('lineal por defecto, con los colores de la muestra y el ángulo indicado', async () => {
    expect(await run('gradient', '#7565ff', '#24c9a2')).toBe('background: linear-gradient(135deg, #7565ff, #24c9a2);');
    expect(await run('gradient', '#7565ff', '#24c9a2', { angle: 45 })).toBe('background: linear-gradient(45deg, #7565ff, #24c9a2);');
  });
  it('radial ignora el ángulo', async () => {
    expect(await run('gradient', '#000', '#fff', { type: 'radial', angle: 90 })).toBe(
      'background: radial-gradient(circle, #000000, #ffffff);',
    );
  });
  it('normaliza formatos de color (rgb, hex corto, mayúsculas)', async () => {
    expect(await run('gradient', 'rgb(255, 0, 0)', '#0F0', { angle: 0 })).toBe('background: linear-gradient(0deg, #ff0000, #00ff00);');
  });
  it('usa los colores por defecto si faltan, y rechaza un color no válido', async () => {
    expect(await run('gradient', '', '')).toBe('background: linear-gradient(135deg, #7565ff, #24c9a2);');
    await expect((async () => run('gradient', 'no-es-un-color', '#fff'))()).rejects.toThrow();
  });
  it('un ángulo no numérico no rompe el resultado', async () => {
    expect(await run('gradient', '#000', '#fff', { angle: Number.NaN })).toContain('linear-gradient(0deg');
  });
});

describe('sql-play (SQL Playground, aún demostrativo)', () => {
  it('no finge ejecutar SQL: devuelve la consulta y lo dice claramente', async () => {
    const out = await run('sql-play', 'DROP TABLE users;');
    expect(out).toMatch(/no ejecuta SQL/i);
    expect(out).toContain('DROP TABLE users;');
  });
  it('su descripción y su consejo son honestos (hasta que haya un motor real)', () => {
    const t = toolById.get('sql-play')!;
    expect(t.desc).toMatch(/demostrativ/i);
    expect(t.tip).toMatch(/no ejecuta/i);
  });
});
