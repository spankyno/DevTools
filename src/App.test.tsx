import { renderToString } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { loadTool, peekTool } from './tools/catalog';

describe('App (render de servidor)', () => {
  // Antes de cargar nada: la herramienta por defecto aún es un marcador, pero con la cabecera ya definitiva (sale del índice).
  const loading = renderToString(<App />);
  let html = '';
  beforeAll(async () => {
    expect(peekTool('json')).toBeUndefined();
    await loadTool('json');
    html = renderToString(<App />);
  });

  it('el explorador va antes que la herramienta seleccionada', () => {
    for (const h of [loading, html]) {
      const explorer = h.indexOf('class="catalog"');
      const workspace = h.indexOf('class="workspace"');
      expect(explorer).toBeGreaterThan(-1);
      expect(workspace).toBeGreaterThan(explorer);
    }
  });
  it('no incluye la cabecera grande', () => {
    expect(html).not.toContain('class="hero"');
    expect(html).not.toContain('Sin complicaciones');
  });
  it('mientras carga: marcador con aria-busy, nombre y descripción ya visibles, sin opciones', () => {
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('Cargando herramienta…');
    expect(loading).toContain('JSON Formatter / Validator');
    expect(loading).toContain('Formatea, minifica y valida JSON');
    expect(loading).not.toContain('Indentación');
  });
  it('ya cargada: muestra la herramienta por defecto con sus opciones', () => {
    expect(html).toContain('JSON Formatter / Validator');
    expect(html).toContain('Indentación');
    expect(html).not.toContain('Cargando herramienta…');
  });
});
