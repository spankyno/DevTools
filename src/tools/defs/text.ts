import type { ToolDef } from '../types';
import { CASES } from '../lib/words';
import { randomInt } from '../lib/bytes';
import { decodeEntities, escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { callEngine } from '../lib/engineclient';
import { locale, tr } from '../../i18n/core';

// ───────────── text ─────────────
const tools0: ToolDef[] = [
  {
    id: 'regex',
    name: 'Regex Tester',
    desc: tr('Prueba expresiones regulares y muestra coincidencias y grupos.'),
    category: 'Texto',
    icon: '.*',
    sample: tr('\\b\\w+@\\w+\\.\\w+\\b'),
    secondLabel: tr('Texto donde buscar'),
    secondSample: tr('Escribe a ana@correo.es o a luis@ejemplo.com para más info.'),
    options: [{ id: 'flags', label: 'Flags', type: 'text', default: 'g' }],
    hint: tr(
      'Se ejecuta en segundo plano con un máximo de 10 s: una expresión con retroceso catastrófico (como (a+)+$) se cancela sin bloquear la página. Se detallan hasta 5000 coincidencias.',
    ),
    cancelable: true,
    async run(input, extra, o, ctx) {
      if (!input) throw new Error(tr('Escribe una expresión regular en el primer campo.'));
      return callEngine<string>('regex', { pattern: input, flags: String(o.flags), text: extra }, ctx);
    },
  },
  {
    id: 'case',
    name: 'Case Converter',
    desc: tr('camelCase, PascalCase, snake_case, kebab-case, MAYÚSCULAS y más.'),
    category: 'Texto',
    icon: 'Aa',
    sample: tr('DevTools toolbox: herramientas para desarrolladores'),
    options: [
      {
        id: 'mode',
        label: tr('Formato'),
        type: 'select',
        default: 'all',
        choices: [{ value: 'all', label: tr('Todos') }, ...CASES.map((c) => ({ value: c.id, label: c.label }))],
      },
    ],
    tip: tr('Reconoce palabras en camelCase, PascalCase, snake_case y kebab-case de la entrada.'),
    run(input, _e, o) {
      const lines = input.split(/\r?\n/);
      const conv = (fn: (l: string) => string) => lines.map(fn).join('\n');
      if (o.mode !== 'all') return conv(CASES.find((c) => c.id === o.mode)!.fn);
      return lines.length === 1
        ? CASES.map((c) => `${c.label.padEnd(14)} ${c.fn(lines[0])}`).join('\n')
        : CASES.map((c) => `── ${c.label} ──\n${conv(c.fn)}`).join('\n\n');
    },
  },
];

// ───────────── text-tools ─────────────
const lines = (s: string) => s.split(/\r?\n/);
const clampInt = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

// ---------- Escapes ----------
const JS_ESC: Record<string, string> = {
  '\\': '\\\\',
  "'": "\\'",
  '"': '\\"',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\b': '\\b',
  '\f': '\\f',
  '\v': '\\v',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};
const escapers: Record<string, { esc: (s: string) => string; unesc: (s: string) => string }> = {
  json: {
    esc: (s) => JSON.stringify(s).slice(1, -1),
    unesc: (s) => {
      try {
        return JSON.parse(`"${s}"`);
      } catch {
        throw new Error(tr('Cadena JSON no válida (¿hay comillas sin escapar?).'));
      }
    },
  },
  js: {
    esc: (s) =>
      s.replace(/[\\'"\n\r\t\b\f\v\u2028\u2029]|[\x00-\x1f]/g, (c) => JS_ESC[c] ?? `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`),
    unesc: (s) =>
      s.replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([nrtbfv0'"\\\n]))/g, (_m, a, b, c, d) =>
        a
          ? String.fromCodePoint(parseInt(a, 16))
          : b || c
            ? String.fromCharCode(parseInt(b || c, 16))
            : (({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' } as Record<string, string>)[d] ?? d),
      ),
  },
  html: { esc: (s) => escapeHtml(s), unesc: decodeEntities },
  xml: { esc: (s) => escapeHtml(s, true), unesc: decodeEntities },
  regex: { esc: (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&'), unesc: (s) => s.replace(/\\(.)/g, '$1') },
  sql: { esc: (s) => s.replace(/'/g, "''"), unesc: (s) => s.replace(/''/g, "'") },
  csv: { esc: (s) => `"${s.replace(/"/g, '""')}"`, unesc: (s) => s.replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"') },
};

// ---------- Extractor ----------
const EXTRACT: Record<string, { re: RegExp; clean?: (m: string) => string | null }> = {
  // El «lookbehind» evita reintentar desde cada posición de una racha larga sin «@» (antes: tiempo cuadrático; 300 KB ≈ 46 s).
  emails: { re: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  urls: { re: /\bhttps?:\/\/[^\s<>"')\]]+/gi, clean: (m) => m.replace(/[.,;:!?]+$/, '') },
  phones: {
    re: /(?:\+|00)?\d[\d\s().-]{6,}\d/g,
    clean: (m) => {
      const n = m.replace(/\D/g, '').length;
      return n >= 7 && n <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(m) ? m.trim() : null;
    },
  },
  ipv4: { re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  numbers: { re: /-?\d+(?:[.,]\d+)?/g },
  hashtags: { re: /#[\p{L}\p{N}_]+/gu },
  mentions: { re: /(?<![\w.@])@[A-Za-z0-9_]{1,30}/g },
  dates: { re: /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{4}\b/g },
  uuids: { re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi },
};

const tools1: ToolDef[] = [
  {
    id: 'text-counter',
    name: 'Text Counter',
    desc: tr('Cuenta caracteres, palabras, líneas, párrafos y tiempo de lectura.'),
    category: 'Texto',
    icon: 'Σ',
    sample: tr('Escribe o pega un texto.\nEsta es la segunda línea.\n\nY un segundo párrafo con acentos y emojis 👋.'),
    run(input) {
      const words = input.match(/\S+/g)?.length ?? 0;
      const chars = [...input].length;
      const paragraphs = input.split(/\n\s*\n/).filter((p) => p.trim()).length;
      const sentences = input.split(/[.!?…]+(?:\s|$)/).filter((p) => p.trim()).length;
      const min = words / 200;
      return [
        tr('Caracteres:             {0}', chars),
        tr('Sin espacios:           {0}', input.replace(/\s/g, '').length),
        tr('Palabras:               {0}', words),
        tr('Frases:                 {0}', sentences),
        tr('Líneas:                 {0}', input ? lines(input).length : 0),
        tr('Párrafos:               {0}', paragraphs),
        `Bytes (UTF-8):          ${new TextEncoder().encode(input).length}`,
        tr('Lectura (200 ppm):      {0}', words ? (min < 1 ? tr('menos de 1 min') : `${Math.ceil(min)} min`) : '–'),
      ].join('\n');
    },
  },
  {
    id: 'text-sorter',
    name: 'Text Sorter',
    desc: tr('Ordena líneas alfabética, natural o aleatoriamente.'),
    category: 'Texto',
    icon: 'A↓',
    sample: tr('banana\nManzana\ncereza\narchivo10\narchivo2\n\nálamo'),
    options: [
      {
        id: 'order',
        label: tr('Orden'),
        type: 'select',
        default: 'asc',
        choices: [
          { value: 'asc', label: 'A → Z' },
          { value: 'desc', label: 'Z → A' },
          { value: 'natural', label: tr('Natural (archivo2 < archivo10)') },
          { value: 'length', label: tr('Por longitud') },
          { value: 'reverse', label: tr('Invertir el orden') },
          { value: 'shuffle', label: tr('Aleatorio') },
        ],
      },
      { id: 'ignoreCase', label: tr('Ignorar mayúsculas'), type: 'checkbox', default: true },
      { id: 'trim', label: tr('Recortar espacios'), type: 'checkbox', default: true },
      { id: 'removeEmpty', label: tr('Quitar líneas vacías'), type: 'checkbox', default: true },
    ],
    run(input, _e, o) {
      let l = lines(input);
      if (o.trim) l = l.map((x) => x.trim());
      if (o.removeEmpty) l = l.filter(Boolean);
      const col = new Intl.Collator(locale(), { sensitivity: o.ignoreCase ? 'base' : 'variant', numeric: o.order === 'natural' });
      switch (o.order) {
        case 'asc':
        case 'natural':
          l.sort(col.compare);
          break;
        case 'desc':
          l.sort((a, b) => col.compare(b, a));
          break;
        case 'length':
          l.sort((a, b) => a.length - b.length || col.compare(a, b));
          break;
        case 'reverse':
          l.reverse();
          break;
        case 'shuffle':
          for (let i = l.length - 1; i > 0; i--) {
            const j = randomInt(i + 1);
            [l[i], l[j]] = [l[j], l[i]];
          }
          break;
      }
      return l.join('\n');
    },
  },
  {
    id: 'dedupe',
    name: 'Duplicate Remover',
    desc: tr('Elimina líneas duplicadas o informa de cuáles se repiten.'),
    category: 'Texto',
    icon: '⊜',
    sample: 'uno\ndos\nUno\ntres\ndos\ndos',
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'remove',
        choices: [
          { value: 'remove', label: tr('Quitar duplicados (conserva la 1.ª)') },
          { value: 'unique', label: tr('Dejar solo las que no se repiten') },
          { value: 'report', label: tr('Informe de repetidas') },
        ],
      },
      { id: 'ignoreCase', label: tr('Ignorar mayúsculas'), type: 'checkbox', default: false },
      { id: 'trim', label: tr('Recortar espacios'), type: 'checkbox', default: true },
    ],
    run(input, _e, o) {
      const l = lines(input).map((x) => (o.trim ? x.trim() : x));
      const key = (x: string) => (o.ignoreCase ? x.toLowerCase() : x);
      const count = new Map<string, number>();
      for (const x of l) count.set(key(x), (count.get(key(x)) ?? 0) + 1);
      if (o.mode === 'unique') return l.filter((x) => count.get(key(x)) === 1).join('\n');
      if (o.mode === 'report') {
        const seen = new Set<string>(),
          out: string[] = [];
        for (const x of l)
          if (count.get(key(x))! > 1 && !seen.has(key(x))) {
            seen.add(key(x));
            out.push(`${count.get(key(x))}×  ${x}`);
          }
        return out.length ? out.join('\n') : tr('✓ No hay líneas repetidas.');
      }
      const seen = new Set<string>();
      return l.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true))).join('\n');
    },
  },
  {
    id: 'line-breaks',
    name: 'Line Break Converter',
    desc: tr('Convierte saltos de línea (LF, CRLF, CR) o une líneas.'),
    category: 'Texto',
    icon: '↵',
    sample: tr('Línea 1\r\nLínea 2\nLínea 3\rLínea 4'),
    options: [
      {
        id: 'to',
        label: tr('Convertir a'),
        type: 'select',
        default: 'lf',
        choices: [
          { value: 'lf', label: 'LF (Linux/macOS)' },
          { value: 'crlf', label: 'CRLF (Windows)' },
          { value: 'cr', label: tr('CR (Mac clásico)') },
          { value: 'space', label: tr('Unir con espacios') },
          { value: 'none', label: tr('Unir sin separador') },
        ],
      },
    ],
    tip: tr('CRLF y CR no se ven en pantalla, pero se conservan al copiar o exportar.'),
    run(input, _e, o) {
      const l = input.split(/\r\n|\r|\n/);
      return l.join({ lf: '\n', crlf: '\r\n', cr: '\r', space: ' ', none: '' }[String(o.to)] ?? '\n');
    },
  },
  {
    id: 'whitespace',
    name: 'Whitespace Cleaner',
    desc: tr('Limpia espacios sobrantes, tabulaciones y líneas vacías.'),
    category: 'Texto',
    icon: '␣',
    sample: tr('   Texto   con   espacios\textra   \n\n\n   y líneas vacías   '),
    options: [
      { id: 'trim', label: tr('Recortar cada línea'), type: 'checkbox', default: true },
      { id: 'collapse', label: tr('Reducir espacios repetidos'), type: 'checkbox', default: true },
      { id: 'removeEmpty', label: tr('Quitar líneas vacías'), type: 'checkbox', default: true },
      { id: 'tabs', label: tr('Tabuladores → espacios'), type: 'checkbox', default: false },
      { id: 'all', label: tr('Quitar TODO el espacio en blanco'), type: 'checkbox', default: false },
    ],
    run(input, _e, o) {
      if (o.all) return input.replace(/\s+/g, '');
      let l = lines(input);
      if (o.tabs) l = l.map((x) => x.replace(/\t/g, '  '));
      if (o.collapse) l = l.map((x) => x.replace(/(\S)[ \t]{2,}/g, '$1 '));
      if (o.trim) l = l.map((x) => x.trim());
      if (o.removeEmpty) l = l.filter((x) => x.trim() !== '');
      return l.join('\n');
    },
  },
  {
    id: 'text-reverser',
    name: 'Text Reverser',
    desc: tr('Invierte caracteres, palabras o líneas.'),
    category: 'Texto',
    icon: '↔',
    sample: tr('Hola mundo\nSegunda línea'),
    options: [
      {
        id: 'mode',
        label: tr('Invertir'),
        type: 'select',
        default: 'chars',
        choices: [
          { value: 'chars', label: tr('Caracteres') },
          { value: 'words', label: tr('Orden de palabras') },
          { value: 'lines', label: tr('Orden de líneas') },
        ],
      },
    ],
    run(input, _e, o) {
      if (o.mode === 'lines') return lines(input).reverse().join('\n');
      if (o.mode === 'words')
        return lines(input)
          .map((l) => l.split(/\s+/).reverse().join(' '))
          .join('\n');
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return lines(input)
        .map((l) =>
          [...seg.segment(l)]
            .map((s) => s.segment)
            .reverse()
            .join(''),
        )
        .join('\n');
    },
  },
  {
    id: 'slug',
    name: 'Slug Generator',
    desc: tr('Convierte títulos en slugs para URLs.'),
    category: 'Texto',
    icon: '-',
    sample: tr('¡Cómo crear una URL amigable! Niño & café'),
    options: [
      {
        id: 'sep',
        label: tr('Separador'),
        type: 'select',
        default: '-',
        choices: [
          { value: '-', label: tr('Guion ( - )') },
          { value: '_', label: tr('Guion bajo ( _ )') },
          { value: '.', label: tr('Punto ( . )') },
        ],
      },
      { id: 'lower', label: tr('Minúsculas'), type: 'checkbox', default: true },
      { id: 'max', label: tr('Longitud máx. (0 = sin límite)'), type: 'number', default: 0, min: 0, max: 200 },
    ],
    run(input, _e, o) {
      const sep = String(o.sep);
      const max = clampInt(o.max, 0, 200, 0);
      return lines(input)
        .map((l) => {
          let s = l.normalize('NFD').replace(/\p{M}/gu, '');
          if (o.lower) s = s.toLowerCase();
          s = s
            .replace(/[^A-Za-z0-9]+/g, sep)
            .split(sep)
            .filter(Boolean)
            .join(sep);
          if (max && s.length > max) s = s.slice(0, max).replace(new RegExp(`\\${sep}+$`), '');
          return s;
        })
        .join('\n');
    },
  },
  {
    id: 'string-escape',
    name: 'String Escape / Unescape',
    desc: tr('Escapa o desescapa texto para JSON, JS, HTML, XML, regex, SQL o CSV.'),
    category: 'Texto',
    icon: '\\"',
    sample: tr('Dijo: "hola"\nLínea 2 con \\ y \'comillas\''),
    options: [
      {
        id: 'format',
        label: tr('Formato'),
        type: 'select',
        default: 'json',
        choices: [
          { value: 'json', label: 'JSON' },
          { value: 'js', label: 'JavaScript' },
          { value: 'html', label: 'HTML' },
          { value: 'xml', label: 'XML' },
          { value: 'regex', label: 'Regex' },
          { value: 'sql', label: 'SQL' },
          { value: 'csv', label: 'CSV' },
        ],
      },
      {
        id: 'mode',
        label: tr('Acción'),
        type: 'select',
        default: 'escape',
        choices: [
          { value: 'escape', label: tr('Escapar') },
          { value: 'unescape', label: tr('Desescapar') },
        ],
      },
    ],
    run(input, _e, o) {
      const f = escapers[String(o.format)];
      return o.mode === 'unescape' ? f.unesc(input) : f.esc(input);
    },
  },
  {
    id: 'text-extractor',
    name: 'Text Extractor',
    desc: tr('Extrae correos, URLs, teléfonos, IPs, números, fechas y más de un texto.'),
    category: 'Texto',
    icon: '⌕',
    sample: tr(
      'Contacto: ana@correo.es y luis.p@ejemplo.com. Web: https://ejemplo.com/ayuda?id=3.\nTel: +34 612 345 678. Servidor 192.168.1.20. Fecha 2026-11-26 #devtools @ana_dev',
    ),
    options: [
      {
        id: 'type',
        label: tr('Extraer'),
        type: 'select',
        default: 'emails',
        choices: [
          { value: 'emails', label: tr('Correos') },
          { value: 'urls', label: 'URLs' },
          { value: 'phones', label: tr('Teléfonos') },
          { value: 'ipv4', label: 'IPv4' },
          { value: 'numbers', label: tr('Números') },
          { value: 'hashtags', label: tr('Hashtags') },
          { value: 'mentions', label: tr('Menciones') },
          { value: 'dates', label: tr('Fechas') },
          { value: 'uuids', label: 'UUIDs' },
        ],
      },
      { id: 'unique', label: tr('Sin repetidos'), type: 'checkbox', default: true },
    ],
    run(input, _e, o) {
      const def = EXTRACT[String(o.type)];
      let found = (input.match(def.re) ?? []).map((m) => (def.clean ? def.clean(m) : m)).filter((m): m is string => !!m);
      if (o.unique) found = [...new Set(found)];
      return found.length ? tr('{0} resultado(s)\n\n{1}', found.length, found.join('\n')) : tr('No se encontró nada de ese tipo.');
    },
  },
];

// ───────────── markdown-tools ─────────────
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

const PAGE_CSS =
  'body{font:15px/1.6 system-ui,sans-serif;padding:16px;color:#1d2332;background:#fff}code{background:#eef;padding:1px 4px;border-radius:4px}pre{background:#f3f4f8;padding:12px;border-radius:8px;overflow:auto}pre code{background:none;padding:0}blockquote{border-left:3px solid #9b8cff;margin:0;padding-left:12px;color:#555}table{border-collapse:collapse}td,th{border:1px solid #ccd;padding:4px 8px}img{max-width:100%}';

const tools2: ToolDef[] = [
  {
    id: 'markdown',
    name: 'Markdown Preview',
    desc: tr('Previsualiza Markdown (GFM: tablas, tareas, tachado) y obtén el HTML saneado.'),
    category: 'Texto',
    icon: 'M↓',
    view: 'html',
    sample: tr(
      '# Hola\n\nEscribe **Markdown** aquí con ~~tachado~~ y `código`.\n\n- [x] Tarea hecha\n- [ ] Tarea pendiente\n\n| Lenguaje | Año |\n|---|---|\n| JavaScript | 1995 |\n\n> Una cita\n\n[Un enlace](https://example.com)',
    ),
    options: [
      {
        id: 'out',
        label: tr('Salida'),
        type: 'select',
        default: 'page',
        choices: [
          { value: 'page', label: tr('Página con estilos') },
          { value: 'fragment', label: tr('Solo el HTML (fragmento)') },
        ],
      },
      { id: 'gfm', label: 'GitHub Flavored Markdown', type: 'checkbox', default: true },
      { id: 'breaks', label: tr('Saltos de línea como <br>'), type: 'checkbox', default: false },
      { id: 'raw', label: tr('Permitir HTML dentro del Markdown'), type: 'checkbox', default: false },
    ],
    tip: tr(
      'Por defecto el HTML escrito dentro del Markdown se muestra como texto y los enlaces javascript: se neutralizan. Si activas «Permitir HTML», revisa el resultado antes de publicarlo.',
    ),
    async run(input, _e, o) {
      const { Marked } = await import('marked');
      const m = new Marked({ gfm: Boolean(o.gfm), breaks: Boolean(o.breaks) });
      m.use({
        ...(o.raw ? {} : { renderer: { html: (t: any) => escapeHtml(String(t.text ?? t.raw ?? '')) } }),
        walkTokens(t: any) {
          if (t.type === 'link' || t.type === 'image') t.href = safeHref(String(t.href ?? ''), t.type === 'image');
        },
      });
      const html = m.parse(input, { async: false }) as string;
      return o.out === 'fragment' ? html.trim() : `<!doctype html><meta charset="utf-8"><style>${PAGE_CSS}</style>${html}`;
    },
  },
  {
    id: 'html-markdown',
    name: 'HTML → Markdown',
    desc: tr('Convierte HTML a Markdown limpio.'),
    category: 'Texto',
    icon: 'H→M',
    sample: tr(
      '<h1>Título</h1>\n<p>Texto con <strong>negrita</strong>, <em>cursiva</em> y un <a href="https://example.com">enlace</a>.</p>\n<ul><li>Uno</li><li>Dos</li></ul>\n<pre><code>const x = 1;</code></pre>',
    ),
    options: [
      {
        id: 'heading',
        label: tr('Títulos'),
        type: 'select',
        default: 'atx',
        choices: [
          { value: 'atx', label: '# ATX' },
          { value: 'setext', label: tr('Subrayados (Setext)') },
        ],
      },
      {
        id: 'bullet',
        label: tr('Viñetas'),
        type: 'select',
        default: '-',
        choices: [
          { value: '-', label: '-' },
          { value: '*', label: '*' },
          { value: '+', label: '+' },
        ],
      },
      {
        id: 'code',
        label: tr('Bloques de código'),
        type: 'select',
        default: 'fenced',
        choices: [
          { value: 'fenced', label: tr('Con ``` (fenced)') },
          { value: 'indented', label: tr('Con sangría') },
        ],
      },
    ],
    tip: tr('Los <script> y <style> se descartan. Las tablas HTML no se convierten a tablas Markdown.'),
    async run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Introduce HTML.'));
      const TD = (await import('turndown')).default as any;
      const td = new TD({ headingStyle: o.heading, bulletListMarker: o.bullet, codeBlockStyle: o.code, emDelimiter: '*' });
      td.remove(['script', 'style']);
      let fence = false;
      return String(td.turndown(input))
        .split('\n')
        .map((l) => {
          if (/^\s*(```|~~~)/.test(l)) fence = !fence;
          return fence ? l : l.replace(/^(\s*)([-*+]|\d+\.)\s{2,}(?=\S)/, '$1$2 ');
        })
        .join('\n')
        .replace(/^\n+|\s+$/g, '');
    },
  },
];

// ───────────── diff-tools ─────────────
const CSS = tr(
  '<style>body{margin:0;font:12px/1.5 ui-monospace,Menlo,monospace;color:#1d2332}.r{white-space:pre-wrap;padding:0 8px;min-height:1.5em}.a{background:#e6ffec}.d{background:#ffebe9}.h{background:#ddf4ff;color:#0550ae}.f{background:#f0f1f5;font-weight:600;padding:4px 8px;border-top:1px solid #d0d4de}.n{display:inline-block;width:34px;color:#8a90a2;text-align:right;margin-right:8px;user-select:none}ins{background:#abf2bc;text-decoration:none}del{background:#ffc1bb}.m{color:#8a90a2}</style>',
);

function previewText(mode: string, out: string): string {
  if (out.startsWith('✓')) return page(`<p style="padding:12px">${escapeHtml(out)}</p>`);
  if (mode === 'words' || mode === 'chars')
    return page(
      CSS +
        `<div class="r">${escapeHtml(out)
          .replace(/\[-([\s\S]*?)-\]/g, '<del>$1</del>')
          .replace(/\{\+([\s\S]*?)\+\}/g, '<ins>$1</ins>')}</div>`,
    );
  return page(
    CSS +
      out
        .split('\n')
        .map((l) => {
          const cls =
            mode === 'patch'
              ? l.startsWith('@@')
                ? 'h'
                : l.startsWith('+') && !l.startsWith('+++')
                  ? 'a'
                  : l.startsWith('-') && !l.startsWith('---')
                    ? 'd'
                    : ''
              : l.startsWith('+ ')
                ? 'a'
                : l.startsWith('- ')
                  ? 'd'
                  : '';
          return `<div class="r ${cls}">${escapeHtml(l) || ' '}</div>`;
        })
        .join(''),
  );
}

const tools3: ToolDef[] = [
  {
    id: 'text-diff',
    name: 'Text Diff',
    desc: tr('Compara dos textos por líneas, palabras o caracteres, o genera un parche unificado.'),
    category: 'Texto',
    icon: '⇄',
    sample: tr('Primera línea\nLínea que cambia\nFin'),
    secondLabel: tr('Segundo texto'),
    secondSample: tr('Primera línea\nLínea cambiada\nFin\nLínea nueva'),
    inputLabel: tr('Texto original'),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'lines',
        choices: [
          { value: 'lines', label: tr('Por líneas') },
          { value: 'words', label: tr('Por palabras') },
          { value: 'chars', label: tr('Por caracteres') },
          { value: 'patch', label: tr('Parche unificado (git apply)') },
        ],
      },
      { id: 'ws', label: tr('Ignorar espacios en blanco'), type: 'checkbox', default: false },
      { id: 'context', label: tr('Contexto (parche)'), type: 'number', default: 3, min: 0, max: 20 },
    ],
    tip: tr('En palabras y caracteres lo borrado se marca [-así-] y lo añadido {+así+}.'),
    preview: (out, _i, _e, o) => previewText(String(o.mode), out),
    cancelable: true,
    async run(input, extra, o, ctx) {
      return callEngine<string>('diff', { a: input, b: extra, mode: String(o.mode), ws: Boolean(o.ws), context: Number(o.context) }, ctx);
    },
  },
  {
    id: 'regex-library',
    name: 'Regex Library',
    desc: tr('Patrones habituales (correo, URL, IP, UUID, semver, DNI…) con ejemplos que sí y que no encajan.'),
    category: 'Texto',
    icon: '.*',
    sample: 'correo',
    inputLabel: tr('Buscar (vacío = todos)'),
    options: [
      {
        id: 'style',
        label: tr('Mostrar como'),
        type: 'select',
        default: 'literal',
        choices: [
          { value: 'literal', label: 'Literal /…/flags' },
          { value: 'string', label: tr('new RegExp("…") (barras escapadas)') },
        ],
      },
    ],
    live: 300,
    hint: tr(
      'Sintaxis de JavaScript. Pruébalos y adáptalos en Regex Tester. Una regex valida la FORMA de un dato, no que exista (un correo, un IBAN o un DNI con formato correcto pueden ser falsos).',
    ),
    async run(input, _e, o) {
      const { format: formatPattern, search: searchPatterns } = await import('../lib/regexlib');
      const found = searchPatterns(input);
      if (!found.length)
        throw new Error(tr('Ningún patrón coincide con «{0}». Prueba con una palabra más corta (correo, ip, fecha, uuid…).', input.trim()));
      const style = o.style === 'string' ? 'string' : 'literal';
      return (
        found
          .map((p) =>
            [
              p.name,
              `  ${formatPattern(p, style)}`,
              `  ${p.desc}`,
              `  ✓ ${p.valid.map((v) => JSON.stringify(v)).join('   ')}`,
              `  ✗ ${p.invalid.map((v) => JSON.stringify(v)).join('   ')}`,
            ].join('\n'),
          )
          .join('\n\n') + (found.length > 1 ? tr('\n\n({0} patrones)', found.length) : '')
      );
    },
  },
];

export default [...tools0, ...tools1, ...tools2, ...tools3] as ToolDef[];
