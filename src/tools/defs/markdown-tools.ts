import type { ToolDef } from '../types';
import { escapeHtml } from '../lib/entities';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SAFE_SCHEMES = ['http', 'https', 'mailto', 'tel'];
/** Neutraliza javascript:, vbscript:, data: (salvo imágenes) y trucos con espacios/saltos dentro del esquema. */
export function safeHref(href: string, image = false): string {
  const compact = href.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (!m) return href;
  const scheme = m[1].toLowerCase();
  if (SAFE_SCHEMES.includes(scheme)) return href;
  if (image && scheme === 'data' && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]*$/i.test(compact)) return href;
  return '#';
}

const PAGE_CSS = 'body{font:15px/1.6 system-ui,sans-serif;padding:16px;color:#1d2332;background:#fff}code{background:#eef;padding:1px 4px;border-radius:4px}pre{background:#f3f4f8;padding:12px;border-radius:8px;overflow:auto}pre code{background:none;padding:0}blockquote{border-left:3px solid #9b8cff;margin:0;padding-left:12px;color:#555}table{border-collapse:collapse}td,th{border:1px solid #ccd;padding:4px 8px}img{max-width:100%}';

const tools: ToolDef[] = [
  {
    id: 'markdown', name: 'Markdown Preview', desc: 'Previsualiza Markdown (GFM: tablas, tareas, tachado) y obtén el HTML saneado.', category: 'Texto', icon: 'M↓', view: 'html',
    sample: '# Hola\n\nEscribe **Markdown** aquí con ~~tachado~~ y `código`.\n\n- [x] Tarea hecha\n- [ ] Tarea pendiente\n\n| Lenguaje | Año |\n|---|---|\n| JavaScript | 1995 |\n\n> Una cita\n\n[Un enlace](https://example.com)',
    options: [
      { id: 'out', label: 'Salida', type: 'select', default: 'page', choices: [{ value: 'page', label: 'Página con estilos' }, { value: 'fragment', label: 'Solo el HTML (fragmento)' }] },
      { id: 'gfm', label: 'GitHub Flavored Markdown', type: 'checkbox', default: true },
      { id: 'breaks', label: 'Saltos de línea como <br>', type: 'checkbox', default: false },
      { id: 'raw', label: 'Permitir HTML dentro del Markdown', type: 'checkbox', default: false },
    ],
    tip: 'Por defecto el HTML escrito dentro del Markdown se muestra como texto y los enlaces javascript: se neutralizan. Si activas «Permitir HTML», revisa el resultado antes de publicarlo.',
    async run(input, _e, o) {
      const { Marked } = await import('marked');
      const m = new Marked({ gfm: Boolean(o.gfm), breaks: Boolean(o.breaks) });
      m.use({
        ...(o.raw ? {} : { renderer: { html: (t: any) => escapeHtml(String(t.text ?? t.raw ?? '')) } }),
        walkTokens(t: any) { if (t.type === 'link' || t.type === 'image') t.href = safeHref(String(t.href ?? ''), t.type === 'image'); },
      });
      const html = m.parse(input, { async: false }) as string;
      return o.out === 'fragment' ? html.trim() : `<!doctype html><meta charset="utf-8"><style>${PAGE_CSS}</style>${html}`;
    },
  },
  {
    id: 'html-markdown', name: 'HTML → Markdown', desc: 'Convierte HTML a Markdown limpio.', category: 'Texto', icon: 'H→M',
    sample: '<h1>Título</h1>\n<p>Texto con <strong>negrita</strong>, <em>cursiva</em> y un <a href="https://example.com">enlace</a>.</p>\n<ul><li>Uno</li><li>Dos</li></ul>\n<pre><code>const x = 1;</code></pre>',
    options: [
      { id: 'heading', label: 'Títulos', type: 'select', default: 'atx', choices: [{ value: 'atx', label: '# ATX' }, { value: 'setext', label: 'Subrayados (Setext)' }] },
      { id: 'bullet', label: 'Viñetas', type: 'select', default: '-', choices: [{ value: '-', label: '-' }, { value: '*', label: '*' }, { value: '+', label: '+' }] },
      { id: 'code', label: 'Bloques de código', type: 'select', default: 'fenced', choices: [{ value: 'fenced', label: 'Con ``` (fenced)' }, { value: 'indented', label: 'Con sangría' }] },
    ],
    tip: 'Los <script> y <style> se descartan. Las tablas HTML no se convierten a tablas Markdown.',
    async run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce HTML.');
      const TD = (await import('turndown')).default as any;
      const td = new TD({ headingStyle: o.heading, bulletListMarker: o.bullet, codeBlockStyle: o.code, emDelimiter: '*' });
      td.remove(['script', 'style']);
      let fence = false;
      return String(td.turndown(input)).split('\n').map((l) => {
        if (/^\s*(```|~~~)/.test(l)) fence = !fence;
        return fence ? l : l.replace(/^(\s*)([-*+]|\d+\.)\s{2,}(?=\S)/, '$1$2 ');
      }).join('\n').replace(/^\n+|\s+$/g, '');
    },
  },
];
export default tools;
