export type Settings = { theme: 'system' | 'dark' | 'light'; recordHistory: boolean; lang: 'es' | 'en' };
// Idioma: español hasta que la persona elija otro (no se lee el del navegador). Cambiarlo recarga la página (ver i18n/index.ts).
export const DEFAULT_SETTINGS: Settings = { theme: 'system', recordHistory: true, lang: 'es' };

export function validateSettings(v: unknown): Settings | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  return {
    theme: s.theme === 'dark' || s.theme === 'light' || s.theme === 'system' ? s.theme : DEFAULT_SETTINGS.theme,
    recordHistory: typeof s.recordHistory === 'boolean' ? s.recordHistory : DEFAULT_SETTINGS.recordHistory,
    lang: s.lang === 'en' ? 'en' : 'es',
  };
}
