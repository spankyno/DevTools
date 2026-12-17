import { applyLanguage, tr, type Lang } from '../../i18n/core';
/**
 * Worker genérico de motores (ver src/tools/engines/*.engine.ts y engineclient.ts).
 * Protocolo: ready → { id, engine, job } → done { result } | fail { message, name }.
 * Cada motor se importa bajo demanda (Prettier, Terser, SVGO, diff… solo se descargan al usarlos).
 * Si el motor se queda colgado o revienta, el cliente cierra este Worker: la pestaña no se entera.
 */
type Engine = (job: unknown) => unknown | Promise<unknown>;
type Msg = { id: number; engine: string; job: unknown; lang?: Lang; dict?: Record<string, string> };

const engines = import.meta.glob('../engines/*.engine.ts', { import: 'default' }) as Record<string, () => Promise<Engine>>;
const ctx = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<Msg>) => void) | null };

ctx.onmessage = async (ev) => {
  const { id, engine, job, lang, dict } = ev.data;
  try {
    // El Worker tiene su propio contexto: el idioma de la página se le pasa con cada trabajo.
    applyLanguage(lang ?? 'es', dict);
    const load = engines[`../engines/${engine}.engine.ts`];
    if (!load) throw new Error(tr('Motor desconocido: «{0}».', engine));
    let run: Engine;
    try {
      // En Firefox, importar el trozo del motor sin conexión puede quedarse colgado en vez de fallar:
      // se pone un límite a la carga para dar el mensaje claro antes de que salte el tiempo máximo (10 s).
      run = await Promise.race([
        load(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('carga del motor agotada')), 8000)),
      ]);
    } catch {
      throw new Error(
        tr(
          'No se pudo cargar el motor «{0}». Si estás sin conexión, ábrelo una vez con conexión o usa «Descargar todo» en Ajustes.',
          engine,
        ),
      );
    }
    ctx.postMessage({ type: 'done', id, result: await run(job) });
  } catch (e) {
    const err = e as Error;
    ctx.postMessage({ type: 'fail', id, name: String(err?.name ?? 'Error'), message: String(err?.message ?? e) });
  }
};
ctx.postMessage({ type: 'ready' });
