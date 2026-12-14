/**
 * Worker genérico de motores (ver src/tools/engines/*.engine.ts y engineclient.ts).
 * Protocolo: ready → { id, engine, job } → done { result } | fail { message, name }.
 * Cada motor se importa bajo demanda (Prettier, Terser, SVGO, diff… solo se descargan al usarlos).
 * Si el motor se queda colgado o revienta, el cliente cierra este Worker: la pestaña no se entera.
 */
type Engine = (job: unknown) => unknown | Promise<unknown>;
type Msg = { id: number; engine: string; job: unknown };

const engines = import.meta.glob('../engines/*.engine.ts', { import: 'default' }) as Record<string, () => Promise<Engine>>;
const ctx = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<Msg>) => void) | null };

ctx.onmessage = async (ev) => {
  const { id, engine, job } = ev.data;
  try {
    const load = engines[`../engines/${engine}.engine.ts`];
    if (!load) throw new Error(`Motor desconocido: «${engine}».`);
    let run: Engine;
    try {
      run = await load();
    } catch {
      throw new Error(
        `No se pudo cargar el motor «${engine}». Si estás sin conexión, ábrelo una vez con conexión o usa «Descargar todo» en Ajustes.`,
      );
    }
    ctx.postMessage({ type: 'done', id, result: await run(job) });
  } catch (e) {
    const err = e as Error;
    ctx.postMessage({ type: 'fail', id, name: String(err?.name ?? 'Error'), message: String(err?.message ?? e) });
  }
};
ctx.postMessage({ type: 'ready' });
