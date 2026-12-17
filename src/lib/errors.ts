import { tr } from '../i18n/core';
/** Convierte un error técnico en un mensaje que una persona pueda entender. */
const IMPORT_FAILED = /dynamically imported module|Importing a module script failed|error loading dynamically/i;
// Chrome/Safari: «Maximum call stack size exceeded»; Firefox: «too much recursion».
const TOO_DEEP = /Maximum call stack size exceeded|too much recursion/i;

export const TOO_DEEP_MESSAGE = tr('el documento está anidado a demasiada profundidad para procesarlo.');

export function friendlyError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (IMPORT_FAILED.test(m)) {
    return tr(
      'No se pudo descargar una librería de esta herramienta (¿sin conexión, o hay una versión nueva?). Con conexión, recarga la página e inténtalo de nuevo; sin ella, solo funcionan las librerías guardadas: déjala guardada antes en Ajustes → Uso sin conexión.',
    );
  }
  // Se conserva el prefijo que añaden algunas herramientas («Línea 1, columna 800: …»).
  if (TOO_DEEP.test(m))
    return m
      .replace(TOO_DEEP, TOO_DEEP_MESSAGE)
      .replace(/\.\.$/, '.')
      .replace(/^./, (c) => c.toUpperCase());
  return m;
}
