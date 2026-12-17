import { tr } from '../i18n/core';
// Cliente del service worker: registro, actualización controlada y precarga para uso sin conexión.
export type PrecacheProgress = { done: number; total: number; failed: number };
export type CacheStatus = { version: string; cached: number; total: number };

/** Paquete opcional del modo sin conexión (ver build/offline-packages.ts). `raw` = bytes en disco, `br` = descarga estimada (Brotli). */
export type PackageFile = { f: string; raw: number; br: number; cached: boolean };
export type PackageInfo = { id: string; label: string; desc: string; tools: string; files: PackageFile[] };
export type PackagesStatus = { version: string; packages: PackageInfo[] };
export type SetPackagesResult = PrecacheProgress & { removed: number; unknown: string[] };

export type PwaApi = {
  supported: () => boolean;
  register: (cb: { onWaiting: (activate: () => void) => void; onReload: () => void; onControlled: () => void }) => Promise<boolean>;
  precacheAll: (onProgress: (p: PrecacheProgress) => void) => Promise<PrecacheProgress>;
  cacheStatus: () => Promise<CacheStatus | null>;
  /** Paquetes opcionales con su tamaño y qué archivos están ya guardados. */
  packagesStatus: () => Promise<PackagesStatus | null>;
  /** Deja guardados exactamente estos paquetes (descarga lo que falta; con `prune` quita lo demás). */
  setPackages: (ids: string[], onProgress: (p: PrecacheProgress) => void, prune?: boolean) => Promise<SetPackagesResult>;
};

export const swSupported = () =>
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof location !== 'undefined' &&
  (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');

async function register(cb: Parameters<PwaApi['register']>[0]): Promise<boolean> {
  if (!swSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
    let applying = false,
      reloading = false;
    const offer = (w: ServiceWorker) =>
      cb.onWaiting(() => {
        applying = true;
        w.postMessage({ type: 'SKIP_WAITING' });
      });
    // Solo se ofrece actualizar si ya había un worker controlando la página (no en la primera instalación).
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
      });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (applying && !reloading) {
        reloading = true;
        cb.onReload();
      } else cb.onControlled();
    });
    if (navigator.serviceWorker.controller) cb.onControlled();
    return true;
  } catch {
    return false;
  }
}

function request<T>(msg: { type: string; [k: string]: unknown }, onProgress?: (p: PrecacheProgress) => void, timeoutMs = 0): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const target = navigator.serviceWorker?.controller;
    if (!target) return reject(new Error(tr('El modo sin conexión aún no está activo: recarga la página e inténtalo de nuevo.')));
    const ch = new MessageChannel();
    const timer = timeoutMs ? setTimeout(() => reject(new Error(tr('El service worker no respondió.'))), timeoutMs) : null;
    ch.port1.onmessage = (e: MessageEvent) => {
      const d = e.data as { type: string; value?: unknown; message?: string } & Partial<PrecacheProgress>;
      if (d.type === 'progress') onProgress?.({ done: d.done ?? 0, total: d.total ?? 0, failed: d.failed ?? 0 });
      else {
        if (timer) clearTimeout(timer);
        if (d.type === 'result') resolve(d.value as T);
        else reject(new Error(d.message ?? tr('Error del service worker')));
      }
    };
    target.postMessage(msg, [ch.port2]);
  });
}

export const defaultPwaApi: PwaApi = {
  supported: swSupported,
  register,
  precacheAll: (on) => request<PrecacheProgress>({ type: 'PRECACHE_ALL' }, on),
  cacheStatus: () => request<CacheStatus>({ type: 'CACHE_STATUS' }, undefined, 4000).catch(() => null),
  packagesStatus: () => request<PackagesStatus>({ type: 'PACKAGES_STATUS' }, undefined, 4000).catch(() => null),
  setPackages: (ids, on, prune = true) => request<SetPackagesResult>({ type: 'SET_PACKAGES', ids, prune }, on),
};
