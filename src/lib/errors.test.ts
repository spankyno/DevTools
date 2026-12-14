import { describe, expect, it } from 'vitest';
import { friendlyError } from './errors';

describe('friendlyError', () => {
  it('un fallo al cargar una librería (Chrome, Firefox, Safari) apunta a guardarla en Ajustes para usarla sin conexión', () => {
    for (const m of [
      'Failed to fetch dynamically imported module: https://x/assets/pkg-svgo-AbCd1234.js',
      'error loading dynamically imported module',
      'Importing a module script failed.',
    ]) {
      const t = friendlyError(new TypeError(m));
      expect(t).toMatch(/No se pudo descargar una librería/);
      expect(t).toMatch(/Ajustes → Uso sin conexión/);
      expect(t).not.toMatch(/https:|AbCd1234/); // sin trazas técnicas
    }
  });
  it('conserva el prefijo de línea y traduce la recursión excesiva; el resto pasa tal cual', () => {
    expect(friendlyError(new RangeError('Línea 1, columna 8: Maximum call stack size exceeded'))).toMatch(
      /^Línea 1, columna 8: el documento está anidado/,
    );
    expect(friendlyError(new Error('boom'))).toBe('boom');
    expect(friendlyError('texto')).toBe('texto');
  });
});
