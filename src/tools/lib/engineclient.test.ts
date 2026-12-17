import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callEngine, CancelledError, DEFAULT_TIMEOUT_MS, EngineTimeoutError } from './engineclient';

/** Worker simulado: el guion de cada prueba decide qué contesta el «motor» y cuándo. */
type Script = (w: FakeWorker, job: { id: number; engine: string; job: unknown }) => void;
class FakeWorker {
  static all: FakeWorker[] = [];
  static script: Script = (w, j) => w.reply({ type: 'done', id: j.id, result: 'ok' });
  static autoReady = true;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  posted: unknown[] = [];
  constructor(
    public url: URL,
    public opts: unknown,
  ) {
    FakeWorker.all.push(this);
    if (FakeWorker.autoReady) queueMicrotask(() => this.reply({ type: 'ready' }));
  }
  reply(data: unknown) {
    if (!this.terminated) this.onmessage?.({ data } as MessageEvent);
  }
  postMessage(m: { id: number; engine: string; job: unknown }) {
    this.posted.push(m);
    queueMicrotask(() => FakeWorker.script(this, m));
  }
  terminate() {
    this.terminated = true;
  }
}

beforeEach(() => {
  FakeWorker.all = [];
  FakeWorker.autoReady = true;
  FakeWorker.script = (w, j) => w.reply({ type: 'done', id: j.id, result: 'ok' });
  vi.stubGlobal('Worker', FakeWorker);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('callEngine (con Worker)', () => {
  it('envía el trabajo tras «ready», devuelve el resultado y cierra el Worker', async () => {
    expect(await callEngine('regex', { a: 1 })).toBe('ok');
    const w = FakeWorker.all[0];
    expect(w.posted).toEqual([{ id: 1, engine: 'regex', job: { a: 1 }, lang: 'es', dict: {} }]);
    expect(w.terminated).toBe(true);
    expect(w.opts).toEqual({ type: 'module' });
    expect(String(w.url)).toMatch(/engine\.worker\.ts$/);
  });

  it('un Worker nuevo por llamada (sin estado compartido entre ejecuciones)', async () => {
    await callEngine('diff', {});
    await callEngine('diff', {});
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true);
  });

  it('tiempo máximo: cierra el Worker y da un error con la causa probable de cada motor', async () => {
    vi.useFakeTimers();
    FakeWorker.script = () => undefined; // el motor no contesta nunca
    const p = callEngine('regex', {});
    const assertion = expect(p).rejects.toThrow(EngineTimeoutError);
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1);
    expect(FakeWorker.all[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await assertion;
    await expect(p).rejects.toThrow(/\(10 s\).*no se ha visto afectada.*retroceso catastrófico/s);
    expect(FakeWorker.all[0].terminated).toBe(true);
  });

  it('sin conexión, el error de tiempo máximo apunta a guardar la herramienta en Ajustes', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    vi.useFakeTimers();
    FakeWorker.script = () => undefined;
    const p = callEngine('prettier', {});
    const assertion = expect(p).rejects.toThrow(/Ajustes → Uso sin conexión/);
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS + 1);
    await assertion;
  });

  it('el tiempo máximo es configurable y el mensaje lo refleja', async () => {
    vi.useFakeTimers();
    FakeWorker.script = () => undefined;
    const p = callEngine('prettier', {}, undefined, { timeoutMs: 3000 });
    const assertion = expect(p).rejects.toThrow(/\(3 s\)/);
    await vi.advanceTimersByTimeAsync(3001);
    await assertion;
  });

  it('el tiempo máximo cuenta desde que se envía el trabajo, no desde que carga el Worker', async () => {
    vi.useFakeTimers();
    FakeWorker.autoReady = false;
    FakeWorker.script = (w, j) => w.reply({ type: 'done', id: j.id, result: 'tarde pero a tiempo' });
    const p = callEngine('terser', {});
    await vi.advanceTimersByTimeAsync(15_000); // 15 s cargando: aún dentro del margen de arranque
    FakeWorker.all[0].reply({ type: 'ready' });
    expect(await p).toBe('tarde pero a tiempo');
  });

  it('si el Worker no llega a arrancar (p. ej. sin conexión) da un error propio a los 20 s', async () => {
    vi.useFakeTimers();
    FakeWorker.autoReady = false;
    const p = callEngine('svgo', {});
    const assertion = expect(p).rejects.toThrow(/tardó demasiado en iniciarse.*sin conexión/s);
    await vi.advanceTimersByTimeAsync(20_001);
    await assertion;
    expect(FakeWorker.all[0].terminated).toBe(true);
  });

  it('cancelar con AbortSignal: cierra el Worker y rechaza con CancelledError', async () => {
    FakeWorker.script = () => undefined;
    const ac = new AbortController();
    const p = callEngine('regex', {}, { signal: ac.signal });
    await Promise.resolve();
    await Promise.resolve();
    ac.abort();
    await expect(p).rejects.toBeInstanceOf(CancelledError);
    await expect(p).rejects.toMatchObject({ name: 'CancelledError', message: 'Ejecución cancelada.' });
    expect(FakeWorker.all[0].terminated).toBe(true);
  });

  it('con la señal ya cancelada ni siquiera crea el Worker', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(callEngine('regex', {}, { signal: ac.signal })).rejects.toBeInstanceOf(CancelledError);
    expect(FakeWorker.all).toHaveLength(0);
  });

  it('cancelar después de terminar no hace nada (y no deja escuchas colgadas)', async () => {
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, 'addEventListener');
    const remove = vi.spyOn(ac.signal, 'removeEventListener');
    expect(await callEngine('diff', {}, { signal: ac.signal })).toBe('ok');
    ac.abort();
    expect(add).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('un error del motor conserva el mensaje y el tipo (RangeError, SyntaxError…) para que la interfaz lo traduzca', async () => {
    FakeWorker.script = (w, j) => w.reply({ type: 'fail', id: j.id, name: 'RangeError', message: 'Maximum call stack size exceeded' });
    const e = await callEngine('svgo', {}).catch((x: Error) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).toMatchObject({ name: 'RangeError', message: 'Maximum call stack size exceeded' });
    FakeWorker.script = (w, j) => w.reply({ type: 'fail', id: j.id, name: 'Error', message: 'Línea 3, columna 1: mal' });
    await expect(callEngine('prettier', {})).rejects.toMatchObject({ name: 'Error', message: 'Línea 3, columna 1: mal' });
  });

  it('si el Worker se cae (error no capturado) lo explica y no afecta a la página', async () => {
    FakeWorker.script = (w) => w.onerror?.({ message: 'Out of memory' } as ErrorEvent);
    await expect(callEngine('terser', {})).rejects.toThrow(/se cerró de forma inesperada: Out of memory.*no se ha visto afectada/s);
    expect(FakeWorker.all[0].terminated).toBe(true);
  });

  it('un resultado ilegible (messageerror) también se contiene', async () => {
    FakeWorker.script = (w) => w.onmessageerror?.();
    await expect(callEngine('diff', {})).rejects.toThrow(/no se pudo leer/);
  });

  it('ignora mensajes tardíos tras terminar (el primero manda)', async () => {
    FakeWorker.script = (w, j) => {
      w.reply({ type: 'done', id: j.id, result: 'primero' });
      w.reply({ type: 'fail', id: j.id, message: 'segundo' });
    };
    expect(await callEngine('regex', {})).toBe('primero');
  });
});

describe('callEngine (sin Worker: pruebas y entornos antiguos)', () => {
  it('ejecuta el motor en el propio proceso con el mismo resultado', async () => {
    vi.unstubAllGlobals();
    expect(typeof Worker).toBe('undefined');
    const out = await callEngine<string>('regex', { pattern: 'a(b)', flags: 'g', text: 'xab ab' });
    expect(out).toContain('2 coincidencia(s)');
    expect(out).toContain('grupo 1: b');
  });
  it('los errores del motor llegan igual que por el Worker', async () => {
    vi.unstubAllGlobals();
    await expect(callEngine('regex', { pattern: '(', flags: 'g', text: 'x' })).rejects.toThrow(
      /Invalid regular expression|regular expression/i,
    );
    await expect(callEngine('regex', { pattern: '', flags: 'g', text: 'x' })).rejects.toThrow(/Escribe una expresión/);
  });
});
