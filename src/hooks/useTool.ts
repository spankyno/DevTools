import { useCallback, useEffect, useState } from 'react';
import { loadTool, peekTool } from '../tools/catalog';
import type { ToolDef } from '../tools/types';
import { tr } from '../i18n/core';

type State = { id: string; tool?: ToolDef; error?: string };

/** Carga la definición completa de una herramienta. Si ya se cargó antes, devuelve el resultado en el mismo render (sin parpadeo). */
export function useTool(id: string): { tool: ToolDef | null; error: string | null; retry: () => void } {
  const [state, setState] = useState<State>(() => ({ id, tool: peekTool(id) }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (peekTool(id)) return;
    let alive = true;
    loadTool(id).then(
      (tool) => alive && setState({ id, tool }),
      () =>
        alive &&
        setState({
          id,
          error: tr(
            'No se pudo cargar la herramienta. Si estás sin conexión, ábrela una vez con conexión o usa «Descargar todo» en Ajustes.',
          ),
        }),
    );
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  const retry = useCallback(() => {
    setState({ id });
    setAttempt((n) => n + 1);
  }, []);

  const now = peekTool(id);
  if (now) return { tool: now, error: null, retry };
  if (state.id !== id) return { tool: null, error: null, retry };
  return { tool: state.tool ?? null, error: state.error ?? null, retry };
}
