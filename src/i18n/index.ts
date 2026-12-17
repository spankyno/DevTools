import { KEYS, readJson } from '../lib/storage';
import { applyLanguage, getLang, type Lang } from './core';

/**
 * Cargador de idioma (solo la página principal). Reexporta el núcleo.
 * El idioma se fija UNA vez al arrancar (initI18n) y cambiarlo recarga la página: así tr() es síncrona incluso
 * en constantes de módulo y no hay textos «a medias» tras cambiar de idioma.
 * Idioma por defecto: español, hasta que la persona elija otro (no se lee el idioma del navegador).
 */
export * from './core';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'es', label: 'Español' },
  { id: 'en', label: 'English' },
];

/** Idioma guardado en los ajustes (sin importar nada de React). */
export function storedLang(): Lang {
  const s = readJson<{ lang?: unknown }>(KEYS.settings, {});
  return s.lang === 'en' ? 'en' : 'es';
}

/** Fija el idioma y, para el inglés, carga el diccionario (trozo aparte). Si no se puede cargar, se queda en español. */
export async function setLanguage(next: Lang): Promise<Lang> {
  if (next === 'en') {
    try {
      applyLanguage('en', (await import('./en')).default);
    } catch {
      applyLanguage('es');
    }
  } else applyLanguage('es');
  return getLang();
}

export const initI18n = (): Promise<Lang> => setLanguage(storedLang());
