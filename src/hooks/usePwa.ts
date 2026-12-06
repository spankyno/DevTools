import { useCallback, useEffect, useState } from 'react';
import { defaultPwaApi, type CacheStatus, type PwaApi } from '../lib/pwa';
import type { Notify } from './useToasts';

export type PrecacheState = {
  status: 'idle' | 'running' | 'done' | 'error';
  done: number;
  total: number;
  failed: number;
  message?: string;
};

export function usePwa(notify: Notify, api: PwaApi = defaultPwaApi, enabled = import.meta.env.PROD) {
  const [supported] = useState(() => api.supported());
  const [controlled, setControlled] = useState(false);
  const [status, setStatus] = useState<CacheStatus | null>(null);
  const [precache, setPrecache] = useState<PrecacheState>({ status: 'idle', done: 0, total: 0, failed: 0 });

  const refreshStatus = useCallback(() => {
    api
      .cacheStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.register({
      onWaiting: (activate) =>
        notify('Hay una versión nueva de DevTools Toolbox.', { sticky: true, action: { label: 'Actualizar', run: activate } }),
      onReload: () => window.location.reload(),
      onControlled: () => {
        if (alive) {
          setControlled(true);
          refreshStatus();
        }
      },
    });
    return () => {
      alive = false;
    };
  }, [api, enabled, notify, refreshStatus]);

  const prepareOffline = useCallback(async () => {
    setPrecache({ status: 'running', done: 0, total: 0, failed: 0 });
    try {
      const r = await api.precacheAll((p) => setPrecache({ status: 'running', ...p }));
      setPrecache({
        status: r.failed ? 'error' : 'done',
        ...r,
        message: r.failed ? `${r.failed} archivo(s) no se pudieron descargar.` : undefined,
      });
      refreshStatus();
    } catch (e) {
      setPrecache({ status: 'error', done: 0, total: 0, failed: 0, message: (e as Error).message });
    }
  }, [api, refreshStatus]);

  return { supported, controlled, status, precache, prepareOffline, refreshStatus };
}
export type PwaState = ReturnType<typeof usePwa>;
