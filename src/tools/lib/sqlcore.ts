import type { SqlJsStatic } from 'sql.js';
import { tr } from '../../i18n/core';

// @types/sql.js (1.4) aún no declara la opción useBigInt de Statement.get (existe desde sql.js 1.9).
type BigIntStatement = { get(params: null, opts: { useBigInt: boolean }): unknown[] };

/**
 * Motor SQL (SQLite compilado a WASM con sql.js). Funciones puras sobre una instancia ya inicializada:
 * las usa el Worker en el navegador y las pruebas directamente en Node.
 * Cada ejecución crea una base de datos NUEVA en memoria: nada se guarda entre ejecuciones.
 */
export type Cell = null | number | string | bigint | Uint8Array;

export type StatementResult =
  | { kind: 'rows'; sql: string; columns: string[]; rows: Cell[][]; total: number; truncated: boolean }
  | { kind: 'ok'; sql: string; changes: number | null }
  | { kind: 'error'; sql: string; message: string };

export type RunResult = { results: StatementResult[]; version: string; ms: number };

export type RunOptions = {
  /** Máximo de filas que se devuelven por sentencia (el resto solo se cuenta). */
  maxRows: number;
};

export const LIMITS = {
  /** Heap de SQLite (hard_heap_limit): una consulta que pida más falla con «out of memory» en vez de tumbar el WASM. */
  heapBytes: 64 * 1024 * 1024,
  /** Páginas de 4 KB: tope de ≈ 64 MB para la base de datos en memoria («database or disk is full»). */
  maxPages: 16384,
  /** Filas que se cuentan como máximo en una sentencia que devuelve filas. */
  maxScan: 1_000_000,
  maxStatements: 1000,
  maxScriptChars: 500_000,
};

const SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const cell = (v: unknown): Cell => {
  if (typeof v === 'bigint') return v <= SAFE && v >= -SAFE ? Number(v) : v; // enteros enormes: se conservan exactos como BigInt
  return v as Cell;
};

const DML = /^(?:with\b[\s\S]*?\b)?(insert|update|delete|replace)\b/i;
const strip = (sql: string) => sql.replace(/^(?:\s+|--[^\n]*\n?|\/\*[\s\S]*?\*\/)+/, '');

/**
 * Sentencias que permitirían saltarse los límites o escribir fuera de ellos. sql.js no expone el «autorizador» de SQLite,
 * así que se filtran por el texto de cada sentencia. (Una prueba con 30 millones de filas demostró que sin esto un script
 * podía subir max_page_count y poner hard_heap_limit = 0.)
 */
const LIMIT_PRAGMAS =
  'max_page_count|hard_heap_limit|soft_heap_limit|page_size|mmap_size|temp_store_directory|data_store_directory|writable_schema|trusted_schema|cache_size|journal_size_limit|secure_delete|locking_mode|synchronous|journal_mode|wal_autocheckpoint|threads';
const BLOCKED: [RegExp, () => string][] = [
  [/^(?:attach|detach)\b/i, () => 'ATTACH/DETACH'],
  [/^vacuum\s+(?:\w+\s+)?into\b/i, () => 'VACUUM INTO'],
  [new RegExp(`^pragma\\s+(?:\\w+\\.)?(?:${LIMIT_PRAGMAS})\\s*[=(]`, 'i'), () => tr('PRAGMA que cambia los límites')],
  [new RegExp(`pragma_(?:${LIMIT_PRAGMAS})\\s*\\(`, 'i'), () => tr('PRAGMA que cambia los límites')],
];
export function blockReason(sql: string): string | null {
  const body = strip(sql);
  for (const [re, what] of BLOCKED)
    if (re.test(body))
      return tr(
        '«{0}» no está disponible en el Playground: cambiaría los límites de memoria o escribiría archivos fuera de ellos.',
        what(),
      );
  return null;
}

/**
 * Cuando SQLite rechaza una sentencia al PREPARARLA (tabla o columna inexistente, error de sintaxis…) no existe objeto Statement
 * al que preguntarle su texto. Se reconstruye: es el principio de lo que queda del script tras las sentencias ya ejecutadas.
 */
function nextStatement(rest: string): string {
  const body = strip(rest);
  const m = /^(?:'(?:[^']|'')*'|"(?:[^"]|"")*"|[^;'"])*;?/.exec(body);
  return (m?.[0] ?? body).trim().slice(0, 300);
}
/** Avanza `pos` hasta el final de la sentencia `sql` (su texto aparece en el script a partir de `pos`). */
const advance = (script: string, pos: number, sql: string) => {
  const at = script.indexOf(sql, pos);
  return at < 0 ? pos : at + sql.length;
};

/** Abre una base nueva con los límites de seguridad aplicados. */
export function openDb(SQL: SqlJsStatic) {
  const db = new SQL.Database();
  db.run(`PRAGMA hard_heap_limit = ${LIMITS.heapBytes}; PRAGMA max_page_count = ${LIMITS.maxPages};`);
  return db;
}

export function runScript(SQL: SqlJsStatic, script: string, opts: RunOptions): RunResult {
  if (script.length > LIMITS.maxScriptChars)
    throw new Error(tr('El script es demasiado largo (máximo {0} caracteres).', LIMITS.maxScriptChars));
  const t0 = performance.now();
  const db = openDb(SQL);
  const results: StatementResult[] = [];
  try {
    const version = String(db.exec('SELECT sqlite_version()')[0].values[0][0]);
    let n = 0;
    let pos = 0;
    try {
      for (const stmt of db.iterateStatements(script)) {
        const sql = stmt.getSQL().trim();
        pos = advance(script, pos, sql);
        try {
          if (++n > LIMITS.maxStatements) throw new Error(tr('Demasiadas sentencias (máximo {0}).', LIMITS.maxStatements));
          const blocked = blockReason(sql);
          if (blocked) throw new Error(blocked);
          const columns = stmt.getColumnNames();
          if (columns.length) {
            const rows: Cell[][] = [];
            let total = 0;
            while (stmt.step()) {
              if (total < opts.maxRows) rows.push((stmt as unknown as BigIntStatement).get(null, { useBigInt: true }).map(cell));
              if (++total >= LIMITS.maxScan) break;
            }
            results.push({ kind: 'rows', sql, columns, rows, total, truncated: total > rows.length });
          } else {
            stmt.step();
            results.push({ kind: 'ok', sql, changes: DML.test(strip(sql)) ? db.getRowsModified() : null });
          }
        } catch (e) {
          results.push({ kind: 'error', sql, message: (e as Error).message });
          return { results, version, ms: performance.now() - t0 };
        } finally {
          stmt.free();
        }
      }
    } catch (e) {
      results.push({ kind: 'error', sql: nextStatement(script.slice(pos)), message: (e as Error).message });
    }
    return { results, version, ms: performance.now() - t0 };
  } finally {
    db.close();
  }
}

// ───────────── Esquema ─────────────
export type Column = { name: string; type: string; notNull: boolean; pk: number; dflt: string | null; hidden: boolean };
export type ForeignKey = { from: string[]; table: string; to: (string | null)[]; onUpdate: string; onDelete: string };
export type IndexInfo = { name: string; unique: boolean; origin: string; partial: boolean; columns: string[] };
export type TableInfo = {
  name: string;
  kind: 'table' | 'view';
  columns: Column[];
  foreignKeys: ForeignKey[];
  indexes: IndexInfo[];
  withoutRowid: boolean;
  strict: boolean;
  sql: string;
};
export type SchemaResult = { tables: TableInfo[]; triggers: string[]; version: string; error?: string; failedSql?: string };

export function readSchema(SQL: SqlJsStatic, script: string): SchemaResult {
  if (script.length > LIMITS.maxScriptChars)
    throw new Error(tr('El script es demasiado largo (máximo {0} caracteres).', LIMITS.maxScriptChars));
  const db = openDb(SQL);
  try {
    const version = String(db.exec('SELECT sqlite_version()')[0].values[0][0]);
    let error: string | undefined;
    let failedSql: string | undefined;
    let n = 0;
    let pos = 0;
    try {
      for (const stmt of db.iterateStatements(script)) {
        const sql = stmt.getSQL().trim();
        pos = advance(script, pos, sql);
        try {
          if (++n > LIMITS.maxStatements) throw new Error(tr('Demasiadas sentencias (máximo {0}).', LIMITS.maxStatements));
          const blocked = blockReason(sql);
          if (blocked) throw new Error(blocked);
          let rows = 0;
          while (stmt.step()) if (++rows >= 1000) break; // un SELECT de relleno no debe colgar el análisis del esquema
        } catch (e) {
          error = (e as Error).message;
          failedSql = sql;
          break;
        } finally {
          stmt.free();
        }
      }
    } catch (e) {
      error = (e as Error).message;
      failedSql = nextStatement(script.slice(pos));
    }
    const q = (sql: string, params: (string | number)[] = []) => {
      const st = db.prepare(sql, params);
      const out: Record<string, unknown>[] = [];
      while (st.step()) out.push(st.getAsObject());
      st.free();
      return out;
    };
    const objs = q(
      "SELECT name, type, sql FROM sqlite_schema WHERE type IN ('table','view','trigger') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'view' THEN 1 ELSE 2 END, name",
    );
    const tables: TableInfo[] = [];
    const triggers: string[] = [];
    for (const o of objs) {
      const name = String(o.name);
      const sql = String(o.sql ?? '');
      if (o.type === 'trigger') {
        triggers.push(name);
        continue;
      }
      const cols = q('SELECT * FROM pragma_table_xinfo(?)', [name]);
      const fkRows = q('SELECT * FROM pragma_foreign_key_list(?)', [name]);
      const fks = new Map<number, ForeignKey>();
      for (const f of fkRows) {
        const id = Number(f.id);
        const fk = fks.get(id) ?? {
          from: [],
          table: String(f.table),
          to: [],
          onUpdate: String(f['on_update']),
          onDelete: String(f['on_delete']),
        };
        fk.from.push(String(f.from));
        fk.to.push(f.to === null ? null : String(f.to));
        fks.set(id, fk);
      }
      const indexes: IndexInfo[] = q('SELECT * FROM pragma_index_list(?)', [name])
        .filter((i) => i.origin !== 'pk' || false)
        .map((i) => ({
          name: String(i.name),
          unique: Number(i.unique) === 1,
          origin: String(i.origin),
          partial: Number(i.partial) === 1,
          columns: q('SELECT name FROM pragma_index_info(?) ORDER BY seqno', [String(i.name)]).map((c) => String(c.name)),
        }));
      tables.push({
        name,
        kind: o.type === 'view' ? 'view' : 'table',
        columns: cols.map((c) => ({
          name: String(c.name),
          type: String(c.type ?? ''),
          notNull: Number(c.notnull) === 1,
          pk: Number(c.pk),
          dflt: c.dflt_value === null ? null : String(c.dflt_value),
          hidden: Number(c.hidden) !== 0,
        })),
        foreignKeys: [...fks.values()],
        indexes,
        withoutRowid: /\)\s*(?:,\s*\w+\s*)*\bWITHOUT\s+ROWID\b/i.test(sql),
        strict: /\)\s*(?:,\s*\w+\s*)*\bSTRICT\b/i.test(sql),
        sql,
      });
    }
    return { tables, triggers, version, error, failedSql };
  } finally {
    db.close();
  }
}
