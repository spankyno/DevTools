import { csvCell } from './csv';
import type { Cell, RunResult, StatementResult } from './sqlcore';
import { locale, tr } from '../../i18n/core';

type RowsResult = Extract<StatementResult, { kind: 'rows' }>;

const hex = (b: Uint8Array, max = 16) => [...b.subarray(0, max)].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b: Uint8Array) => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};

/** Como la consola de SQLite: 15 cifras significativas (0.1+0.2 → 0.3). */
const num = (n: number) => (Number.isInteger(n) || !Number.isFinite(n) ? String(n) : String(Number(n.toPrecision(15))));

/** Texto de una celda para mostrar en tabla (acorta y no rompe el diseño). */
export function cellText(c: Cell, max = 60): string {
  if (c === null) return 'NULL';
  if (c instanceof Uint8Array) return `x'${hex(c)}${c.length > 16 ? '…' : ''}'` + (c.length > 16 ? ` (${c.length} bytes)` : '');
  if (typeof c === 'number') return num(c);
  if (typeof c === 'bigint') return c.toString();
  const s = c.replace(/\r?\n/g, '↵').replace(/\t/g, ' ');
  return [...s].length > max ? [...s].slice(0, max - 1).join('') + '…' : s;
}

const oneLine = (sql: string, max = 90) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
};
const plural = (n: number, one: string, many: string) => `${n.toLocaleString(locale())} ${n === 1 ? one : many}`;

export function tableText(r: RowsResult): string {
  const head = r.columns;
  const body = r.rows.map((row) => row.map((c) => cellText(c)));
  const right = head.map(
    (_, i) =>
      r.rows.length > 0 &&
      r.rows.every((row) => typeof row[i] === 'number' || typeof row[i] === 'bigint' || row[i] === null) &&
      r.rows.some((row) => row[i] !== null),
  );
  const w = head.map((h, i) => Math.max([...h].length, ...body.map((row) => [...row[i]].length)));
  const pad = (s: string, i: number) => (right[i] ? ' '.repeat(w[i] - [...s].length) + s : s + ' '.repeat(w[i] - [...s].length));
  const line = (cells: string[]) => ' ' + cells.map(pad).join(' | ').trimEnd();
  const lines = [line(head), '-' + w.map((x) => '-'.repeat(x)).join('-+-') + '-', ...body.map(line)];
  return lines.join('\n');
}

export function statementText(s: StatementResult): string {
  const title = oneLine(s.sql);
  if (s.kind === 'error') return `✗ ${title || tr('(sentencia)')}\n  Error: ${s.message}`;
  if (s.kind === 'ok') return `✓ ${title}\n  ${s.changes === null ? 'OK' : plural(s.changes, tr('fila afectada'), tr('filas afectadas'))}`;
  const count = s.truncated
    ? tr(
        '(se muestran las primeras {0} de {1} filas)',
        s.rows.length.toLocaleString(locale()),
        s.total >= 1_000_000 ? tr('más de 1.000.000') : s.total.toLocaleString(locale()),
      )
    : `(${plural(s.rows.length, tr('fila'), tr('filas'))})`;
  return `▸ ${title}\n${s.rows.length || s.columns.length ? tableText(s) : ''}\n${count}`;
}

export function runText(res: RunResult): string {
  if (!res.results.length) return tr('No hay sentencias que ejecutar.');
  return (
    res.results.map(statementText).join('\n\n') +
    tr(
      '\n\n— SQLite {0} · {1} ms · base de datos nueva en memoria (no se guarda nada)',
      res.version,
      res.ms < 10 ? res.ms.toFixed(1) : Math.round(res.ms),
    )
  );
}

// ───────────── JSON ─────────────
const jsonCell = (c: Cell): unknown => (c instanceof Uint8Array ? 'base64:' + b64(c) : typeof c === 'bigint' ? c.toString() : c);

/** Nombres de columna únicos: una consulta puede repetirlos (SELECT a.id, b.id…). */
export function uniqueNames(cols: string[]): string[] {
  const seen = new Map<string, number>();
  return cols.map((c) => {
    const n = (seen.get(c) ?? 0) + 1;
    seen.set(c, n);
    return n === 1 ? c : `${c}_${n}`;
  });
}

export function rowsToObjects(r: RowsResult): Record<string, unknown>[] {
  const names = uniqueNames(r.columns);
  return r.rows.map((row) => Object.fromEntries(names.map((n, i) => [n, jsonCell(row[i])])));
}

export function runJson(res: RunResult): string {
  const statements = res.results.map((s) =>
    s.kind === 'rows'
      ? { sql: s.sql, columns: s.columns, rows: rowsToObjects(s), total: s.total, truncated: s.truncated }
      : s.kind === 'ok'
        ? { sql: s.sql, changes: s.changes }
        : { sql: s.sql, error: s.message },
  );
  return JSON.stringify({ sqlite: res.version, statements }, null, 2);
}

// ───────────── CSV ─────────────
export type CsvOpts = { delimiter: string; protect: boolean };
const FORMULA = /^[=+\-@\t\r]/;

export function rowsToCsv(r: RowsResult, o: CsvOpts): string {
  const cellCsv = (c: Cell) => {
    if (c === null) return '';
    if (c instanceof Uint8Array) return '0x' + hex(c, c.length);
    const s = typeof c === 'number' ? num(c) : String(c);
    return o.protect && typeof c === 'string' && FORMULA.test(s) ? "'" + s : s;
  };
  return [r.columns, ...r.rows.map((row) => row.map(cellCsv))]
    .map((row) => row.map((v) => csvCell(v, o.delimiter)).join(o.delimiter))
    .join('\n');
}

/** La última sentencia que devuelve filas, exigiendo que el script haya terminado bien y que no se haya recortado. */
export function lastRows(res: RunResult, what: string): RowsResult {
  const err = res.results.find((s) => s.kind === 'error');
  if (err && err.kind === 'error') throw new Error(`${err.sql ? 'Falla «' + oneLine(err.sql, 60) + '»: ' : ''}${err.message}`);
  const rows = [...res.results].reverse().find((s): s is RowsResult => s.kind === 'rows');
  if (!rows) throw new Error(tr('El script no devuelve filas: termina con un SELECT para exportar a {0}.', what));
  if (rows.truncated)
    throw new Error(
      tr(
        'El resultado tiene {0} filas y el máximo es {1}: súbelo en «Máx. filas» o añade un LIMIT.',
        rows.total >= 1_000_000 ? tr('más de 1.000.000') : rows.total.toLocaleString(locale()),
        rows.rows.length.toLocaleString(locale()),
      ),
    );
  return rows;
}
