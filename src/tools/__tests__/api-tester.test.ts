// Endurecimiento del API Request Tester (la única herramienta que habla con la red).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toolById } from '../registry';

const api = () => toolById.get('api')!;
const run = async (input: string) => {
  const r = await api().run(input, '', {});
  return typeof r === 'string' ? r : r.text;
};
afterEach(() => vi.unstubAllGlobals());

const stream = (chunks: Uint8Array[]) =>
  new Response(
    new ReadableStream({
      start(c) {
        chunks.forEach((x) => c.enqueue(x));
        c.close();
      },
    }),
    { status: 200, statusText: 'OK' },
  );

describe('API Request Tester: endurecimiento', () => {
  it('solo acepta http(s): ni javascript:, ni data:, ni file:, ni cadenas que no son URL; y no llama a fetch', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    for (const u of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'ftp://host/f', 'no es una url'])
      await expect(run(u), u).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it('pide sin credenciales, sin Referer, sin caché y con señal de cancelación', async () => {
    const f = vi.fn().mockResolvedValue(stream([new TextEncoder().encode('hola')]));
    vi.stubGlobal('fetch', f);
    const out = await run('  https://example.com/x  ');
    expect(out).toMatch(/^HTTP 200 OK/);
    expect(out).toContain('hola');
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.com/x');
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('recorta respuestas enormes en vez de agotar la memoria, y cancela la descarga', async () => {
    const big = new Uint8Array(1_500_000).fill(97);
    const f = vi.fn().mockResolvedValue(stream([big, big, big]));
    vi.stubGlobal('fetch', f);
    const out = await run('https://example.com/grande');
    expect(out.length).toBeLessThan(2_100_000);
    expect(out).toContain('respuesta recortada a 2000 kB');
  });

  it('si el servidor no responde, cancela a los 15 s con un mensaje claro', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_u: string, init: RequestInit) =>
        new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('abortada', 'AbortError')))),
    );
    const p = run('https://example.com/lento');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await p).toContain('tiempo máximo de 15 s');
    vi.useRealTimers();
  });
});
