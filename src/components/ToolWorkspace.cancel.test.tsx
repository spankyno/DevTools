// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ToolWorkspace from './ToolWorkspace';
import { CancelledError } from '../tools/lib/engineclient';
import type { RunCtx, ToolDef } from '../tools/types';

afterEach(cleanup);

/** Herramienta falsa cuya ejecución no termina hasta que se cancela, se resuelve o se rechaza desde la prueba. */
function fakeTool(over: Partial<ToolDef> = {}) {
  const calls: { ctx?: RunCtx; resolve: (v: string) => void; reject: (e: unknown) => void }[] = [];
  const tool: ToolDef = {
    id: 'fake',
    name: 'Herramienta falsa',
    desc: 'd',
    category: 'Texto',
    icon: '·',
    sample: 'entrada',
    cancelable: true,
    run: (_i, _e, _o, ctx) =>
      new Promise<string>((resolve, reject) => {
        calls.push({ ctx, resolve, reject });
        ctx?.signal?.addEventListener('abort', () => reject(new CancelledError()));
      }),
    ...over,
  };
  return { tool, calls };
}

const mount = (tool: ToolDef, onRan = vi.fn()) =>
  render(
    <ToolWorkspace
      tool={tool}
      favorite={false}
      onToggleFavorite={() => undefined}
      sensitive={false}
      notify={() => 0}
      onRan={onRan}
      onSaveSnippet={() => 'ok'}
    />,
  );
const runBtn = () => screen.getByRole('button', { name: /Ejecutar|Procesando/ });
const cancelBtn = () => screen.queryByRole('button', { name: /Cancelar/ });
const result = () => document.querySelector('pre')!;

describe('ToolWorkspace: cancelación', () => {
  it('«Cancelar» solo aparece mientras se ejecuta una herramienta cancelable', async () => {
    const { tool, calls } = fakeTool();
    mount(tool);
    expect(cancelBtn()).toBeNull();
    fireEvent.click(runBtn());
    await waitFor(() => expect(cancelBtn()).not.toBeNull());
    expect(runBtn().hasAttribute('disabled')).toBe(true);
    expect(calls[0].ctx?.signal).toBeInstanceOf(AbortSignal);
    await act(async () => calls[0].resolve('listo'));
    await waitFor(() => expect(cancelBtn()).toBeNull());
    expect(result().textContent).toBe('listo');
  });

  it('una herramienta que no es cancelable no muestra el botón aunque esté ocupada', async () => {
    const { tool } = fakeTool({ cancelable: false });
    mount(tool);
    fireEvent.click(runBtn());
    await waitFor(() => expect(runBtn().textContent).toMatch(/Procesando/));
    expect(cancelBtn()).toBeNull();
  });

  it('cancelar aborta la señal, muestra un aviso neutro (no un error) y deja volver a ejecutar', async () => {
    const { tool, calls } = fakeTool();
    const onRan = vi.fn();
    mount(tool, onRan);
    fireEvent.click(runBtn());
    fireEvent.click(await screen.findByRole('button', { name: /Cancelar/ }));
    await waitFor(() => expect(result().textContent).toBe('Ejecución cancelada.'));
    expect(calls[0].ctx!.signal!.aborted).toBe(true);
    expect(result().className).not.toMatch(/error/);
    expect(onRan).not.toHaveBeenCalled(); // una ejecución cancelada no entra en el historial
    expect(runBtn().hasAttribute('disabled')).toBe(false);
    expect(cancelBtn()).toBeNull();
    fireEvent.click(runBtn()); // segunda ejecución con una señal nueva
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].ctx!.signal!.aborted).toBe(false);
    await act(async () => calls[1].resolve('otra vez'));
    await waitFor(() => expect(result().textContent).toBe('otra vez'));
    expect(onRan).toHaveBeenCalledTimes(1);
  });

  it('un error real sigue mostrándose como error', async () => {
    const { tool, calls } = fakeTool();
    mount(tool);
    fireEvent.click(runBtn());
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => calls[0].reject(new Error('boom')));
    await waitFor(() => expect(result().textContent).toMatch(/^Error: .*boom/));
    expect(result().className).toMatch(/error/);
  });

  it('al desmontar (cambiar de herramienta) se cancela lo que siga en marcha', async () => {
    const { tool, calls } = fakeTool();
    const { unmount } = mount(tool);
    fireEvent.click(runBtn());
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].ctx!.signal!.aborted).toBe(false);
    unmount();
    expect(calls[0].ctx!.signal!.aborted).toBe(true);
  });

  it('el resultado de una ejecución cancelada no pisa a la siguiente', async () => {
    // herramienta que NO atiende la señal: contesta cuando le dicen, aunque se haya cancelado
    const { tool, calls } = fakeTool({
      run: (_i, _e, _o, ctx) =>
        new Promise<string>((resolve, reject) => {
          calls.push({ ctx, resolve, reject });
        }),
    });
    mount(tool);
    fireEvent.click(runBtn());
    fireEvent.click(await screen.findByRole('button', { name: /Cancelar/ }));
    await waitFor(() => expect(runBtn().hasAttribute('disabled')).toBe(false));
    fireEvent.click(runBtn());
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1].resolve('segunda'));
    await act(async () => calls[0].resolve('primera, tardía'));
    await waitFor(() => expect(result().textContent).toBe('segunda'));
  });
});
