import type { RunCtx } from '../types';

/**
 * Cliente de los motores de cálculo pesado (src/tools/engines/*.engine.ts).
 * En el navegador cada llamada usa un Worker NUEVO con tiempo máximo y cancelación: si el motor no acaba, o revienta
 * (regex con retroceso catastrófico, parser con recursión excesiva…), se cierra el Worker y la pestaña sigue respondiendo.
 * Sin Worker (pruebas en Node/jsdom) se ejecuta en el propio proceso, sin tiempo máximo ni cancelación.
 */
export type EngineName = 'regex' | 'prettier' | 'terser' | 'svgo' | 'diff';

export const DEFAULT_TIMEOUT_MS = 10_000;
const INIT_MS = 20_000;

const INFO: Record<EngineName, { label: string; hint: string }> = {
  regex: {
    label: 'La búsqueda',
    hint: 'Suele deberse a un retroceso catastrófico: cuantificadores anidados como (a+)+ o alternativas que se solapan como (a|a)*. Simplifica el patrón o acota el texto.',
  },
  prettier: { label: 'El formateo', hint: 'Prueba con un fragmento más pequeño del código.' },
  terser: { label: 'La minificación', hint: 'Prueba con un fragmento más pequeño del código o desactiva «Comprimir».' },
  svgo: { label: 'La optimización', hint: 'Prueba con un SVG más sencillo o sin «Varias pasadas».' },
  diff: { label: 'La comparación', hint: 'Los textos son muy distintos y muy largos: compara por líneas o por partes.' },
};

export class CancelledError extends Error {
  constructor() {
    super('Ejecución cancelada.');
    this.name = 'CancelledError';
  }
}
export class EngineTimeoutError extends Error {
  constructor(name: EngineName, ms: number) {
    super(
      `${INFO[name].label} superó el tiempo máximo (${ms / 1000} s) y se canceló; la página no se ha visto afectada. ${INFO[name].hint}`,
    );
    this.name = 'EngineTimeoutError';
  }
}

async function local<T>(name: EngineName, job: unknown): Promise<T> {
  // Ruta en una variable + @vite-ignore: este camino solo se usa sin Worker (pruebas) y no debe empaquetarse en la app:
  // los motores viven únicamente en el paquete del Worker (si no, Prettier, Terser, SVGO… irían dos veces).
  const path = `../engines/${name}.engine.ts`;
  let mod: { default: (job: unknown) => unknown };
  try {
    mod = await import(/* @vite-ignore */ path);
  } catch {
    throw new Error(
      'Este navegador no permite Web Workers, necesarios para esta herramienta. Usa una versión reciente de Chrome, Firefox, Safari o Edge.',
    );
  }
  return (await mod.default(job)) as T;
}

function viaWorker<T>(name: EngineName, job: unknown, signal: AbortSignal | undefined, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const finish = (fn: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(initTimer);
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      w.terminate();
      fn();
    };
    const onAbort = () => finish(() => reject(new CancelledError()));
    signal?.addEventListener('abort', onAbort);
    const initTimer = setTimeout(
      () =>
        finish(() =>
          reject(
            new Error('El motor tardó demasiado en iniciarse (¿sin conexión y sin haberlo usado antes?). Inténtalo de nuevo con conexión.'),
          ),
        ),
      INIT_MS,
    );
    w.onerror = (e) =>
      finish(() =>
        reject(
          new Error(
            `El motor se cerró de forma inesperada${e.message ? ': ' + e.message : ''}. La página no se ha visto afectada; inténtalo de nuevo con una entrada más pequeña.`,
          ),
        ),
      );
    w.onmessageerror = () => finish(() => reject(new Error('El motor devolvió un resultado que no se pudo leer.')));
    w.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { type: string; result?: T; message?: string; name?: string };
      if (m.type === 'ready') {
        clearTimeout(initTimer); // el tiempo máximo cuenta desde que se envía el trabajo, no desde que carga el Worker
        timer = setTimeout(() => finish(() => reject(new EngineTimeoutError(name, timeoutMs))), timeoutMs);
        w.postMessage({ id: 1, engine: name, job });
      } else if (m.type === 'done') finish(() => resolve(m.result as T));
      else if (m.type === 'fail') {
        const err = new Error(m.message);
        if (m.name && m.name !== 'Error') err.name = m.name;
        finish(() => reject(err));
      }
    };
  });
}

/** Ejecuta un motor. `ctx.signal` permite cancelarlo (botón «Cancelar»); `timeoutMs` por defecto 10 s. */
export function callEngine<T>(name: EngineName, job: unknown, ctx?: RunCtx, o: { timeoutMs?: number } = {}): Promise<T> {
  return typeof Worker === 'undefined' ? local<T>(name, job) : viaWorker<T>(name, job, ctx?.signal, o.timeoutMs ?? DEFAULT_TIMEOUT_MS);
}
