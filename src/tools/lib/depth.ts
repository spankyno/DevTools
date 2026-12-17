import { tr } from '../../i18n/core';
/**
 * Protección frente a documentos anidados sin sentido.
 * La librería `yaml` puede cerrar el proceso por completo (falta de memoria al compilar una regex con la pila casi agotada)
 * a partir de ≈900 niveles de anidamiento, y a veces ya en el segundo intento. Ningún YAML real se acerca a esa profundidad.
 */
export const MAX_NESTING = 400;

/** Estima la profundidad: corchetes/llaves abiertos, sangría máxima y marcadores «- » encadenados. */
export function nestingDepth(text: string): number {
  let bracket = 0,
    maxBracket = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 91 || c === 123) {
      if (++bracket > maxBracket) maxBracket = bracket;
    } // [ {
    else if ((c === 93 || c === 125) && bracket > 0) bracket--; // ] }
  }
  let maxLine = 0;
  for (const line of text.split('\n')) {
    const lead = /^[ \t]*/.exec(line)![0].length;
    const dashes = /^(?:[ \t]*-[ \t])+/.exec(line)?.[0].replace(/[^-]/g, '').length ?? 0;
    maxLine = Math.max(maxLine, lead, dashes);
  }
  return Math.max(maxBracket, maxLine);
}

export function assertShallow(text: string, limit = MAX_NESTING): void {
  if (nestingDepth(text) > limit) {
    throw new Error(tr('El documento está anidado a demasiada profundidad para procesarlo (límite: {0} niveles).', limit));
  }
}
