import { Marked } from 'marked';
import type { Plugin } from 'vite';

/**
 * Importar un `.md` devuelve su HTML ya convertido (cadena por defecto), calculado al compilar: `marked` no llega al navegador.
 * Los enlaces http(s) se abren en pestaña nueva con rel="noopener". El contenido es del propio repositorio (no entrada de usuarios).
 */
export function renderMarkdown(src: string): string {
  const html = new Marked({ gfm: true, async: false }).parse(src) as string;
  return html.replace(/<a href="(https?:[^"]+)"/g, '<a href="$1" target="_blank" rel="noopener"');
}

export function markdownPlugin(): Plugin {
  return {
    name: 'dt-markdown-html',
    enforce: 'pre',
    transform(code, id) {
      if (!id.split('?')[0].endsWith('.md')) return null;
      return { code: `export default ${JSON.stringify(renderMarkdown(code))};`, map: null };
    },
  };
}
