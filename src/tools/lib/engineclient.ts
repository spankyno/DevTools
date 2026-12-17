import type { RunCtx } from '../types';
import { getDictionary, getLang, tr } from '../../i18n/core';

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
    label: tr('La búsqueda'),
    hint: tr(
      'Suele deberse a un retroceso catastrófico: cuantificadores anidados como (a+)+ o alternativas que se solapan como (a|a)*. Simplifica el patrón o acota el texto.',
    ),
  },
  prettier: { label: tr('El formateo'), hint: tr('Prueba con un fragmento más pequeño del código.') },
  terser: { label: tr('La minificación'), hint: tr('Prueba con un fragmento más pequeño del código o desactiva «Comprimir».') },
  svgo: { label: tr('La optimización'), hint: tr('Prueba con un SVG más sencillo o sin «Varias pasadas».') },
  diff: { label: tr('La comparación'), hint: tr('Los textos son muy distintos y muy largos: compara por líneas o por partes.') },
};

export class CancelledError extends Error {
  constructor() {
    super(tr('Ejecución cancelada.'));
    this.name = 'CancelledError';
  }
}
export class EngineTimeoutError extends Error {
  constructor(name: EngineName, ms: number) {
    super(
      tr(
        '{0} superó el tiempo máximo ({1} s) y se canceló; la página no se ha visto afectada. {2}',
        INFO[name].label,
        ms / 1000,
        // Sin conexión, el agotamiento suele ser la descarga del motor o de su librería que nunca llega
        // (en Firefox esa importación se queda colgada): se apunta a donde se guarda para uso sin conexión.
        typeof navigator !== 'undefined' && !navigator.onLine
          ? tr('Si estás sin conexión, puede que esta herramienta no esté guardada: déjala guardada antes en Ajustes → Uso sin conexión.')
          : INFO[name].hint,
      ),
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
      tr(
        'Este navegador no permite Web Workers, necesarios para esta herramienta. Usa una versión reciente de Chrome, Firefox, Safari o Edge.',
      ),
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
            new Error(
              tr('El motor tardó demasiado en iniciarse (¿sin conexión y sin haberlo usado antes?). Inténtalo de nuevo con conexión.'),
            ),
          ),
        ),
      INIT_MS,
    );
    w.onerror = (e) =>
      finish(() =>
        reject(
          new Error(
            tr(
              'El motor se cerró de forma inesperada{0}. La página no se ha visto afectada; inténtalo de nuevo con una entrada más pequeña.',
              e.message ? ': ' + e.message : '',
            ),
          ),
        ),
      );
    w.onmessageerror = () => finish(() => reject(new Error(tr('El motor devolvió un resultado que no se pudo leer.'))));
    w.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { type: string; result?: T; message?: string; name?: string };
      if (m.type === 'ready') {
        clearTimeout(initTimer); // el tiempo máximo cuenta desde que se envía el trabajo, no desde que carga el Worker
        timer = setTimeout(() => finish(() => reject(new EngineTimeoutError(name, timeoutMs))), timeoutMs);
        w.postMessage({ id: 1, engine: name, job, lang: getLang(), dict: getDictionary() });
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
