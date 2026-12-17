/**
 * Worker del motor SQL: SQLite (sql.js, WASM) fuera del hilo principal.
 * Si una consulta no termina (p. ej. un CTE recursivo sin condición de parada), el cliente lo cierra con `terminate()`
 * y la página sigue respondiendo. Protocolo: ready → { id, kind, script… } → done | fail.
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { readSchema, runScript } from './sqlcore';
import { applyLanguage, type Lang } from '../../i18n/core';

export type Job = ({ id: number; kind: 'run'; script: string; maxRows: number } | { id: number; kind: 'schema'; script: string }) & {
  lang?: Lang;
  dict?: Record<string, string>;
};

const ctx = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<Job>) => void) | null };

const ready = initSqlJs({ locateFile: () => wasmUrl });
ready.then(
  () => ctx.postMessage({ type: 'ready' }),
  (e: unknown) => ctx.postMessage({ type: 'init-error', message: String((e as Error)?.message ?? e) }),
);

ctx.onmessage = async (ev) => {
  const job = ev.data;
  try {
    const SQL = await ready;
    applyLanguage(job.lang ?? 'es', job.dict);
    const result = job.kind === 'run' ? runScript(SQL, job.script, { maxRows: job.maxRows }) : readSchema(SQL, job.script);
    ctx.postMessage({ type: 'done', id: job.id, result });
  } catch (e) {
    ctx.postMessage({ type: 'fail', id: job.id, message: String((e as Error)?.message ?? e) });
  }
};
