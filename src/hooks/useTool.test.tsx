// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ToolDef } from '../tools/types';

const def = (id: string) => ({ id, name: id, desc: '', category: 'X', icon: '', sample: '', run: () => '' }) as ToolDef;
const store = new Map<string, ToolDef>();
const loadTool = vi.fn<(id: string) => Promise<ToolDef>>();

vi.mock('../tools/catalog', () => ({
  loadTool: (id: string) => loadTool(id),
  peekTool: (id: string) => store.get(id),
}));
const { useTool } = await import('./useTool');

beforeEach(() => {
  store.clear();
  loadTool.mockReset();
});

describe('useTool', () => {
  it('empieza sin herramienta, la entrega al cargar y no parpadea si ya estaba cargada', async () => {
    let resolve!: (t: ToolDef) => void;
    loadTool.mockReturnValueOnce(new Promise<ToolDef>((r) => (resolve = r)));
    const { result, rerender } = renderHook(({ id }) => useTool(id), { initialProps: { id: 'a' } });
    expect(result.current).toMatchObject({ tool: null, error: null });
    await act(async () => {
      store.set('a', def('a'));
      resolve(def('a'));
    });
    expect(result.current.tool?.id).toBe('a');
    // ya cargada: cambiar a ella y volver es inmediato, sin pasar por «cargando» ni pedir nada
    store.set('b', def('b'));
    rerender({ id: 'b' });
    expect(result.current.tool?.id).toBe('b');
    rerender({ id: 'a' });
    expect(result.current.tool?.id).toBe('a');
    expect(loadTool).toHaveBeenCalledTimes(1);
  });

  it('al cambiar de herramienta no muestra la anterior mientras carga la nueva', async () => {
    store.set('a', def('a'));
    let resolve!: (t: ToolDef) => void;
    loadTool.mockReturnValueOnce(new Promise<ToolDef>((r) => (resolve = r)));
    const { result, rerender } = renderHook(({ id }) => useTool(id), { initialProps: { id: 'a' } });
    expect(result.current.tool?.id).toBe('a');
    rerender({ id: 'c' });
    expect(result.current.tool).toBeNull();
    await act(async () => resolve(def('c')));
    expect(result.current.tool?.id).toBe('c');
  });

  it('si la carga falla (p. ej. sin conexión) da un mensaje comprensible y «reintentar» vuelve a pedirla', async () => {
    loadTool.mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module: https://x/assets/text-abc.js'));
    const { result } = renderHook(() => useTool('t'));
    await waitFor(() => expect(result.current.error).toMatch(/No se pudo cargar la herramienta/));
    expect(result.current.error).toMatch(/sin conexión/);
    expect(result.current.error).not.toMatch(/Failed to fetch|https:\/\//); // sin trazas técnicas
    expect(result.current.tool).toBeNull();

    loadTool.mockImplementationOnce(async () => {
      store.set('t', def('t'));
      return def('t');
    });
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.tool?.id).toBe('t'));
    expect(result.current.error).toBeNull();
    expect(loadTool).toHaveBeenCalledTimes(2);
  });

  it('descarta la respuesta tardía de una herramienta que ya no es la activa', async () => {
    let resolveA!: (t: ToolDef) => void;
    loadTool.mockReturnValueOnce(new Promise<ToolDef>((r) => (resolveA = r)));
    loadTool.mockImplementationOnce(async () => def('b'));
    const { result, rerender } = renderHook(({ id }) => useTool(id), { initialProps: { id: 'a' } });
    rerender({ id: 'b' });
    await waitFor(() => expect(result.current.tool?.id).toBe('b'));
    await act(async () => resolveA(def('a'))); // llega tarde
    expect(result.current.tool?.id).toBe('b');
  });
});
