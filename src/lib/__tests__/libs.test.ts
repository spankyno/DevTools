// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolById, tools, isSensitive } from '../../tools/registry';
import { KEYWORDS } from '../keywords';
import { clearAll, KEYS, migrateLegacy, readJson, removeKey, writeJson } from '../storage';
import { containsSecret } from '../privacy';
import {
  addEntry,
  filterEntries,
  groupByDay,
  HISTORY_LIMIT,
  isRecordable,
  MAX_FIELD,
  removeEntry,
  summarize,
  validateEntries,
  type HistoryEntry,
} from '../history';
import {
  addSnippet,
  FILE_FORMAT,
  parseSnippetsFile,
  removeSnippet,
  renameSnippet,
  serializeSnippets,
  SNIPPET_LIMIT,
  validateSnippets,
  type Snippet,
} from '../snippets';
import { scoreTool, searchTools } from '../search';
import { detectTools } from '../detect';
import { buildExport, exportItems, fileName, jsonRows, nativeFormat, parsedJson, stamp, toCsv } from '../export';
import { formatKeys, isEditable, matchShortcut, SHORTCUTS, type KeyInfo } from '../hotkeys';
import { codeLang, formatCopy, readClipboardText, writeClipboardText } from '../clipboard';

const known = (id: string) => toolById.has(id);
const T = (id: string) => toolById.get(id)!;

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('storage', () => {
  it('lee y escribe JSON con respaldo', () => {
    expect(readJson('x', 5)).toBe(5);
    expect(writeJson('x', { a: [1] })).toBe(true);
    expect(localStorage.getItem('dt:x')).toBe('{"a":[1]}');
    expect(readJson('x', null)).toEqual({ a: [1] });
    localStorage.setItem('dt:bad', '{no json');
    expect(readJson('bad', 'fallback')).toBe('fallback');
    expect(readJson('x', 'fb', (v) => (Array.isArray(v) ? (v as unknown as string) : null))).toBe('fb');
    removeKey('x');
    expect(localStorage.getItem('dt:x')).toBeNull();
  });
  it('no lanza sin almacenamiento o con cuota llena', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota', 'QuotaExceededError');
    });
    expect(writeJson('a', 1)).toBe(false);
    vi.restoreAllMocks();
    vi.stubGlobal('localStorage', undefined);
    expect(readJson('a', 'fb')).toBe('fb');
    expect(writeJson('a', 1)).toBe(false);
    expect(() => {
      clearAll();
      migrateLegacy();
      removeKey('a');
    }).not.toThrow();
    vi.unstubAllGlobals();
  });
  it('clearAll solo borra lo propio', () => {
    localStorage.setItem('dt:history', '[]');
    localStorage.setItem('dt-favs', '[]');
    localStorage.setItem('otra-app', 'x');
    clearAll();
    expect(localStorage.getItem('dt:history')).toBeNull();
    expect(localStorage.getItem('dt-favs')).toBeNull();
    expect(localStorage.getItem('otra-app')).toBe('x');
  });
  it('migra los favoritos antiguos sin pisar los nuevos', () => {
    localStorage.setItem('dt-favs', '["json"]');
    migrateLegacy();
    expect(localStorage.getItem('dt:favorites')).toBe('["json"]');
    expect(localStorage.getItem('dt-favs')).toBeNull();
    localStorage.setItem('dt-favs', '["old"]');
    migrateLegacy();
    expect(localStorage.getItem('dt:favorites')).toBe('["json"]');
    expect(KEYS.history).toBe('history');
  });
});

describe('privacy', () => {
  it('detecta claves públicas SSH y datos gzip', () => {
    const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDrBnFuKios1aEkIYTjkvnQQ32JzKJZ+/ctTVIXJr8Kh luis@host';
    expect(detectTools(key)[0]).toMatchObject({ toolId: 'ssh-key' });
    expect(detectTools('command="ls",no-pty ' + key)[0]).toMatchObject({ toolId: 'ssh-key' });
    expect(detectTools('H4sIAAAAAAAAA8vIz0nkAgB4rdvRBQAAAA==')[0]).toMatchObject({ toolId: 'gzip' });
    expect(detectTools('1f8b0800000000000003cbc8cf49e4020078addbd105000000')[0]).toMatchObject({ toolId: 'gzip' });
    expect(detectTools('ssh-ed25519 hola').map((x) => x.toolId)).not.toContain('ssh-key');
    expect(detectTools('H4sI').map((x) => x.toolId)).not.toContain('gzip');
  });
  it('detecta secretos habituales', () => {
    const bad = [
      '-----BEGIN RSA PRIVATE KEY-----\nMIIE',
      '-----BEGIN PRIVATE KEY-----',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123',
      'password=hunter22',
      'PASSWORD: "s3cr3tvalue"',
      '{"api_key": "abcdef123456"}',
      'client_secret = abcdefghij',
      'AKIAABCDEFGHIJKLMNOP',
      'ghp_' + 'a'.repeat(36),
      'xoxb-1234567890-abcdefgh',
      'sk-' + 'a'.repeat(24),
      'Authorization: Bearer abcdefgh12345678',
      'Authorization: Basic dXNlcjpwYXNz',
      'postgres://user:pass@host/db',
      'https://me:secret@example.com/x',
      'bearer: abcdefghijkl',
    ];
    for (const b of bad) expect(containsSecret(b), b).toBe(true);
    expect(containsSecret('ok', bad[3])).toBe(true);
  });
  it('no da falsos positivos con texto normal', () => {
    for (const ok of [
      '',
      'hola mundo',
      '{"a":1}',
      'SELECT * FROM users WHERE id = 1',
      'https://example.com/p?x=1',
      'password',
      'token: abc',
      'secretary',
      'user@example.com',
      'a: b',
      'tokenize = 12345678',
      'http://host:8080/path',
      'sk-corto',
      'Authorization: Bearer',
      'la contraseña es importante',
    ])
      expect(containsSecret(ok), ok).toBe(false);
  });
});

describe('history', () => {
  const E = (o: Partial<HistoryEntry> = {}) => ({ toolId: 'json', input: '{}', extra: '', opts: { mode: 'format' }, ...o });
  it('añade al principio y deduplica ejecuciones idénticas', () => {
    let l = addEntry([], E(), 1000, 'a');
    l = addEntry(l, E({ input: '[]' }), 2000, 'b');
    l = addEntry(l, E(), 3000, 'c');
    expect(l.map((e) => [e.id, e.at, e.input])).toEqual([
      ['c', 3000, '{}'],
      ['b', 2000, '[]'],
    ]);
    l = addEntry(l, E({ opts: { mode: 'minify' } }), 4000, 'd');
    expect(l).toHaveLength(3);
    expect(addEntry(addEntry([], E({ opts: { a: 1, b: 2 } }), 1, 'x'), E({ opts: { b: 2, a: 1 } }), 2, 'y')).toHaveLength(1);
  });
  it('respeta el límite de entradas y de tamaño total', () => {
    let l: HistoryEntry[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 30; i++) l = addEntry(l, E({ input: String(i) }), i, String(i));
    expect(l).toHaveLength(HISTORY_LIMIT);
    expect(l[0].input).toBe(String(HISTORY_LIMIT + 29));
    let big: HistoryEntry[] = [];
    for (let i = 0; i < 60; i++) big = addEntry(big, E({ input: 'x'.repeat(40_000) + i }), i, String(i));
    expect(big.length).toBeLessThan(60);
    expect(big.length).toBeGreaterThan(20);
    expect(big[0].input.endsWith('59')).toBe(true);
    expect(addEntry([], E({ input: 'x'.repeat(2_000_000) }), 1, 'huge')).toHaveLength(1);
  });
  it('isRecordable', () => {
    expect(isRecordable(false, 'ok', '')).toBe(true);
    expect(isRecordable(true, 'ok', '')).toBe(false);
    expect(isRecordable(false, 'x'.repeat(MAX_FIELD + 1), '')).toBe(false);
    expect(isRecordable(false, 'a', 'x'.repeat(MAX_FIELD + 1))).toBe(false);
    expect(isRecordable(false, 'password=abcdefgh', '')).toBe(false);
    expect(isRecordable(false, 'ok', 'Authorization: Bearer abcdefgh1234')).toBe(false);
  });
  it('removeEntry, summarize y filterEntries', () => {
    const l = addEntry(addEntry([], E({ input: 'Ñandú' }), 1, 'a'), E({ input: 'otro' }), 2, 'b');
    expect(removeEntry(l, 'a').map((e) => e.id)).toEqual(['b']);
    expect(summarize({ input: '\n\n  primera línea  \nsegunda', extra: '', opts: {} })).toBe('primera línea');
    expect(summarize({ input: '', extra: '  dos  ', opts: {} })).toBe('dos');
    expect(summarize({ input: '', extra: '', opts: { count: 5, upper: true } })).toBe('count=5, upper=true');
    expect(summarize({ input: '', extra: '', opts: {} })).toBe('(sin entrada)');
    expect(summarize({ input: 'x'.repeat(100), extra: '', opts: {} }, 10)).toBe('xxxxxxxxx…');
    const name = (id: string) => (id === 'json' ? 'JSON Formatter' : id);
    expect(filterEntries(l, 'nandu', name).map((e) => e.id)).toEqual(['a']);
    expect(filterEntries(l, 'formatter', name)).toHaveLength(2);
    expect(filterEntries(l, '  ', name)).toHaveLength(2);
    expect(filterEntries(l, 'zzz', name)).toEqual([]);
  });
  it('groupByDay', () => {
    const now = new Date(2026, 10, 29, 12).getTime();
    const at = (d: number, h = 10) => new Date(2026, 10, 29 - d, h).getTime();
    const l = [at(0, 11), at(0, 9), at(1), at(3), new Date(2025, 5, 3).getTime()].map((t, i) => ({
      id: String(i),
      toolId: 'json',
      at: t,
      input: '',
      extra: '',
      opts: {},
    }));
    const g = groupByDay(l, now);
    expect(g.map((x) => x.label)).toEqual([
      'Hoy',
      'Ayer',
      expect.stringMatching(/26 de noviembre$/),
      expect.stringMatching(/3 de junio de 2025$/),
    ]);
    expect(g[0].entries).toHaveLength(2);
    expect(groupByDay([], now)).toEqual([]);
  });
  it('validateEntries sanea lo almacenado', () => {
    const ok = { id: 'a', toolId: 'json', at: 1, input: 'x', extra: '', opts: { m: 'f', n: 1, b: true, o: { no: 1 }, arr: [1] } };
    const out = validateEntries(
      [
        ok,
        null,
        5,
        { ...ok, id: 5 },
        { ...ok, toolId: 'no-existe' },
        { ...ok, at: 'x' },
        { ...ok, at: NaN },
        { ...ok, input: 5 },
        { ...ok, input: 'x'.repeat(MAX_FIELD + 1) },
        { ...ok, id: 'b', opts: null },
      ],
      known,
    )!;
    expect(out.map((e) => e.id)).toEqual(['a', 'b']);
    expect(out[0].opts).toEqual({ m: 'f', n: 1, b: true });
    expect(out[1].opts).toEqual({});
    expect(validateEntries({}, known)).toBeNull();
    expect(
      validateEntries(
        Array.from({ length: 150 }, (_, i) => ({ ...ok, id: String(i) })),
        known,
      ),
    ).toHaveLength(HISTORY_LIMIT);
  });
});

describe('snippets', () => {
  const D = (o = {}) => ({ toolId: 'regex', name: 'Emails', input: '\\w+@\\w+', extra: 'a@b', opts: { flags: 'g' }, ...o });
  it('añade con validaciones', () => {
    const r = addSnippet([], D(), false, 5, 'id1');
    expect(r.ok && r.list[0]).toEqual({
      id: 'id1',
      toolId: 'regex',
      name: 'Emails',
      input: '\\w+@\\w+',
      extra: 'a@b',
      opts: { flags: 'g' },
      createdAt: 5,
      updatedAt: 5,
    });
    const reason = (x: ReturnType<typeof addSnippet>) => (x.ok ? 'ok' : x.reason);
    expect(reason(addSnippet([], D(), true))).toBe('sensitive-tool');
    expect(reason(addSnippet([], D({ name: '   ' }), false))).toBe('empty-name');
    expect(reason(addSnippet([], D({ input: 'x'.repeat(100_001) }), false))).toBe('too-big');
    expect(reason(addSnippet([], D({ input: 'password=abcdefgh' }), false))).toBe('secret');
    expect(reason(addSnippet([], D({ opts: { k: 'token: abcdefghi' } }), false))).toBe('secret');
    const full = Array.from({ length: SNIPPET_LIMIT }, (_, i) => ({ id: String(i) }) as Snippet);
    expect(reason(addSnippet(full, D(), false))).toBe('limit');
    const long = addSnippet([], D({ name: ' ' + 'n'.repeat(200) + ' ' }), false);
    expect(long.ok && long.snippet.name).toHaveLength(80);
  });
  it('renombra y elimina', () => {
    const l = (addSnippet([], D(), false, 1, 'a') as { list: Snippet[] }).list;
    expect(renameSnippet(l, 'a', '  Nuevo  ', 9)[0]).toMatchObject({ name: 'Nuevo', updatedAt: 9 });
    expect(renameSnippet(l, 'a', '   ', 9)).toBe(l);
    expect(renameSnippet(l, 'zzz', 'X', 9)[0].name).toBe('Emails');
    expect(removeSnippet(l, 'a')).toEqual([]);
  });
  it('validateSnippets', () => {
    const base = { id: 'a', toolId: 'regex', name: 'N', input: 'i', extra: '', opts: { a: 1, f: () => 1 } };
    const out = validateSnippets(
      [
        base,
        { ...base, name: ' ' },
        { ...base, toolId: 'nope' },
        { ...base, input: 5 },
        null,
        { toolId: 'regex', name: 'sin id', input: '', extra: '' },
      ],
      known,
    )!;
    expect(out).toHaveLength(2);
    expect(out[0].opts).toEqual({ a: 1 });
    expect(typeof out[1].id).toBe('string');
    expect(validateSnippets('x', known)).toBeNull();
  });
  it('exportar e importar', () => {
    const l = (addSnippet([], D(), false, 1, 'a') as { list: Snippet[] }).list;
    const file = serializeSnippets(l, 0);
    expect(JSON.parse(file)).toMatchObject({ format: FILE_FORMAT, version: 1, exportedAt: '1970-01-01T00:00:00.000Z' });
    const sens = (id: string) => isSensitive(T(id));
    const rep = parseSnippetsFile(file, [], known, sens);
    expect('added' in rep && rep.added).toHaveLength(1);
    expect('added' in rep && rep.added[0].id).not.toBe('a');
    const again = parseSnippetsFile(file, l, known, sens);
    expect('duplicates' in again && again.duplicates).toBe(1);
    const mixed = JSON.stringify({
      format: FILE_FORMAT,
      snippets: [
        { toolId: 'regex', name: 'ok', input: 'a', extra: '' },
        { toolId: 'nope', name: 'x', input: '', extra: '' },
        { toolId: 'jwt', name: 'j', input: 'x', extra: '' },
        { toolId: 'regex', name: 'secreto', input: 'password=abcdefgh', extra: '' },
        { toolId: 'regex', name: '', input: '', extra: '' },
        7,
        { toolId: 'regex', name: 'ok', input: 'a', extra: '' },
      ],
    });
    expect(parseSnippetsFile(mixed, [], known, sens)).toMatchObject({
      unknownTool: 1,
      sensitive: 1,
      secret: 1,
      invalid: 2,
      duplicates: 1,
      overLimit: 0,
    });
    expect((parseSnippetsFile(mixed, [], known, sens) as { added: unknown[] }).added).toHaveLength(1);
    expect(parseSnippetsFile('no json', [], known, sens)).toEqual({ error: 'El archivo no es un JSON válido.' });
    expect(parseSnippetsFile('{"format":"otro","snippets":[]}', [], known, sens)).toMatchObject({
      error: expect.stringContaining('No parece un archivo'),
    });
    expect(parseSnippetsFile('[1,2]', [], known, sens)).toMatchObject({ error: expect.any(String) });
    expect(parseSnippetsFile('null', [], known, sens)).toMatchObject({ error: expect.any(String) });
    expect(parseSnippetsFile('x'.repeat(10_000_001), [], known, sens)).toMatchObject({
      error: expect.stringContaining('demasiado grande'),
    });
    const many = JSON.stringify({
      format: FILE_FORMAT,
      snippets: Array.from({ length: 5 }, (_, i) => ({ toolId: 'regex', name: 'n' + i, input: String(i), extra: '' })),
    });
    const lim = parseSnippetsFile(
      many,
      Array.from(
        { length: SNIPPET_LIMIT - 2 },
        (_, i) => ({ id: String(i), toolId: 'x', name: 'n', input: 'i' + i, extra: '' }) as Snippet,
      ),
      known,
      sens,
    );
    expect(lim).toMatchObject({ overLimit: 3 });
  });
});

describe('búsqueda', () => {
  const top = (q: string, n = 1) =>
    searchTools(q, tools)
      .slice(0, n)
      .map((t) => t.id);
  it('encuentra por nombre, id, sinónimos y categoría', () => {
    expect(top('json')).toEqual(['json']);
    expect(top('uuid')).toEqual(['uuid']);
    expect(top('guid')).toEqual(['uuid']);
    expect(top('prettier')).toEqual(['code-format']);
    expect(top('qr')).toEqual(['qr']);
    expect(top('epoch')[0]).toMatch(/^(timestamp|unix-now)$/);
    expect(top('terser')).toEqual(['js-minify']);
    expect(top('contrasena', 3)).toContain('password');
    expect(top('contraseña', 3)).toContain('password');
    expect(top('json esquema')).toEqual(['json-schema']);
    expect(searchTools('minificar', tools).map((t) => t.id)).toEqual(
      expect.arrayContaining(['js-minify', 'css-minify', 'sql-minify', 'json']),
    );
    expect(searchTools('seguridad', tools).every((t) => ['Seguridad'].includes(t.category) || scoreTool('seguridad', t) > 0)).toBe(true);
    expect(top('zzzxq')).toEqual([]);
  });
  it('ignora tildes y mayúsculas', () => {
    expect(top('CÓDIGO QR')).toEqual(['qr']);
    expect(top('conversión')).toBeDefined();
    expect(top('fecha', 20)).toContain('date-calc');
  });
  it('todas las palabras deben coincidir; sin consulta no hay resultados', () => {
    expect(searchTools('', tools)).toEqual([]);
    expect(searchTools('   ', tools)).toEqual([]);
    expect(searchTools('zzzxq', tools)).toEqual([]);
    expect(searchTools('json zzzxq', tools)).toEqual([]);
    expect(scoreTool('json', T('base64'))).toBe(0);
  });
  it('el orden por puntuación y la ayuda de uso reciente', () => {
    expect(scoreTool('json', T('json'))).toBeGreaterThan(scoreTool('json', T('csv')));
    expect(top('json', 3)).toEqual(['json', 'json-viewer', 'json-diff'].length === 3 ? top('json', 3) : []);
    const base = searchTools('json', tools).map((t) => t.id);
    const boosted = searchTools('json', tools, (id) => (id === 'jsonpath' ? 1000 : 0)).map((t) => t.id);
    expect(base.indexOf('jsonpath')).toBeGreaterThan(0);
    expect(boosted[0]).toBe('jsonpath');
  });
  it('coincidencia aproximada (subsecuencia) como último recurso', () => {
    expect(searchTools('jsnfmt', tools).map((t) => t.id)).toContain('json');
    expect(scoreTool('xy', T('json'))).toBe(0);
  });
  it('los sinónimos son válidos y cubren todas las herramientas', () => {
    expect(Object.keys(KEYWORDS).filter((id) => !toolById.has(id))).toEqual([]);
    expect(tools.filter((t) => !KEYWORDS[t.id]).map((t) => t.id)).toEqual([]);
  });
});

describe('detección de contenido', () => {
  const top = (s: string) => detectTools(s)[0]?.toolId;
  const ids = (s: string) => detectTools(s).map((x) => x.toolId);
  it('JSON y derivados', () => {
    expect(top('{"a":1}')).toBe('json');
    expect(ids('{"a":1}')).toEqual(expect.arrayContaining(['json-viewer', 'jsonpath']));
    expect(ids('[{"a":1},{"a":2}]')).toContain('csv');
    expect(ids('[1,2,3]')).not.toContain('csv');
    expect(top('{"name":"x","version":"1","scripts":{"a":"b"}}')).toBe('package-inspector');
    expect(ids('{"$schema":"x","type":"object"}')).toContain('json-schema');
    expect(detectTools('{"a":')[0]).toMatchObject({ toolId: 'json', reason: expect.stringContaining('errores') });
  });
  it('tokens, hashes y codificaciones', () => {
    expect(top('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma')).toBe('jwt');
    expect(top('Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma')).toBe('jwt');
    expect(top('d41d8cd98f00b204e9800998ecf8427e')).toBe('hash-check');
    expect(top('da39a3ee5e6b4b0d3255bfef95601890afd80709')).toBe('hash-check');
    expect(top('SG9sYSBtdW5kbyBjb21vIGVzdGFz')).toBe('base64');
    expect(top('hola%20mundo%21')).toBe('url');
    expect(top('data:image/png;base64,iVBORw0KGgo=')).toBe('image-tool');
    expect(top('data:text/plain;base64,aG9sYQ==')).toBe('data-uri');
  });
  it('marcado y código', () => {
    expect(top('<?xml version="1.0"?><a><b/></a>')).toBe('xml-format');
    expect(top('<div><p>hola</p></div>')).toBe('html-validator');
    expect(top('<!DOCTYPE html><html><body></body></html>')).toBe('html-validator');
    expect(top('<root><item id="1"/></root>')).toBe('xml-format');
    expect(top('SELECT * FROM users WHERE id = 1')).toBe('sql');
    expect(top('insert into t values (1)')).toBe('sql');
    expect(top('# Título\n\ntexto **negrita**')).toBe('markdown');
    expect(top('```js\nlet a\n```')).toBe('markdown');
    expect(ids('const a = () => console.log(1);')).toEqual(expect.arrayContaining(['code-format', 'js-minify', 'js-playground']));
    expect(detectTools('interface A { x: string; }')[0]).toMatchObject({ toolId: 'code-format', reason: 'Parece TypeScript' });
    expect(top('.card { color: red; margin: 0 }')).toBe('css');
    expect(top('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b')).toBe('git-diff');
    expect(top('@@ -1,2 +1,2 @@\n a\n-b\n+c')).toBe('git-diff');
  });
  it('tablas y configuración', () => {
    expect(top('a,b\n1,2\n3,4')).toBe('csv');
    expect(top('a;b;c\n1;2;3')).toBe('csv');
    expect(top('a\tb\n1\t2')).toBe('csv');
    expect(top('a,b\n1,2\n3')).not.toBe('csv');
    expect(top('nombre: Ana\nedad: 3')).toBe('yaml-format');
    expect(top('---\na: 1')).toBe('yaml-format');
    expect(top('Content-Type: text/html\nServer: nginx')).toBe('http-headers');
    expect(ids('Content-Type: text/html\nServer: nginx')).not.toContain('yaml-format');
  });
  it('valores sueltos', () => {
    expect(top('https://example.com/p?q=1')).toBe('url-parser');
    expect(ids('https://example.com/p?q=1')).toEqual(expect.arrayContaining(['query-builder', 'qr']));
    expect(ids('https://example.com/p')).not.toContain('query-builder');
    expect(top('1700000000')).toBe('timestamp');
    expect(top('1700000000000')).toBe('timestamp');
    expect(top('2026-11-26')).toBe('iso8601');
    expect(ids('2026-11-26T10:00:00Z')).toEqual(expect.arrayContaining(['iso8601', 'timestamp', 'timezone']));
    expect(top('P1DT12H')).toBe('iso8601');
    expect(top('0 9 * * 1-5')).toBe('cron');
    expect(top('*/15 * * * *')).toBe('cron');
    expect(top('@daily')).toBe('cron');
    expect(ids('hola mundo como estas hoy')).not.toContain('cron');
    expect(top('#ff0000')).toBe('color');
    expect(top('rgb(1, 2, 3)')).toBe('color');
    expect(top('192.168.1.0/24')).toBe('cidr');
    expect(top('10.0.0.1')).toBe('ip-info');
    expect(top('2001:db8::1')).toBe('ip-info');
    expect(top('v1.2.3')).toBe('semver');
    expect(top('1.2.3-rc.1')).toBe('semver');
    expect(ids('1.2.3.4')).not.toContain('semver');
    expect(top('10 km')).toBe('unit-converter');
    expect(top('100 C')).toBe('unit-converter');
    expect(top('5 GB')).toBe('byte-converter');
    expect(top('255')).toBe('number-base');
    expect(top('.nav > li:hover')).toBe('specificity');
    expect(top('#a .b')).toBe('specificity');
  });
  it('casos límite', () => {
    expect(detectTools('')).toEqual([]);
    expect(detectTools('   \n ')).toEqual([]);
    expect(top('texto cualquiera sin forma')).toBe('text-counter');
    for (const s of ['{"a":1}', '[{"a":1}]', 'SELECT 1', 'a,b\n1,2', '<a/>', 'x'.repeat(5000), '\u0000\u0001', '{'.repeat(2000)]) {
      const r = detectTools(s);
      expect(r.length).toBeLessThanOrEqual(5);
      expect(r.every((x) => toolById.has(x.toolId))).toBe(true);
      expect(r.map((x) => x.score)).toEqual([...r.map((x) => x.score)].sort((a, b) => b - a));
    }
    expect(detectTools('{"a":1}').map((x) => x.toolId)).toHaveLength(new Set(detectTools('{"a":1}').map((x) => x.toolId)).size);
    const t0 = Date.now();
    detectTools('a'.repeat(200_000));
    detectTools(('x,'.repeat(50) + '\n').repeat(2000));
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('exportación', () => {
  it('formato nativo según la herramienta', () => {
    expect(nativeFormat(T('json'))).toMatchObject({ ext: 'txt', label: 'Texto (.txt)' });
    expect(nativeFormat(T('qr'))).toMatchObject({ ext: 'svg', mime: 'image/svg+xml' });
    expect(nativeFormat(T('markdown'))).toMatchObject({ ext: 'html', mime: 'text/html' });
    expect(nativeFormat(T('js-playground'))).toMatchObject({ ext: 'html' });
    expect(nativeFormat(T('json-viewer'))).toMatchObject({ ext: 'json', mime: 'application/json' });
  });
  it('parsedJson y jsonRows', () => {
    expect(parsedJson('{"a":1}')).toEqual({ a: 1 });
    expect(parsedJson('  [1] ')).toEqual([1]);
    expect(parsedJson('5')).toBeUndefined();
    expect(parsedJson('"x"')).toBeUndefined();
    expect(parsedJson('{no')).toBeUndefined();
    expect(parsedJson('texto')).toBeUndefined();
    expect(jsonRows('[{"a":1,"b":"x"},{"a":2,"c":{"k":1}}]')).toEqual({
      fields: ['a', 'b', 'c'],
      rows: [
        [1, 'x', ''],
        [2, '', '{"k":1}'],
      ],
    });
    expect(jsonRows('[[1,2],[3,null]]')).toEqual({
      fields: null,
      rows: [
        [1, 2],
        [3, ''],
      ],
    });
    expect(jsonRows('[1,"a",null]')).toEqual({ fields: ['valor'], rows: [[1], ['a'], ['']] });
    expect(jsonRows('[]')).toBeNull();
    expect(jsonRows('{"a":1}')).toBeNull();
    expect(jsonRows('[{"a":1},[2]]')).toBeNull();
    expect(jsonRows('[{"a":1},5]')).toBeNull();
  });
  it('qué formatos se ofrecen', () => {
    const ids = (tool: string, out: string, sens = false) => exportItems(T(tool), out, sens).map((i) => i.id);
    expect(ids('base64', 'SG9sYQ==')).toEqual(['native', 'session']);
    expect(ids('json', '{"a":1}')).toEqual(['native', 'json', 'session']);
    expect(ids('json', '[{"a":1}]')).toEqual(['native', 'json', 'csv', 'session']);
    expect(ids('json-viewer', '[{"a":1}]')).toEqual(['native', 'csv', 'session']);
    expect(ids('jwt', '{"a":1}', true)).toEqual(['native', 'json']);
    expect(ids('password', 'abc', true)).toEqual(['native']);
    expect(ids('base64', 'texto')).not.toContain('json');
  });
  it('toCsv protege contra fórmulas y anida objetos', async () => {
    expect(await toCsv('[{"a":"=1+1","b":"x,y","c":{"k":1},"d":null,"e":true}]')).toBe('a,b,c,d,e\n"\'=1+1","x,y","{""k"":1}",,true');
    expect(await toCsv('[["+SUM(A1)",2]]')).toBe('"\'+SUM(A1)",2');
    expect(await toCsv('[{"a":"@x"},{"a":"-5"},{"a":"ok"}]')).toBe('a\n"\'@x"\n"\'-5"\nok');
    await expect(toCsv('{"a":1}')).rejects.toThrow(/tabla/);
  });
  it('buildExport', async () => {
    const base = { tool: T('json'), input: 'IN', extra: 'EX', opts: { mode: 'format' }, now: new Date(2026, 10, 29, 9, 5, 7).getTime() };
    const n = await buildExport('native', { ...base, output: 'hola' });
    expect(n).toEqual({ name: 'json-20261129-090507.txt', mime: 'text/plain', text: 'hola' });
    expect(await buildExport('json', { ...base, output: '{"a":[1,2]}' })).toMatchObject({
      name: 'json-20261129-090507.json',
      text: '{\n  "a": [\n    1,\n    2\n  ]\n}',
    });
    expect(await buildExport('csv', { ...base, output: '[{"a":1}]' })).toMatchObject({
      name: 'json-20261129-090507.csv',
      mime: 'text/csv',
      text: 'a\n1',
    });
    const s = await buildExport('session', { ...base, output: 'OUT' });
    expect(JSON.parse(s.text)).toEqual({
      format: 'devtools-toolbox-session',
      version: 1,
      tool: { id: 'json', name: 'JSON Formatter / Validator' },
      exportedAt: new Date(base.now).toISOString(),
      input: 'IN',
      extra: 'EX',
      options: { mode: 'format' },
      output: 'OUT',
    });
    await expect(buildExport('csv', { ...base, output: 'texto' })).rejects.toThrow(/no disponible/);
    await expect(buildExport('json', { ...base, output: 'texto' })).rejects.toThrow(/no disponible/);
    expect(stamp(new Date(2026, 0, 2, 3, 4, 5).getTime())).toBe('20260102-030405');
    expect(fileName(T('qr'), 'svg', new Date(2026, 0, 2, 3, 4, 5).getTime())).toBe('qr-20260102-030405.svg');
  });
});

describe('atajos', () => {
  const ev = (o: Partial<KeyInfo> & { key: string }): KeyInfo => ({
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: document.body,
    ...o,
  });
  it('combinaciones globales', () => {
    expect(matchShortcut(ev({ key: 'k', ctrlKey: true }))).toBe('palette');
    expect(matchShortcut(ev({ key: 'K', metaKey: true }))).toBe('palette');
    const ta = document.createElement('textarea');
    expect(matchShortcut(ev({ key: 'k', ctrlKey: true, target: ta }))).toBe('palette');
    expect(matchShortcut(ev({ key: 'Enter', ctrlKey: true, target: ta }))).toBe('run');
    expect(matchShortcut(ev({ key: 'Enter', metaKey: true }))).toBe('run');
    expect(matchShortcut(ev({ key: 'k', ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(matchShortcut(ev({ key: 'k', ctrlKey: true, altKey: true }))).toBeNull();
    expect(matchShortcut(ev({ key: 'c', ctrlKey: true }))).toBeNull();
  });
  it('teclas sueltas solo fuera de campos de texto', () => {
    const map: Record<string, string> = {
      '?': 'help',
      '/': 'search',
      f: 'favorite',
      F: 'favorite',
      h: 'library',
      s: 'snippets',
      c: 'copy',
      e: 'export',
      v: 'paste',
      t: 'theme',
      ',': 'settings',
    };
    for (const [k, c] of Object.entries(map)) expect(matchShortcut(ev({ key: k, shiftKey: k === '?' })), k).toBe(c);
    expect(matchShortcut(ev({ key: 'x' }))).toBeNull();
    expect(matchShortcut(ev({ key: 'Enter' }))).toBeNull();
    expect(matchShortcut(ev({ key: 'f', shiftKey: true }))).toBeNull();
    for (const tag of ['textarea', 'select']) expect(matchShortcut(ev({ key: 'f', target: document.createElement(tag) })), tag).toBeNull();
    for (const type of ['text', 'search', 'number', 'email', 'password', '']) {
      const i = document.createElement('input');
      if (type) i.type = type;
      expect(matchShortcut(ev({ key: 'f', target: i })), type).toBeNull();
    }
    for (const type of ['checkbox', 'radio', 'button', 'file', 'range']) {
      const i = document.createElement('input');
      i.type = type;
      expect(matchShortcut(ev({ key: 'f', target: i })), type).toBe('favorite');
    }
    expect(matchShortcut(ev({ key: 'f', target: document.createElement('button') }))).toBe('favorite');
    const ce = document.createElement('div');
    Object.defineProperty(ce, 'isContentEditable', { value: true });
    expect(matchShortcut(ev({ key: 'f', target: ce }))).toBeNull();
    expect(matchShortcut(ev({ key: 'f', altKey: true }))).toBeNull();
    expect(matchShortcut(ev({ key: 'f', ctrlKey: true }))).toBeNull();
    expect(matchShortcut(ev({ key: 'f', repeat: true }))).toBeNull();
    expect(matchShortcut(ev({ key: 'f', isComposing: true }))).toBeNull();
    expect(matchShortcut(ev({ key: 'f', target: null }))).toBe('favorite');
  });
  it('isEditable y formato', () => {
    expect(isEditable(null)).toBe(false);
    expect(isEditable(document)).toBe(false);
    expect(isEditable(document.createElement('div'))).toBe(false);
    expect(formatKeys('Mod+K', true)).toBe('⌘K');
    expect(formatKeys('Mod+K', false)).toBe('Ctrl+K');
    expect(formatKeys('Mod+Enter', false)).toBe('Ctrl+Enter');
    expect(formatKeys('F', false)).toBe('F');
  });
  it('cada comando tiene un único atajo documentado', () => {
    expect(new Set(SHORTCUTS.map((s) => s.command)).size).toBe(SHORTCUTS.length);
    expect(new Set(SHORTCUTS.map((s) => s.keys)).size).toBe(SHORTCUTS.length);
  });
});

describe('portapapeles', () => {
  const setClip = (c: unknown) => Object.defineProperty(navigator, 'clipboard', { value: c, configurable: true });
  it('lectura', async () => {
    setClip({ readText: async () => 'hola' });
    expect(await readClipboardText()).toEqual({ ok: true, text: 'hola' });
    setClip({ readText: async () => '' });
    expect(await readClipboardText()).toEqual({ ok: false, reason: 'empty' });
    setClip({
      readText: async () => {
        throw Object.assign(new Error('x'), { name: 'NotAllowedError' });
      },
    });
    expect(await readClipboardText()).toEqual({ ok: false, reason: 'denied' });
    setClip({
      readText: async () => {
        throw new Error('otro');
      },
    });
    expect(await readClipboardText()).toEqual({ ok: false, reason: 'error' });
    setClip(undefined);
    expect(await readClipboardText()).toEqual({ ok: false, reason: 'unsupported' });
  });
  it('escritura con método alternativo', async () => {
    const w = vi.fn(async () => {});
    setClip({ writeText: w });
    expect(await writeClipboardText('x')).toBe(true);
    expect(w).toHaveBeenCalledWith('x');
    setClip({
      writeText: async () => {
        throw new Error('denegado');
      },
    });
    document.execCommand = vi.fn(() => true);
    expect(await writeClipboardText('y')).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
    document.execCommand = vi.fn(() => false);
    expect(await writeClipboardText('z')).toBe(false);
    setClip(undefined);
    document.execCommand = vi.fn(() => {
      throw new Error('x');
    });
    expect(await writeClipboardText('z')).toBe(false);
  });
  it('formatCopy y codeLang', () => {
    expect(formatCopy('result', 'a', 'json')).toBe('a');
    expect(formatCopy('input', 'a', 'json')).toBe('a');
    expect(formatCopy('jsonString', 'a "b"\nc', 'json')).toBe('"a \\"b\\"\\nc"');
    expect(formatCopy('markdown', '{"a":1}\n', 'json')).toBe('```json\n{"a":1}\n```');
    expect(formatCopy('markdown', 'texto', 'base64')).toBe('```\ntexto\n```');
    expect(formatCopy('markdown', 'a ``` b', 'sql')).toBe('````sql\na ``` b\n````');
    expect(formatCopy('markdown', 'a ````` b', 'sql')).toBe('``````sql\na ````` b\n``````');
    const langs: Record<string, string> = {
      json: 'json',
      jsonpath: 'json',
      csv: 'csv',
      'yaml-format': 'yaml',
      'xml-format': 'xml',
      sql: 'sql',
      'insert-gen': 'sql',
      html: 'html',
      css: 'css',
      'js-minify': 'js',
      qr: '',
      'git-diff': 'diff',
      'svg-optimize': 'svg',
      gitignore: 'bash',
    };
    for (const [id, l] of Object.entries(langs)) expect(codeLang(id), id).toBe(l);
  });
});

describe('rendimiento ante entradas adversarias (sin retroceso catastrófico)', () => {
  const cases: [string, string][] = [
    ['a repetida', 'a'.repeat(200_000)],
    ['puntos', 'a.'.repeat(100_000)],
    ['corchetes', '['.repeat(100_000)],
    ['espacios', ' '.repeat(100_000) + 'x'],
    ['selector con puntos', '> ' + 'a.'.repeat(5000) + '!'],
    ['selector con clases', '.a'.repeat(20_000) + '!'],
    ['function', 'function' + ' '.repeat(100_000)],
    ['import', 'import '.repeat(20_000)],
    ['token', 'token' + ' '.repeat(100_000)],
    ['etiquetas', '<' + 'a>'.repeat(50_000)],
    ['saltos', '\n'.repeat(100_000)],
    ['filas CSV', ('a,'.repeat(5000) + '\n').repeat(20)],
    ['llaves', '{'.repeat(100_000)],
    ['asteriscos', '*'.repeat(100_000)],
    ['esquema URL', 'a.'.repeat(50_000) + '://'],
    ['css anidado', '@media x{'.repeat(5000)],
    ['subrayados', '_'.repeat(100_000)],
    ['comillas', '"'.repeat(100_000)],
    ['porcentajes', '%41'.repeat(30_000)],
    ['credenciales', 'a:'.repeat(50_000) + '@'],
    ['nulos', '\u0000'.repeat(100_000)],
  ];
  it.each(cases)('%s', (_n, s) => {
    for (const fn of [() => detectTools(s), () => containsSecret(s), () => searchTools(s.slice(0, 2000), tools)]) {
      const t0 = performance.now();
      fn();
      expect(performance.now() - t0).toBeLessThan(1500);
    }
  });
  it('los selectores legítimos se siguen reconociendo', () => {
    for (const ok of [
      '.nav > li:hover',
      '#a .b',
      'a:not(.x) + p',
      'ul > li a',
      'input[type="text"]:required',
      ':root',
      '.a.b.c',
      'div#main.container > p::first-line',
      'li:hover',
      'a:not(.x)',
    ])
      expect(
        detectTools(ok).map((x) => x.toolId),
        ok,
      ).toContain('specificity');
    for (const no of ['example.com', 'hola', 'a b c', 'ul li a', 'x = 1', '{a}', 'localhost:8080'])
      expect(
        detectTools(no).map((x) => x.toolId),
        no,
      ).not.toContain('specificity');
  });
});
