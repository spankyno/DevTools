import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { PACKAGES } from '../../build/offline-packages';
import { TOOL_INDEX } from '../tools/index.generated';
import { CATEGORY_ORDER } from '../tools/types';
import en from './en';
import { getLang, locale, pl, setLanguage, tr } from './index';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const STR = '"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|`(?:[^`\\\\]|\\\\.)*`';
const unquote = (lit: string): string => new Function('"use strict";return ' + lit)() as string;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) {
      if (n === '__tests__' || n === 'i18n' || n === 'node_modules') continue;
      sourceFiles(p, out);
    } else if (/\.(ts|tsx)$/.test(n) && !/\.test\.|\.d\.ts|index\.generated/.test(n)) out.push(p);
  }
  return out;
}

/** Todas las claves que el código pide al diccionario: tr('…'), pl(n, '…', '…'), el índice generado, las categorías y los paquetes sin conexión. */
function usedKeys(): Set<string> {
  const keys = new Set<string>();
  const trRe = new RegExp(`\\btr\\(\\s*(${STR})`, 'g');
  const plRe = new RegExp(`\\bpl\\([^;]*?,\\s*(${STR})\\s*,\\s*(${STR})\\s*\\)`, 'g');
  for (const f of sourceFiles(SRC)) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(trRe)) keys.add(unquote(m[1]));
    for (const m of s.matchAll(plRe)) {
      keys.add(unquote(m[1]));
      keys.add(unquote(m[2]));
    }
  }
  for (const t of TOOL_INDEX) {
    keys.add(t.name);
    keys.add(t.desc);
  }
  for (const c of [...CATEGORY_ORDER, 'Todas', 'Favoritos', 'Recientes']) keys.add(c);
  for (const p of PACKAGES) for (const v of [p.label, p.desc, p.tools]) keys.add(v);
  return keys;
}

const placeholders = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join(',');

describe('i18n: diccionario español → inglés', () => {
  afterEach(async () => {
    await setLanguage('es');
  });

  it('cada tr()/pl() del código tiene su traducción, y no sobra ninguna entrada', () => {
    const used = usedKeys();
    const missing = [...used].filter((k) => !(k in en));
    const stale = Object.keys(en).filter((k) => !used.has(k));
    expect(missing, 'Falta traducir (añádelo a src/i18n/en.ts):\n' + missing.join('\n')).toEqual([]);
    expect(stale, 'Entradas que ya no se usan (bórralas de src/i18n/en.ts):\n' + stale.join('\n')).toEqual([]);
  });

  it('cada traducción conserva exactamente los mismos marcadores {n} que el original', () => {
    const bad = Object.entries(en).filter(([k, v]) => placeholders(k) !== placeholders(v));
    expect(bad.map(([k]) => k)).toEqual([]);
  });

  it('ninguna traducción está vacía y no se pierde el espacio inicial ni final', () => {
    for (const [k, v] of Object.entries(en)) {
      expect(v.trim().length > 0 || k.trim().length === 0, k).toBe(true);
      expect(/^\s/.test(v), 'espacio inicial: ' + k).toBe(/^\s/.test(k));
      expect(/\s$/.test(v), 'espacio final: ' + k).toBe(/\s$/.test(k));
    }
  });

  it('en español tr() devuelve el texto original y rellena los marcadores', () => {
    expect(getLang()).toBe('es');
    expect(tr('Hola')).toBe('Hola');
    expect(tr('{0} de {1}', 1, 'a')).toBe('1 de a');
    expect(tr('{0} y {2}', 'x', 'y')).toBe('x y {2}');
    expect(pl(1, 'archivo', 'archivos')).toBe('archivo');
    expect(pl(2, 'archivo', 'archivos')).toBe('archivos');
    expect(locale()).toBe('es-ES');
  });

  it('en inglés traduce, rellena y, si falta una clave, devuelve el español sin romper nada', async () => {
    expect(await setLanguage('en')).toBe('en');
    expect(getLang()).toBe('en');
    expect(locale()).toBe('en-US');
    expect(tr('Cerrar')).toBe('Close');
    expect(tr('{0} caracteres', 5)).toBe('5 characters');
    expect(pl(1, 'archivo', 'archivos')).toBe('file');
    expect(pl(3, 'archivo', 'archivos')).toBe('files');
    expect(tr('Esta frase no está en el diccionario')).toBe('Esta frase no está en el diccionario');
  });
});
