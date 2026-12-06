import { applyPatch } from 'diff';
import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { toolById } from '../registry';
import type { FileResult, Opts } from '../types';
import { safeHref } from '../defs/text';
import { checkHtml } from '../lib/htmlcheck';
import { parseUnifiedDiff } from '../lib/udiff';
import { buildIco } from '../lib/ico';
import { buildHeadSnippet, buildManifest } from '../lib/favicon';
import { qrPayload } from '../lib/qrpayload';

const defaults = (id: string): Opts => Object.fromEntries((toolById.get(id)!.options ?? []).map((o) => [o.id, o.default]));
const run = async (id: string, input = '', extra = '', opts: Opts = {}): Promise<string> => {
  const t = toolById.get(id);
  if (!t) throw new Error('No existe ' + id);
  const r = await t.run(input, extra, { ...defaults(id), ...opts });
  return typeof r === 'string' ? r : (r as FileResult).text;
};
const fails = (id: string, input = '', extra = '', opts: Opts = {}, re?: RegExp) => expect(run(id, input, extra, opts)).rejects.toThrow(re);

describe('YAML', () => {
  it('yaml-format', async () => {
    expect(await run('yaml-format', 'b:   1\na: [x,y]\n')).toBe('b: 1\na: [ x, y ]\n');
    expect(await run('yaml-format', '# nota\nk: v # fin\n')).toBe('# nota\nk: v # fin\n');
    expect(await run('yaml-format', 'b: 1\na: 2\nc:\n  z: 1\n  y: 2', '', { sort: true })).toBe('a: 2\nb: 1\nc:\n  y: 2\n  z: 1\n');
    expect(await run('yaml-format', 'a:\n  b:\n    c: 1', '', { indent: '4' })).toBe('a:\n    b:\n        c: 1\n');
    expect(await run('yaml-format', 'a: \'x\'\nb: "y"', '', { single: true })).toBe("a: 'x'\nb: 'y'\n");
    expect(await run('yaml-format', 'a: 1\n---\nb: 2')).toBe('a: 1\n---\nb: 2\n');
    expect(await run('yaml-format', 'a: 1\n---\nb: 2', '', { mode: 'validate' })).toBe('✓ YAML válido (2 documentos)');
    expect(await run('yaml-format', 'a: 1', '', { mode: 'validate' })).toBe('✓ YAML válido (1 documento)');
    expect(await run('yaml-format', 'a: 1\n b: 2', '', { mode: 'validate' })).toBe(
      '✗ YAML no válido\n\nLínea 1, columna 4: Nested mappings are not allowed in compact mappings',
    );
    await fails('yaml-format', 'a: 1\n b: 2', '', {}, /^Línea 1, columna 4: Nested mappings are not allowed in compact mappings$/);
    await fails('yaml-format', 'a: 1\na: 2', '', {}, /^Línea 2, columna 1: Map keys must be unique$/);
    await fails('yaml-format', 'a: [1, 2', '', {}, /Línea/);
    await fails('yaml-format', '   ');
  });
  it('yaml-json', async () => {
    const j = JSON.parse(await run('yaml-json', 'base: &b\n  t: 30\nprod:\n  <<: *b\n  host: h\nlist:\n  - *b\n'));
    expect(j.prod).toEqual({ t: 30, host: 'h' });
    expect(j.list).toEqual([{ t: 30 }]);
    expect(JSON.parse(await run('yaml-json', 'a: 1\n---\nb: 2'))).toEqual([{ a: 1 }, { b: 2 }]);
    expect(JSON.parse(await run('yaml-json', "a: '007'\nb: yes\nc: ~\nd: 1e3\ne: 0x1f\nf: 2026-01-01"))).toEqual({
      a: '007',
      b: 'yes',
      c: null,
      d: 1000,
      e: 31,
      f: '2026-01-01',
    });
    expect(await run('yaml-json', '- 1\n- 2', '', { indent: '4' })).toBe('[\n    1,\n    2\n]');
    expect(await run('yaml-json', '{"a":[1,{"b":null}],"c":"x: y"}', '', { mode: 'j2y' })).toBe('a:\n  - 1\n  - b: null\nc: "x: y"\n');
    const rt = { s: 'multi\nline', n: [1, 2.5], o: { k: true }, e: '' };
    expect(JSON.parse(await run('yaml-json', await run('yaml-json', JSON.stringify(rt), '', { mode: 'j2y' })))).toEqual(rt);
    await fails('yaml-json', '{"a":', '', { mode: 'j2y' }, /Línea 1/);
    await fails('yaml-json', 'a: [', '', {}, /Línea/);
    await fails('yaml-json', '');
  });
  it('alias bomb no cuelga', async () => {
    const lines = ['a: &a [x,x,x,x,x,x,x,x,x]'];
    for (let i = 0; i < 12; i++)
      lines.push(
        `${String.fromCharCode(98 + i)}: &${String.fromCharCode(98 + i)} [${Array(9)
          .fill('*' + String.fromCharCode(97 + i))
          .join(',')}]`,
      );
    const t0 = Date.now();
    await run('yaml-json', lines.join('\n')).catch(() => 'rechazado');
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('JSONPath y JSON Schema', () => {
  const store = '{"tienda":{"libros":[{"t":"A","p":8.5,"a":"Ana"},{"t":"B","p":12,"a":"Luis"},{"t":"C","p":5,"a":"Ana"}],"nombre":"X"}}';
  it('jsonpath', async () => {
    expect(await run('jsonpath', store, '$.tienda.libros[?(@.p < 10)].t')).toBe('2 resultado(s)\n\n[\n  "A",\n  "C"\n]');
    expect(await run('jsonpath', store, '$..a', { out: 'values' })).toContain('"Ana",\n  "Luis",\n  "Ana"');
    expect(await run('jsonpath', store, '$.tienda.libros[0].t', { out: 'paths' })).toBe("1 resultado(s)\n\n$['tienda']['libros'][0]['t']");
    expect(await run('jsonpath', store, '$.tienda.nombre', { out: 'both' })).toBe("1 resultado(s)\n\n$['tienda']['nombre'] = \"X\"");
    expect(await run('jsonpath', store, '$.tienda.libros[-1:].t')).toContain('"C"');
    expect(await run('jsonpath', store, '$.tienda.libros[?(@.a=="Ana")].p')).toContain('8.5');
    expect(await run('jsonpath', store, '$..p')).toContain('3 resultado(s)');
    expect(await run('jsonpath', store, '$.nada')).toBe('Sin resultados.');
    await fails('jsonpath', store, '   ');
    await fails('jsonpath', '{no json', '$.a', {}, /Línea 1/);
  });
  it('jsonpath no ejecuta JavaScript arbitrario', async () => {
    (globalThis as any).__pwned = false;
    for (const evil of [
      '$[?(globalThis.__pwned=true)]',
      '$[?(process.exit(1))]',
      '$[?(constructor.constructor("globalThis.__pwned=true")())]',
      '$..[?(@.constructor.constructor("globalThis.__pwned=true")())]',
    ]) {
      await run('jsonpath', store, evil).catch(() => 'rechazado');
    }
    expect((globalThis as any).__pwned).toBe(false);
  });
  const schema = JSON.stringify({
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    required: ['n', 'e'],
    properties: {
      n: { type: 'string', minLength: 2 },
      e: { type: 'string', format: 'email' },
      a: { type: 'integer', minimum: 0 },
      t: { type: 'array', minItems: 1, uniqueItems: true },
      k: { enum: ['x', 'y'] },
    },
    additionalProperties: false,
  });
  it('json-schema', async () => {
    expect(await run('json-schema', '{"n":"ab","e":"a@b.co"}', schema)).toBe('✓ Los datos cumplen el esquema (draft-07).');
    const bad = await run('json-schema', '{"n":"a","e":"x","a":-1,"t":[],"k":"z","extra":1}', schema);
    expect(bad).toContain('✗ 6 errores de validación');
    expect(bad).toContain('• /n  debe tener al menos 2 caracteres');
    expect(bad).toContain('• /e  no tiene el formato «email»');
    expect(bad).toContain('• /a  debe ser ≥ 0');
    expect(bad).toContain('• /t  debe tener al menos 1 elemento\n');
    expect(bad).toContain('• /k  debe ser uno de: "x", "y"');
    expect(bad).toContain('• (raíz)  propiedad no permitida «extra»');
    expect(await run('json-schema', '{"e":"x"}', schema)).toContain('falta la propiedad «n»');
    expect(await run('json-schema', '{"n":"ab","e":"x"}', schema, { formats: false })).toContain('✓');
    expect(await run('json-schema', '{"n":"ab","e":"a@b.co","t":[1,1]}', schema)).toContain('las posiciones 0 y 1 están repetidas');
    expect(await run('json-schema', '{"n":5,"e":"a@b.co"}', schema)).toContain('debe ser de tipo string');
    const s2020 = JSON.stringify({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'array',
      prefixItems: [{ type: 'string' }, { type: 'integer' }],
      items: false,
    });
    expect(await run('json-schema', '["a",1]', s2020)).toContain('2020-12');
    expect(await run('json-schema', '["a","b"]', s2020)).toContain('✗ 1 error de validación');
    expect(await run('json-schema', '["a",1,3]', s2020)).toContain('✗');
    expect(await run('json-schema', '1', '{"type":"integer"}')).toContain('draft-07');
    expect(await run('json-schema', '1', '{"type":"integer"}', { draft: '2019' })).toContain('2019-09');
    expect(await run('json-schema', '{"a":1}', '{"oneOf":[{"required":["a"]},{"required":["a"]}]}')).toContain(
      'cumple más de una alternativa',
    );
    await fails('json-schema', '1', '{"type":"nope"}', {}, /esquema no es válido/);
    await fails('json-schema', '1', '{"$ref":"https://example.com/x.json"}', {}, /esquema no es válido/);
    await fails('json-schema', '{bad', '{}');
  });
});

describe('XML y CSV', () => {
  it('xml → json', async () => {
    expect(JSON.parse(await run('xml', '<a x="1"><b>t</b><b>u</b><c/></a>'))).toEqual({ a: { '@_x': '1', b: ['t', 'u'], c: '' } });
    expect(Object.keys(JSON.parse(await run('xml', '<a><b>1</b><c y="2">3</c></a>')).a.c)[0]).toBe('#text'.startsWith('#') ? '@_y' : '');
    expect(JSON.parse(await run('xml', '<n>007</n>'))).toEqual({ n: '007' });
    expect(JSON.parse(await run('xml', '<n a="1.5" f="true">007</n>', '', { types: true }))).toEqual({
      n: { '@_a': 1.5, '@_f': true, '#text': 7 },
    });
    expect(JSON.parse(await run('xml', '<a><b>t</b></a>', '', { arrays: true }))).toEqual({ a: { b: ['t'] } });
    expect(JSON.parse(await run('xml', '<a id="1">x</a>', '', { prefix: '$' }))).toEqual({ a: { $id: '1', '#text': 'x' } });
    expect(JSON.parse(await run('xml', '<?xml version="1.0"?><a>&amp;&lt;&#65;</a>'))).toEqual({ a: '&<A' });
    expect(JSON.parse(await run('xml', '<a><![CDATA[<x>]]></a>')).a).toBe('<x>');
  });
  it('json → xml', async () => {
    expect(await run('xml', '{"a":{"@_id":"1","b":["x","y"],"c":"z"}}')).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<a id="1">\n  <b>x</b>\n  <b>y</b>\n  <c>z</c>\n</a>',
    );
    expect(await run('xml', '{"a":1,"b":2}', '', { decl: false })).toBe('<root>\n  <a>1</a>\n  <b>2</b>\n</root>');
    expect(await run('xml', '[1,2]', '', { decl: false })).toBe('<root>\n  <item>1</item>\n  <item>2</item>\n</root>');
    expect(await run('xml', '{"a":"1 < 2 & 3"}', '', { decl: false })).toBe('<a>1 &lt; 2 &amp; 3</a>');
    const back = await run('xml', await run('xml', '{"r":{"@_k":"v","i":["1","2"]}}'));
    expect(JSON.parse(back)).toEqual({ r: { '@_k': 'v', i: ['1', '2'] } });
    await fails('xml', '{"a":', '', {}, /Línea 1/);
  });
  it('xml: errores y seguridad', async () => {
    await fails('xml', '<a>\n<b></a>', '', {}, /Línea 2/);
    await fails('xml', '<a><b></b>', '', {}, /Línea/);
    await fails('xml', '<a x=1></a>', '', {}, /Línea 1/);
    await fails('xml', '   ');
    const bomb =
      '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">' +
      Array.from(
        { length: 9 },
        (_, i) =>
          `<!ENTITY lol${i + 1} "${Array(10)
            .fill(`&${i ? 'lol' + i : 'lol'};`)
            .join('')}">`,
      ).join('') +
      ']><lolz>&lol9;</lolz>';
    const t0 = Date.now();
    const out = await run('xml', bomb).catch((e: Error) => 'rechazado: ' + e.message);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(out.length).toBeLessThan(2_000_000);
  });
  it('xml-format', async () => {
    const x = '<?xml version="1.0"?><r a="1"><!-- c --><i>t</i><e/><![CDATA[<raw>]]></r>';
    expect(await run('xml-format', x)).toBe(
      '<?xml version="1.0"?>\n<r a="1">\n  <!-- c -->\n  <i>t</i>\n  <e/>\n  <![CDATA[<raw>]]>\n</r>',
    );
    expect(await run('xml-format', x, '', { comments: false })).not.toContain('<!--');
    expect(await run('xml-format', x, '', { mode: 'minify' })).toBe(
      '<?xml version="1.0"?><r a="1"><!-- c --><i>t</i><e/><![CDATA[<raw>]]></r>',
    );
    expect(await run('xml-format', '<a><b>1</b></a>', '', { indent: '4' })).toBe('<a>\n    <b>1</b>\n</a>');
    expect(await run('xml-format', '<a><b>1</b></a>', '', { indent: 'tab' })).toBe('<a>\n\t<b>1</b>\n</a>');
    expect(await run('xml-format', '<a>\n  <b>  hola  </b>\n</a>')).toBe('<a>\n  <b>hola</b>\n</a>');
    expect(await run('xml-format', '<a><b></a>', '', { mode: 'validate' })).toMatch(/^✗ XML no válido\n\nLínea 1/);
    expect(await run('xml-format', '<a/>', '', { mode: 'validate' })).toBe('✓ XML bien formado');
    await fails('xml-format', '<a><b></a>', '', {}, /Línea/);
    const once = await run('xml-format', x);
    expect(await run('xml-format', once)).toBe(once);
  });
  it('csv', async () => {
    expect(JSON.parse(await run('csv', 'a;b\n1;"x;y"\n2;'))).toEqual([
      { a: 1, b: 'x;y' },
      { a: 2, b: null },
    ]);
    expect(JSON.parse(await run('csv', 'a;b\n1;"x;y"\n2;', '', { types: false }))).toEqual([
      { a: '1', b: 'x;y' },
      { a: '2', b: '' },
    ]);
    expect(JSON.parse(await run('csv', 'a\tb\n1\t2', '', { delim: '\t' }))).toEqual([{ a: 1, b: 2 }]);
    expect(JSON.parse(await run('csv', 'a|b\n1|2'))).toEqual([{ a: 1, b: 2 }]);
    expect(JSON.parse(await run('csv', '1,2\n3,4', '', { header: false }))).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(JSON.parse(await run('csv', 'a,b\n007,true', '', { types: false }))).toEqual([{ a: '007', b: 'true' }]);
    expect(JSON.parse(await run('csv', 'a,b\n007,true'))).toEqual([{ a: 7, b: true }]);
    expect(JSON.parse(await run('csv', '\uFEFFa,b\n1,2'))).toEqual([{ a: 1, b: 2 }]);
    expect(JSON.parse(await run('csv', 'a,b\r\n1,"x\r\ny"\r\n\r\n2,z\r\n'))).toEqual([
      { a: 1, b: 'x\r\ny' },
      { a: 2, b: 'z' },
    ]);
    expect(JSON.parse(await run('csv', 'a,b\n1,"he said ""hi"""'))[0].b).toBe('he said "hi"');
    expect(await run('csv', '[{"a":1},{"b":2}]')).toBe('a,b\n1,\n,2');
    expect(await run('csv', '[{"a":"x,y","b":null,"c":{"k":1},"d":true}]')).toBe('a,b,c,d\n"x,y",,"{""k"":1}",true');
    expect(await run('csv', '[[1,"a b"],[2,"c,d"]]')).toBe('1,a b\n2,"c,d"');
    expect(await run('csv', '[{"a":"x","b":"y"}]', '', { delim: ';' })).toBe('a;b\nx;y');
    expect(await run('csv', '[{"a":1}]', '', { crlf: true })).toBe('a\r\n1');
    expect(await run('csv', '[{"a":"x"}]', '', { quoteAll: true })).toBe('"a"\n"x"');
    expect(await run('csv', '[{"a":"=1+1"},{"a":"@x"},{"a":"-5"},{"a":"ok"}]', '', { formula: true })).toBe(
      'a\n"\'=1+1"\n"\'@x"\n"\'-5"\nok',
    );
    expect(await run('csv', '[{"a":"=1+1"}]')).toBe('a\n=1+1');
    const data = [{ n: 'Ana', d: 'x "q", y\nz', k: 3 }];
    expect(JSON.parse(await run('csv', await run('csv', JSON.stringify(data))))).toEqual(data);
    await fails('csv', 'a,b\n"x,1', '', {}, /comillas/);
    await fails('csv', '[1,{"a":1}]', '', {}, /objeto/);
    await fails('csv', '{"a":', '', {}, /Línea 1/);
    await fails('csv', '  ');
  });
});

describe('Markdown y HTML', () => {
  it('safeHref', () => {
    for (const bad of [
      'javascript:alert(1)',
      ' JaVaScRiPt:alert(1)',
      'java\nscript:alert(1)',
      'java\tscript:alert(1)',
      'jav&#x61;script:alert(1)'.replace('&#x61;', 'a'),
      'vbscript:x',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      '\u0001javascript:alert(1)',
      'javascript\u0000:alert(1)',
    ])
      expect(safeHref(bad), JSON.stringify(bad)).toBe('#');
    for (const ok of [
      'https://x.com/a?b=1',
      'http://x',
      'mailto:a@b.c',
      'tel:+34600',
      '#ancla',
      '/ruta',
      './rel',
      '../rel',
      'foto.png',
      '?q=1',
      '//cdn.x/y.png',
    ])
      expect(safeHref(ok), ok).toBe(ok);
    expect(safeHref('data:image/png;base64,iVBOR=', true)).toBe('data:image/png;base64,iVBOR=');
    expect(safeHref('data:image/png;base64,iVBOR=', false)).toBe('#');
    expect(safeHref('data:image/svg+xml;base64,PHN2Zz4=', true)).toBe('#');
    expect(safeHref('data:text/html;base64,PHNjcmlwdD4=', true)).toBe('#');
  });
  it('markdown', async () => {
    const f = (md: string, o: Opts = {}) => run('markdown', md, '', { out: 'fragment', ...o });
    expect(await f('# T')).toBe('<h1>T</h1>');
    expect(await f('**b** *i* ~~s~~')).toBe('<p><strong>b</strong> <em>i</em> <del>s</del></p>');
    expect(await f('| a | b |\n|---|---|\n| 1 | 2 |')).toContain('<th>a</th>');
    expect(await f('- [x] hecho\n- [ ] falta')).toContain('<input checked=""');
    expect(await f('~~s~~', { gfm: false })).not.toContain('<del>');
    expect(await f('a\nb', { breaks: true })).toContain('<br>');
    expect(await f('a\nb')).not.toContain('<br>');
    expect(await f('```js\nlet a = 1 < 2;\n```')).toContain('let a = 1 &lt; 2;');
    for (const evil of [
      '[x](javascript:alert(1))',
      '[x](java\nscript:alert(1))',
      '[x]( JAVASCRIPT:alert(1))',
      '![x](javascript:alert(1))',
      '[x](data:text/html,<b>)',
      '<a href="javascript:alert(1)">x</a>',
      '<img src=x onerror=alert(1)>',
      '<script>alert(1)</script>',
      'texto <iframe src="//evil"></iframe> más',
      '<style>*{}</style>',
      '<svg onload=alert(1)>',
    ])
      expect(await f(evil), evil).not.toMatch(
        /<script|<iframe|<img[^>]*onerror|<svg|<style|href="javascript|href=" *javascript|src="javascript/i,
      );
    expect(await f('[x](https://ok.com "t")')).toContain('<a href="https://ok.com" title="t">x</a>');
    expect(await f('![a](data:image/png;base64,AAAA)')).toContain('src="data:image/png;base64,AAAA"');
    expect(await f('<b>x</b>', { raw: true })).toContain('<b>x</b>');
    expect(await f('<b>x</b>')).toContain('&lt;b&gt;x&lt;/b&gt;');
    const page = await run('markdown', '# T');
    expect(page.startsWith('<!doctype html>')).toBe(true);
    expect(page).toContain('<style>');
    expect(await run('markdown', '')).toContain('<style>');
  });
  it('html-markdown', async () => {
    const h = (html: string, o: Opts = {}) => run('html-markdown', html, '', o);
    expect(await h('<h1>T</h1><p>a <b>b</b> <i>c</i> <a href="https://x.com">l</a></p>')).toBe('# T\n\na **b** *c* [l](https://x.com)');
    expect(await h('<ul><li>a</li><li>b</li></ul>')).toBe('- a\n- b');
    expect(await h('<ul><li>a</li></ul>', { bullet: '*' })).toBe('* a');
    expect(await h('<ol><li>a</li><li>b</li></ol>')).toBe('1. a\n2. b');
    expect(await h('<h1>T</h1>', { heading: 'setext' })).toBe('T\n=');
    expect(await h('<pre><code>x = 1</code></pre>')).toBe('```\nx = 1\n```');
    expect(await h('<pre><code>x = 1</code></pre>', { code: 'indented' })).toBe('    x = 1');
    expect(await h('<ul><li>- no tocar</li></ul><pre><code>-   dentro\n1.  de código</code></pre>')).toContain('-   dentro\n1.  de código');
    expect(await h('<p>hola</p><script>alert(1)</script><style>a{}</style>')).toBe('hola');
    expect(await h('<img src="a.png" alt="x">')).toBe('![x](a.png)');
    await fails('html-markdown', '  ');
  });
});

describe('Diff', () => {
  it('text-diff', async () => {
    expect(await run('text-diff', 'a\nb\nc', 'a\nc\nd')).toBe('  a\n- b\n  c\n+ d');
    expect(await run('text-diff', 'x', 'y')).toBe('- x\n+ y');
    expect(await run('text-diff', 'x\n', 'x')).toBe('✓ Sin diferencias.');
    expect(await run('text-diff', 'a\r\nb', 'a\nb')).toBe('✓ Sin diferencias.');
    expect(await run('text-diff', 'a\n  b', 'a\nb', { ws: true })).toBe('✓ Sin diferencias.');
    expect(await run('text-diff', 'a\n  b', 'a\nb')).toContain('+ b');
    expect(await run('text-diff', 'uno dos tres', 'uno cuatro tres', { mode: 'words' })).toBe('uno [-dos-]{+cuatro+} tres');
    expect(await run('text-diff', 'gato', 'pato', { mode: 'chars' })).toBe('[-g-]{+p+}ato');
    expect(await run('text-diff', 'igual', 'igual', { mode: 'words' })).toBe('✓ Sin diferencias.');
    expect(await run('text-diff', 'a  b', 'a b', { mode: 'words', ws: true })).toBe('✓ Sin diferencias.');
    expect(await run('text-diff', 'a', 'a', { mode: 'patch' })).toBe('✓ Sin diferencias.');
    const big = Array.from({ length: 3000 }, (_, i) => `línea ${i}`).join('\n');
    const t0 = Date.now();
    expect(await run('text-diff', big, big.replace('línea 1500', 'cambiada'))).toContain('- línea 1500\n+ cambiada');
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it('text-diff: parche aplicable', async () => {
    const a = 'uno\ndos\ntres\ncuatro\ncinco\nseis\nsiete\nocho\nnueve\ndiez\n',
      b = 'uno\ndos\nTRES\ncuatro\ncinco\nseis\nsiete\nocho\nnueve\ndiez\nonce\n';
    const patch = await run('text-diff', a, b, { mode: 'patch' });
    expect(patch.startsWith('--- a/texto\n+++ b/texto\n@@ ')).toBe(true);
    expect(patch).not.toContain('Index:');
    expect(applyPatch(a, patch)).toBe(b);
    const noNl = await run('text-diff', 'x\ny', 'x\nz', { mode: 'patch', context: 0 });
    expect(noNl).toContain('@@ -2,1 +2,1 @@');
    expect(applyPatch('x\ny\n', noNl)).toBe('x\nz\n');
  });
  it('text-diff: vista previa', () => {
    const t = toolById.get('text-diff')!;
    expect(t.preview!('  a\n- <b>\n+ c', '', '', { mode: 'lines' })).toContain('class="r d">- &lt;b&gt;');
    expect(t.preview!('uno [-dos-]{+<x>+}', '', '', { mode: 'words' })).toContain('<del>dos</del><ins>&lt;x&gt;</ins>');
    expect(t.preview!('@@ -1 +1 @@\n-a\n+b', '', '', { mode: 'patch' })).toContain('class="r h">@@');
    expect(t.preview!('✓ Sin diferencias.', '', '', { mode: 'lines' })).toContain('Sin diferencias');
  });
  const diff =
    'diff --git a/src/a.js b/src/a.js\nindex 1..2 100644\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,4 +1,5 @@ function x() {\n a\n-b\n+B\n+B2\n c\n d\n@@ -20,2 +21,2 @@\n x\n-y\n+z\ndiff --git a/old.txt b/new.txt\nsimilarity index 100%\nrename from old.txt\nrename to new.txt\ndiff --git a/gone.txt b/gone.txt\ndeleted file mode 100644\n--- a/gone.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-uno\n-dos\ndiff --git a/img.png b/img.png\nBinary files a/img.png and b/img.png differ\n';
  it('parseUnifiedDiff', () => {
    const f = parseUnifiedDiff(diff);
    expect(f.map((x) => [x.status, x.oldName, x.newName, x.add, x.del, x.hunks.length])).toEqual([
      ['M', 'src/a.js', 'src/a.js', 3, 2, 2],
      ['R', 'old.txt', 'new.txt', 0, 0, 0],
      ['D', 'gone.txt', '/dev/null', 0, 2, 1],
      ['B', 'img.png', 'img.png', 0, 0, 0],
    ]);
    expect(f[0].hunks[0]).toMatchObject({ oldStart: 1, newStart: 1 });
    expect(f[0].hunks[1]).toMatchObject({ oldStart: 20, newStart: 21 });
    expect(f[0].hunks[0].lines).toEqual([' a', '-b', '+B', '+B2', ' c', ' d']);
  });
  it('parseUnifiedDiff: casos límite', () => {
    const tricky =
      '--- a/x.md\n+++ b/x.md\n@@ -1,3 +1,3 @@\n--- una raya\n+++ dos rayas\n texto\n-sin salto\n\\ No newline at end of file\n+con salto\n';
    const f = parseUnifiedDiff(tricky);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ add: 2, del: 2 });
    expect(f[0].hunks[0].lines).toContain('\\ No newline at end of file');
    expect(
      parseUnifiedDiff('--- a\n+++ b\n@@ -1 +1 @@\n-a\n+b\n--- c\n+++ d\n@@ -1 +1 @@\n-c\n+d\n').map((x) => [x.oldName, x.newName]),
    ).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseUnifiedDiff('diff --git a/n b/n\r\n--- /dev/null\r\n+++ b/n\r\n@@ -0,0 +1 @@\r\n+hola\r\n')[0]).toMatchObject({
      status: 'A',
      add: 1,
      newName: 'n',
    });
    expect(parseUnifiedDiff('@@ -1 +1 @@\n-a\n+b\n')).toHaveLength(1);
    expect(parseUnifiedDiff('hola mundo')).toEqual([]);
    expect(parseUnifiedDiff('--- a/f\t2026-01-01\n+++ b/f\t2026-01-02\n@@ -1 +1 @@\n-a\n+b')[0].oldName).toBe('f');
    expect(parseUnifiedDiff('@@ -1,2 +1,2 @@\n a\n\n')[0].hunks[0].lines).toEqual([' a', ' ']);
  });
  it('git-diff', async () => {
    const out = await run('git-diff', diff);
    expect(out.split('\n')[0]).toBe('4 archivos cambiados, +3 −4');
    expect(out).toContain('M  src/a.js');
    expect(out).toContain('R  old.txt → new.txt');
    expect(out).toContain('D  gone.txt');
    expect(out).toContain('(eliminado, 1 bloque)');
    expect(out).toContain('(modificado, 2 bloques)');
    expect(out).toContain('(binario, 0 bloques)');
    expect((await run('git-diff', '--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b')).split('\n')[0]).toBe('1 archivo cambiado, +1 −1');
    await fails('git-diff', 'esto no es un diff', '', {}, /No se reconoció/);
    await fails('git-diff', '  ');
    const html = toolById.get('git-diff')!.preview!('', diff, '', {});
    expect(html).toContain('old.txt → new.txt');
    expect(html).toContain('<span class="n">20</span><span class="n">21</span>');
    expect(html).toContain('class="r d"><span class="n">21</span><span class="n"></span>- y');
    expect(toolById.get('git-diff')!.preview!('', '<script>x</script>\n--- a/<b>\n+++ b/<b>\n@@ -1 +1 @@\n-<i>\n+<u>', '', {})).not.toMatch(
      /<script>|<b>|<i>|<u>/,
    );
  });
});

describe('Validador HTML', () => {
  const msgs = (src: string, o: { fragment?: boolean; hints?: boolean } = { fragment: true }) =>
    checkHtml(src, o).map((i) => `${i.level}:${i.msg}`);
  const has = (src: string, re: RegExp, o?: { fragment?: boolean; hints?: boolean }) =>
    expect(
      msgs(src, o).some((m) => re.test(m)),
      `${src} → ${msgs(src, o).join(' | ')}`,
    ).toBe(true);
  const clean = (src: string, o?: { fragment?: boolean; hints?: boolean }) => expect(msgs(src, o), src).toEqual([]);
  it('documento válido', () => {
    clean(
      '<!DOCTYPE html>\n<html lang="es">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>T</title></head>\n<body><h1>H</h1><p>x</p></body>\n</html>',
      { fragment: false },
    );
  });
  it('estructura y cierres', () => {
    has('<div><span></div>', /error:<span> sin cerrar \(se cerró al llegar <\/div>\)/);
    has('<div>', /error:<div> sin cerrar/);
    has('</div>', /error:<\/div> sin etiqueta de apertura/);
    has('<br></br>', /error:<\/br> no es válido/);
    has('<p>a<div>b</div></p>', /warn:<div> cierra implícitamente el <p>/);
    has('<p>a<div>b</div></p>', /error:<\/p> sin <p> abierto/);
    has('<!-- sin cerrar', /error:Comentario sin cerrar/);
    has('<div', /error:La etiqueta <div> no termina/);
    has('<div class="a>x</div>', /error:La etiqueta <div> no termina/);
    has('a < b', /warn:Carácter «<» sin escapar/);
    has('<script>let a = 1;', /error:<script> sin cerrar/);
    has('<div/>', /warn:<div\/>: en HTML la barra no cierra/);
    clean('<br/><img src="a" alt=""/><input/>');
    clean('<svg><circle r="1"/><path d="M0 0"/></svg>');
    clean('<p>a<p>b<p>c');
    clean('<ul><li>a<li>b</ul>');
    clean('<dl><dt>a<dd>b<dt>c<dd>d</dl>');
    clean('<table><thead><tr><th>a<th>b<tbody><tr><td>1<td>2<tr><td>3<td>4</table>');
    clean('<select><option>a<option>b<optgroup label="g"><option>c</select>');
    clean('<DIV><P>x</P></div>');
    clean(
      '<script>if (a < b && c > d) { document.write("<div>") }</script><style>a > b { }</style><textarea><div></textarea><title>a <b> c</title>',
    );
    clean('<script>var s = "</scr" + "ipt>";</script>');
  });
  it('contexto y anidación', () => {
    has('<div><li>x</li></div>', /error:<li> debe estar dentro de <ul>, <ol>, <menu>/);
    has('<table><td>x</td></table>', /error:<td> debe estar dentro de <tr>, no de <table>/);
    has('<div><tr></tr></div>', /error:<tr> debe estar dentro de/);
    has('<a href="#"><a href="#">x</a></a>', /error:<a> no puede anidarse/);
    has('<button><button></button></button>', /error:<button> no puede anidarse/);
    has('<form><form></form></form>', /error:<form> no puede anidarse/);
    has('<div><option>x</option></div>', /error:<option> debe estar dentro de/);
    clean('<ul><li><a href="#">x</a></li></ul>');
    clean('<a href="#">x</a><a href="#">y</a>');
  });
  it('atributos y accesibilidad', () => {
    has('<img src="a.png">', /error:<img> sin atributo alt/);
    has('<img alt="x">', /error:<img> sin atributo src/);
    clean('<img src="a.png" alt="">');
    clean('<img srcset="a.png 1x" alt="x">');
    has('<a>x</a>', /warn:<a> sin href/);
    has('<a href="x" target="_blank">x</a>', /info:target="_blank" sin rel="noopener"/);
    clean('<a href="x" target="_blank" rel="noopener noreferrer">x</a>');
    has('<div id="a"></div><div id="a"></div>', /error:id «a» duplicado \(ya usado en la línea 1\)/);
    has('<div id=""></div>', /error:El atributo id debe ser no vacío/);
    has('<div id="a b"></div>', /error:El atributo id debe ser no vacío y sin espacios/);
    has('<div class="a" class="b"></div>', /error:Atributo «class» duplicado/);
    has('<div onclick="x()"></div>', /info:Manejador inline «onclick»/);
    has('<table bgcolor="red" cellpadding=1></table>', /warn:El atributo «bgcolor» está obsoleto/);
    has('<center>x</center>', /warn:<center> está obsoleto/);
    has('<font color=red>x</font>', /warn:<font> está obsoleto/);
    clean('<div data-x=a-b title=\'t "q"\' hidden></div>');
    expect(msgs('<div onclick="x()"></div>', { fragment: true, hints: false })).toEqual([]);
  });
  it('encabezados y documento', () => {
    has('<h1>a</h1><h1>b</h1>', /warn:Hay más de un <h1>/);
    has('<h1>a</h1><h3>b</h3>', /warn:Salto de nivel de título: de <h1> a <h3>/);
    clean('<h1>a</h1><h2>b</h2><h3>c</h3><h2>d</h2>');
    const doc = (s: string) => msgs(s, { fragment: false });
    expect(doc('<html><body></body></html>')).toEqual(
      expect.arrayContaining([
        'error:Falta <!DOCTYPE html>: el navegador usará el modo quirks.',
        'error:Falta el elemento <title>.',
        'warn:Falta el atributo lang en <html> (accesibilidad y SEO).',
        'warn:Falta <meta charset="utf-8">.',
      ]),
    );
    expect(doc('<!DOCTYPE html><title> </title>')).toEqual(
      expect.arrayContaining(['warn:El <title> está vacío.', 'warn:Falta el elemento <html lang="…">.']),
    );
    expect(doc('<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN">')).toEqual(
      expect.arrayContaining([expect.stringContaining('warn:El DOCTYPE no es el de HTML5')]),
    );
    expect(
      doc('<!doctype html><meta http-equiv="Content-Type" content="text/html; charset=utf-8"><title>t</title>').some((m) =>
        m.includes('charset'),
      ),
    ).toBe(false);
    expect(msgs('<div></div>', { fragment: true })).toEqual([]);
    expect(checkHtml('', { fragment: false })).toEqual([]);
  });
  it('posiciones línea/columna ordenadas', () => {
    const r = checkHtml('<div>\n  <img src="x">\n  <a>t</a>\n</div>', { fragment: true });
    expect(r.map((i) => [i.line, i.col])).toEqual([
      [2, 3],
      [3, 3],
    ]);
    const r2 = checkHtml('<p>\r\n<span>', { fragment: true });
    expect(r2.find((i) => i.msg.includes('<span> sin cerrar'))).toMatchObject({ line: 2, col: 1 });
  });
  it('html-validator (herramienta)', async () => {
    expect(await run('html-validator', '<p>hola</p>', '', { mode: 'fragment' })).toBe('✓ No se encontraron problemas.');
    const out = await run('html-validator', '<img src="a"><a>x</a><div onclick="a()"></div>', '', { mode: 'fragment' });
    expect(out.split('\n')[0]).toBe('✗ 1 error, 1 aviso, 1 sugerencia');
    expect(out).toContain('1:1     ERROR   <img> sin atributo alt');
    expect(out).toContain('AVISO');
    expect(out).toContain('SUGER.');
    expect(await run('html-validator', '<a>x</a>', '', { mode: 'fragment' })).toMatch(/^⚠ 0 errores, 1 aviso, 0 sugerencias/);
    expect(await run('html-validator', '<div onclick="a()"></div>', '', { mode: 'fragment', hints: false })).toBe(
      '✓ No se encontraron problemas.',
    );
    await fails('html-validator', '  ');
  });
});

describe('Código', () => {
  it('code-format', async () => {
    expect(await run('code-format', 'const a={b:1,c:[1,2]};if(a){f()}')).toBe('const a = { b: 1, c: [1, 2] };\nif (a) {\n  f();\n}\n');
    expect(await run('code-format', 'const a="x";f(a)', '', { semi: false, single: true })).toBe("const a = 'x'\nf(a)\n");
    expect(await run('code-format', 'if(a){b()}', '', { tab: 'tab' })).toBe('if (a) {\n\tb();\n}\n');
    expect(await run('code-format', 'if(a){b()}', '', { tab: '4' })).toBe('if (a) {\n    b();\n}\n');
    expect(await run('code-format', 'f(aaaaa,bbbbb,ccccc)', '', { width: 20 })).toBe('f(\n  aaaaa,\n  bbbbb,\n  ccccc,\n);\n');
    expect(await run('code-format', 'f(aaaaa,bbbbb,ccccc)', '', { width: 20, comma: 'none' })).toBe(
      'f(\n  aaaaa,\n  bbbbb,\n  ccccc\n);\n',
    );
    expect(await run('code-format', 'const C=()=><div className="a">{x}</div>')).toBe('const C = () => <div className="a">{x}</div>;\n');
    expect(await run('code-format', '{"a":1,"b":[1,2,{"c":null}]}', '', { lang: 'json' })).toBe('{ "a": 1, "b": [1, 2, { "c": null }] }\n');
    expect(await run('code-format', 'a{color:red;margin:0 auto}', '', { lang: 'css' })).toBe('a {\n  color: red;\n  margin: 0 auto;\n}\n');
    expect(await run('code-format', '$c:red;a{b{color:$c}}', '', { lang: 'scss' })).toBe('$c: red;\na {\n  b {\n    color: $c;\n  }\n}\n');
    expect(await run('code-format', '@c:red;a{color:@c}', '', { lang: 'less' })).toBe('@c: red;\na {\n  color: @c;\n}\n');
    expect(await run('code-format', '<div><p>hola</p></div>', '', { lang: 'html' })).toBe('<div><p>hola</p></div>\n');
    expect(await run('code-format', '<script>let a=1</script><style>a{b:c}</style>', '', { lang: 'html' })).toBe(
      '<script>\n  let a = 1;\n</script>\n<style>\n  a {\n    b: c;\n  }\n</style>\n',
    );
    expect(await run('code-format', '#  T\n*   a\n*   b\n', '', { lang: 'markdown' })).toBe('# T\n\n- a\n- b\n');
    expect(await run('code-format', 'a:   1\nb: [x,y]', '', { lang: 'yaml' })).toBe('a: 1\nb: [x, y]\n');
    expect(await run('code-format', 'const a:number=1;interface I{x:string}', '', { lang: 'typescript' })).toBe(
      'const a: number = 1;\ninterface I {\n  x: string;\n}\n',
    );
    const idem = await run('code-format', 'function f( a,b ){return a+b}');
    expect(await run('code-format', idem)).toBe(idem);
    await fails('code-format', 'const = ;', '', {}, /^Línea 1, columna \d+: /);
    await fails('code-format', 'a{', '', { lang: 'css' }, /Línea 1/);
    await fails('code-format', '{"a":', '', { lang: 'json' }, /Línea/);
    await fails('code-format', '  ');
  });
  it('js-minify', async () => {
    const body = (o: string) => o.replace(/\n\/\* \d+ bytes[^\n]*\*\/$/, '');
    const src = 'function sumar(primero, segundo) {\n  // comentario\n  return primero + segundo;\n}\nconsole.log(sumar(1, 2));';
    const out = await run('js-minify', src);
    expect(out.split('\n')[0]).toBe('function sumar(n,o){return n+o}console.log(sumar(1,2));');
    expect(out).toMatch(/\n\/\* \d+ bytes → \d+ bytes \(−\d+ %\) \*\/$/);
    expect((await run('js-minify', src, '', { mangle: false })).split('\n')[0]).toContain('primero+segundo');
    expect((await run('js-minify', 'var a = 1 + 2; console.log(a);', '', { compress: false, mangle: false })).split('\n')[0]).toBe(
      'var a=1+2;console.log(a);',
    );
    expect((await run('js-minify', 'console.log(1 + 2);')).split('\n')[0]).toBe('console.log(3);');
    expect(body(await run('js-minify', '/*! lic */\n/* otro */\nf(1);'))).toBe('/*! lic */\nf(1);');
    expect(body(await run('js-minify', '/*! lic */\n/* otro */\nf(1);', '', { comments: 'none' }))).toBe('f(1);');
    expect(body(await run('js-minify', '/* otro */\nf(1);', '', { comments: 'all' }))).toContain('/* otro */');
    expect((await run('js-minify', 'function f(a){return a}f(1)', '', { toplevel: true })).split('\n')[0]).not.toContain('function f');
    expect((await run('js-minify', 'export function f(a){return a}')).split('\n')[0]).toContain('export');
    expect((await run('js-minify', 'import x from "y"; x(1);')).split('\n')[0]).toContain('import');
    await fails('js-minify', 'let = = 1;', '', {}, /^Línea 1, columna \d+: /);
    await fails('js-minify', 'function (', '', {}, /Línea 1/);
    await fails('js-minify', '  ');
  });
  it('js-playground', async () => {
    const html = await run('js-playground', 'console.log("hola</script><script>alert(1)</script>");', '<b id="x">h</b>');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('connect-src');
    expect(html).toContain('<b id="x">h</b>');
    expect(html).toContain('<script type="module">console.log("hola<\\/script><script>alert(1)<\\/script>");</script>');
    expect(html.match(/<\/script>/g)!.length).toBe(2);
    expect(await run('js-playground', 'const s = "<!--<script>";')).toContain('"<\\!--<script>"');
    expect((await run('js-playground', 'a = "<!--"; b = "<!-- <!--"')).match(/<!--/g)).toBeNull();
    expect(await run('js-playground', 'fetch("x")', '', { network: true })).toContain("default-src * data: blob: 'unsafe-inline'");
    expect(await run('js-playground', 'x', '', { network: true })).not.toContain("default-src 'none'");
    expect(await run('js-playground', '', '<p>solo html</p>')).toContain('<p>solo html</p>');
    expect(toolById.get('js-playground')!.view).toBe('sandbox');
    await fails('js-playground', '  ', '  ');
    // la consola de la página se ejecuta de verdad: la ejecutamos con un DOM mínimo simulado
    const lines: string[] = [];
    const fake = {
      getElementById: () => ({
        appendChild: (d: { textContent: string; className: string }) => lines.push(`${d.className}:${d.textContent}`),
      }),
      createElement: () => ({ className: '', textContent: '' }),
    };
    const consoleJs = html.match(/<script>([\s\S]*?)<\/script>/)![1];
    const listeners: Record<string, (e: unknown) => void> = {};
    const con: Record<string, (...a: unknown[]) => void> = { log() {}, info() {}, warn() {}, error() {}, debug() {} };
    new Function('document', 'console', 'window', consoleJs)(fake, con, {
      addEventListener: (n: string, f: (e: unknown) => void) => {
        listeners[n] = f;
      },
    });
    con.log('a', { b: 1 }, [2]);
    con.warn('w');
    con.error(new Error('boom'));
    listeners.error({ message: 'x', lineno: 3 });
    listeners.unhandledrejection({ reason: new Error('r') });
    const circ: Record<string, unknown> = {};
    circ.self = circ;
    con.log(circ);
    expect(lines[0]).toBe('log:a {\n  "b": 1\n} [\n  2\n]');
    expect(lines[1]).toBe('warn:w');
    expect(lines[2]).toMatch(/^error:Error: boom/);
    expect(lines[3]).toBe('error:x (línea 3)');
    expect(lines[4]).toBe('error:Promesa rechazada: r');
    expect(lines[5]).toBe('log:[object Object]');
  });
  it('svg-optimize', async () => {
    const svg =
      '<?xml version="1.0"?><!-- c --><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><metadata>m</metadata><script>alert(1)</script><g id="g1"><path d="M 1.000 1.000 L 20.50000 20.5" fill="#FF0000"/></g></svg>';
    const out = await run('svg-optimize', svg);
    const body = out.split('\n<!--')[0];
    expect(body).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="red" d="m1 1 19.5 19.5"/></svg>',
    );
    expect(out).toMatch(/<!-- \d+ bytes → \d+ bytes \(−\d+ %\) -->$/);
    expect(await run('svg-optimize', svg, '', { scripts: false })).toContain('<script>');
    expect(await run('svg-optimize', svg)).not.toContain('<script>');
    expect(await run('svg-optimize', svg, '', { keepIds: true })).toContain('id="g1"');
    expect(await run('svg-optimize', svg, '', { dims: true })).not.toContain('width="24"');
    expect((await run('svg-optimize', svg, '', { pretty: true })).split('\n').length).toBeGreaterThan(3);
    expect(
      await run('svg-optimize', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M1.23456 1.23456h3"/></svg>', '', {
        precision: 1,
      }),
    ).toContain('d="M1.2 1.2h3"');
    expect(
      await run('svg-optimize', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M1.23456 1.23456h3"/></svg>', '', {
        precision: 4,
      }),
    ).toContain('d="M1.2346 1.2346h3"');
    await fails('svg-optimize', '<svg><g></svg>', '', {}, /^Línea 1, columna \d+: /);
    await fails('svg-optimize', 'no es svg', '', {}, /<svg>/);
  });
});

describe('QR y códigos de barras', () => {
  it('qrPayload', () => {
    expect(qrPayload('https://x.com', '', { type: 'text' })).toBe('https://x.com');
    expect(qrPayload(' texto  ', '', { type: 'text' })).toBe(' texto  ');
    expect(qrPayload('Mi Red', 'clave123', { type: 'wifi', wifiSec: 'WPA' })).toBe('WIFI:T:WPA;S:Mi Red;P:clave123;;');
    expect(qrPayload('a;b:c,d"e\\f', 'p;w:d', { type: 'wifi', wifiSec: 'WEP', hidden: true })).toBe(
      'WIFI:T:WEP;S:a\\;b\\:c\\,d\\"e\\\\f;P:p\\;w\\:d;H:true;;',
    );
    expect(qrPayload('Abierta', 'ignorada', { type: 'wifi', wifiSec: 'nopass' })).toBe('WIFI:T:nopass;S:Abierta;;');
    expect(qrPayload('a@b.co', '', { type: 'email' })).toBe('mailto:a@b.co');
    expect(qrPayload('+34 (600) 12-34-56', '', { type: 'tel' })).toBe('tel:+34600123456');
    expect(qrPayload('600 123 456', 'Hola', { type: 'sms' })).toBe('SMSTO:600123456:Hola');
    expect(() => qrPayload('  ', '', { type: 'text' })).toThrow();
  });
  it('qr', async () => {
    const svg = await run('qr', 'https://example.com/ayuda');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 33 33"')).toBe(true);
    expect(svg).toContain('stroke="#000000"');
    expect(svg).toContain('fill="#ffffff"');
    expect(await run('qr', 'https://example.com/ayuda', '', { margin: 0 })).toContain('viewBox="0 0 25 25"');
    expect(await run('qr', 'https://example.com/ayuda', '', { ecl: 'H', margin: 0 })).not.toContain('viewBox="0 0 25 25"');
    expect(await run('qr', 'x', '', { size: 512 })).toContain('width="512" height="512"');
    expect(await run('qr', 'x', '', { dark: 'navy', light: '#eee' })).toMatch(/stroke="#000080"/);
    expect(await run('qr', 'a', '', { dark: '#000' })).not.toEqual(await run('qr', 'b', '', { dark: '#000' }));
    expect(await run('qr', 'Red', 'clave', { type: 'wifi' })).toContain('<svg');
    await fails('qr', 'x', '', { dark: 'no-color' }, /Color no válido en «Color»/);
    await fails('qr', 'x'.repeat(4000), '', { ecl: 'L' }, /demasiados datos/);
    await fails('qr', '  ');
  });
  it('barcode', async () => {
    const svg = await run('barcode', 'Producto-0042');
    const w = Number(/width="(\d+)"/.exec(svg)![1]);
    expect(svg).toContain(`viewBox="0 0 ${w} 120"`);
    expect(svg).toContain('>Producto-0042<');
    expect((w - 20) % 2).toBe(0);
    expect(await run('barcode', 'Producto-0042', '', { bw: 4 })).toContain(`width="${(w - 20) * 2 + 20}"`);
    expect(await run('barcode', 'x', '', { text: false })).not.toContain('<text');
    expect(await run('barcode', 'x', '', { height: 50, margin: 0, text: false })).toContain('height="50"');
    const ean = await run('barcode', '590123412345', '', { format: 'EAN13' });
    expect(ean).toContain('>5<');
    expect(ean).toContain('>901234<');
    expect(ean).toContain('>123457<');
    expect(await run('barcode', '5901234123457', '', { format: 'EAN13' })).toContain('>123457<');
    const e8 = await run('barcode', '1234567', '', { format: 'EAN8' });
    expect(e8).toContain('>1234<');
    expect(e8).toContain('>5670<');
    expect(await run('barcode', '12345678901', '', { format: 'UPC' })).toContain('<svg');
    expect(await run('barcode', 'ABC-123', '', { format: 'CODE39' })).toContain('>ABC-123<');
    expect(await run('barcode', '1234567890123', '', { format: 'ITF14' })).toContain('<svg');
    expect(await run('barcode', 'a', '', { fg: '#ff0000', bg: 'navy' })).toMatch(/fill="#000080"[\s\S]*fill="#ff0000"/);
    expect(await run('barcode', '<&>', '')).toContain('&lt;&amp;&gt;');
    const bars = (await run('barcode', 'A')).match(/ d="([^"]+)"/)![1];
    expect(bars).toMatch(/^(M\d+ \d+h\d+v\d+h-\d+z)+$/);
    await fails('barcode', 'abc', '', { format: 'EAN13' }, /Valor no válido para EAN13\. Necesita 12 o 13 dígitos/);
    await fails('barcode', '12345', '', { format: 'EAN8' }, /EAN8/);
    await fails('barcode', '5901234123458', '', { format: 'EAN13' }, /EAN13/);
    await fails('barcode', 'abc€', '', { format: 'CODE39' }, /CODE39/);
    await fails('barcode', 'x', '', { fg: 'zzz' }, /Color no válido/);
    await fails('barcode', '  ');
  });
});

describe('Favicon', () => {
  it('buildIco', () => {
    const a = new Uint8Array([1, 2, 3]),
      b = new Uint8Array([4, 5, 6, 7, 8]);
    const ico = buildIco([
      { size: 16, data: a },
      { size: 256, data: b },
    ]);
    const dv = new DataView(ico.buffer);
    expect([dv.getUint16(0, true), dv.getUint16(2, true), dv.getUint16(4, true)]).toEqual([0, 1, 2]);
    expect([ico[6], ico[7], dv.getUint16(10, true), dv.getUint16(12, true), dv.getUint32(14, true), dv.getUint32(18, true)]).toEqual([
      16, 16, 1, 32, 3, 38,
    ]);
    expect([ico[22], ico[23], dv.getUint32(30, true), dv.getUint32(34, true)]).toEqual([0, 0, 5, 41]);
    expect([...ico.slice(38, 41)]).toEqual([1, 2, 3]);
    expect([...ico.slice(41)]).toEqual([4, 5, 6, 7, 8]);
    expect(ico.length).toBe(46);
  });
  it('manifiesto y snippet', () => {
    const m = JSON.parse(buildManifest('Mi sitio muy largo', '#7565ff', '#fff'));
    expect(m).toMatchObject({
      name: 'Mi sitio muy largo',
      short_name: 'Mi sitio muy',
      theme_color: '#7565ff',
      background_color: '#fff',
      display: 'standalone',
    });
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512']);
    const h = buildHeadSnippet('#123456');
    expect(h).toContain('rel="apple-touch-icon" sizes="180x180"');
    expect(h).toContain('<meta name="theme-color" content="#123456">');
    expect(h.split('\n')).toHaveLength(6);
  });
  it('zip con fflate', () => {
    const files = { 'a.png': new Uint8Array([1, 2, 3]), 'site.webmanifest': new TextEncoder().encode('{}') };
    const back = unzipSync(zipSync(files));
    expect(Object.keys(back)).toEqual(['a.png', 'site.webmanifest']);
    expect([...back['a.png']]).toEqual([1, 2, 3]);
  });
  it('es solo de navegador y admite archivos', () => {
    const t = toolById.get('favicon')!;
    expect(t.browserOnly).toBe(true);
    expect(t.fileInput?.accept).toBe('image/*');
    expect(typeof t.runFile).toBe('function');
  });
});

describe('Criptografía', () => {
  const unpem = (p: string) => Uint8Array.from(Buffer.from(p.replace(/-----[^-]+-----|\s/g, ''), 'base64'));
  it('rsa-keygen (PEM)', async () => {
    const out = await run('rsa-keygen', '', '', { bits: '2048', format: 'pem' });
    const pub = /-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/.exec(out)![0];
    const priv = /-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/.exec(out)![0];
    for (const l of [...pub.split('\n'), ...priv.split('\n')]) expect(l.length).toBeLessThanOrEqual(64);
    expect(priv).not.toContain('RSA PRIVATE');
    const pk = await crypto.subtle.importKey('spki', unpem(pub), { name: 'RSA-OAEP', hash: 'SHA-256' }, true, ['encrypt']);
    const sk = await crypto.subtle.importKey('pkcs8', unpem(priv), { name: 'RSA-OAEP', hash: 'SHA-256' }, true, ['decrypt']);
    const ct = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pk, new TextEncoder().encode('hola RSA'));
    expect(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, sk, ct))).toBe('hola RSA');
    expect(((await crypto.subtle.exportKey('jwk', pk)) as { n: string }).n.length).toBeGreaterThan(340);
    const fp = /Huella SHA-256 de la pública:\n([0-9a-f:]+)$/.exec(out)![1];
    const digest = Buffer.from(await crypto.subtle.digest('SHA-256', unpem(pub)))
      .toString('hex')
      .replace(/(..)(?!$)/g, '$1:');
    expect(fp).toBe(digest);
    expect(fp.split(':')).toHaveLength(32);
    expect(await run('rsa-keygen', '', '', { bits: '2048' })).not.toBe(out);
  });
  it('rsa-keygen (JWK) y validación', async () => {
    const out = await run('rsa-keygen', '', '', { bits: '2048', format: 'jwk' });
    const pub = JSON.parse(/── Clave pública \(JWK\) ──\n([\s\S]*?)\n\n/.exec(out)![1]);
    const priv = JSON.parse(/no la compartas ──\n([\s\S]*?)\n\nHuella/.exec(out)![1]);
    expect(pub).toMatchObject({ kty: 'RSA', e: 'AQAB' });
    expect(pub.d).toBeUndefined();
    expect(priv.d).toBeDefined();
    expect(priv.n).toBe(pub.n);
    await fails('rsa-keygen', '', '', { bits: '512' }, /Tamaño no admitido/);
  });
  it('aes-crypt', async () => {
    const enc = (t: string, pw: string, iter = 10000) => run('aes-crypt', t, pw, { mode: 'encrypt', iter });
    const dec = (t: string, pw: string) => run('aes-crypt', t, pw, { mode: 'decrypt' });
    const secret = 'Texto secreto ñ€😀\ncon saltos';
    const c = await enc(secret, 'contraseña');
    expect(c).toMatch(/^dtb1\.10000\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/);
    expect(c).not.toContain(secret);
    expect(await dec(c, 'contraseña')).toBe(secret);
    expect(await dec(`  ${c}\n`, 'contraseña')).toBe(secret);
    expect(await enc(secret, 'contraseña')).not.toBe(c);
    expect(await dec(await enc('', 'x'), 'x')).toBe('');
    expect(await dec(await enc('a'.repeat(100000), 'x'), 'x')).toBe('a'.repeat(100000));
    await fails('aes-crypt', c, 'otra', { mode: 'decrypt' }, /Contraseña incorrecta o datos manipulados/);
    await fails('aes-crypt', c, 'Contraseña', { mode: 'decrypt' }, /Contraseña incorrecta/);
    const p = c.split('.');
    const flip = (s: string) => s.slice(0, -2) + (s.slice(-2) === 'AA' ? 'BB' : 'AA');
    await fails('aes-crypt', [p[0], p[1], p[2], p[3], flip(p[4])].join('.'), 'contraseña', { mode: 'decrypt' }, /manipulados/);
    await fails('aes-crypt', [p[0], p[1], p[2], flip(p[3]), p[4]].join('.'), 'contraseña', { mode: 'decrypt' }, /manipulados/);
    await fails('aes-crypt', [p[0], p[1], flip(p[2]), p[3], p[4]].join('.'), 'contraseña', { mode: 'decrypt' }, /manipulados/);
    await fails('aes-crypt', [p[0], '10001', p[2], p[3], p[4]].join('.'), 'contraseña', { mode: 'decrypt' }, /manipulados/);
    await fails('aes-crypt', [p[0], '999', p[2], p[3], p[4]].join('.'), 'contraseña', { mode: 'decrypt' }, /fuera de rango/);
    await fails('aes-crypt', [p[0], '99999999', p[2], p[3], p[4]].join('.'), 'contraseña', { mode: 'decrypt' }, /fuera de rango/);
    await fails('aes-crypt', ['dtb2', ...p.slice(1)].join('.'), 'contraseña', { mode: 'decrypt' }, /formato esperado/);
    await fails('aes-crypt', 'hola', 'x', { mode: 'decrypt' }, /formato esperado/);
    await fails('aes-crypt', [p[0], p[1], 'AAAA', p[3], p[4]].join('.'), 'x', { mode: 'decrypt' }, /dañado/);
    await fails('aes-crypt', [p[0], p[1], p[2], p[3], '!!!'].join('.'), 'x', { mode: 'decrypt' }, /dañado/);
    await fails('aes-crypt', 'texto', '', { mode: 'encrypt', iter: 10000 }, /contraseña/);
    await fails('aes-crypt', 'texto', 'x', { mode: 'encrypt', iter: 100 }, /entre 10000 y 5000000/);
    await fails('aes-crypt', 'texto', 'x', { mode: 'encrypt', iter: 99999999 }, /entre 10000 y 5000000/);
  });
});
