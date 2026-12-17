import { KEYS, readJson } from '../lib/storage';
import { usePrefersDark } from '../hooks/usePrefersDark';

/** Tema de las páginas del sitio: el elegido en Ajustes de la aplicación o, con «sistema», el del dispositivo. */
export function useSiteTheme(): 'dark' | 'light' {
  const prefersDark = usePrefersDark();
  const stored = readJson<{ theme?: unknown }>(KEYS.settings, {}).theme;
  if (stored === 'dark' || stored === 'light') return stored;
  return prefersDark ? 'dark' : 'light';
}
