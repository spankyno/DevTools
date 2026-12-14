// Almacenamiento local seguro: nunca lanza (modo privado, cuota llena, JSON dañado…).
const PREFIX = 'dt:';
export const KEYS = {
  favorites: 'favorites',
  history: 'history',
  snippets: 'snippets',
  settings: 'settings',
  recent: 'recent',
  offlinePins: 'offline-pins',
} as const;

export function readJson<T>(key: string, fallback: T, validate?: (v: unknown) => T | null): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const v: unknown = JSON.parse(raw);
    if (!validate) return v as T;
    return validate(v) ?? fallback;
  } catch {
    return fallback;
  }
}
export function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function removeKey(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* sin almacenamiento */
  }
}

/** Borra TODO lo que esta app guarda en el navegador (incluida la clave antigua de favoritos). */
export function clearAll(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(PREFIX) || k === 'dt-favs')) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin almacenamiento */
  }
}
/** Versión anterior (≤1.3) guardaba favoritos en «dt-favs». */
export function migrateLegacy(): void {
  try {
    const old = localStorage.getItem('dt-favs');
    if (old !== null && localStorage.getItem(PREFIX + KEYS.favorites) === null) localStorage.setItem(PREFIX + KEYS.favorites, old);
    if (old !== null) localStorage.removeItem('dt-favs');
  } catch {
    /* sin almacenamiento */
  }
}
export const newId = (): string =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
