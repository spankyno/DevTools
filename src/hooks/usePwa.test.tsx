// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePwa } from './usePwa';
import type { PackagesStatus, PwaApi } from '../lib/pwa';

const F = (f: string, cached: boolean) => ({ f, raw: 1000, br: 300, cached });
const status = (svgoCached: boolean): PackagesStatus => ({
  version: 'v1',
  packages: [
    { id: 'svgo', label: 'SVGO', desc: '', tools: '', files: [F('a', svgoCached), F('b', svgoCached)] },
    { id: 'terser', label: 'Terser', desc: '', tools: '', files: [F('c', false)] },
  ],
});

function fake(over: Partial<PwaApi> = {}) {
  const ref: { cb?: Parameters<PwaApi['register']>[0] } = {};
  const api: PwaApi = {
    supported: () => true,
    register: async (cb) => {
      ref.cb = cb;
      return true;
    },
    precacheAll: vi.fn(async () => ({ done: 0, total: 0, failed: 0 })),
    cacheStatus: vi.fn(async () => ({ version: 'v1', cached: 1, total: 2 })),
    packagesStatus: vi.fn(async () => status(false)),
    setPackages: vi.fn(async (ids: string[]) => ({ done: 2, total: 2, failed: 0, removed: 0, unknown: ids.filter((i) => i === 'viejo') })),
    ...over,
  };
  return { api, ref };
}
const mount = async (api: PwaApi, ref: { cb?: Parameters<PwaApi['register']>[0] }, notify = vi.fn()) => {
  const h = renderHook(() => usePwa(notify as never, api, true));
  await waitFor(() => expect(ref.cb).toBeTruthy());
  return { ...h, notify };
};
const control = (ref: { cb?: Parameters<PwaApi['register']>[0] }) => act(async () => ref.cb!.onControlled());
const pins = () => JSON.parse(localStorage.getItem('dt:offline-pins') ?? 'null');

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('usePwa: paquetes', () => {
  it('carga el estado de los paquetes cuando el service worker toma el control', async () => {
    const { api, ref } = fake();
    const { result } = await mount(api, ref);
    expect(result.current.packages).toBeNull();
    await control(ref);
    await waitFor(() => expect(result.current.packages?.packages.map((p) => p.id)).toEqual(['svgo', 'terser']));
  });

  it('applyPackages: progreso, resultado, paquetes fijados y estado refrescado', async () => {
    const setPackages = vi.fn(async (_ids: string[], on: (p: { done: number; total: number; failed: number }) => void) => {
      on({ done: 1, total: 2, failed: 0 });
      return { done: 2, total: 2, failed: 0, removed: 3, unknown: [] as string[] };
    });
    const { api, ref } = fake({ setPackages });
    const { result } = await mount(api, ref);
    await control(ref);
    await act(async () => result.current.applyPackages(['svgo']));
    expect(setPackages).toHaveBeenCalledWith(['svgo'], expect.any(Function), true);
    expect(result.current.pkgOp).toMatchObject({ status: 'done', done: 2, total: 2, failed: 0, removed: 3 });
    expect(pins()).toEqual(['svgo']);
    expect(result.current.pins).toEqual(['svgo']);
    expect(api.packagesStatus).toHaveBeenCalledTimes(2); // al tomar el control y tras aplicar
  });

  it('applyPackages: si faltan archivos o falla, lo dice; los paquetes se fijan igualmente para reintentar', async () => {
    const { api, ref } = fake({ setPackages: vi.fn(async () => ({ done: 2, total: 2, failed: 1, removed: 0, unknown: [] })) });
    const { result } = await mount(api, ref);
    await control(ref);
    await act(async () => result.current.applyPackages(['terser']));
    expect(result.current.pkgOp).toMatchObject({ status: 'error', failed: 1, message: '1 archivo(s) no se pudieron descargar.' });
    expect(pins()).toEqual(['terser']);
    const f2 = fake({
      setPackages: vi.fn(async () => {
        throw new Error('El modo sin conexión aún no está activo');
      }),
    });
    const h2 = await mount(f2.api, f2.ref);
    await act(async () => h2.result.current.applyPackages(['svgo']));
    expect(h2.result.current.pkgOp).toMatchObject({ status: 'error', message: 'El modo sin conexión aún no está activo' });
  });

  it('un paquete que el service worker no conoce no se fija', async () => {
    const { api, ref } = fake();
    const { result } = await mount(api, ref);
    await control(ref);
    await act(async () => result.current.applyPackages(['svgo', 'viejo']));
    expect(pins()).toEqual(['svgo']);
  });
});

describe('usePwa: resincronización tras una actualización', () => {
  it('descarga en silencio, SIN quitar nada, los paquetes fijados a los que les faltan archivos, y avisa', async () => {
    localStorage.setItem('dt:offline-pins', JSON.stringify(['svgo']));
    const { api, ref } = fake();
    const { notify } = await mount(api, ref);
    await control(ref);
    await waitFor(() => expect(api.setPackages).toHaveBeenCalledTimes(1));
    expect(api.setPackages).toHaveBeenCalledWith(['svgo'], expect.any(Function), false); // prune:false
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Paquetes sin conexión al día (2 archivos).'));
  });

  it('solo una vez por sesión aunque el service worker vuelva a tomar el control', async () => {
    localStorage.setItem('dt:offline-pins', JSON.stringify(['svgo']));
    const { api, ref } = fake();
    await mount(api, ref);
    await control(ref);
    await control(ref);
    await waitFor(() => expect(api.setPackages).toHaveBeenCalledTimes(1));
  });

  it('no hace nada si no hay paquetes fijados, si ya están completos, sin conexión o con el ahorro de datos', async () => {
    // sin fijados
    let f = fake();
    await mount(f.api, f.ref);
    await control(f.ref);
    expect(f.api.setPackages).not.toHaveBeenCalled();
    // fijados pero completos
    localStorage.setItem('dt:offline-pins', JSON.stringify(['svgo']));
    f = fake({ packagesStatus: vi.fn(async () => status(true)) });
    await mount(f.api, f.ref);
    await control(f.ref);
    await waitFor(() => expect(f.api.packagesStatus).toHaveBeenCalled());
    expect(f.api.setPackages).not.toHaveBeenCalled();
    // sin conexión
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    f = fake();
    await mount(f.api, f.ref);
    await control(f.ref);
    expect(f.api.setPackages).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    // ahorro de datos
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    f = fake();
    await mount(f.api, f.ref);
    await control(f.ref);
    expect(f.api.setPackages).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'connection');
  });

  it('olvida los paquetes fijados que ya no existen en la versión nueva', async () => {
    localStorage.setItem('dt:offline-pins', JSON.stringify(['svgo', 'desaparecido']));
    const { api, ref } = fake({ packagesStatus: vi.fn(async () => status(true)) });
    await mount(api, ref);
    await control(ref);
    await waitFor(() => expect(pins()).toEqual(['svgo']));
  });

  it('un fallo de la descarga silenciosa no rompe nada ni avisa de «al día»', async () => {
    localStorage.setItem('dt:offline-pins', JSON.stringify(['svgo']));
    const { api, ref } = fake({ setPackages: vi.fn(async () => ({ done: 2, total: 2, failed: 1, removed: 0, unknown: [] })) });
    const { notify } = await mount(api, ref);
    await control(ref);
    await waitFor(() => expect(api.setPackages).toHaveBeenCalled());
    expect(notify).not.toHaveBeenCalled();
  });

  it('resetPins borra los paquetes fijados (Borrar todos mis datos)', async () => {
    localStorage.setItem('dt:offline-pins', JSON.stringify(['svgo']));
    const { api, ref } = fake({ packagesStatus: vi.fn(async () => status(true)) });
    const { result } = await mount(api, ref);
    expect(result.current.pins).toEqual(['svgo']);
    act(() => result.current.resetPins());
    expect(result.current.pins).toEqual([]);
  });
});
