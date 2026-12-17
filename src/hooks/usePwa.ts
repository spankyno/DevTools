import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultPwaApi, type CacheStatus, type PackagesStatus, type PwaApi } from '../lib/pwa';
import { KEYS } from '../lib/storage';
import { usePersisted } from './usePersisted';
import type { Notify } from './useToasts';
import { tr } from '../i18n/core';

const NO_PINS: string[] = [];
const validPins = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length <= 60 && v.every((x) => typeof x === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(x)) ? (v as string[]) : null;

export type PrecacheState = {
  status: 'idle' | 'running' | 'done' | 'error';
  done: number;
  total: number;
  failed: number;
  message?: string;
  /** Archivos que se quitaron de la caché (solo al aplicar una selección de paquetes). */
  removed?: number;
};

export function usePwa(notify: Notify, api: PwaApi = defaultPwaApi, enabled = import.meta.env.PROD) {
  const [supported] = useState(() => api.supported());
  const [controlled, setControlled] = useState(false);
  const [status, setStatus] = useState<CacheStatus | null>(null);
  const [precache, setPrecache] = useState<PrecacheState>({ status: 'idle', done: 0, total: 0, failed: 0 });
  const [packages, setPackages] = useState<PackagesStatus | null>(null);
  const [pkgOp, setPkgOp] = useState<PrecacheState>({ status: 'idle', done: 0, total: 0, failed: 0 });
  // Paquetes que el usuario dejó guardados a propósito: tras una actualización de la app se vuelven a descargar solos.
  const [pins, setPins, resetPins] = usePersisted(KEYS.offlinePins, NO_PINS, validPins);
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const resynced = useRef(false);

  const refreshStatus = useCallback(() => {
    api
      .cacheStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [api]);

  const refreshPackages = useCallback(() => {
    api
      .packagesStatus()
      .then(setPackages)
      .catch(() => setPackages(null));
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.register({
      onWaiting: (activate) =>
        notify(tr('Hay una versión nueva de DevTools Toolbox.'), { sticky: true, action: { label: tr('Actualizar'), run: activate } }),
      onReload: () => window.location.reload(),
      onControlled: () => {
        if (alive) {
          setControlled(true);
          refreshStatus();
          refreshPackages();
        }
      },
    });
    return () => {
      alive = false;
    };
  }, [api, enabled, notify, refreshStatus, refreshPackages]);

  const prepareOffline = useCallback(async () => {
    setPrecache({ status: 'running', done: 0, total: 0, failed: 0 });
    try {
      const r = await api.precacheAll((p) => setPrecache({ status: 'running', ...p }));
      setPrecache({
        status: r.failed ? 'error' : 'done',
        ...r,
        message: r.failed ? tr('{0} archivo(s) no se pudieron descargar.', r.failed) : undefined,
      });
      refreshStatus();
    } catch (e) {
      setPrecache({ status: 'error', done: 0, total: 0, failed: 0, message: (e as Error).message });
    }
  }, [api, refreshStatus]);

  /** Deja guardados exactamente estos paquetes: descarga lo que falta y quita lo que sobra (ver SET_PACKAGES en build/sw.template.js). */
  const applyPackages = useCallback(
    async (ids: string[]) => {
      setPkgOp({ status: 'running', done: 0, total: 0, failed: 0 });
      try {
        const r = await api.setPackages(ids, (p) => setPkgOp({ status: 'running', ...p }), true);
        setPins(ids.filter((id) => !r.unknown.includes(id)));
        setPkgOp({
          status: r.failed ? 'error' : 'done',
          done: r.done,
          total: r.total,
          failed: r.failed,
          removed: r.removed,
          message: r.failed ? tr('{0} archivo(s) no se pudieron descargar.', r.failed) : undefined,
        });
        refreshStatus();
        refreshPackages();
      } catch (e) {
        setPkgOp({ status: 'error', done: 0, total: 0, failed: 0, message: (e as Error).message });
      }
    },
    [api, refreshStatus, refreshPackages, setPins],
  );

  // Tras instalar una versión nueva la caché empieza vacía: se vuelven a bajar, en silencio, los paquetes que el usuario dejó guardados.
  // Solo descarga (nunca quita), y se omite sin conexión o con el ahorro de datos activado: entonces queda pendiente y se ve en Ajustes.
  useEffect(() => {
    if (!enabled || !controlled || resynced.current) return;
    resynced.current = true;
    const wanted = pinsRef.current;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!wanted.length || !navigator.onLine || saveData) return;
    api
      .packagesStatus()
      .then(async (st) => {
        if (!st) return;
        const known = wanted.filter((id) => st.packages.some((p) => p.id === id));
        if (known.length !== wanted.length) setPins(known); // un paquete que ya no existe en esta versión se olvida
        if (!st.packages.some((p) => known.includes(p.id) && p.files.some((f) => !f.cached))) return;
        const r = await api.setPackages(known, () => undefined, false);
        if (!r.failed) notify(tr('Paquetes sin conexión al día ({0} archivos).', r.done));
        refreshStatus();
        refreshPackages();
      })
      .catch(() => undefined);
  }, [api, enabled, controlled, notify, refreshStatus, refreshPackages, setPins]);

  return {
    supported,
    controlled,
    status,
    precache,
    prepareOffline,
    refreshStatus,
    packages,
    pkgOp,
    applyPackages,
    refreshPackages,
    pins,
    resetPins,
  };
}
export type PwaState = ReturnType<typeof usePwa>;
