import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import regex, { MAX_SHOWN } from './regex.engine';
import diff from './diff.engine';
import { callEngine, type EngineName } from '../lib/engineclient';

// Los motores son módulos puros que corren en un Worker: no pueden tocar el DOM ni depender del hilo principal.
describe('motores: contrato', () => {
  const dir = fileURLToPath(new URL('./', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.engine.ts'));
  it('hay un motor por cada nombre de EngineName y viceversa', () => {
    const names = files.map((f) => f.replace('.engine.ts', '')).sort();
    const declared: EngineName[] = ['diff', 'prettier', 'regex', 'svgo', 'terser'];
    expect(names).toEqual(declared);
  });
  it('ningún motor usa APIs del DOM ni importa la interfaz (se ejecutan en un Worker)', () => {
    for (const f of [...files, '_shared.ts']) {
      const src = readFileSync(dir + f, 'utf8');
      expect(src, f).not.toMatch(/\b(document|window|localStorage|sessionStorage|navigator|DOMParser)\b/);
      expect(src, f).not.toMatch(/from\s+['"]\.\.\/(\.\.\/)?(components|hooks|App)/);
      if (f.endsWith('.engine.ts')) expect(src, f).toMatch(/export default/);
    }
  });
  it('todos exponen una función por defecto', async () => {
    for (const f of files) expect(typeof (await import(/* @vite-ignore */ './' + f)).default, f).toBe('function');
  });
});

describe('motor regex', () => {
  it('detalla coincidencias, grupos numerados y con nombre', () => {
    const out = regex({ pattern: '(?<user>\\w+)@(\\w+)\\.es', flags: '', text: 'ana@correo.es y luis@ejemplo.es' });
    expect(out).toContain('2 coincidencia(s)');
    expect(out).toContain('#1  «ana@correo.es»  @ 0');
    expect(out).toContain('grupo 2: correo');
    expect(out).toContain('«user»: ana');
    expect(out).toContain('#2  «luis@ejemplo.es»  @ 16');
  });
  it('añade «g» si falta, informa de grupos sin captura y de la ausencia de coincidencias', () => {
    expect(regex({ pattern: 'a|(b)', flags: 'i', text: 'A b' })).toContain('(sin captura)');
    expect(regex({ pattern: 'zzz', flags: 'g', text: 'abc' })).toBe('Sin coincidencias.');
  });
  it('tope de coincidencias detalladas: el recuento es completo y el resultado no se desborda', () => {
    const out = regex({ pattern: '.', flags: 'g', text: 'x'.repeat(MAX_SHOWN + 250) });
    expect(out).toContain(`${MAX_SHOWN + 250} coincidencia(s)`);
    expect(out).toContain('… y 250 más');
    expect(out.split('\n').filter((l) => l.startsWith('#')).length).toBe(MAX_SHOWN);
  });
  it('las coincidencias vacías no entran en bucle', () => {
    expect(regex({ pattern: 'x*', flags: 'g', text: 'ab' })).toContain('3 coincidencia(s)');
  });
});

describe('motor diff', () => {
  it('modos de comparación', async () => {
    const j = { a: 'uno\ndos\n', b: 'uno\ntres\n', mode: 'lines', ws: false, context: 3 };
    expect(await diff(j)).toBe('  uno\n- dos\n+ tres');
    expect(await diff({ ...j, mode: 'words', a: 'hola mundo', b: 'hola amigo' })).toBe('hola [-mundo-]{+amigo+}');
    expect(await diff({ ...j, mode: 'patch' })).toMatch(/^--- a\/texto\n\+\+\+ b\/texto\n@@/);
    expect(await diff({ ...j, b: j.a })).toBe('✓ Sin diferencias.');
  });
});

describe('callEngine → los cinco motores en proceso', () => {
  it('prettier, terser y svgo dan el mismo resultado que antes de moverlos', async () => {
    expect(
      await callEngine('prettier', { input: 'const a={b:1}', lang: 'babel', tab: 2, width: 80, semi: true, single: false, comma: 'all' }),
    ).toBe('const a = { b: 1 };\n');
    expect(
      await callEngine<string>('terser', {
        input: 'function f(longName){return longName+1}',
        compress: true,
        mangle: true,
        toplevel: false,
        comments: 'none',
      }),
    ).toMatch(/^function f\(\w\)\{return \w\+1\}\n\/\* 39 bytes → \d+ bytes/);
    expect(
      await callEngine<string>('svgo', {
        input: '<svg xmlns="http://www.w3.org/2000/svg"><!-- c --><g><path d="M0 0 L 10 10"/></g></svg>',
        keepIds: false,
        scripts: false,
        dims: false,
        multipass: false,
        precision: 3,
        pretty: false,
      }),
    ).toBe('<svg xmlns="http://www.w3.org/2000/svg"><path d="m0 0 10 10"/></svg>\n<!-- 87 bytes → 68 bytes (−22 %) -->');
  });
});
