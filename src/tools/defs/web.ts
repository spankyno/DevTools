import type { ToolDef } from '../types';
import { fromBase64, toBase64, utf8 } from '../lib/bytes';
import { parseColor, toHex } from '../lib/color';
import { escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { checkHtml } from '../lib/htmlcheck';
import { callEngine } from '../lib/engineclient';
import { pl, tr } from '../../i18n/core';

// ───────────── webcode ─────────────
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

function formatHtml(src: string, unit: string): string {
  const tokens = src.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g) ?? [];
  const out: string[] = [];
  let depth = 0;
  for (const raw of tokens) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith('</')) {
      depth = Math.max(0, depth - 1);
      out.push(unit.repeat(depth) + t);
      continue;
    }
    out.push(unit.repeat(depth) + t);
    const m = /^<([a-zA-Z][\w-]*)/.exec(t);
    if (m && !t.endsWith('/>') && !VOID.has(m[1].toLowerCase()) && !t.startsWith('<!')) depth++;
  }
  return out.join('\n');
}

function formatCss(src: string, unit: string): string {
  let out = '',
    depth = 0,
    paren = 0,
    quote = '';
  const nl = () => '\n' + unit.repeat(depth);
  const s = src.replace(/\/\*[\s\S]*?\*\//g, (c) => c); // conserva comentarios
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      out += c;
      if (c === quote && s[i - 1] !== '\\') quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      out += c;
      continue;
    }
    if (c === '(') paren++;
    if (c === ')') paren = Math.max(0, paren - 1);
    if (paren > 0) {
      out += c;
      continue;
    }
    if (c === '{') {
      out = out.trimEnd() + ' {';
      depth++;
      out += nl();
    } else if (c === '}') {
      depth = Math.max(0, depth - 1);
      out = out.trimEnd() + nl() + '}';
      out += depth ? nl() : '\n';
    } else if (c === ';') {
      out += ';' + nl();
    } else if (/\s/.test(c)) {
      if (!/\s$/.test(out)) out += ' ';
    } else out += c;
  }
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const indentOpt = {
  id: 'indent',
  label: tr('Indentación'),
  type: 'select' as const,
  default: '2',
  choices: [
    { value: '2', label: tr('2 espacios') },
    { value: '4', label: tr('4 espacios') },
    { value: 'tab', label: tr('Tabulador') },
  ],
};
const unitOf = (v: unknown) => (v === 'tab' ? '\t' : ' '.repeat(Number(v)));

const tools0: ToolDef[] = [
  {
    id: 'html',
    name: 'HTML Formatter',
    desc: tr('Indenta y ordena código HTML.'),
    category: 'HTML, CSS y JS',
    icon: '</>',
    sample: tr('<main><h1>Hola</h1><p>Ejemplo <b>HTML</b></p><ul><li>Uno</li><li>Dos</li></ul></main>'),
    options: [indentOpt],
    tip: tr('El contenido de <pre>, <script> y <style> no se trata de forma especial: revísalo tras formatear.'),
    run: (input, _e, o) => formatHtml(input, unitOf(o.indent)),
  },
  {
    id: 'css',
    name: 'CSS Formatter',
    desc: tr('Formatea reglas CSS con la indentación que prefieras.'),
    category: 'HTML, CSS y JS',
    icon: '#',
    sample:
      'body{margin:0;color:#222}.card{padding:1rem;background:url(data:image/png;base64,AAAA)}@media(min-width:600px){.card{padding:2rem}}',
    options: [indentOpt],
    run: (input, _e, o) => formatCss(input, unitOf(o.indent)),
  },
  {
    id: 'preview',
    name: 'HTML Live Preview',
    desc: tr('Previsualiza HTML en un iframe aislado.'),
    category: 'HTML, CSS y JS',
    icon: '▣',
    view: 'html',
    sample: tr('<h1>Hola, mundo</h1><p>Vista previa HTML local.</p>'),
    hint: tr('La vista previa está aislada (sandbox): los scripts no se ejecutan.'),
    run: (input) => input,
  },
];

// ───────────── web-tools ─────────────
const SAMPLE_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGPQO9kFRAwQCgAougYF3mOgMgAAAABJRU5ErkJggg==';
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const nz = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : d);
const kb = (n: number) =>
  n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB (${n} bytes)` : `${(n / 1048576).toFixed(2)} MB (${n} bytes)`;

function sniffMime(b: Uint8Array): string | null {
  const s = (a: number, n: number) => String.fromCharCode(...b.subarray(a, a + n));
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (s(0, 3) === 'GIF') return 'image/gif';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (s(4, 8) === 'ftypavif') return 'image/avif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return null;
}
function readDims(b: Uint8Array, mime: string): [number, number] | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    if (mime === 'image/png') return [dv.getUint32(16), dv.getUint32(20)];
    if (mime === 'image/gif') return [dv.getUint16(6, true), dv.getUint16(8, true)];
    if (mime === 'image/bmp') return [dv.getInt32(18, true), Math.abs(dv.getInt32(22, true))];
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) {
          i++;
          continue;
        }
        const m = b[i + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
          i += 2;
          continue;
        }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [dv.getUint16(i + 7), dv.getUint16(i + 5)];
        i += 2 + dv.getUint16(i + 2);
      }
    }
  } catch {
    /* archivo truncado */
  }
  return null;
}
function browserDims(uri: string): Promise<[number, number] | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res([im.naturalWidth, im.naturalHeight]);
    im.onerror = () => res(null);
    im.src = uri;
  });
}
async function describeImage(bytes: Uint8Array, mimeHint: string, name?: string): Promise<string> {
  const mime = sniffMime(bytes) ?? (mimeHint.startsWith('image/') ? mimeHint : 'application/octet-stream');
  const uri = `data:${mime};base64,${toBase64(bytes)}`;
  const dims = readDims(bytes, mime) ?? (await browserDims(uri));
  const out = [
    ...(name ? [tr('Archivo:       {0}', name)] : []),
    tr('Tipo:          {0}', mime),
    tr('Tamaño:        {0}', kb(bytes.length)),
    dims
      ? tr(
          'Dimensiones:   {0} × {1} px  (proporción {2}:{3})',
          dims[0],
          dims[1],
          dims[0] / gcd(dims[0], dims[1]),
          dims[1] / gcd(dims[0], dims[1]),
        )
      : tr('Dimensiones:   no se pudieron leer'),
    tr('Base64:        {0} caracteres (≈ +33 % sobre el archivo)', uri.length - uri.indexOf(',') - 1),
    '',
  ];
  if (bytes.length > 750_000)
    out.push(tr('Data URI omitido: el archivo supera ~750 KB y el texto sería enorme. Usa un archivo más pequeño.'));
  else out.push('Data URI:', uri);
  return out.join('\n');
}
const tinyPage = (out: string) => {
  const u = /data:image\/[^\s]+/.exec(out)?.[0];
  return page(
    u
      ? `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px"><img style="max-width:90%;max-height:90%;image-rendering:pixelated" src="${u}"></div>`
      : '',
  );
};

const tools1: ToolDef[] = [
  {
    id: 'svg-placeholder',
    name: 'SVG Placeholder Generator',
    desc: tr('Genera imágenes de relleno SVG con las dimensiones y colores que quieras.'),
    category: 'HTML, CSS y JS',
    icon: '▨',
    sample: '',
    noInput: true,
    options: [
      { id: 'w', label: tr('Ancho'), type: 'number', default: 600, min: 1, max: 4000 },
      { id: 'h', label: tr('Alto'), type: 'number', default: 400, min: 1, max: 4000 },
      { id: 'bg', label: tr('Fondo'), type: 'text', default: '#cccccc' },
      { id: 'fg', label: tr('Texto'), type: 'text', default: '#555555' },
      { id: 'text', label: tr('Texto (vacío = medidas)'), type: 'text', default: '' },
    ],
    preview: (out) =>
      page(
        `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa">${out.replace('<svg ', '<svg style="max-width:95%;max-height:95%;height:auto" ')}</div>`,
      ),
    run(_i, _e, o) {
      const w = nz(o.w, 600),
        h = nz(o.h, 400),
        bg = toHex(parseColor(String(o.bg))),
        fg = toHex(parseColor(String(o.fg)));
      const text = escapeHtml(String(o.text).trim() || `${w}×${h}`);
      const fs = Math.max(10, Math.round(Math.min(w, h) / 6));
      return tr(
        '<svg xmlns="http://www.w3.org/2000/svg" width="{0}" height="{1}" viewBox="0 0 {2} {3}">\n  <rect width="100%" height="100%" fill="{4}"/>\n  <text x="50%" y="50%" fill="{5}" font-family="system-ui, sans-serif" font-size="{6}" text-anchor="middle" dominant-baseline="central">{7}</text>\n</svg>',
        w,
        h,
        w,
        h,
        bg,
        fg,
        fs,
        text,
      );
    },
  },
  {
    id: 'svg-datauri',
    name: 'SVG to Data URI',
    desc: tr('Convierte SVG a Data URI optimizado (o Base64) para usar en CSS o <img>.'),
    category: 'HTML, CSS y JS',
    icon: 'svg',
    sample:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#7565ff"/></svg>',
    options: [
      {
        id: 'mode',
        label: tr('Codificación'),
        type: 'select',
        default: 'utf8',
        choices: [
          { value: 'utf8', label: tr('URL-encoded (más corto)') },
          { value: 'base64', label: 'Base64' },
        ],
      },
    ],
    preview: (out) => {
      const u = /data:image\/svg\+xml[^"\s)]+/.exec(out)?.[0];
      return page(
        u
          ? `<div style="height:100vh;display:flex;align-items:center;justify-content:center"><img style="max-width:80%;max-height:80%" src="${escapeHtml(u)}"></div>`
          : '',
      );
    },
    run(input, _e, o) {
      let svg = input
        .trim()
        .replace(/^<\?xml[^>]*\?>\s*/i, '')
        .replace(/<!--[\s\S]*?-->/g, '');
      if (!/^<svg[\s>]/i.test(svg)) throw new Error(tr('La entrada debe empezar por <svg …>.'));
      if (!/<svg[^>]*\sxmlns=/i.test(svg)) svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
      svg = svg.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ');
      const uri =
        o.mode === 'base64'
          ? `data:image/svg+xml;base64,${toBase64(utf8(svg))}`
          : 'data:image/svg+xml,' +
            svg
              .replace(/"/g, "'")
              .replace(/%/g, '%25')
              .replace(/#/g, '%23')
              .replace(/\{/g, '%7B')
              .replace(/\}/g, '%7D')
              .replace(/</g, '%3C')
              .replace(/>/g, '%3E');
      return `${uri}\n\nCSS:\nbackground-image: url("${uri}");\n\nHTML:\n<img src="${uri}" alt="">`;
    },
  },
  {
    id: 'image-tool',
    name: 'Image Base64 & Dimensions',
    desc: tr('Convierte una imagen a Data URI y muestra su tipo, tamaño y dimensiones.'),
    category: 'HTML, CSS y JS',
    icon: '🖼',
    sample: SAMPLE_PNG,
    inputLabel: tr('Data URI o Base64 de una imagen (o usa el botón para elegir un archivo)'),
    fileInput: { label: tr('Elegir imagen…'), accept: 'image/*' },
    preview: tinyPage,
    hint: tr('La imagen se procesa en tu navegador; no se sube a ningún servidor.'),
    async run(input) {
      const t = input.trim();
      const m = /^data:([\w.+/-]+)?(?:;[\w=.-]+)*;base64,([\s\S]*)$/i.exec(t);
      const b64 = m ? m[2] : t;
      if (!/^[A-Za-z0-9+/_=\s-]{16,}$/.test(b64)) throw new Error(tr('Pega un Data URI de imagen (data:image/png;base64,…) o su Base64.'));
      return describeImage(fromBase64(b64), m?.[1] ?? '');
    },
    async runFile(file) {
      return describeImage(new Uint8Array(await file.arrayBuffer()), file.type, file.name);
    },
  },
  {
    id: 'data-uri',
    name: 'Data URI Generator',
    desc: tr('Convierte texto o cualquier archivo en un Data URI.'),
    category: 'HTML, CSS y JS',
    icon: 'data:',
    sample: tr('<h1>Hola</h1>'),
    options: [
      {
        id: 'mime',
        label: tr('Tipo MIME'),
        type: 'select',
        default: 'text/html',
        choices: ['text/plain', 'text/html', 'text/css', 'text/javascript', 'application/json', 'image/svg+xml'].map((v) => ({
          value: v,
          label: v,
        })),
      },
      { id: 'b64', label: 'Base64', type: 'checkbox', default: false },
    ],
    fileInput: { label: tr('Elegir archivo…') },
    hint: tr('Los Data URI inflan el tamaño (Base64 ≈ +33 %): úsalos solo para recursos pequeños.'),
    run(input, _e, o) {
      const mime = String(o.mime);
      return o.b64 ? `data:${mime};base64,${toBase64(utf8(input))}` : `data:${mime};charset=utf-8,${encodeURIComponent(input)}`;
    },
    async runFile(file) {
      if (file.size > 750_000) throw new Error(tr('El archivo supera ~750 KB; el Data URI sería demasiado grande para mostrarlo.'));
      return `data:${file.type || 'application/octet-stream'};base64,${toBase64(new Uint8Array(await file.arrayBuffer()))}`;
    },
  },
  {
    id: 'meta-tags',
    name: 'Meta Tags Generator',
    desc: tr('Genera etiquetas SEO, Open Graph y Twitter Card.'),
    category: 'HTML, CSS y JS',
    icon: '<m>',
    sample: tr(
      'titulo: DevTools Toolbox – utilidades para desarrolladores\ndescripcion: Más de 100 herramientas gratuitas que funcionan en tu navegador, sin enviar tus datos.\nurl: https://devtools.ejemplo.com/\nimagen: https://devtools.ejemplo.com/og.png\nsitio: DevTools Toolbox\ntwitter: @devtools\nidioma: es\ncolor: #7565ff\nrobots: index, follow',
    ),
    inputLabel: tr('Datos (clave: valor). Claves: titulo, descripcion, url, imagen, sitio, twitter, idioma, color, robots, autor, tipo'),
    run(input) {
      const d: Record<string, string> = {};
      for (const l of input.split(/\r?\n/)) {
        const i = l.indexOf(':');
        if (i > 0) d[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim();
      }
      // Claves en inglés (la ayuda en inglés las anuncia) o en español: se unifican a las españolas.
      const alias: Record<string, string> = {
        title: 'titulo',
        description: 'descripcion',
        image: 'imagen',
        site: 'sitio',
        lang: 'idioma',
        author: 'autor',
        type: 'tipo',
      };
      for (const [en, es] of Object.entries(alias)) if (d[en] && !d[es]) d[es] = d[en];
      if (!d.titulo) throw new Error(tr('Falta «titulo: …».'));
      const e = escapeHtml,
        t: string[] = [],
        warn: string[] = [];
      t.push(
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>${e(d.titulo)}</title>`,
      );
      if (d.descripcion) t.push(`<meta name="description" content="${e(d.descripcion)}">`);
      if (d.autor) t.push(`<meta name="author" content="${e(d.autor)}">`);
      if (d.robots) t.push(`<meta name="robots" content="${e(d.robots)}">`);
      if (d.color) t.push(`<meta name="theme-color" content="${e(d.color)}">`);
      if (d.url) t.push(`<link rel="canonical" href="${e(d.url)}">`);
      t.push(
        '',
        '<!-- Open Graph -->',
        `<meta property="og:type" content="${e(d.tipo || 'website')}">`,
        `<meta property="og:title" content="${e(d.titulo)}">`,
      );
      if (d.descripcion) t.push(`<meta property="og:description" content="${e(d.descripcion)}">`);
      if (d.url) t.push(`<meta property="og:url" content="${e(d.url)}">`);
      if (d.imagen) t.push(`<meta property="og:image" content="${e(d.imagen)}">`);
      if (d.sitio) t.push(`<meta property="og:site_name" content="${e(d.sitio)}">`);
      if (d.idioma) t.push(`<meta property="og:locale" content="${e(d.idioma)}">`);
      t.push(
        '',
        '<!-- Twitter Card -->',
        `<meta name="twitter:card" content="${d.imagen ? 'summary_large_image' : 'summary'}">`,
        `<meta name="twitter:title" content="${e(d.titulo)}">`,
      );
      if (d.descripcion) t.push(`<meta name="twitter:description" content="${e(d.descripcion)}">`);
      if (d.imagen) t.push(`<meta name="twitter:image" content="${e(d.imagen)}">`);
      if (d.twitter) t.push(`<meta name="twitter:site" content="${e(d.twitter)}">`);
      if (d.titulo.length > 60) warn.push(tr('El título tiene {0} caracteres: Google suele cortarlo a ~60.', d.titulo.length));
      if (!d.descripcion) warn.push(tr('Falta la descripción (recomendada, ~120–160 caracteres).'));
      else if (d.descripcion.length > 160)
        warn.push(tr('La descripción tiene {0} caracteres: se suele cortar a ~160.', d.descripcion.length));
      if (!d.imagen) warn.push(tr('Sin imagen: las vistas previas al compartir serán pobres.'));
      if (d.url && !/^https:\/\//.test(d.url)) warn.push(tr('La URL canónica debería ser absoluta y con https.'));
      return t.join('\n') + (warn.length ? `\n\n<!-- ⚠ ${warn.join(' · ')} -->` : '');
    },
  },
];

// ───────────── code-pro ─────────────
/* eslint-disable @typescript-eslint/no-explicit-any */

const CONSOLE_JS = tr(
  "(function(){var out=document.getElementById('out');function fmt(v){if(typeof v==='string')return v;if(v instanceof Error)return v.stack||v.message;try{return JSON.stringify(v,null,2)}catch(e){return String(v)}}\nfunction log(l,a){var d=document.createElement('div');d.className=l;d.textContent=a.map(fmt).join(' ');out.appendChild(d)}\n['log','info','warn','error','debug'].forEach(function(l){var o=console[l];console[l]=function(){log(l,[].slice.call(arguments));o.apply(console,arguments)}});\nwindow.addEventListener('error',function(e){log('error',[e.message+(e.lineno?' (línea '+e.lineno+')':'')])});\nwindow.addEventListener('unhandledrejection',function(e){log('error',['Promesa rechazada: '+(e.reason&&e.reason.message||e.reason)])});})();",
);

// ---------- Especificidad ----------
type Spec = [number, number, number];

const add = (x: Spec, y: Spec): Spec => [x[0] + y[0], x[1] + y[1], x[2] + y[2]];

const cmp = (x: Spec, y: Spec) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];

function minifyCss(src: string): string {
  // Acumular en un array y recordar el último carácter emitido: concatenar
  // sobre un string creciente y mirar slice(-1) en cada espacio es cuadrático
  // con entradas grandes (300 KB tardaban segundos).
  const parts: string[] = [];
  let prev = '',
    paren = 0,
    quote = '',
    space = false,
    segFirst = '';
  const blocks: boolean[] = []; // true = bloque de at-regla (@media…), false = bloque de declaraciones
  const stick = '{};,>~+';
  const emit = (tok: string) => {
    if (!tok) return;
    parts.push(tok);
    prev = tok[tok.length - 1];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      emit(c);
      if (c === '\\') emit(src[++i] ?? '');
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      if (src[i + 2] === '!') {
        if (!segFirst) segFirst = '/';
        emit(src.slice(i, stop));
      }
      i = stop - 1;
      continue;
    }
    if (c === '"' || c === "'") {
      if (space && prev && !stick.includes(prev) && prev !== ':') emit(' ');
      space = false;
      quote = c;
      if (!segFirst) segFirst = c;
      emit(c);
      continue;
    }
    if (/\s/.test(c)) {
      space = true;
      continue;
    }
    if (c === '(') paren++;
    if (c === ')') paren = Math.max(0, paren - 1);
    if (space && prev) {
      const inDecl = blocks.length > 0 && !blocks[blocks.length - 1];
      const tight =
        (paren > 0 && prev === ':') ||
        (paren === 0 && (stick.includes(c) || stick.includes(prev) || prev === ':' || prev === ',' || (inDecl && c === ':')));
      if (!tight && !(paren > 0 && (c === ')' || prev === '('))) emit(' ');
    }
    space = false;
    if (paren === 0) {
      if (c === '{') {
        blocks.push(segFirst === '@');
        segFirst = '';
      } else if (c === '}') {
        blocks.pop();
        segFirst = '';
      } else if (c === ';') segFirst = '';
    }
    if (!segFirst && c !== '{' && c !== '}' && c !== ';') segFirst = c;
    emit(c);
  }
  return parts.join('').replace(/;}/g, '}').trim();
}

function specificity(sel: string): Spec {
  let s = sel.replace(/"[^"]*"|'[^']*'/g, '""');
  let total: Spec = [0, 0, 0];
  const fn = /:(not|is|matches|where|has|nth-child|nth-last-child)\(/i;
  for (let m = fn.exec(s); m; m = fn.exec(s)) {
    const start = m.index + m[0].length;
    let depth = 1,
      i = start;
    while (i < s.length && depth) {
      if (s[i] === '(') depth++;
      if (s[i] === ')') depth--;
      i++;
    }
    const arg = s.slice(start, i - 1),
      name = m[1].toLowerCase();
    const maxOf = (list: string[]): Spec => list.map(specificity).reduce((a, b) => (cmp(a, b) >= 0 ? a : b), [0, 0, 0] as Spec);
    if (name === 'where') {
      /* especificidad 0 */
    } else if (name.startsWith('nth')) {
      total = add(total, [0, 1, 0]);
      const of = /\sof\s(.+)$/i.exec(arg);
      if (of) total = add(total, maxOf(splitTop(of[1])));
    } else total = add(total, maxOf(splitTop(arg)));
    s = s.slice(0, m.index) + ' ' + s.slice(i);
  }
  let [a, b, c] = total;
  s = s
    .replace(/:(?!:)[\w-]+\([^)]*\)/g, () => {
      b++;
      return ' ';
    })
    .replace(/\[[^\]]*\]/g, () => {
      b++;
      return ' ';
    })
    .replace(/::[\w-]+/g, () => {
      c++;
      return ' ';
    })
    .replace(/:(before|after|first-line|first-letter)\b/gi, () => {
      c++;
      return ' ';
    })
    .replace(/:[\w-]+/g, () => {
      b++;
      return ' ';
    })
    .replace(/#[\w-]+/g, () => {
      a++;
      return ' ';
    })
    .replace(/\.[\w-]+/g, () => {
      b++;
      return ' ';
    })
    .replace(/(^|[\s>+~|])([a-zA-Z][\w-]*)/g, (_m, p: string) => {
      c++;
      return p + ' ';
    });
  return [a, b, c];
}

function splitTop(s: string): string[] {
  const out: string[] = [];
  let d = 0,
    cur = '';
  for (const c of s) {
    if (c === '(' || c === '[') d++;
    if (c === ')' || c === ']') d--;
    if (c === ',' && d === 0) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

const tools2: ToolDef[] = [
  {
    id: 'code-format',
    name: 'Code Formatter (Prettier)',
    desc: tr('Formatea JavaScript, TypeScript, JSON, CSS/SCSS/Less, HTML, Markdown y YAML con Prettier.'),
    category: 'HTML, CSS y JS',
    icon: '{ ;}',
    sample: tr(
      'const saludo=(nombre)=>{if(!nombre){return "Hola"}\nreturn `Hola, ${nombre}!`}\nfunction suma(a,b){return a+b}\nconsole.log(saludo("Ana"),suma(1,2))',
    ),
    options: [
      {
        id: 'lang',
        label: tr('Lenguaje'),
        type: 'select',
        default: 'javascript',
        choices: [
          { value: 'javascript', label: 'JavaScript / JSX' },
          { value: 'typescript', label: 'TypeScript' },
          { value: 'json', label: 'JSON' },
          { value: 'css', label: 'CSS' },
          { value: 'scss', label: 'SCSS' },
          { value: 'less', label: 'Less' },
          { value: 'html', label: 'HTML' },
          { value: 'markdown', label: 'Markdown' },
          { value: 'yaml', label: 'YAML' },
        ],
      },
      {
        id: 'tab',
        label: tr('Indentación'),
        type: 'select',
        default: '2',
        choices: [
          { value: '2', label: tr('2 espacios') },
          { value: '4', label: tr('4 espacios') },
          { value: 'tab', label: tr('Tabulador') },
        ],
      },
      { id: 'width', label: tr('Ancho máx.'), type: 'number', default: 80, min: 20, max: 200 },
      { id: 'semi', label: tr('Punto y coma'), type: 'checkbox', default: true },
      { id: 'single', label: tr('Comillas simples'), type: 'checkbox', default: false },
      {
        id: 'comma',
        label: tr('Comas finales'),
        type: 'select',
        default: 'all',
        choices: [
          { value: 'all', label: tr('Todas') },
          { value: 'es5', label: 'ES5' },
          { value: 'none', label: tr('Ninguna') },
        ],
      },
    ],
    hint: tr(
      'La primera vez se descarga Prettier (y el plugin del lenguaje elegido; TypeScript pesa varios MB). El código no se ejecuta ni se envía a ningún sitio. Se procesa en segundo plano: si tarda más de 10 s se cancela sin bloquear la página.',
    ),
    cancelable: true,
    async run(input, _e, o, ctx) {
      if (!input.trim()) throw new Error(tr('Introduce código.'));
      return callEngine<string>(
        'prettier',
        {
          input,
          lang: String(o.lang),
          tab: o.tab === 'tab' ? 'tab' : Number(o.tab),
          width: Number(o.width),
          semi: Boolean(o.semi),
          single: Boolean(o.single),
          comma: String(o.comma),
        },
        ctx,
      );
    },
  },
  {
    id: 'js-minify',
    name: 'JavaScript Minifier (Terser)',
    desc: tr('Minifica JavaScript: comprime y acorta nombres con Terser.'),
    category: 'HTML, CSS y JS',
    icon: 'min',
    sample: tr(
      'function calcularTotal(precios, descuento) {\n  // suma todos los precios\n  let total = 0;\n  for (const precio of precios) {\n    total += precio;\n  }\n  return total - total * descuento;\n}\nconsole.log(calcularTotal([10, 20, 30], 0.1));',
    ),
    options: [
      { id: 'mangle', label: tr('Acortar nombres'), type: 'checkbox', default: true },
      { id: 'compress', label: tr('Comprimir'), type: 'checkbox', default: true },
      { id: 'toplevel', label: tr('Acortar también nombres globales'), type: 'checkbox', default: false },
      {
        id: 'comments',
        label: tr('Comentarios'),
        type: 'select',
        default: 'some',
        choices: [
          { value: 'some', label: tr('Solo licencias (/*! … */)') },
          { value: 'none', label: tr('Ninguno') },
          { value: 'all', label: tr('Todos') },
        ],
      },
    ],
    hint: tr(
      'La primera vez se descarga Terser. «Acortar nombres globales» puede romper código que otras partes de la página llaman por su nombre.',
    ),
    cancelable: true,
    async run(input, _e, o, ctx) {
      if (!input.trim()) throw new Error(tr('Introduce código JavaScript.'));
      return callEngine<string>(
        'terser',
        { input, compress: Boolean(o.compress), mangle: Boolean(o.mangle), toplevel: Boolean(o.toplevel), comments: String(o.comments) },
        ctx,
      );
    },
  },
  {
    id: 'html-validator',
    name: 'HTML Validator',
    desc: tr('Busca errores de HTML: etiquetas sin cerrar, ids duplicados, imágenes sin alt, anidación incorrecta…'),
    category: 'HTML, CSS y JS',
    icon: '</✓>',
    sample: tr(
      '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n</head>\n<body>\n  <h1>Título</h1>\n  <h3>Salto de nivel</h3>\n  <p>Un párrafo <div>con un bloque dentro</div></p>\n  <img src="foto.png">\n  <a>sin enlace</a>\n  <ul><li>Uno<li>Dos</ul>\n  <div id="a"><span>sin cerrar</div>\n  <div id="a"></div>\n  <center>obsoleto</center>\n</body>\n</html>',
    ),
    options: [
      {
        id: 'mode',
        label: tr('Entrada'),
        type: 'select',
        default: 'document',
        choices: [
          { value: 'document', label: tr('Documento completo') },
          { value: 'fragment', label: tr('Fragmento') },
        ],
      },
      { id: 'hints', label: tr('Mostrar sugerencias'), type: 'checkbox', default: true },
    ],
    tip: tr(
      'No es un validador oficial del W3C: revisa los errores más habituales de estructura, accesibilidad y buenas prácticas. Todo se analiza en tu navegador.',
    ),
    run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Introduce HTML.'));
      const issues = checkHtml(input, { fragment: o.mode === 'fragment', hints: Boolean(o.hints) });
      if (!issues.length) return tr('✓ No se encontraron problemas.');
      const c = (l: string) => issues.filter((i) => i.level === l).length;
      const sym = { error: tr('ERROR '), warn: tr('AVISO '), info: tr('SUGER.') } as const;
      return [
        `${c('error') ? '✗' : '⚠'} ${tr('{0} {1}, {2} {3}, {4} {5}', c('error'), pl(c('error'), 'error', 'errores'), c('warn'), pl(c('warn'), 'aviso', 'avisos'), c('info'), pl(c('info'), 'sugerencia', 'sugerencias'))}`,
        '',
        ...issues.map((i) => `${`${i.line}:${i.col}`.padEnd(7)} ${sym[i.level]}  ${i.msg}`),
      ].join('\n');
    },
  },
  {
    id: 'js-playground',
    name: 'JavaScript Playground',
    desc: tr('Ejecuta JavaScript en un iframe aislado y ve la salida de la consola.'),
    category: 'HTML, CSS y JS',
    icon: '▶',
    view: 'sandbox',
    runLabel: tr('Ejecutar código'),
    sample: tr(
      'const numeros = [1, 2, 3, 4, 5];\nconst cuadrados = numeros.map((n) => n ** 2);\nconsole.log("Cuadrados:", cuadrados);\nconsole.warn("Esto es un aviso");\n\nconst datos = await Promise.resolve({ ok: true });\nconsole.log(datos);\ndocument.getElementById("app").textContent = "Suma: " + numeros.reduce((a, b) => a + b);',
    ),
    inputLabel: tr('JavaScript (módulo: admite await y import de URLs si activas la red)'),
    secondLabel: tr('HTML (opcional, se muestra encima de la consola)'),
    secondSample: tr('<div id="app" style="font:16px system-ui"></div>'),
    options: [{ id: 'network', label: tr('Permitir red (fetch, import de URLs, imágenes remotas)'), type: 'checkbox', default: false }],
    hint: tr(
      'El código se ejecuta en un iframe aislado (sandbox): sin acceso a esta página, a tus cookies ni a tu almacenamiento, y con la red bloqueada salvo que la actives. Un bucle infinito puede congelar la pestaña: ciérrala si ocurre. «Exportar» descarga una página HTML autónoma.',
    ),
    run(input, extra, o) {
      if (!input.trim() && !extra.trim()) throw new Error(tr('Escribe código o HTML.'));
      const csp = o.network
        ? tr("default-src * data: blob: 'unsafe-inline'")
        : tr("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:");
      // «</script» cerraría la etiqueta y «<!--» altera el análisis del HTML: se neutralizan (en cadenas y regex valen igual).
      const code = input.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
      return tr(
        '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{0}">\n<style>body{margin:0;font:13px system-ui,sans-serif}#stage{padding:10px}#c{border-top:1px solid #ccd;background:#f6f7fb;font:12px ui-monospace,Menlo,monospace}#c b{display:block;padding:3px 10px;background:#e8eaf3;color:#555}#out div{white-space:pre-wrap;padding:2px 10px;border-bottom:1px solid #e3e5ee}.warn{background:#fff8e1}.error{background:#ffebee;color:#b71c1c}</style>\n<div id="stage">{1}</div><div id="c"><b>Consola</b><div id="out"></div></div>\n<script>{2}</script>\n<script type="module">{3}</script>',
        csp,
        extra,
        CONSOLE_JS,
        code,
      );
    },
  },
  {
    id: 'svg-optimize',
    name: 'SVG Optimizer (SVGO)',
    desc: tr('Reduce el tamaño de un SVG: limpia metadatos, simplifica trazados y redondea números.'),
    category: 'HTML, CSS y JS',
    icon: 'svg↓',
    sample: tr(
      '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generado por un editor -->\n<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">\n  <metadata>datos del editor</metadata>\n  <g id="capa-1">\n    <circle cx="24.000" cy="24.000" r="20.000" fill="#FF0000" stroke="none"/>\n    <path d="M 14.00000 24.00000 L 22.00000 32.00000 L 34.00000 16.00000" fill="none" stroke="#FFFFFF" stroke-width="4.0"/>\n  </g>\n</svg>',
    ),
    options: [
      { id: 'precision', label: tr('Decimales'), type: 'number', default: 3, min: 0, max: 8 },
      { id: 'multipass', label: tr('Varias pasadas'), type: 'checkbox', default: true },
      { id: 'scripts', label: tr('Eliminar <script>'), type: 'checkbox', default: true },
      { id: 'keepIds', label: tr('Conservar ids'), type: 'checkbox', default: false },
      { id: 'dims', label: tr('Quitar width/height (usa viewBox)'), type: 'checkbox', default: false },
      { id: 'pretty', label: tr('Legible (con sangría)'), type: 'checkbox', default: false },
    ],
    export: { ext: 'svg', mime: 'image/svg+xml' },
    preview: (out) =>
      page(
        `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa">${out.replace(/^<svg /, '<svg style="max-width:80%;max-height:80%" ')}</div>`,
      ),
    hint: tr(
      'La primera vez se descarga SVGO. El SVG se procesa en tu navegador; los scripts de un SVG ajeno no se ejecutan en la vista previa (aislada).',
    ),
    cancelable: true,
    async run(input, _e, o, ctx) {
      if (!/<svg[\s>]/i.test(input)) throw new Error(tr('La entrada debe contener un elemento <svg>.'));
      return callEngine<string>(
        'svgo',
        {
          input,
          keepIds: Boolean(o.keepIds),
          scripts: Boolean(o.scripts),
          dims: Boolean(o.dims),
          multipass: Boolean(o.multipass),
          precision: Number(o.precision),
          pretty: Boolean(o.pretty),
        },
        ctx,
      );
    },
  },
  {
    id: 'css-minify',
    name: 'CSS Minifier',
    desc: tr('Minifica CSS: quita comentarios y espacios innecesarios.'),
    category: 'HTML, CSS y JS',
    icon: '⇲',
    sample:
      '/* Tarjeta */\n.card {\n  padding: 1rem 2rem;\n  background: url("a b.png");\n  width: calc(100% - 2rem);\n}\n\n.card > a:hover { color: red; }',
    tip: tr('Conserva los comentarios /*! … */, los strings y los espacios dentro de calc().'),
    run: (input) => {
      const out = minifyCss(input);
      return (
        out +
        (input.length ? `\n\n/* ${input.length} → ${out.length} bytes (−${Math.round((1 - out.length / input.length) * 100)} %) */` : '')
      );
    },
  },
  {
    id: 'selector-tester',
    name: 'CSS Selector Tester',
    desc: tr('Prueba un selector CSS contra un fragmento HTML.'),
    category: 'HTML, CSS y JS',
    icon: '⌖',
    browserOnly: true,
    sample: 'ul > li.activo',
    inputLabel: tr('Selector CSS'),
    secondLabel: 'HTML',
    secondSample: '<ul>\n  <li class="activo">Uno</li>\n  <li>Dos</li>\n  <li class="activo">Tres</li>\n</ul>',
    run(input, extra) {
      const doc = new DOMParser().parseFromString(extra, 'text/html');
      let list: NodeListOf<Element>;
      try {
        list = doc.querySelectorAll(input.trim());
      } catch {
        throw new Error(tr('Selector CSS no válido.'));
      }
      if (!list.length) return tr('0 coincidencias.');
      return (
        tr('{0} coincidencia(s)\n\n', list.length) +
        [...list]
          .slice(0, 50)
          .map((e, i) => `${i + 1}. ${e.outerHTML.replace(/\s+/g, ' ').slice(0, 140)}`)
          .join('\n') +
        (list.length > 50 ? '\n…' : '')
      );
    },
  },
  {
    id: 'specificity',
    name: 'CSS Specificity Calculator',
    desc: tr('Calcula la especificidad (a, b, c) de selectores CSS.'),
    category: 'HTML, CSS y JS',
    icon: '#.:',
    sample: '#nav .item:hover > a::before\nul li a\n:where(#a) p\n.btn:not(.disabled, #x)\na:nth-child(2n+1 of .x)',
    tip: tr(
      'a = ids · b = clases, atributos y pseudoclases · c = elementos y pseudoelementos. :where() vale 0; :is() y :not() toman el argumento más específico.',
    ),
    run(input) {
      const sels = input.split(/\r?\n/).flatMap(splitTop);
      if (!sels.length) throw new Error(tr('Escribe uno o más selectores.'));
      const rows = sels.map((s) => ({ s, v: specificity(s) }));
      const best = rows.reduce((a, b) => (cmp(b.v, a.v) > 0 ? b : a));
      return [
        ...rows.map(({ s, v }) => `(${v.join(', ')})  ${String(v[0] * 100 + v[1] * 10 + v[2]).padStart(3)}  ${s}`),
        '',
        rows.length > 1 ? `Gana: ${best.s}  (${best.v.join(', ')})` : '',
        tr('(La columna central es solo orientativa: la comparación real es por columnas, de izquierda a derecha.)'),
      ]
        .filter((x, i, a) => x || a[i - 1])
        .join('\n');
    },
  },
];

export default [...tools0, ...tools1, ...tools2] as ToolDef[];
