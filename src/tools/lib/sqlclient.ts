import type { RunResult, SchemaResult } from './sqlcore';
import type { Job } from './sql.worker';
import { getDictionary, getLang, tr } from '../../i18n/core';

/**
 * Cliente del motor SQL. En el navegador cada ejecución usa un Worker NUEVO con tiempo máximo: si la consulta no acaba,
 * se cierra el Worker y la página no se entera. Sin Worker (pruebas en Node) se ejecuta en el propio proceso, sin tiempo máximo.
 */
export type SqlLimits = { timeoutMs: number };
// Omit «distributivo»: con una unión, Omit<Job, 'id'> perdería los campos propios de cada variante.
type JobBody = Job extends infer J ? (J extends Job ? Omit<J, 'id'> : never) : never;

export class SqlTimeoutError extends Error {
  constructor(ms: number) {
    super(
      tr(
        'La ejecución superó el tiempo máximo ({0} s) y se canceló. Si esperabas una consulta pesada, sube el límite en «Tiempo máx.»; si no, revisa bucles infinitos (p. ej. un WITH RECURSIVE sin condición de parada).',
        ms / 1000,
      ),
    );
  }
}

const INIT_MS = 20_000;

let inProcess: Promise<import('sql.js').SqlJsStatic> | undefined;
async function local(job: JobBody): Promise<RunResult | SchemaResult> {
  const core = await import('./sqlcore');
  // Nombre en una variable + @vite-ignore: este camino solo se usa sin Worker (pruebas en Node) y no debe empaquetarse ni
  // descargarse en el navegador (serían 56 kB de código muerto más en la lista de archivos del service worker).
  const mod = 'sql.js';
  inProcess ??= import(/* @vite-ignore */ mod).then((m: { default: () => Promise<import('sql.js').SqlJsStatic> }) => m.default());
  const SQL = await inProcess;
  return job.kind === 'run' ? core.runScript(SQL, job.script, { maxRows: job.maxRows }) : core.readSchema(SQL, job.script);
}

function viaWorker(job: JobBody, limits: SqlLimits): Promise<RunResult | SchemaResult> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (fn: () => void) => {
      clearTimeout(initTimer);
      clearTimeout(timer);
      w.terminate();
      fn();
    };
    const initTimer = setTimeout(
      () =>
        done(() =>
          reject(
            new Error(
              tr('El motor SQL tardó demasiado en iniciarse (¿sin conexión y sin haberlo usado antes?). Inténtalo de nuevo con conexión.'),
            ),
          ),
        ),
      INIT_MS,
    );
    w.onerror = (e) =>
      done(() =>
        reject(
          new Error(
            tr(
              'No se pudo iniciar el motor SQL{0}. Recarga la página; si persiste, es posible que falte el archivo WASM sin conexión.',
              e.message ? ': ' + e.message : '',
            ),
          ),
        ),
      );
    w.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { type: string; id?: number; result?: RunResult | SchemaResult; message?: string };
      if (m.type === 'ready') {
        clearTimeout(initTimer); // el tiempo máximo cuenta desde que se envía la consulta, no desde que carga el WASM
        timer = setTimeout(() => done(() => reject(new SqlTimeoutError(limits.timeoutMs))), limits.timeoutMs);
        w.postMessage({ id: 1, ...job, lang: getLang(), dict: getDictionary() } satisfies Job);
      } else if (m.type === 'init-error') done(() => reject(new Error(tr('No se pudo iniciar el motor SQL: ') + m.message)));
      else if (m.type === 'done') done(() => resolve(m.result!));
      else if (m.type === 'fail') done(() => reject(new Error(m.message)));
    };
  });
}

const call = (job: JobBody, limits: SqlLimits) => (typeof Worker === 'undefined' ? local(job) : viaWorker(job, limits));

export const execSql = (script: string, o: SqlLimits & { maxRows: number }) =>
  call({ kind: 'run', script, maxRows: o.maxRows }, o) as Promise<RunResult>;
export const describeSchema = (script: string, o: SqlLimits) => call({ kind: 'schema', script }, o) as Promise<SchemaResult>;
