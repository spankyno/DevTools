import type { ToolDef } from '../types';
import { randomInt } from '../lib/bytes';
import { readTable } from '../lib/csv';
import { DIALECTS, insertStatements, quoteIdent, type Dialect } from '../lib/sql';
import { tr } from '../../i18n/core';

// ───────────── data ─────────────

// ───────────── SQL real (SQLite WASM) ─────────────
const secondsOpt = { id: 'seconds', label: tr('Tiempo máx. (s)'), type: 'number' as const, default: 5, min: 1, max: 30 };
const timeoutOf = (o: Record<string, unknown>) => clampInt(o.seconds, 1, 30, 5) * 1000; // clampInt se define más abajo: solo se llama dentro de run()

const SAMPLE_SCRIPT = tr(
  "-- Cada ejecución crea una base de datos SQLite nueva en memoria.\nCREATE TABLE empleados (id INTEGER PRIMARY KEY, nombre TEXT, depto TEXT, salario REAL, alta DATE);\nINSERT INTO empleados (nombre, depto, salario, alta) VALUES\n  ('Ana', 'Ventas', 3200, '2021-03-15'),\n  ('Luis', 'Ventas', 2900, '2022-07-01'),\n  ('Marta', 'IT', 4100, '2020-01-10'),\n  ('Pablo', 'IT', 3800, '2023-02-20'),\n  ('Sofía', 'RRHH', 3000, '2019-11-05');\n\nSELECT depto, count(*) AS personas, round(avg(salario), 1) AS media\nFROM empleados GROUP BY depto ORDER BY media DESC;\n\nSELECT nombre, depto, salario,\n       rank() OVER (PARTITION BY depto ORDER BY salario DESC) AS puesto\nFROM empleados ORDER BY depto, puesto;",
);

const SAMPLE_DDL = tr(
  'CREATE TABLE clientes (\n  id INTEGER PRIMARY KEY,\n  nombre TEXT NOT NULL,\n  email TEXT UNIQUE\n);\nCREATE TABLE pedidos (\n  id INTEGER PRIMARY KEY,\n  cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,\n  creado TEXT DEFAULT CURRENT_TIMESTAMP,\n  total REAL\n);\nCREATE TABLE lineas (\n  pedido_id INTEGER REFERENCES pedidos(id),\n  producto TEXT,\n  cantidad INTEGER NOT NULL DEFAULT 1,\n  PRIMARY KEY (pedido_id, producto)\n);\nCREATE INDEX idx_pedidos_cliente ON pedidos(cliente_id, creado);\nCREATE VIEW resumen AS\n  SELECT c.nombre, count(p.id) AS pedidos\n  FROM clientes c LEFT JOIN pedidos p ON p.cliente_id = c.id GROUP BY c.id;',
);

const tools0: ToolDef[] = [
  {
    id: 'sql',
    name: 'SQL Formatter',
    desc: tr('Formatea consultas SQL con el dialecto que elijas.'),
    category: 'Bases de datos',
    icon: '▤',
    sample: 'select id, name from users where active = true order by id desc;',
    options: [
      {
        id: 'dialect',
        label: tr('Dialecto'),
        type: 'select',
        default: 'sql',
        choices: [
          { value: 'sql', label: tr('SQL estándar') },
          { value: 'postgresql', label: 'PostgreSQL' },
          { value: 'mysql', label: 'MySQL' },
          { value: 'sqlite', label: 'SQLite' },
          { value: 'transactsql', label: 'SQL Server' },
        ],
      },
      { id: 'upper', label: tr('Palabras clave en mayúsculas'), type: 'checkbox', default: true },
    ],
    async run(input, _e, o) {
      const { format } = await import('sql-formatter'); // carga diferida: solo al ejecutar
      return format(input, { language: o.dialect as 'sql', keywordCase: o.upper ? 'upper' : 'preserve' });
    },
  },
  {
    id: 'sql-play',
    name: 'SQL Playground',
    desc: tr('Ejecuta SQL de verdad (SQLite en tu navegador): crea tablas, inserta datos y consulta con joins, ventanas y JSON.'),
    category: 'Bases de datos',
    icon: '⌘',
    sample: SAMPLE_SCRIPT,
    inputLabel: tr('Script SQL (varias sentencias separadas por «;»)'),
    options: [
      {
        id: 'format',
        label: tr('Resultado'),
        type: 'select',
        default: 'table',
        choices: [
          { value: 'table', label: tr('Tablas') },
          { value: 'json', label: tr('JSON (todas las sentencias)') },
          { value: 'csv', label: tr('CSV (la última consulta)') },
        ],
      },
      { id: 'maxRows', label: tr('Máx. filas por consulta'), type: 'number', default: 200, min: 1, max: 5000 },
      secondsOpt,
    ],
    hint: tr(
      'Motor: SQLite (WASM) dentro de un Worker. Cada ejecución crea una base de datos NUEVA en memoria y la descarta: no se guarda nada ni se contacta con ningún servidor. Límites: 64 MB de memoria, 1.000 sentencias y el tiempo máximo indicado (pasado ese tiempo la consulta se cancela y la página sigue funcionando).',
    ),
    tip: tr(
      'Es SQLite, no PostgreSQL ni MySQL: algunas funciones y tipos difieren. Los enteros mayores de 2^53 se muestran exactos. Sin FTS5.',
    ),
    async run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Escribe una o varias sentencias SQL (hay un ejemplo en «Cargar muestra»).'));
      const { execSql } = await import('../lib/sqlclient');
      const f = await import('../lib/sqlformat');
      const res = await execSql(input, { timeoutMs: timeoutOf(o), maxRows: clampInt(o.maxRows, 1, 5000, 200) });
      if (o.format === 'json') return f.runJson(res);
      if (o.format === 'csv') return f.rowsToCsv(f.lastRows(res, 'CSV'), { delimiter: ',', protect: false });
      return f.runText(res);
    },
  },
  {
    id: 'sql-json',
    name: 'SQL to JSON',
    desc: tr('Ejecuta un script SQL y convierte el resultado de la última consulta en un array JSON de objetos.'),
    category: 'Bases de datos',
    icon: '{}',
    sample: SAMPLE_SCRIPT,
    inputLabel: tr('Script SQL (termina con el SELECT que quieres exportar)'),
    options: [
      { id: 'compact', label: tr('Compacto (sin sangría)'), type: 'checkbox', default: false },
      { id: 'maxRows', label: tr('Máx. filas'), type: 'number', default: 5000, min: 1, max: 100000 },
      secondsOpt,
    ],
    hint: tr(
      'Útil para pasar datos de prueba (INSERT…) a JSON, o para comprobar qué devolvería una consulta. Los BLOB salen como «base64:…» y los enteros mayores de 2^53 como cadena. Si el resultado supera «Máx. filas» da un error en vez de recortarlo en silencio.',
    ),
    async run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Escribe un script SQL que termine con un SELECT.'));
      const { execSql } = await import('../lib/sqlclient');
      const f = await import('../lib/sqlformat');
      const res = await execSql(input, { timeoutMs: timeoutOf(o), maxRows: clampInt(o.maxRows, 1, 100000, 5000) });
      return JSON.stringify(f.rowsToObjects(f.lastRows(res, 'JSON')), null, o.compact ? 0 : 2);
    },
  },
  {
    id: 'sql-csv',
    name: 'SQL to CSV',
    desc: tr('Ejecuta un script SQL y exporta el resultado de la última consulta como CSV.'),
    category: 'Bases de datos',
    icon: '▤',
    sample: SAMPLE_SCRIPT,
    inputLabel: tr('Script SQL (termina con el SELECT que quieres exportar)'),
    options: [
      {
        id: 'delimiter',
        label: tr('Separador'),
        type: 'select',
        default: ',',
        choices: [
          { value: ',', label: tr('Coma (,)') },
          { value: ';', label: tr('Punto y coma (;)') },
          { value: '\t', label: tr('Tabulador') },
        ],
      },
      { id: 'protect', label: tr('Proteger fórmulas de hoja de cálculo'), type: 'checkbox', default: false },
      { id: 'maxRows', label: tr('Máx. filas'), type: 'number', default: 5000, min: 1, max: 100000 },
      secondsOpt,
    ],
    hint: tr(
      'RFC 4180: comillas dobles cuando hace falta. NULL sale como celda vacía. «Proteger fórmulas» antepone una comilla simple a los textos que empiezan por = + - @, para que Excel/Sheets no los ejecuten (CSV injection) si los datos no son de confianza.',
    ),
    async run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Escribe un script SQL que termine con un SELECT.'));
      const { execSql } = await import('../lib/sqlclient');
      const f = await import('../lib/sqlformat');
      const res = await execSql(input, { timeoutMs: timeoutOf(o), maxRows: clampInt(o.maxRows, 1, 100000, 5000) });
      return f.rowsToCsv(f.lastRows(res, 'CSV'), { delimiter: String(o.delimiter) || ',', protect: Boolean(o.protect) });
    },
  },
  {
    id: 'sql-schema',
    name: 'SQL Schema Viewer',
    desc: tr('Lee un script DDL (CREATE TABLE…) y muestra tablas, columnas, claves, índices y relaciones; también como diagrama Mermaid.'),
    category: 'Bases de datos',
    icon: '⛁',
    sample: SAMPLE_DDL,
    inputLabel: 'Script DDL (CREATE TABLE, CREATE INDEX, CREATE VIEW…)',
    options: [
      {
        id: 'format',
        label: tr('Salida'),
        type: 'select',
        default: 'text',
        choices: [
          { value: 'text', label: tr('Texto') },
          { value: 'mermaid', label: tr('Diagrama Mermaid (erDiagram)') },
        ],
      },
      secondsOpt,
    ],
    hint: tr(
      'SQLite interpreta el script (no es un analizador aproximado): lo que ves es el esquema real tras ejecutarlo. Usa la sintaxis de SQLite; para otros dialectos, adapta los tipos. El texto Mermaid se pega en cualquier editor compatible (GitHub, GitLab, Notion, mermaid.live).',
    ),
    async run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Pega un script con CREATE TABLE…'));
      const { describeSchema } = await import('../lib/sqlclient');
      const m = await import('../lib/sqlschema');
      const res = await describeSchema(input, { timeoutMs: timeoutOf(o) });
      return o.format === 'mermaid' ? m.schemaMermaid(res) : m.schemaText(res);
    },
  },
];

// ───────────── db-tools ─────────────
const clampInt = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const tableName = (v: unknown) => {
  const s = String(v).trim() || tr('tabla');
  if (!/^[\w$]+(\.[\w$]+)?$/.test(s))
    throw new Error(tr('Nombre de tabla no válido: usa letras, números y _ (opcionalmente esquema.tabla).'));
  return s;
};
const dialectOpt = { id: 'dialect', label: tr('Dialecto'), type: 'select' as const, default: 'postgres', choices: DIALECTS };
const tableOpt = { id: 'table', label: tr('Tabla'), type: 'text' as const, default: tr('usuarios') };

function minifySql(src: string): string {
  // Array + último carácter: slice(-1) sobre un string creciente es cuadrático.
  const parts: string[] = [];
  let prev = '',
    i = 0,
    space = false;
  const n = src.length;
  const emit = (tok: string) => {
    if (space && prev) {
      const c = tok[0];
      if (!',(;'.includes(prev) && !',);'.includes(c)) {
        parts.push(' ');
        prev = ' ';
      }
    }
    space = false;
    parts.push(tok);
    prev = tok[tok.length - 1];
  };
  while (i < n) {
    const c = src[i],
      d = src[i + 1];
    if (c === '-' && d === '-') {
      while (i < n && src[i] !== '\n') i++;
      space = true;
      continue;
    }
    if (c === '/' && d === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      space = true;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (src[j] === c) {
          if (src[j + 1] === c) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      emit(src.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (/\s/.test(c)) {
      space = true;
      i++;
      continue;
    }
    emit(c);
    i++;
  }
  return parts.join('').trim();
}

// ---------- Inferencia de tipos ----------
type Kind = 'empty' | 'bool' | 'int' | 'bigint' | 'float' | 'date' | 'ts' | 'json' | 'text';
function kindOf(v: unknown): Kind {
  if (v === null || v === undefined || v === '') return 'empty';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) > 2147483647 ? 'bigint' : 'int') : 'float';
  if (typeof v === 'object') return 'json';
  const s = String(v);
  if (/^(true|false)$/i.test(s)) return 'bool';
  if (/^-?(0|[1-9]\d*)$/.test(s)) return s.replace('-', '').length > 18 ? 'text' : Math.abs(Number(s)) > 2147483647 ? 'bigint' : 'int';
  if (/^-?(0|[1-9]\d*)\.\d+$/.test(s)) return 'float';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'date';
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(s)) return 'ts';
  return 'text';
}
function merge(kinds: Set<Kind>): Kind {
  const k = [...kinds].filter((x) => x !== 'empty');
  if (!k.length) return 'text';
  if (k.length === 1) return k[0];
  const only = (allowed: Kind[]) => k.every((x) => allowed.includes(x));
  if (only(['int', 'bigint'])) return 'bigint';
  if (only(['int', 'bigint', 'float'])) return 'float';
  if (only(['date', 'ts'])) return 'ts';
  return 'text';
}
const TYPE_MAP: Record<Dialect, Record<string, string>> = {
  postgres: {
    bool: 'BOOLEAN',
    int: 'INTEGER',
    bigint: 'BIGINT',
    float: 'DOUBLE PRECISION',
    date: 'DATE',
    ts: 'TIMESTAMP',
    json: 'JSONB',
    text: 'TEXT',
  },
  mysql: { bool: 'BOOLEAN', int: 'INT', bigint: 'BIGINT', float: 'DOUBLE', date: 'DATE', ts: 'DATETIME', json: 'JSON', text: 'TEXT' },
  sqlite: { bool: 'INTEGER', int: 'INTEGER', bigint: 'INTEGER', float: 'REAL', date: 'TEXT', ts: 'TEXT', json: 'TEXT', text: 'TEXT' },
  sqlserver: {
    bool: 'BIT',
    int: 'INT',
    bigint: 'BIGINT',
    float: 'FLOAT',
    date: 'DATE',
    ts: 'DATETIME2',
    json: 'NVARCHAR(MAX)',
    text: 'NVARCHAR(MAX)',
  },
};
function sqlType(kind: Kind, maxLen: number, d: Dialect): string {
  if (kind === 'text' && d !== 'sqlite' && maxLen <= 255) {
    const n = maxLen <= 50 ? 50 : maxLen <= 100 ? 100 : 255;
    return d === 'sqlserver' ? `NVARCHAR(${n})` : `VARCHAR(${n})`;
  }
  return TYPE_MAP[d][kind];
}

// ---------- Datos de prueba ----------
const NOMBRES = [tr('Lucía'), 'Mateo', tr('Sofía'), 'Daniel', 'Valeria', 'Hugo', 'Carla', tr('Álvaro'), 'Noa', 'Pablo', 'Elena', 'Iker'];
const APELLIDOS = [
  tr('García'),
  tr('Martínez'),
  tr('López'),
  tr('Sánchez'),
  tr('Pérez'),
  tr('Gómez'),
  'Ruiz',
  tr('Hernández'),
  tr('Díaz'),
  'Moreno',
];
const CIUDADES = ['Madrid', 'Barcelona', 'Valencia', 'Sevilla', 'Bilbao', 'Zaragoza', tr('Málaga'), 'Vigo'];
const PAISES = [tr('España'), tr('México'), 'Argentina', 'Chile', 'Colombia', tr('Perú'), 'Uruguay'];
const PALABRAS = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed eiusmod tempor labore magna aliqua'.split(' ');
const pick = <T>(a: T[]) => a[randomInt(a.length)];
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const pad2 = (n: number) => String(n).padStart(2, '0');
function randDate(withTime: boolean): string {
  const d = new Date(Date.now() - randomInt(5 * 365 * 86400) * 1000);
  const ymd = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  return withTime ? `${ymd} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}` : ymd;
}
type Ctx = { name: string; surname: string };
function generator(type: string, args: string, rowIdx: number, ctx: Ctx): unknown {
  const range = (dMin: number, dMax: number): [number, number] => {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*[-–,]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(args);
    return m ? [Math.min(+m[1], +m[2]), Math.max(+m[1], +m[2])] : [dMin, dMax];
  };
  switch (type) {
    case 'id':
      return rowIdx + 1;
    case 'int': {
      const [a, b] = range(1, 1000);
      return Math.ceil(a) + randomInt(Math.floor(b) - Math.ceil(a) + 1);
    }
    case 'float': {
      const [a, b] = range(0, 1000);
      return Number((a + (randomInt(1e6) / 1e6) * (b - a)).toFixed(2));
    }
    case 'name':
      return ctx.name;
    case 'surname':
      return ctx.surname;
    case 'email':
      return `${plain(ctx.name)}.${plain(ctx.surname)}${rowIdx + 1}@example.test`;
    case 'phone':
      return `+34 6${String(randomInt(1e8))
        .padStart(8, '0')
        .replace(/(\d{2})(\d{3})(\d{3})/, '$1 $2 $3')}`;
    case 'bool':
      return randomInt(2) === 1;
    case 'date':
      return randDate(false);
    case 'datetime':
      return randDate(true);
    case 'uuid':
      return crypto.randomUUID();
    case 'city':
      return pick(CIUDADES);
    case 'country':
      return pick(PAISES);
    case 'text': {
      const n = Math.max(1, Math.min(60, Math.floor(Number(args)) || 5));
      return Array.from({ length: n }, () => pick(PALABRAS)).join(' ');
    }
    case 'pick': {
      const o = args
        .split('|')
        .map((x) => x.trim())
        .filter(Boolean);
      if (!o.length) throw new Error(tr('pick necesita opciones: pick(a|b|c)'));
      return pick(o);
    }
    default:
      throw new Error(
        tr(
          'Tipo desconocido «{0}». Tipos: id, int, float, name, surname, email, phone, bool, date, datetime, uuid, city, country, text, pick.',
          type,
        ),
      );
  }
}

// ---------- Conexiones ----------
const PORTS: Record<string, number> = {
  'postgres-uri': 5432,
  'mysql-uri': 3306,
  'sqlserver-ado': 1433,
  mongodb: 27017,
  redis: 6379,
  'jdbc-postgres': 5432,
  'jdbc-mysql': 3306,
};

const tools1: ToolDef[] = [
  {
    id: 'sql-minify',
    name: 'SQL Minifier',
    desc: tr('Minifica SQL: quita comentarios y espacios sin tocar los textos entre comillas.'),
    category: 'Bases de datos',
    icon: '⇲',
    sample: tr(
      "-- usuarios activos\nSELECT  id,  name\nFROM   users\nWHERE  name = 'Ana  López'   /* comentario */\n  AND  active = 1\nORDER  BY id;",
    ),
    run: (input) => minifySql(input),
  },
  {
    id: 'insert-gen',
    name: 'INSERT Generator',
    desc: tr('Convierte JSON o CSV en sentencias INSERT para tu base de datos.'),
    category: 'Bases de datos',
    icon: '⤓',
    sample: tr('id,nombre,edad,activo,nota\n1,Ana,28,true,"Dijo ""hola"""\n2,Luis O\'Neil,34,false,'),
    inputLabel: tr('Datos: array JSON de objetos o CSV con cabecera'),
    options: [
      tableOpt,
      dialectOpt,
      { id: 'batch', label: tr('Un solo INSERT'), type: 'checkbox', default: true },
      { id: 'emptyNull', label: tr('Vacío → NULL'), type: 'checkbox', default: true },
    ],
    tip: tr('Los números y booleanos se escriben sin comillas; los textos se escapan. Revisa siempre el resultado antes de ejecutarlo.'),
    run(input, _e, o) {
      const { cols, rows } = readTable(input);
      return insertStatements(
        tableName(o.table),
        cols,
        rows.map((r) => cols.map((c) => r[c])),
        o.dialect as Dialect,
        Boolean(o.batch),
        Boolean(o.emptyNull),
      );
    },
  },
  {
    id: 'create-table',
    name: 'CREATE TABLE Generator',
    desc: tr('Deduce el esquema de una tabla a partir de JSON o CSV de ejemplo.'),
    category: 'Bases de datos',
    icon: '▤',
    sample: tr(
      '[\n  {"id": 1, "nombre": "Ana", "edad": 28, "saldo": 10.5, "activo": true, "alta": "2026-01-15"},\n  {"id": 2, "nombre": "Luis", "edad": 34, "saldo": 3, "activo": false, "alta": "2026-02-03"}\n]',
    ),
    inputLabel: tr('Datos de ejemplo: array JSON de objetos o CSV con cabecera'),
    options: [tableOpt, dialectOpt],
    tip: tr('Los tipos se deducen de los valores de ejemplo: revísalos y ajusta longitudes, claves e índices antes de usarlo.'),
    run(input, _e, o) {
      const { cols, rows } = readTable(input),
        d = o.dialect as Dialect;
      if (!cols.length) throw new Error(tr('No se detectaron columnas.'));
      const defs = cols.map((c) => {
        const vals = rows.map((r) => r[c]);
        const kinds = new Set(vals.map(kindOf));
        const kind = merge(kinds);
        const maxLen = Math.max(1, ...vals.map((v) => String(v ?? '').length));
        const notNull = rows.length > 0 && !kinds.has('empty');
        const isPk = /^id$/i.test(c) && (kind === 'int' || kind === 'bigint') && notNull && new Set(vals.map(String)).size === vals.length;
        return `  ${quoteIdent(c, d)} ${sqlType(kind, maxLen, d)}${notNull ? ' NOT NULL' : ''}${isPk ? ' PRIMARY KEY' : ''}`;
      });
      return `CREATE TABLE ${quoteIdent(tableName(o.table), d)} (\n${defs.join(',\n')}\n);`;
    },
  },
  {
    id: 'sql-data-gen',
    name: 'SQL Test Data Generator',
    desc: tr('Genera filas de prueba con tipos realistas y las exporta como INSERT.'),
    category: 'Bases de datos',
    icon: '✦',
    sample: tr(
      'id:id\nnombre:name\napellido:surname\nemail:email\nedad:int(18-65)\nciudad:city\nsaldo:float(0-5000)\nalta:date\nactivo:bool\nestado:pick(nuevo|activo|baja)',
    ),
    inputLabel: tr('Columnas (nombre:tipo, una por línea)'),
    options: [
      tableOpt,
      dialectOpt,
      { id: 'rows', label: tr('Filas'), type: 'number', default: 10, min: 1, max: 1000 },
      { id: 'batch', label: tr('Un solo INSERT'), type: 'checkbox', default: true },
    ],
    tip: tr(
      'Tipos: id, int(a-b), float(a-b), name, surname, email, phone, bool, date, datetime, uuid, city, country, text(n), pick(a|b|c). Datos ficticios; correos en el dominio reservado example.test.',
    ),
    run(input, _e, o) {
      const specs = input
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const m = /^([^:]+):\s*([a-z]+)(?:\((.*)\))?$/i.exec(l);
          if (!m) throw new Error(tr('Línea no válida: «{0}». Formato: nombre:tipo, p. ej. edad:int(18-65).', l));
          return { col: m[1].trim(), type: m[2].toLowerCase(), args: m[3] ?? '' };
        });
      if (!specs.length) throw new Error(tr('Define al menos una columna.'));
      const n = clampInt(o.rows, 1, 1000, 10);
      const rows = Array.from({ length: n }, (_, i) => {
        const ctx = { name: pick(NOMBRES), surname: pick(APELLIDOS) };
        return specs.map((s) => generator(s.type, s.args, i, ctx));
      });
      return insertStatements(
        tableName(o.table),
        specs.map((s) => s.col),
        rows,
        o.dialect as Dialect,
        Boolean(o.batch),
        false,
      );
    },
  },
  {
    id: 'conn-string',
    sensitive: true,
    name: 'Connection String Builder',
    desc: tr('Construye cadenas de conexión para PostgreSQL, MySQL, SQL Server, MongoDB, Redis y SQLite.'),
    category: 'Bases de datos',
    icon: '⛁',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'engine',
        label: tr('Motor'),
        type: 'select',
        default: 'postgres-uri',
        choices: [
          { value: 'postgres-uri', label: 'PostgreSQL (URI)' },
          { value: 'mysql-uri', label: 'MySQL / MariaDB (URI)' },
          { value: 'sqlserver-ado', label: 'SQL Server (ADO.NET)' },
          { value: 'mongodb', label: 'MongoDB' },
          { value: 'redis', label: 'Redis' },
          { value: 'sqlite', label: 'SQLite' },
          { value: 'jdbc-postgres', label: 'JDBC PostgreSQL' },
          { value: 'jdbc-mysql', label: 'JDBC MySQL' },
        ],
      },
      { id: 'host', label: tr('Servidor'), type: 'text', default: 'localhost' },
      { id: 'port', label: tr('Puerto (vacío = por defecto)'), type: 'text', default: '' },
      { id: 'db', label: tr('Base de datos'), type: 'text', default: tr('mi_base') },
      { id: 'user', label: tr('Usuario'), type: 'text', default: tr('usuario') },
      { id: 'pass', label: tr('Contraseña'), type: 'text', default: 'p@ss:w/rd#1' },
      { id: 'ssl', label: tr('Conexión cifrada (TLS)'), type: 'checkbox', default: true },
    ],
    hint: tr('Usa datos de ejemplo. En tus proyectos guarda las credenciales en variables de entorno y nunca en el repositorio.'),
    run(_i, _e, o) {
      const eng = String(o.engine),
        host = String(o.host).trim() || 'localhost';
      const port = String(o.port).trim() || String(PORTS[eng] ?? '');
      if (port && !/^\d{1,5}$/.test(port)) throw new Error(tr('Puerto no válido.'));
      const db = String(o.db).trim(),
        user = String(o.user),
        pass = String(o.pass),
        ssl = Boolean(o.ssl);
      const eu = encodeURIComponent,
        auth = user || pass ? `${eu(user)}${pass ? ':' + eu(pass) : ''}@` : '';
      const ado = (v: string) => (/[;'"=]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
      let url: string,
        note = '';
      switch (eng) {
        case 'postgres-uri':
          url = `postgresql://${auth}${host}${port ? ':' + port : ''}/${eu(db)}${ssl ? '?sslmode=require' : ''}`;
          break;
        case 'mysql-uri':
          url = `mysql://${auth}${host}${port ? ':' + port : ''}/${eu(db)}${ssl ? '?ssl=true' : ''}`;
          break;
        case 'sqlserver-ado':
          url = `Server=${host}${port ? ',' + port : ''};Database=${ado(db)};User Id=${ado(user)};Password=${ado(pass)};Encrypt=${ssl ? 'True' : 'False'};TrustServerCertificate=False;`;
          break;
        case 'mongodb':
          url = `mongodb://${auth}${host}${port ? ':' + port : ''}/${eu(db)}${ssl ? '?tls=true' : ''}`;
          break;
        case 'redis':
          url = `${ssl ? 'rediss' : 'redis'}://${user || pass ? `${user ? eu(user) : ''}:${eu(pass)}@` : ''}${host}${port ? ':' + port : ''}/${/^\d+$/.test(db) ? db : '0'}`;
          note = tr('En Redis la «base de datos» es un número (0–15); se usa 0 si el campo no es numérico.');
          break;
        case 'sqlite':
          url = `sqlite:///${db || 'datos.db'}`;
          note = tr('SQLite no usa servidor ni credenciales: en .NET sería «Data Source=') + (db || 'datos.db') + ';».';
          break;
        case 'jdbc-postgres':
          url = `jdbc:postgresql://${host}${port ? ':' + port : ''}/${eu(db)}?user=${eu(user)}&password=${eu(pass)}${ssl ? '&ssl=true' : ''}`;
          break;
        default:
          url = `jdbc:mysql://${host}${port ? ':' + port : ''}/${eu(db)}?user=${eu(user)}&password=${eu(pass)}${ssl ? '&useSSL=true' : '&useSSL=false'}`;
      }
      return [
        url,
        '',
        tr('Variable de entorno:\nDATABASE_URL={0}', /[\s;"]/.test(url) ? `'${url}'` : url),
        ...(note ? ['', note] : []),
        '',
        tr('Los caracteres especiales de usuario y contraseña se codifican en las URIs (p. ej. «@», «:», «/», «#»).'),
      ].join('\n');
    },
  },
];

export default [...tools0, ...tools1] as ToolDef[];
