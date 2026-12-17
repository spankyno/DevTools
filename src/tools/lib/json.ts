import { tr } from '../../i18n/core';
export type JsonError = { pos: number; line: number; col: number; msg: string };

/** Validador sintáctico propio: da la misma línea/columna en todos los navegadores. */
export function checkJson(src: string): JsonError | null {
  let i = 0;
  const n = src.length;
  const ws = () => {
    while (i < n && ' \t\n\r'.includes(src[i])) i++;
  };
  const fail = (msg: string): never => {
    throw { pos: i, msg };
  };

  function str() {
    i++;
    while (i < n) {
      const c = src[i];
      if (c === '"') {
        i++;
        return;
      }
      if (c === '\\') {
        const e = src[i + 1];
        if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
        else if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
            i += 1;
            fail(tr('Secuencia \\u no válida'));
          }
          i += 6;
        } else {
          i += 1;
          fail(tr('Secuencia de escape no válida'));
        }
      } else if (c < ' ') fail(tr('Carácter de control sin escapar dentro de una cadena'));
      else i++;
    }
    fail(tr('Cadena sin cerrar'));
  }
  function num() {
    const re = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) fail(tr('Número no válido'));
    i += m![0].length;
  }
  function value() {
    ws();
    if (i >= n) fail(tr('Se esperaba un valor, pero el texto termina aquí'));
    const c = src[i];
    if (c === '{') return obj();
    if (c === '[') return arr();
    if (c === '"') return str();
    if (c === '-' || (c >= '0' && c <= '9')) return num();
    for (const lit of ['true', 'false', 'null'])
      if (src.startsWith(lit, i)) {
        i += lit.length;
        return;
      }
    fail(tr('Carácter inesperado «{0}»', c));
  }
  function obj() {
    i++;
    ws();
    if (src[i] === '}') {
      i++;
      return;
    }
    for (;;) {
      ws();
      if (src[i] !== '"') fail(tr('Se esperaba una clave entre comillas dobles'));
      str();
      ws();
      if (src[i] !== ':') fail(tr('Se esperaba «:» después de la clave'));
      i++;
      value();
      ws();
      if (src[i] === ',') {
        i++;
        continue;
      }
      if (src[i] === '}') {
        i++;
        return;
      }
      fail(tr('Se esperaba «,» o «}»'));
    }
  }
  function arr() {
    i++;
    ws();
    if (src[i] === ']') {
      i++;
      return;
    }
    for (;;) {
      value();
      ws();
      if (src[i] === ',') {
        i++;
        continue;
      }
      if (src[i] === ']') {
        i++;
        return;
      }
      fail(tr('Se esperaba «,» o «]»'));
    }
  }

  try {
    value();
    ws();
    if (i < n) fail(tr('Contenido inesperado después del valor JSON'));
    return null;
  } catch (e) {
    const err = e as { pos?: number; msg?: string };
    if (err.pos === undefined) throw e;
    const before = src.slice(0, err.pos);
    const line = before.split('\n').length;
    const col = err.pos - before.lastIndexOf('\n');
    return { pos: err.pos, line, col, msg: err.msg ?? tr('JSON no válido') };
  }
}

export function describeJsonError(src: string, e: JsonError): string {
  const text = src.split('\n')[e.line - 1] ?? '';
  const shown = text.length > 100 ? text.slice(Math.max(0, e.col - 40), e.col + 40) : text;
  const caret = ' '.repeat(text.length > 100 ? Math.min(40, e.col - 1) : e.col - 1) + '^';
  return tr('Línea {0}, columna {1}: {2}\n\n{3}\n{4}', e.line, e.col, e.msg, shown, caret);
}

/** Parsea con mensajes de error claros (línea y columna). */
export function parseJson(src: string): unknown {
  if (!src.trim()) throw new Error(tr('Introduce un JSON.'));
  const err = checkJson(src);
  if (err) throw new Error(describeJsonError(src, err));
  return JSON.parse(src);
}
