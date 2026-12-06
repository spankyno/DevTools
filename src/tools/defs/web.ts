import type { ToolDef } from '../types';
import { fromBase64, toBase64, utf8 } from '../lib/bytes';
import { parseColor, toHex } from '../lib/color';
import { escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { checkHtml } from '../lib/htmlcheck';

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
  label: 'Indentación',
  type: 'select' as const,
  default: '2',
  choices: [
    { value: '2', label: '2 espacios' },
    { value: '4', label: '4 espacios' },
    { value: 'tab', label: 'Tabulador' },
  ],
};
const unitOf = (v: unknown) => (v === 'tab' ? '\t' : ' '.repeat(Number(v)));

const tools0: ToolDef[] = [
  {
    id: 'html',
    name: 'HTML Formatter',
    desc: 'Indenta y ordena código HTML.',
    category: 'HTML, CSS y JS',
    icon: '</>',
    sample: '<main><h1>Hola</h1><p>Ejemplo <b>HTML</b></p><ul><li>Uno</li><li>Dos</li></ul></main>',
    options: [indentOpt],
    tip: 'El contenido de <pre>, <script> y <style> no se trata de forma especial: revísalo tras formatear.',
    run: (input, _e, o) => formatHtml(input, unitOf(o.indent)),
  },
  {
    id: 'css',
    name: 'CSS Formatter',
    desc: 'Formatea reglas CSS con la indentación que prefieras.',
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
    desc: 'Previsualiza HTML en un iframe aislado.',
    category: 'HTML, CSS y JS',
    icon: '▣',
    view: 'html',
    sample: '<h1>Hola, mundo</h1><p>Vista previa HTML local.</p>',
    hint: 'La vista previa está aislada (sandbox): los scripts no se ejecutan.',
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
    ...(name ? [`Archivo:       ${name}`] : []),
    `Tipo:          ${mime}`,
    `Tamaño:        ${kb(bytes.length)}`,
    dims
      ? `Dimensiones:   ${dims[0]} × ${dims[1]} px  (proporción ${dims[0] / gcd(dims[0], dims[1])}:${dims[1] / gcd(dims[0], dims[1])})`
      : 'Dimensiones:   no se pudieron leer',
    `Base64:        ${uri.length - uri.indexOf(',') - 1} caracteres (≈ +33 % sobre el archivo)`,
    '',
  ];
  if (bytes.length > 750_000) out.push('Data URI omitido: el archivo supera ~750 KB y el texto sería enorme. Usa un archivo más pequeño.');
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
    desc: 'Genera imágenes de relleno SVG con las dimensiones y colores que quieras.',
    category: 'HTML, CSS y JS',
    icon: '▨',
    sample: '',
    noInput: true,
    options: [
      { id: 'w', label: 'Ancho', type: 'number', default: 600, min: 1, max: 4000 },
      { id: 'h', label: 'Alto', type: 'number', default: 400, min: 1, max: 4000 },
      { id: 'bg', label: 'Fondo', type: 'text', default: '#cccccc' },
      { id: 'fg', label: 'Texto', type: 'text', default: '#555555' },
      { id: 'text', label: 'Texto (vacío = medidas)', type: 'text', default: '' },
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
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n  <rect width="100%" height="100%" fill="${bg}"/>\n  <text x="50%" y="50%" fill="${fg}" font-family="system-ui, sans-serif" font-size="${fs}" text-anchor="middle" dominant-baseline="central">${text}</text>\n</svg>`;
    },
  },
  {
    id: 'svg-datauri',
    name: 'SVG to Data URI',
    desc: 'Convierte SVG a Data URI optimizado (o Base64) para usar en CSS o <img>.',
    category: 'HTML, CSS y JS',
    icon: 'svg',
    sample:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#7565ff"/></svg>',
    options: [
      {
        id: 'mode',
        label: 'Codificación',
        type: 'select',
        default: 'utf8',
        choices: [
          { value: 'utf8', label: 'URL-encoded (más corto)' },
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
      if (!/^<svg[\s>]/i.test(svg)) throw new Error('La entrada debe empezar por <svg …>.');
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
    desc: 'Convierte una imagen a Data URI y muestra su tipo, tamaño y dimensiones.',
    category: 'HTML, CSS y JS',
    icon: '🖼',
    sample: SAMPLE_PNG,
    inputLabel: 'Data URI o Base64 de una imagen (o usa el botón para elegir un archivo)',
    fileInput: { label: 'Elegir imagen…', accept: 'image/*' },
    preview: tinyPage,
    hint: 'La imagen se procesa en tu navegador; no se sube a ningún servidor.',
    async run(input) {
      const t = input.trim();
      const m = /^data:([\w.+/-]+)?(?:;[\w=.-]+)*;base64,([\s\S]*)$/i.exec(t);
      const b64 = m ? m[2] : t;
      if (!/^[A-Za-z0-9+/_=\s-]{16,}$/.test(b64)) throw new Error('Pega un Data URI de imagen (data:image/png;base64,…) o su Base64.');
      return describeImage(fromBase64(b64), m?.[1] ?? '');
    },
    async runFile(file) {
      return describeImage(new Uint8Array(await file.arrayBuffer()), file.type, file.name);
    },
  },
  {
    id: 'data-uri',
    name: 'Data URI Generator',
    desc: 'Convierte texto o cualquier archivo en un Data URI.',
    category: 'HTML, CSS y JS',
    icon: 'data:',
    sample: '<h1>Hola</h1>',
    options: [
      {
        id: 'mime',
        label: 'Tipo MIME',
        type: 'select',
        default: 'text/html',
        choices: ['text/plain', 'text/html', 'text/css', 'text/javascript', 'application/json', 'image/svg+xml'].map((v) => ({
          value: v,
          label: v,
        })),
      },
      { id: 'b64', label: 'Base64', type: 'checkbox', default: false },
    ],
    fileInput: { label: 'Elegir archivo…' },
    hint: 'Los Data URI inflan el tamaño (Base64 ≈ +33 %): úsalos solo para recursos pequeños.',
    run(input, _e, o) {
      const mime = String(o.mime);
      return o.b64 ? `data:${mime};base64,${toBase64(utf8(input))}` : `data:${mime};charset=utf-8,${encodeURIComponent(input)}`;
    },
    async runFile(file) {
      if (file.size > 750_000) throw new Error('El archivo supera ~750 KB; el Data URI sería demasiado grande para mostrarlo.');
      return `data:${file.type || 'application/octet-stream'};base64,${toBase64(new Uint8Array(await file.arrayBuffer()))}`;
    },
  },
  {
    id: 'meta-tags',
    name: 'Meta Tags Generator',
    desc: 'Genera etiquetas SEO, Open Graph y Twitter Card.',
    category: 'HTML, CSS y JS',
    icon: '<m>',
    sample:
      'titulo: DevTools Toolbox – utilidades para desarrolladores\ndescripcion: Más de 100 herramientas gratuitas que funcionan en tu navegador, sin enviar tus datos.\nurl: https://devtools.ejemplo.com/\nimagen: https://devtools.ejemplo.com/og.png\nsitio: DevTools Toolbox\ntwitter: @devtools\nidioma: es\ncolor: #7565ff\nrobots: index, follow',
    inputLabel: 'Datos (clave: valor). Claves: titulo, descripcion, url, imagen, sitio, twitter, idioma, color, robots, autor, tipo',
    run(input) {
      const d: Record<string, string> = {};
      for (const l of input.split(/\r?\n/)) {
        const i = l.indexOf(':');
        if (i > 0) d[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim();
      }
      if (!d.titulo) throw new Error('Falta «titulo: …».');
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
      if (d.titulo.length > 60) warn.push(`El título tiene ${d.titulo.length} caracteres: Google suele cortarlo a ~60.`);
      if (!d.descripcion) warn.push('Falta la descripción (recomendada, ~120–160 caracteres).');
      else if (d.descripcion.length > 160) warn.push(`La descripción tiene ${d.descripcion.length} caracteres: se suele cortar a ~160.`);
      if (!d.imagen) warn.push('Sin imagen: las vistas previas al compartir serán pobres.');
      if (d.url && !/^https:\/\//.test(d.url)) warn.push('La URL canónica debería ser absoluta y con https.');
      return t.join('\n') + (warn.length ? `\n\n<!-- ⚠ ${warn.join(' · ')} -->` : '');
    },
  },
];

// ───────────── code-pro ─────────────
/* eslint-disable @typescript-eslint/no-explicit-any */
const bytesText = (n: number) => `${n} bytes`;
const stats = (a: number, b: number) =>
  `${bytesText(a)} → ${bytesText(b)} (${b <= a ? '−' : '+'}${Math.abs(Math.round((1 - b / a) * 100))} %)`;

async function prettierPlugins(lang: string): Promise<{ parser: string; plugins: any[] }> {
  const babel = () => import('prettier/plugins/babel'),
    estree = () => import('prettier/plugins/estree'),
    postcss = () => import('prettier/plugins/postcss');
  switch (lang) {
    case 'typescript':
      return { parser: 'typescript', plugins: [await import('prettier/plugins/typescript'), await estree()] };
    case 'json':
      return { parser: 'json', plugins: [await babel(), await estree()] };
    case 'css':
    case 'scss':
    case 'less':
      return { parser: lang, plugins: [await postcss()] };
    case 'html':
      return { parser: 'html', plugins: [await import('prettier/plugins/html'), await babel(), await estree(), await postcss()] };
    case 'markdown':
      return { parser: 'markdown', plugins: [await import('prettier/plugins/markdown'), await babel(), await estree()] };
    case 'yaml':
      return { parser: 'yaml', plugins: [await import('prettier/plugins/yaml')] };
    default:
      return { parser: 'babel', plugins: [await babel(), await estree()] };
  }
}

const CONSOLE_JS = `(function(){var out=document.getElementById('out');function fmt(v){if(typeof v==='string')return v;if(v instanceof Error)return v.stack||v.message;try{return JSON.stringify(v,null,2)}catch(e){return String(v)}}
function log(l,a){var d=document.createElement('div');d.className=l;d.textContent=a.map(fmt).join(' ');out.appendChild(d)}
['log','info','warn','error','debug'].forEach(function(l){var o=console[l];console[l]=function(){log(l,[].slice.call(arguments));o.apply(console,arguments)}});
window.addEventListener('error',function(e){log('error',[e.message+(e.lineno?' (línea '+e.lineno+')':'')])});
window.addEventListener('unhandledrejection',function(e){log('error',['Promesa rechazada: '+(e.reason&&e.reason.message||e.reason)])});})();`;

const tools2: ToolDef[] = [
  {
    id: 'code-format',
    name: 'Code Formatter (Prettier)',
    desc: 'Formatea JavaScript, TypeScript, JSON, CSS/SCSS/Less, HTML, Markdown y YAML con Prettier.',
    category: 'HTML, CSS y JS',
    icon: '{ ;}',
    sample:
      'const saludo=(nombre)=>{if(!nombre){return "Hola"}\nreturn `Hola, ${nombre}!`}\nfunction suma(a,b){return a+b}\nconsole.log(saludo("Ana"),suma(1,2))',
    options: [
      {
        id: 'lang',
        label: 'Lenguaje',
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
        label: 'Indentación',
        type: 'select',
        default: '2',
        choices: [
          { value: '2', label: '2 espacios' },
          { value: '4', label: '4 espacios' },
          { value: 'tab', label: 'Tabulador' },
        ],
      },
      { id: 'width', label: 'Ancho máx.', type: 'number', default: 80, min: 20, max: 200 },
      { id: 'semi', label: 'Punto y coma', type: 'checkbox', default: true },
      { id: 'single', label: 'Comillas simples', type: 'checkbox', default: false },
      {
        id: 'comma',
        label: 'Comas finales',
        type: 'select',
        default: 'all',
        choices: [
          { value: 'all', label: 'Todas' },
          { value: 'es5', label: 'ES5' },
          { value: 'none', label: 'Ninguna' },
        ],
      },
    ],
    hint: 'La primera vez se descarga Prettier (y el plugin del lenguaje elegido; TypeScript pesa varios MB). El código no se ejecuta ni se envía a ningún sitio.',
    async run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce código.');
      const prettier = await import('prettier/standalone');
      const { parser, plugins } = await prettierPlugins(String(o.lang));
      try {
        return (
          (
            await prettier.format(input, {
              parser,
              plugins,
              tabWidth: o.tab === 'tab' ? 2 : Number(o.tab),
              useTabs: o.tab === 'tab',
              printWidth: Math.max(20, Number(o.width) || 80),
              semi: Boolean(o.semi),
              singleQuote: Boolean(o.single),
              trailingComma: o.comma as 'all',
            })
          ).trimEnd() + '\n'
        );
      } catch (e: any) {
        const loc = e.loc?.start;
        throw new Error(
          `${loc ? `Línea ${loc.line}, columna ${loc.column}: ` : ''}${String(e.message)
            .split('\n')[0]
            .replace(/\s*\(\d+:\d+\)$/, '')}`,
        );
      }
    },
  },
  {
    id: 'js-minify',
    name: 'JavaScript Minifier (Terser)',
    desc: 'Minifica JavaScript: comprime y acorta nombres con Terser.',
    category: 'HTML, CSS y JS',
    icon: 'min',
    sample:
      'function calcularTotal(precios, descuento) {\n  // suma todos los precios\n  let total = 0;\n  for (const precio of precios) {\n    total += precio;\n  }\n  return total - total * descuento;\n}\nconsole.log(calcularTotal([10, 20, 30], 0.1));',
    options: [
      { id: 'mangle', label: 'Acortar nombres', type: 'checkbox', default: true },
      { id: 'compress', label: 'Comprimir', type: 'checkbox', default: true },
      { id: 'toplevel', label: 'Acortar también nombres globales', type: 'checkbox', default: false },
      {
        id: 'comments',
        label: 'Comentarios',
        type: 'select',
        default: 'some',
        choices: [
          { value: 'some', label: 'Solo licencias (/*! … */)' },
          { value: 'none', label: 'Ninguno' },
          { value: 'all', label: 'Todos' },
        ],
      },
    ],
    hint: 'La primera vez se descarga Terser. «Acortar nombres globales» puede romper código que otras partes de la página llaman por su nombre.',
    async run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce código JavaScript.');
      const { minify } = await import('terser');
      try {
        const isModule = /^\s*(import|export)\s/m.test(input);
        const r = await minify(input, {
          compress: Boolean(o.compress),
          mangle: Boolean(o.mangle),
          toplevel: Boolean(o.toplevel),
          module: isModule,
          format: { comments: o.comments === 'all' ? 'all' : o.comments === 'some' ? 'some' : false },
        });
        if (r.code === undefined) throw new Error('Terser no devolvió código.');
        return `${r.code}\n/* ${stats(input.length, r.code.length)} */`;
      } catch (e: any) {
        if (e && e.line) throw new Error(`Línea ${e.line}, columna ${e.col}: ${e.message}`);
        throw e;
      }
    },
  },
  {
    id: 'html-validator',
    name: 'HTML Validator',
    desc: 'Busca errores de HTML: etiquetas sin cerrar, ids duplicados, imágenes sin alt, anidación incorrecta…',
    category: 'HTML, CSS y JS',
    icon: '</✓>',
    sample:
      '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n</head>\n<body>\n  <h1>Título</h1>\n  <h3>Salto de nivel</h3>\n  <p>Un párrafo <div>con un bloque dentro</div></p>\n  <img src="foto.png">\n  <a>sin enlace</a>\n  <ul><li>Uno<li>Dos</ul>\n  <div id="a"><span>sin cerrar</div>\n  <div id="a"></div>\n  <center>obsoleto</center>\n</body>\n</html>',
    options: [
      {
        id: 'mode',
        label: 'Entrada',
        type: 'select',
        default: 'document',
        choices: [
          { value: 'document', label: 'Documento completo' },
          { value: 'fragment', label: 'Fragmento' },
        ],
      },
      { id: 'hints', label: 'Mostrar sugerencias', type: 'checkbox', default: true },
    ],
    tip: 'No es un validador oficial del W3C: revisa los errores más habituales de estructura, accesibilidad y buenas prácticas. Todo se analiza en tu navegador.',
    run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce HTML.');
      const issues = checkHtml(input, { fragment: o.mode === 'fragment', hints: Boolean(o.hints) });
      if (!issues.length) return '✓ No se encontraron problemas.';
      const c = (l: string) => issues.filter((i) => i.level === l).length;
      const sym = { error: 'ERROR ', warn: 'AVISO ', info: 'SUGER.' } as const;
      return [
        `${c('error') ? '✗' : '⚠'} ${c('error')} error${c('error') === 1 ? '' : 'es'}, ${c('warn')} aviso${c('warn') === 1 ? '' : 's'}, ${c('info')} sugerencia${c('info') === 1 ? '' : 's'}`,
        '',
        ...issues.map((i) => `${`${i.line}:${i.col}`.padEnd(7)} ${sym[i.level]}  ${i.msg}`),
      ].join('\n');
    },
  },
  {
    id: 'js-playground',
    name: 'JavaScript Playground',
    desc: 'Ejecuta JavaScript en un iframe aislado y ve la salida de la consola.',
    category: 'HTML, CSS y JS',
    icon: '▶',
    view: 'sandbox',
    runLabel: 'Ejecutar código',
    sample:
      'const numeros = [1, 2, 3, 4, 5];\nconst cuadrados = numeros.map((n) => n ** 2);\nconsole.log("Cuadrados:", cuadrados);\nconsole.warn("Esto es un aviso");\n\nconst datos = await Promise.resolve({ ok: true });\nconsole.log(datos);\ndocument.getElementById("app").textContent = "Suma: " + numeros.reduce((a, b) => a + b);',
    inputLabel: 'JavaScript (módulo: admite await y import de URLs si activas la red)',
    secondLabel: 'HTML (opcional, se muestra encima de la consola)',
    secondSample: '<div id="app" style="font:16px system-ui"></div>',
    options: [{ id: 'network', label: 'Permitir red (fetch, import de URLs, imágenes remotas)', type: 'checkbox', default: false }],
    hint: 'El código se ejecuta en un iframe aislado (sandbox): sin acceso a esta página, a tus cookies ni a tu almacenamiento, y con la red bloqueada salvo que la actives. Un bucle infinito puede congelar la pestaña: ciérrala si ocurre. «Exportar» descarga una página HTML autónoma.',
    run(input, extra, o) {
      if (!input.trim() && !extra.trim()) throw new Error('Escribe código o HTML.');
      const csp = o.network
        ? "default-src * data: blob: 'unsafe-inline'"
        : "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:";
      // «</script» cerraría la etiqueta y «<!--» altera el análisis del HTML: se neutralizan (en cadenas y regex valen igual).
      const code = input.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
      return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
<style>body{margin:0;font:13px system-ui,sans-serif}#stage{padding:10px}#c{border-top:1px solid #ccd;background:#f6f7fb;font:12px ui-monospace,Menlo,monospace}#c b{display:block;padding:3px 10px;background:#e8eaf3;color:#555}#out div{white-space:pre-wrap;padding:2px 10px;border-bottom:1px solid #e3e5ee}.warn{background:#fff8e1}.error{background:#ffebee;color:#b71c1c}</style>
<div id="stage">${extra}</div><div id="c"><b>Consola</b><div id="out"></div></div>
<script>${CONSOLE_JS}</script>
<script type="module">${code}</script>`;
    },
  },
  {
    id: 'svg-optimize',
    name: 'SVG Optimizer (SVGO)',
    desc: 'Reduce el tamaño de un SVG: limpia metadatos, simplifica trazados y redondea números.',
    category: 'HTML, CSS y JS',
    icon: 'svg↓',
    sample:
      '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generado por un editor -->\n<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">\n  <metadata>datos del editor</metadata>\n  <g id="capa-1">\n    <circle cx="24.000" cy="24.000" r="20.000" fill="#FF0000" stroke="none"/>\n    <path d="M 14.00000 24.00000 L 22.00000 32.00000 L 34.00000 16.00000" fill="none" stroke="#FFFFFF" stroke-width="4.0"/>\n  </g>\n</svg>',
    options: [
      { id: 'precision', label: 'Decimales', type: 'number', default: 3, min: 0, max: 8 },
      { id: 'multipass', label: 'Varias pasadas', type: 'checkbox', default: true },
      { id: 'scripts', label: 'Eliminar <script>', type: 'checkbox', default: true },
      { id: 'keepIds', label: 'Conservar ids', type: 'checkbox', default: false },
      { id: 'dims', label: 'Quitar width/height (usa viewBox)', type: 'checkbox', default: false },
      { id: 'pretty', label: 'Legible (con sangría)', type: 'checkbox', default: false },
    ],
    export: { ext: 'svg', mime: 'image/svg+xml' },
    preview: (out) =>
      page(
        `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa">${out.replace(/^<svg /, '<svg style="max-width:80%;max-height:80%" ')}</div>`,
      ),
    hint: 'La primera vez se descarga SVGO. El SVG se procesa en tu navegador; los scripts de un SVG ajeno no se ejecutan en la vista previa (aislada).',
    async run(input, _e, o) {
      if (!/<svg[\s>]/i.test(input)) throw new Error('La entrada debe contener un elemento <svg>.');
      const { optimize } = await import('svgo/browser');
      const plugins: any[] = [{ name: 'preset-default', ...(o.keepIds ? { params: { overrides: { cleanupIds: false } } } : {}) }];
      if (o.scripts) plugins.push('removeScripts');
      if (o.dims) plugins.push('removeDimensions');
      try {
        const out = optimize(input, {
          multipass: Boolean(o.multipass),
          floatPrecision: Math.min(8, Math.max(0, Math.floor(Number(o.precision)) || 0)),
          plugins,
          js2svg: { pretty: Boolean(o.pretty), indent: 2 },
        }).data;
        return `${out}\n<!-- ${stats(input.length, out.length)} -->`;
      } catch (e: any) {
        if (e?.name === 'SvgoParserError') throw new Error(`Línea ${e.line}, columna ${e.column}: ${e.reason ?? e.message}`);
        throw e;
      }
    },
  },
];

export default [...tools0, ...tools1, ...tools2] as ToolDef[];
