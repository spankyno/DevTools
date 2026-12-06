import { useCallback, useEffect, useRef, useState } from 'react';
import { readJson, writeJson } from '../lib/storage';

/**
 * Estado persistido en localStorage: se sincroniza entre pestañas y permite «reset» sin volver a escribir
 * (para que «borrar todos los datos» deje de verdad el almacenamiento vacío).
 */
export function usePersisted<T>(
  key: string,
  fallback: T,
  validate: (v: unknown) => T | null,
): [T, (u: T | ((p: T) => T)) => void, () => void] {
  const [value, setValue] = useState<T>(() => readJson(key, fallback, validate));
  const ref = useRef(value);
  ref.current = value;
  const first = useRef(true);
  const skip = useRef(false);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (skip.current) {
      skip.current = false;
      return;
    }
    writeJson(key, value);
  }, [key, value]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== `dt:${key}`) return;
      skip.current = true; // viene de otra pestaña: no se reescribe
      if (e.key === null || e.newValue === null) {
        setValue(fallback);
        return;
      }
      try {
        const v = validate(JSON.parse(e.newValue));
        setValue(v ?? fallback);
      } catch {
        setValue(fallback);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reset = useCallback(() => {
    skip.current = !Object.is(ref.current, fallback);
    setValue(fallback);
  }, [fallback]);
  return [value, setValue, reset];
}
