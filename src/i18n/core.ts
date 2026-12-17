/**
 * Núcleo de i18n: sin dependencias ni imports dinámicos, para poder usarse también dentro de los Workers.
 * El texto fuente está en español y SIEMPRE es la clave:
 *   tr('Texto en español')                     → 'Texto en español' (es) o su traducción (en)
 *   tr('Hay {0} elementos en {1}', n, nombre)  → los marcadores {0}, {1}… se rellenan con los argumentos
 * Si falta la traducción se devuelve el español (nunca una clave rota) y, en inglés, se anota en `missing`
 * (las pruebas fallan si hay alguna).
 */
export type Lang = 'es' | 'en';

let lang: Lang = 'es';
let dict: Record<string, string> = {};
export const missing = new Set<string>();

export const getLang = (): Lang => lang;
/** Diccionario activo (la página principal se lo pasa a los Workers para que no lo carguen de nuevo). */
export const getDictionary = (): Record<string, string> => dict;
/** Configuración regional para Intl y toLocale*(). */
export const locale = (): string => (lang === 'en' ? 'en-US' : 'es-ES');

/** Fija el idioma con un diccionario ya cargado. */
export function applyLanguage(next: Lang, d: Record<string, string> = {}): void {
  lang = next;
  dict = next === 'en' ? d : {};
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

const fill = (s: string, args: unknown[]): string =>
  s.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : m));

export function tr(key: string, ...args: unknown[]): string {
  let s = key;
  if (lang === 'en') {
    const v = dict[key];
    if (v === undefined) missing.add(key);
    else s = v;
  }
  return args.length ? fill(s, args) : s;
}

/** Singular/plural con la misma convención: pl(n, 'archivo', 'archivos') → «archivo» / «archivos» (sin número). */
export const pl = (n: number, one: string, many: string): string => tr(n === 1 ? one : many);
