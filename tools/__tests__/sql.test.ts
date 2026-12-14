// Motor SQL (sql.js) en proceso: en el navegador corre en un Worker con tiempo máximo (se prueba en Chromium aparte).
import { describe, expect, it } from 'vitest';
import { toolById } from '../registry';
import type { Opts } from '../types';
import { execSql, describeSchema } from '../lib/sqlclient';
import { LIMITS } from '../lib/sqlcore';
import { lastRows, rowsToCsv, rowsToObjects, runJson, runText, uniqueNames, cellText } from '../lib/sqlformat';
import fx from './fixtures/sql-python.json';

const defaults = (id: string): Opts => Object.fromEntries((toolById.get(id)!.options ?? []).map((o) => [o.id, o.default]));
const run = async (id: string, input = '', opts: Opts = {}) => {
  const r = await toolById.get(id)!.run(input, '', { ...defaults(id), ...opts });
  return typeof r === 'string' ? r : r.text;
};
const rejects = (id: string, input: string, re: RegExp, opts: Opts = {}) =>
  expect((async () => run(id, input, opts))()).rejects.toThrow(re);
const exec = (script: string, maxRows = 200) => execSql(script, { timeoutMs: 5000, maxRows });

type Fx = { sql: string; columns?: string[]; rows?: unknown[][]; error?: string };
const cases = fx.cases as unknown as Record<string, Fx>;

/** Celda de nuestro motor → forma comparable con la de Python (BLOB → {$blob}, entero enorme → {$big}). */
const cmp = (c: unknown): unknown => {
  if (c instanceof Uint8Array) return { $blob: [...c].map((x) => x.toString(16).padStart(2, '0')).join('') };
  if (typeof c === 'bigint') return { $big: c.toString() };
  return c;
};

describe(`SQL: resultados idénticos a los del SQLite de Python ${fx.pyver} (otro build de SQLite)`, () => {
  for (const [name, c] of Object.entries(cases)) {
    it(name, async () => {
      const res = await exec(fx.base + '\n' + (name === 'vista_trigger' ? c.sql : c.sql));
      const last = [...res.results].reverse().find((s) => s.kind === 'rows');
      expect(
        res.results.every((s) => s.kind !== 'error'),
        JSON.stringify(res.results.find((s) => s.kind === 'error')),
      ).toBe(true);
      expect(last?.kind).toBe('rows');
      if (last?.kind !== 'rows') return;
      expect(last.columns).toEqual(c.columns);
      expect(last.rows.map((r) => r.map(cmp))).toEqual(c.rows);
    });
  }
});

describe('SQL: ejecución de scripts', () => {
  it('varias sentencias: cuenta filas afectadas, devuelve cada resultado y la versión de SQLite', async () => {
    const r = await exec(
      "CREATE TABLE t(a,b); INSERT INTO t VALUES (1,'x'),(2,'y'),(3,'z'); UPDATE t SET b='q' WHERE a>1; DELETE FROM t WHERE a=1; SELECT * FROM t ORDER BY a;",
    );
    expect(r.results.map((s) => s.kind)).toEqual(['ok', 'ok', 'ok', 'ok', 'rows']);
    expect(r.results.map((s) => (s.kind === 'ok' ? s.changes : '-'))).toEqual([null, 3, 2, 1, '-']);
    expect(r.version).toMatch(/^3\.\d+\.\d+/);
    const last = r.results[4];
    expect(last.kind === 'rows' && last.rows).toEqual([
      [2, 'q'],
      [3, 'q'],
    ]);
  });
  it('INSERT…RETURNING devuelve filas; WITH … INSERT cuenta como DML', async () => {
    const r = await exec(
      'CREATE TABLE t(a); INSERT INTO t VALUES (1),(2) RETURNING a*10 AS x; WITH c(n) AS (SELECT 5) INSERT INTO t SELECT n FROM c;',
    );
    expect(r.results[1].kind === 'rows' && r.results[1].rows).toEqual([[10], [20]]);
    expect(r.results[2]).toMatchObject({ kind: 'ok', changes: 1 });
  });
  it('un error detiene el script, conserva lo anterior y nombra la sentencia que falló', async () => {
    const r = await exec('CREATE TABLE t(a UNIQUE); INSERT INTO t VALUES (1); INSERT INTO t VALUES (1); SELECT 99;');
    expect(r.results.map((s) => s.kind)).toEqual(['ok', 'ok', 'error']);
    const e = r.results[2];
    expect(e.kind === 'error' && e.message).toMatch(/UNIQUE constraint failed: t\.a/);
    expect(e.sql).toBe('INSERT INTO t VALUES (1);');
  });
  it('error de sintaxis en una sentencia posterior: se ejecutan las anteriores y se informa', async () => {
    const r = await exec('SELECT 1; SELEC 2; SELECT 3;');
    expect(r.results[0].kind).toBe('rows');
    const e = r.results.at(-1)!;
    expect(e.kind).toBe('error');
    expect(e.kind === 'error' && e.message).toMatch(/syntax error/i);
    expect(r.results).toHaveLength(2);
  });
  it('tabla inexistente, columna inexistente y función inexistente: mensajes de SQLite', async () => {
    expect((await exec('SELECT * FROM nada')).results[0]).toMatchObject({
      kind: 'error',
      message: expect.stringMatching(/no such table: nada/),
    });
    expect((await exec('CREATE TABLE t(a); SELECT zz FROM t')).results[1]).toMatchObject({
      kind: 'error',
      message: expect.stringMatching(/no such column: zz/),
    });
    expect((await exec('SELECT fts5_source_id()')).results[0]).toMatchObject({
      kind: 'error',
      message: expect.stringMatching(/no such function/),
    });
  });
  it('maxRows recorta lo que se devuelve pero cuenta el total real', async () => {
    const r = await exec('WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<5000) SELECT x FROM c', 10);
    const s = r.results[0];
    expect(s.kind === 'rows' && [s.rows.length, s.total, s.truncated]).toEqual([10, 5000, true]);
  });
  it('script vacío, solo comentarios y sentencias vacías', async () => {
    expect((await exec('')).results).toEqual([]);
    expect((await exec('-- nada\n/* nada */')).results).toEqual([]);
    expect((await exec(';;; SELECT 1;;')).results.filter((s) => s.kind === 'rows')).toHaveLength(1);
  });
  it('cada ejecución parte de una base de datos nueva (no hay estado entre ejecuciones)', async () => {
    await exec('CREATE TABLE persistente(a); INSERT INTO persistente VALUES (1);');
    expect((await exec('SELECT * FROM persistente')).results[0]).toMatchObject({
      kind: 'error',
      message: expect.stringMatching(/no such table/),
    });
  });
  it('enteros de 64 bits exactos (no se pierden por pasar a double) y BLOB como Uint8Array', async () => {
    const r = await exec("SELECT 9223372036854775807, -9223372036854775808, 9007199254740993, 42, x'0aff'");
    const row = r.results[0].kind === 'rows' ? r.results[0].rows[0] : [];
    expect(row.slice(0, 4)).toEqual([9223372036854775807n, -9223372036854775808n, 9007199254740993n, 42]);
    expect(row[4]).toBeInstanceOf(Uint8Array);
  });
  it('unicode: acentos, emoji y mayúsculas/minúsculas', async () => {
    const r = await exec("SELECT length('añ🚀'), upper('ñandú'), 'ÁÉ' || 'ñ'");
    expect(r.results[0].kind === 'rows' && r.results[0].rows[0]).toEqual([3, 'ñANDú', 'ÁÉñ']);
  });
});

describe('SQL: límites de seguridad (lo que protege al navegador)', () => {
  it('un blob de cientos de MB falla con «out of memory» en vez de tumbar el motor', async () => {
    const r = await exec('SELECT length(randomblob(900000000))');
    expect(r.results[0]).toMatchObject({ kind: 'error', message: expect.stringMatching(/out of memory/i) });
    expect((await exec('SELECT 1')).results[0].kind).toBe('rows'); // el motor sigue vivo
  });
  it('llenar la base de datos se detiene en el tope (≈ 64 MB) con «database or disk is full»', async () => {
    const t0 = performance.now();
    const r = await exec(
      'CREATE TABLE t(a,b); WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<20000000) INSERT INTO t SELECT x, hex(randomblob(16)) FROM c;',
    );
    expect(r.results.at(-1)).toMatchObject({ kind: 'error', message: expect.stringMatching(/full|memory/i) });
    expect(performance.now() - t0).toBeLessThan(15000);
  });
  it('el usuario no puede quitar los límites con PRAGMA (antes un script llegó a insertar 30 millones de filas)', async () => {
    for (const sql of [
      'PRAGMA max_page_count = 2000000000',
      'pragma  hard_heap_limit=0',
      'PRAGMA main.max_page_count(999999999)',
      'PRAGMA page_size = 65536',
      "SELECT * FROM pragma_max_page_count('99999999')",
      '/* x */ PRAGMA soft_heap_limit = 0',
    ]) {
      const r = await exec(sql);
      expect(r.results[0], sql).toMatchObject({ kind: 'error', message: expect.stringMatching(/no está disponible/) });
    }
    // el script se detiene en la sentencia bloqueada: el INSERT enorme que venía detrás no llega a ejecutarse
    const r = await exec('PRAGMA max_page_count = 2000000000; CREATE TABLE t(a);');
    expect(r.results).toHaveLength(1);
  });
  it('leer esos PRAGMA y usar los inofensivos sigue funcionando', async () => {
    const r = await exec(
      "PRAGMA max_page_count; PRAGMA foreign_keys = ON; PRAGMA user_version = 7; PRAGMA user_version; SELECT * FROM pragma_table_info('sqlite_schema') LIMIT 1;",
    );
    expect(r.results.map((x) => x.kind)).toEqual(['rows', 'ok', 'ok', 'rows', 'rows']);
    const mp = r.results[0];
    expect(mp.kind === 'rows' && mp.rows[0][0]).toBe(LIMITS.maxPages);
    const uv = r.results[3];
    expect(uv.kind === 'rows' && uv.rows[0][0]).toBe(7);
  });
  it('ATTACH, DETACH y VACUUM INTO están bloqueados (escribirían archivos fuera de los límites)', async () => {
    for (const sql of [
      "ATTACH DATABASE 'x.db' AS x",
      "attach ':memory:' as m",
      'DETACH DATABASE x',
      "VACUUM INTO 'copia.db'",
      "-- c\n  ATTACH 'a' AS a",
    ]) {
      const r = await exec(sql);
      expect(r.results[0], sql).toMatchObject({ kind: 'error', message: expect.stringMatching(/no está disponible/) });
    }
  });
  it('límites de tamaño del script y de número de sentencias', async () => {
    await expect(exec('SELECT 1;'.repeat(1) + ' '.repeat(LIMITS.maxScriptChars))).rejects.toThrow(/demasiado largo/);
    const r = await exec('SELECT 1;'.repeat(LIMITS.maxStatements + 5));
    expect(r.results.at(-1)).toMatchObject({ kind: 'error', message: expect.stringMatching(/Demasiadas sentencias/) });
    expect(r.results.length).toBe(LIMITS.maxStatements + 1);
  });
  it('un script con inyección «de comillas» o caracteres raros no rompe nada', async () => {
    const r = await exec("SELECT '\u0000', 'a''b', \"x\", '💥';");
    expect(r.results[0].kind === 'error' || r.results[0].kind === 'rows').toBe(true);
  });
});

import schemaFx from './fixtures/sql-schema-python.json';
import { schemaMermaid, schemaText } from '../lib/sqlschema';

describe('Schema Viewer: estructura idéntica a la que lee el SQLite de Python con los mismos PRAGMA', () => {
  type PyTable = {
    name: string;
    kind: string;
    columns: { name: string; type: string; notNull: boolean; dflt: string | null; pk: number; hidden: boolean }[];
    fks: { table: string; frm: string[]; to: string[]; onUpdate: string; onDelete: string }[];
    indexes: { name: string; unique: boolean; origin: string; partial: boolean; columns: string[] }[];
  };
  for (const [name, f] of Object.entries(
    schemaFx as unknown as Record<string, { ddl: string; tables: PyTable[]; triggers: string[]; pyError: string | null }>,
  )) {
    it(name, async () => {
      const r = await describeSchema(f.ddl, { timeoutMs: 5000 });
      expect(Boolean(r.error)).toBe(Boolean(f.pyError));
      expect(r.triggers).toEqual(f.triggers);
      expect(r.tables.map((t) => t.name)).toEqual(f.tables.map((t) => t.name));
      for (const [i, t] of r.tables.entries()) {
        const py = f.tables[i];
        expect(t.kind).toBe(py.kind);
        expect(
          t.columns.map((c) => ({ name: c.name, type: c.type, notNull: c.notNull, dflt: c.dflt, pk: c.pk, hidden: c.hidden })),
        ).toEqual(py.columns);
        expect(t.foreignKeys.map((k) => ({ table: k.table, frm: k.from, to: k.to, onUpdate: k.onUpdate, onDelete: k.onDelete }))).toEqual(
          py.fks,
        );
        expect(
          t.indexes
            .filter((x) => x.origin !== 'pk')
            .map((x) => ({ name: x.name, unique: x.unique, origin: x.origin, partial: x.partial, columns: x.columns })),
        ).toEqual(py.indexes);
      }
    });
  }
  it('tablas primero, luego vistas', async () => {
    const r = await describeSchema(schemaFx.ventas.ddl, { timeoutMs: 5000 });
    expect(r.tables.map((t) => `${t.kind}:${t.name}`)).toEqual(['table:clientes', 'table:lineas', 'table:pedidos', 'view:resumen']);
  });
  it('detecta WITHOUT ROWID y STRICT', async () => {
    const r = await describeSchema(schemaFx.estricta.ddl, { timeoutMs: 5000 });
    expect(r.tables.find((t) => t.name === 's')).toMatchObject({ strict: true, withoutRowid: false });
    expect(r.tables.find((t) => t.name === 'w')).toMatchObject({ strict: false, withoutRowid: true });
  });
});

describe('Schema Viewer: texto', () => {
  it('muestra columnas, claves, claves foráneas (resolviendo las implícitas), índices y relaciones', async () => {
    const t = schemaText(await describeSchema(schemaFx.ventas.ddl, { timeoutMs: 5000 }));
    expect(t).toContain('3 tablas, 1 vista');
    expect(t).toMatch(/id\s+INTEGER\s+PK\n/);
    expect(t).toMatch(/nombre\s+TEXT\s+NOT NULL/);
    expect(t).toMatch(/cantidad\s+INTEGER\s+NOT NULL · DEFAULT 1/);
    expect(t).toMatch(/pedido_id\s+INTEGER\s+PK 1\/2/);
    expect(t).toMatch(/producto\s+TEXT\s+PK 2\/2/);
    expect(t).toContain('(cliente_id) → clientes(id) ON DELETE CASCADE');
    expect(t).toContain('restricción UNIQUE (email)');
    expect(t).toContain('idx_pedidos_cliente (cliente_id, creado)');
    expect(t).toContain('Referenciada por: pedidos(cliente_id)');
    expect(t).toMatch(
      /Relaciones:\n {2}pedidos\(cliente_id\) → clientes\(id\)\n {2}lineas\(pedido_id\) → pedidos\(id\)|Relaciones:\n {2}lineas\(pedido_id\) → pedidos\(id\)\n {2}pedidos\(cliente_id\) → clientes\(id\)/,
    );
    expect(t).toContain('▸ resumen (vista)');
  });
  it('clave foránea sin columnas de destino: usa la clave primaria; ON UPDATE/DELETE y tabla inexistente', async () => {
    const t = schemaText(await describeSchema(schemaFx.implicita.ddl, { timeoutMs: 5000 }));
    expect(t).toContain('(x, y) → padre(a, b) ON DELETE RESTRICT ON UPDATE SET NULL');
    expect(t).toContain('(p) → padre_inexistente(id)');
  });
  it('error a mitad del script: avisa, nombra la sentencia y muestra lo creado hasta ese punto', async () => {
    const t = schemaText(await describeSchema(schemaFx.error_a_medias.ddl, { timeoutMs: 5000 }));
    expect(t).toMatch(/⚠ El script se detuvo en «CREATE TABLE roto/);
    expect(t).toContain('▸ ok1');
    expect(t).not.toContain('nunca');
  });
  it('columnas generadas, índices parciales y nombres con espacios o ñ', async () => {
    const e = schemaText(await describeSchema(schemaFx.estricta.ddl, { timeoutMs: 5000 }));
    expect(e).toMatch(/g\s+INTEGER\s+GENERADA/);
    expect(e).toContain('parcial (n) · parcial');
    expect(e).toContain('▸ s (tabla, STRICT)');
    expect(e).toContain('▸ w (tabla, WITHOUT ROWID)');
    const n = schemaText(await describeSchema(schemaFx.nombres.ddl, { timeoutMs: 5000 }));
    expect(n).toContain('▸ mi tabla (tabla)');
    expect(n).toContain('id de fila');
    expect(n).toMatch(/sin_tipo\s+—/);
    expect(n).toContain('Disparadores: t1');
  });
  it('herramienta: script sin tablas o vacío dan un mensaje comprensible', async () => {
    expect(await run('sql-schema', 'SELECT 1')).toContain('sin objetos');
    await rejects('sql-schema', '  ', /Pega un script/);
    await rejects('sql-schema', 'SELECT 1', /No hay tablas que dibujar/, { format: 'mermaid' });
  });
});

describe('Schema Viewer: Mermaid', () => {
  it('estructura: entidades, claves PK/FK/UK y relaciones con su cardinalidad', async () => {
    const m = schemaMermaid(await describeSchema(schemaFx.ventas.ddl, { timeoutMs: 5000 }));
    expect(m.startsWith('erDiagram\n')).toBe(true);
    expect(m).toContain('    INTEGER id PK');
    expect(m).toContain('    TEXT email UK');
    expect(m).toContain('    INTEGER cliente_id FK');
    expect(m).toContain('pedidos }o--|| clientes : "cliente_id"'); // NOT NULL → el padre es obligatorio
    expect(m).toContain('lineas }o--|| pedidos : "pedido_id"'); // forma parte de la clave primaria → el padre es obligatorio
    // una columna opcional (permite NULL) hace opcional al padre
    const opt = schemaMermaid(await describeSchema(schemaFx.implicita.ddl, { timeoutMs: 5000 }));
    expect(opt).toContain('hijo2 }o--o| padre_inexistente : "p"');
    expect(m).not.toContain('resumen'); // las vistas no son entidades
  });
  it('nombres raros se entrecomillan o se sanean; los tipos con paréntesis y comas no rompen la sintaxis', async () => {
    const m = schemaMermaid(await describeSchema(schemaFx.nombres.ddl, { timeoutMs: 5000 }));
    expect(m).toContain('"mi tabla" {');
    expect(m).toContain('    INTEGER id_de_fila PK');
    expect(m).toContain('    TEXT _1col');
    expect(m).toContain('    DECIMAL_10_2 precio');
    expect(m).toContain('    ANY sin_tipo');
    expect(m).toContain('rel |o--o| "mi tabla" : "mi tabla_id"'); // columna UNIQUE → un lado «uno»
  });
});

describe('SQL → JSON / CSV / Playground: formatos', () => {
  const SCRIPT = `CREATE TABLE t(id INTEGER PRIMARY KEY, nombre TEXT, nota TEXT, precio REAL, datos BLOB);
INSERT INTO t VALUES (1,'Ana','dijo "hola", y se fue',0.1+0.2,x'0aff'),(2,'Luis',NULL,2.5,NULL),(3,'Íñigo','línea1'||char(10)||'línea2',1e21,zeroblob(2)),(4,'=SUMA(A1)','-x',NULL,NULL);
SELECT id, nombre, nota, precio, datos FROM t ORDER BY id`;
  it('JSON: array de objetos; NULL, BLOB en base64 y números tal cual', async () => {
    const out = JSON.parse(await run('sql-json', SCRIPT));
    expect(out).toEqual([
      { id: 1, nombre: 'Ana', nota: 'dijo "hola", y se fue', precio: 0.30000000000000004, datos: 'base64:Cv8=' },
      { id: 2, nombre: 'Luis', nota: null, precio: 2.5, datos: null },
      { id: 3, nombre: 'Íñigo', nota: 'línea1\nlínea2', precio: 1e21, datos: 'base64:AAA=' },
      { id: 4, nombre: '=SUMA(A1)', nota: '-x', precio: null, datos: null },
    ]);
    expect(await run('sql-json', 'SELECT 1 AS a', { compact: true })).toBe('[{"a":1}]');
    expect(await run('sql-json', 'SELECT 1 AS a')).toBe('[\n  {\n    "a": 1\n  }\n]');
  });
  it('JSON: columnas repetidas, enteros enormes como cadena y varios SELECT (se exporta el último)', async () => {
    expect(JSON.parse(await run('sql-json', 'SELECT 1 AS id, 2 AS id, 3 AS id, 9223372036854775807 AS big'))).toEqual([
      { id: 1, id_2: 2, id_3: 3, big: '9223372036854775807' },
    ]);
    expect(JSON.parse(await run('sql-json', 'SELECT 1 AS a; SELECT 2 AS b;'))).toEqual([{ b: 2 }]);
    expect(uniqueNames(['a', 'a', 'b', 'a'])).toEqual(['a', 'a_2', 'b', 'a_3']);
  });
  it('CSV RFC 4180: comillas, comas, saltos de línea, NULL vacío y BLOB en hexadecimal', async () => {
    const csv = await run('sql-csv', SCRIPT);
    expect(csv.split('\n')[0]).toBe('id,nombre,nota,precio,datos');
    expect(csv).toContain('1,Ana,"dijo ""hola"", y se fue",0.3,0x0aff');
    expect(csv).toContain('2,Luis,,2.5,');
    expect(csv).toContain('3,Íñigo,"línea1\nlínea2",1e+21,0x0000');
    expect(csv).toContain('4,=SUMA(A1),-x,,');
  });
  it('CSV: separador, y protección contra inyección de fórmulas solo en textos (no en números negativos)', async () => {
    expect(await run('sql-csv', "SELECT 'a;b' AS x, 'c' AS y", { delimiter: ';' })).toBe('x;y\n"a;b";c');
    expect(await run('sql-csv', "SELECT 'a\tb' AS x, 1 AS y", { delimiter: '\t' })).toBe('x\ty\n"a\tb"\t1');
    const prot = await run('sql-csv', "SELECT '=1+1' AS a, '+x' AS b, '-y' AS c, '@z' AS d, -5 AS e, 'normal' AS f", { protect: true });
    expect(prot).toBe("a,b,c,d,e,f\n'=1+1,'+x,'-y,'@z,-5,normal");
    expect(await run('sql-csv', "SELECT '=1+1' AS a")).toBe('a\n=1+1');
  });
  it('JSON/CSV: sin SELECT, con error o con más filas que el máximo dan un error claro (no recortan en silencio)', async () => {
    await rejects('sql-json', 'CREATE TABLE t(a)', /no devuelve filas: termina con un SELECT/);
    await rejects(
      'sql-csv',
      'CREATE TABLE t(a); INSERT INTO t VALUES (1); SELECT nada FROM t',
      /Falla «SELECT nada FROM t»: no such column: nada/,
    );
    await rejects(
      'sql-json',
      'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<50) SELECT x FROM c',
      /tiene 50 filas y el máximo es 10/,
      { maxRows: 10 },
    );
    await rejects('sql-json', '', /Escribe un script SQL/);
  });
  it('Playground en tablas: columnas alineadas, NULL, textos largos acortados, filas afectadas y pie', async () => {
    const out = await run(
      'sql-play',
      "CREATE TABLE t(a,b); INSERT INTO t VALUES (1,'x'),(22,NULL),(333,'" + 'y'.repeat(100) + "'); SELECT * FROM t;",
    );
    expect(out).toContain('✓ CREATE TABLE t(a,b);\n  OK');
    expect(out).toContain('3 filas afectadas');
    expect(out).toMatch(/ a {1,3}\| b\n-+\+-+\n {1,3}1 \| x\n {1,2}22 \| NULL/);
    expect(out).toContain('y'.repeat(58) + '…');
    expect(out).toContain('(3 filas)');
    expect(out).toMatch(/— SQLite 3\.\d+\.\d+ · [\d.]+ ms · base de datos nueva en memoria/);
  });
  it('Playground: el error se muestra junto a lo que sí se ejecutó; JSON y CSV alternativos', async () => {
    const out = await run('sql-play', 'SELECT 1 AS a; SELECT * FROM nada;');
    expect(out).toContain('▸ SELECT 1 AS a;');
    expect(out).toContain('✗ SELECT * FROM nada;\n  Error: no such table: nada');
    const json = JSON.parse(await run('sql-play', 'SELECT 1 AS a; SELECT 2 AS b', { format: 'json' }));
    expect(json.statements.map((s: { rows: unknown[] }) => s.rows)).toEqual([[{ a: 1 }], [{ b: 2 }]]);
    expect(await run('sql-play', 'SELECT 1 AS a, 2 AS b', { format: 'csv' })).toBe('a,b\n1,2');
    await rejects('sql-play', '', /Escribe una o varias sentencias/);
  });
  it('cellText y formato numérico: 15 cifras como la consola de SQLite, BLOB y saltos de línea', () => {
    expect(cellText(0.30000000000000004)).toBe('0.3');
    expect(cellText(null)).toBe('NULL');
    expect(cellText(new Uint8Array([1, 2]))).toBe("x'0102'");
    expect(cellText(new Uint8Array(40))).toMatch(/^x'0{32}…' \(40 bytes\)$/);
    expect(cellText('a\nb\tc')).toBe('a↵b c');
    expect(cellText(9007199254740993n)).toBe('9007199254740993');
  });
  it('las muestras de las cuatro herramientas funcionan', async () => {
    for (const id of ['sql-play', 'sql-json', 'sql-csv', 'sql-schema']) {
      const t = toolById.get(id)!;
      const out = await run(id, t.sample);
      expect(out.length, id).toBeGreaterThan(50);
      expect(out, id).not.toMatch(/Error:|✗/);
    }
    expect(await run('sql-play', toolById.get('sql-play')!.sample)).toContain('Ventas');
  });
});
