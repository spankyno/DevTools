import type { ToolDef, FileResult, Opts } from '../types';
import { hslToRgb, parseColor, rgbToCmyk, rgbToHsl, rgbToHsv, toHex, type RGB } from '../lib/color';
import { hexesIn, page, swatchPage } from '../lib/preview';
import { buildIco } from '../lib/ico';
import { buildHeadSnippet, buildManifest, FAVICON_SIZES } from '../lib/favicon';
import { escapeHtml } from '../lib/entities';
import { tr } from '../../i18n/core';

// ───────────── design ─────────────
const lum = (c: RGB) => {
  const f = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
const r0 = Math.round;

const tools0: ToolDef[] = [
  {
    id: 'gradient',
    name: 'CSS Gradient Generator',
    desc: tr('Crea degradados CSS lineales o radiales.'),
    category: 'Diseño',
    icon: '◒',
    sample: '#7565ff',
    secondLabel: tr('Segundo color'),
    secondSample: '#24c9a2',
    options: [
      {
        id: 'type',
        label: tr('Tipo'),
        type: 'select',
        default: 'linear',
        choices: [
          { value: 'linear', label: tr('Lineal') },
          { value: 'radial', label: tr('Radial') },
        ],
      },
      { id: 'angle', label: tr('Ángulo (°)'), type: 'number', default: 135, min: 0, max: 360 },
    ],
    preview: (out) => page(`<div style="height:100vh;${out}"></div>`),
    run(input, extra, o) {
      const a = toHex(parseColor(input.trim() || '#7565ff')),
        b = toHex(parseColor(extra.trim() || '#24c9a2'));
      return o.type === 'radial'
        ? `background: radial-gradient(circle, ${a}, ${b});`
        : `background: linear-gradient(${Number(o.angle) || 0}deg, ${a}, ${b});`;
    },
  },
  {
    id: 'color',
    name: 'Color Converter / Picker',
    desc: tr('Convierte entre HEX, RGB, HSL, HSV y CMYK (acepta nombres básicos).'),
    category: 'Diseño',
    icon: '◉',
    sample: '#7565ff',
    preview: swatchPage,
    tip: tr('Acepta #RGB, #RRGGBB, rgb(12, 34, 56), hsl(210, 50%, 40%) o nombres como red, teal, orange.'),
    run(input) {
      const c = parseColor(input || '#7565ff');
      const [h, s, l] = rgbToHsl(c),
        [hv, sv, v] = rgbToHsv(c),
        cmyk = rgbToCmyk(c);
      return [
        `HEX   ${toHex(c)}`,
        `RGB   rgb(${c.r}, ${c.g}, ${c.b})`,
        `HSL   hsl(${r0(h)}, ${r0(s)}%, ${r0(l)}%)`,
        `HSV   hsv(${r0(hv)}, ${r0(sv)}%, ${r0(v)}%)`,
        `CMYK  cmyk(${cmyk.map(r0).join('%, ')}%)`,
      ].join('\n');
    },
  },
  {
    id: 'color-palette',
    name: 'Color Palette Generator',
    desc: tr('Genera paletas complementarias, análogas, triádicas y monocromáticas.'),
    category: 'Diseño',
    icon: '▦',
    sample: '#7565ff',
    options: [
      {
        id: 'scheme',
        label: tr('Esquema'),
        type: 'select',
        default: 'triadic',
        choices: [
          { value: 'complementary', label: tr('Complementario') },
          { value: 'analogous', label: tr('Análogo') },
          { value: 'triadic', label: tr('Triádico') },
          { value: 'tetradic', label: tr('Tetrádico') },
          { value: 'split', label: tr('Complementario dividido') },
          { value: 'mono', label: tr('Monocromático (tonos)') },
        ],
      },
    ],
    preview: (out) =>
      page(
        `<div style="display:flex;height:100vh">${hexesIn(out)
          .map(
            (h) =>
              `<div style="flex:1;background:${h};display:flex;align-items:flex-end;justify-content:center;padding:6px;color:${lum(parseColor(h)) > 0.4 ? '#000' : '#fff'}">${h}</div>`,
          )
          .join('')}</div>`,
      ),
    run(input, _e, o) {
      const base = parseColor(input || '#7565ff');
      const [h, s, l] = rgbToHsl(base);
      const rot = (d: number, ls = l, ss = s) => toHex(hslToRgb(h + d, ss, ls));
      const sets: Record<string, [string, string][]> = {
        complementary: [
          ['Base', rot(0)],
          [tr('Complemento'), rot(180)],
        ],
        analogous: [
          ['−30°', rot(-30)],
          ['Base', rot(0)],
          ['+30°', rot(30)],
        ],
        triadic: [
          ['Base', rot(0)],
          ['+120°', rot(120)],
          ['+240°', rot(240)],
        ],
        tetradic: [
          ['Base', rot(0)],
          ['+90°', rot(90)],
          ['+180°', rot(180)],
          ['+270°', rot(270)],
        ],
        split: [
          ['Base', rot(0)],
          ['+150°', rot(150)],
          ['+210°', rot(210)],
        ],
        mono: [10, 25, 40, 55, 70, 85].map((x): [string, string] => [tr('Luminosidad {0}%', x), rot(0, x)]),
      };
      return sets[String(o.scheme)].map(([n, hx]) => `${hx}  ${n}`).join('\n');
    },
  },
  {
    id: 'contrast',
    name: 'Color Contrast Checker',
    desc: tr('Comprueba el contraste de color según WCAG.'),
    category: 'Diseño',
    icon: '◐',
    sample: '#111827',
    secondLabel: tr('Color de fondo'),
    secondSample: '#ffffff',
    preview: (_o, i, e) => {
      const fg = toHex(parseColor(i || '#111111')),
        bg = toHex(parseColor(e || '#ffffff'));
      return page(
        tr(
          '<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:{0};color:{1};font-size:20px">Texto de ejemplo Aa</div>',
          bg,
          fg,
        ),
      );
    },
    run(input, extra) {
      const a = lum(parseColor(input || '#111111')),
        b = lum(parseColor(extra || '#ffffff'));
      const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const ok = (v: boolean) => (v ? tr('✓ cumple') : tr('✗ no cumple'));
      return tr(
        'Contraste: {0}:1\n\nTexto normal  AA  (4.5): {1}\nTexto normal  AAA (7):   {2}\nTexto grande  AA  (3):   {3}\nTexto grande  AAA (4.5): {4}',
        r.toFixed(2),
        ok(r >= 4.5),
        ok(r >= 7),
        ok(r >= 3),
        ok(r >= 4.5),
      );
    },
  },
];

// ───────────── favicon ─────────────
const colorOrTransparent = (v: unknown, label: string) => {
  const s = String(v).trim().toLowerCase();
  if (s === '' || s === 'transparent') return null;
  try {
    return toHex(parseColor(s));
  } catch {
    throw new Error(tr('Color no válido en «{0}» (usa #RRGGBB o «transparent»).', label));
  }
};

type Draw = (ctx: CanvasRenderingContext2D, size: number) => void;

async function canvasPng(size: number, draw: Draw, o: Opts): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error(tr('Tu navegador no permite usar canvas.'));
  ctx.save();
  ctx.beginPath();
  if (o.shape === 'circle') ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  else if (o.shape === 'rounded') ctx.roundRect(0, 0, size, size, size * 0.22);
  else ctx.rect(0, 0, size, size);
  ctx.clip();
  const bg = colorOrTransparent(o.bg, tr('Fondo'));
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
  }
  draw(ctx, size);
  ctx.restore();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error(tr('No se pudo generar la imagen.'));
  return new Uint8Array(await blob.arrayBuffer());
}

async function build(draw: Draw, o: Opts): Promise<FileResult> {
  const { zipSync } = await import('fflate');
  const png: Record<number, Uint8Array> = {};
  for (const s of FAVICON_SIZES) png[s] = await canvasPng(s, draw, o);
  const name = String(o.name).trim() || tr('Mi sitio');
  const theme = colorOrTransparent(o.theme, tr('Color del tema')) ?? '#ffffff';
  const bg = colorOrTransparent(o.bg, tr('Fondo')) ?? '#ffffff';
  const manifest = buildManifest(name, theme, bg);
  const files: Record<string, Uint8Array> = {
    'favicon.ico': buildIco([16, 32, 48].map((s) => ({ size: s, data: png[s] }))),
    'favicon-16x16.png': png[16],
    'favicon-32x32.png': png[32],
    'apple-touch-icon.png': png[180],
    'android-chrome-192x192.png': png[192],
    'android-chrome-512x512.png': png[512],
    'site.webmanifest': new TextEncoder().encode(manifest),
  };
  const zip = zipSync(files, { level: 6 });
  const text = [
    tr('Coloca los archivos del ZIP en la raíz de tu sitio y añade esto al <head>:'),
    '',
    buildHeadSnippet(theme),
    '',
    'site.webmanifest:',
    manifest,
    '',
    tr('Archivos generados ({0}): {1}', Object.keys(files).length, Object.keys(files).join(', ')),
  ].join('\n');
  return { text, files: [{ name: 'favicons.zip', blob: new Blob([zip as BlobPart], { type: 'application/zip' }) }] };
}

const tool0: ToolDef = {
  id: 'favicon',
  name: 'Favicon Generator',
  desc: tr('Crea todos los favicons (ICO, PNG, Apple Touch, Android) y el manifiesto en un ZIP.'),
  category: 'Diseño',
  icon: '★',
  browserOnly: true,
  sample: '🚀',
  inputLabel: tr('Emoji o texto corto (1–2 caracteres), o elige una imagen con el botón'),
  fileInput: { label: tr('Elegir imagen…'), accept: 'image/*' },
  options: [
    { id: 'name', label: tr('Nombre de la app'), type: 'text', default: tr('Mi sitio') },
    {
      id: 'shape',
      label: tr('Forma'),
      type: 'select',
      default: 'rounded',
      choices: [
        { value: 'square', label: tr('Cuadrada') },
        { value: 'rounded', label: tr('Esquinas redondeadas') },
        { value: 'circle', label: tr('Círculo') },
      ],
    },
    { id: 'bg', label: tr('Fondo (#hex o transparent)'), type: 'text', default: '#7565ff' },
    { id: 'fg', label: tr('Color del texto'), type: 'text', default: '#ffffff' },
    { id: 'theme', label: tr('Color del tema'), type: 'text', default: '#7565ff' },
    {
      id: 'fit',
      label: tr('Imagen'),
      type: 'select',
      default: 'contain',
      choices: [
        { value: 'contain', label: tr('Ajustar (con márgenes)') },
        { value: 'cover', label: tr('Rellenar (recorta)') },
      ],
    },
  ],
  hint: tr('Todo se genera en tu navegador (canvas). Pulsa «Descargar favicons.zip» tras generar.'),
  async run(input, _e, o) {
    const t = input.trim();
    if (!t) throw new Error(tr('Escribe un emoji o 1–2 caracteres, o elige una imagen.'));
    if ([...t].length > 3) throw new Error(tr('Para texto usa como mucho 2–3 caracteres; para algo más complejo, elige una imagen.'));
    const fg = colorOrTransparent(o.fg, tr('Color del texto')) ?? '#ffffff';
    return build((ctx, s) => {
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${Math.round(s * ([...t].length > 1 ? 0.5 : 0.66))}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(t, s / 2, s / 2 + s * 0.04);
    }, o);
  },
  async runFile(file, o) {
    const bmp = await createImageBitmap(file).catch(() => {
      throw new Error(tr('No se pudo leer la imagen (usa PNG, JPG, WebP o SVG con tamaño).'));
    });
    return build((ctx, s) => {
      const k = (o.fit === 'cover' ? Math.max : Math.min)(s / bmp.width, s / bmp.height) * (o.fit === 'cover' ? 1 : 0.86);
      ctx.drawImage(bmp, (s - bmp.width * k) / 2, (s - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
    }, o);
  },
};

// ───────────── css-tools ─────────────
const nz = (v: unknown, d = 0) => (Number.isFinite(Number(v)) && v !== '' ? Number(v) : d);
const safeCss = (v: unknown, label: string) => {
  const s = String(v).trim();
  if (!/^[\w\s.,()%\-/*+]+$/.test(s)) throw new Error(tr('Valor no válido en «{0}»: solo letras, números y , . ( ) % - / * +', label));
  return s;
};
const boxes = (n: number, extra = '') =>
  Array.from(
    { length: n },
    (_, i) => `<div style="background:#7565ff;color:#fff;padding:${10 + (i % 3) * 14}px 14px;border-radius:6px;${extra}">${i + 1}</div>`,
  ).join('');

const tools2: ToolDef[] = [
  {
    id: 'box-shadow',
    name: 'Box Shadow Generator',
    desc: tr('Genera sombras CSS con vista previa.'),
    category: 'Diseño',
    icon: '▣',
    sample: '',
    noInput: true,
    options: [
      { id: 'x', label: tr('X (px)'), type: 'number', default: 0 },
      { id: 'y', label: tr('Y (px)'), type: 'number', default: 8 },
      { id: 'blur', label: tr('Desenfoque'), type: 'number', default: 24, min: 0 },
      { id: 'spread', label: tr('Expansión'), type: 'number', default: 0 },
      { id: 'color', label: tr('Color'), type: 'text', default: '#000000' },
      { id: 'opacity', label: tr('Opacidad %'), type: 'number', default: 25, min: 0, max: 100 },
      { id: 'inset', label: tr('Interior (inset)'), type: 'checkbox', default: false },
    ],
    preview: (out) =>
      page(
        `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#f3f4f8"><div style="width:120px;height:80px;border-radius:12px;background:#fff;${out}"></div></div>`,
      ),
    run(_i, _e, o) {
      const c = parseColor(String(o.color)),
        a = Math.min(100, Math.max(0, nz(o.opacity, 25))) / 100;
      return `box-shadow: ${o.inset ? 'inset ' : ''}${nz(o.x)}px ${nz(o.y)}px ${Math.max(0, nz(o.blur))}px ${nz(o.spread)}px rgba(${c.r}, ${c.g}, ${c.b}, ${a});`;
    },
  },
  {
    id: 'border-radius',
    name: 'Border Radius Generator',
    desc: tr('Genera border-radius para las cuatro esquinas.'),
    category: 'Diseño',
    icon: '◜',
    sample: '',
    noInput: true,
    options: [
      { id: 'tl', label: tr('Sup. izq.'), type: 'number', default: 24, min: 0 },
      { id: 'tr', label: tr('Sup. der.'), type: 'number', default: 24, min: 0 },
      { id: 'br', label: tr('Inf. der.'), type: 'number', default: 0, min: 0 },
      { id: 'bl', label: tr('Inf. izq.'), type: 'number', default: 24, min: 0 },
      {
        id: 'unit',
        label: tr('Unidad'),
        type: 'select',
        default: 'px',
        choices: [
          { value: 'px', label: 'px' },
          { value: '%', label: '%' },
          { value: 'rem', label: 'rem' },
        ],
      },
    ],
    preview: (out) =>
      page(
        `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#f3f4f8"><div style="width:140px;height:100px;background:#7565ff;${out}"></div></div>`,
      ),
    run(_i, _e, o) {
      const u = String(o.unit),
        v = [o.tl, o.tr, o.br, o.bl].map((x) => Math.max(0, nz(x)) + (nz(x) === 0 ? '' : u));
      const s = v.map((x) => x || '0');
      return `border-radius: ${s.every((x) => x === s[0]) ? s[0] : s.join(' ')};`;
    },
  },
  {
    id: 'flexbox',
    name: 'Flexbox Generator',
    desc: tr('Genera CSS de Flexbox y compruébalo con elementos de ejemplo.'),
    category: 'Diseño',
    icon: '☰',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'direction',
        label: tr('Dirección'),
        type: 'select',
        default: 'row',
        choices: ['row', 'row-reverse', 'column', 'column-reverse'].map((v) => ({ value: v, label: v })),
      },
      {
        id: 'wrap',
        label: tr('Salto de línea'),
        type: 'select',
        default: 'nowrap',
        choices: ['nowrap', 'wrap', 'wrap-reverse'].map((v) => ({ value: v, label: v })),
      },
      {
        id: 'justify',
        label: 'justify-content',
        type: 'select',
        default: 'flex-start',
        choices: ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'].map((v) => ({ value: v, label: v })),
      },
      {
        id: 'align',
        label: 'align-items',
        type: 'select',
        default: 'stretch',
        choices: ['stretch', 'flex-start', 'center', 'flex-end', 'baseline'].map((v) => ({ value: v, label: v })),
      },
      { id: 'gap', label: 'Gap (px)', type: 'number', default: 10, min: 0 },
      { id: 'items', label: tr('Elementos'), type: 'number', default: 4, min: 1, max: 12 },
    ],
    preview: (_out, _i, _e, o) =>
      page(
        `<div style="height:100vh;box-sizing:border-box;padding:8px;background:#f3f4f8;display:flex;flex-direction:${o.direction};flex-wrap:${o.wrap};justify-content:${o.justify};align-items:${o.align};gap:${nz(o.gap)}px">${boxes(Math.min(12, Math.max(1, nz(o.items, 4))))}</div>`,
      ),
    run: (_i, _e, o) =>
      `display: flex;\nflex-direction: ${o.direction};\nflex-wrap: ${o.wrap};\njustify-content: ${o.justify};\nalign-items: ${o.align};\ngap: ${Math.max(0, nz(o.gap))}px;`,
  },
  {
    id: 'grid',
    name: 'CSS Grid Generator',
    desc: tr('Genera CSS Grid con columnas, filas y huecos.'),
    category: 'Diseño',
    icon: '▦',
    sample: '',
    noInput: true,
    options: [
      { id: 'cols', label: tr('Columnas'), type: 'text', default: 'repeat(3, 1fr)' },
      { id: 'rows', label: tr('Filas'), type: 'text', default: 'auto' },
      { id: 'gap', label: 'Gap (px)', type: 'number', default: 12, min: 0 },
      { id: 'items', label: tr('Elementos'), type: 'number', default: 6, min: 1, max: 24 },
    ],
    tip: tr('Ejemplos de columnas: repeat(3, 1fr) · 200px 1fr · repeat(auto-fill, minmax(120px, 1fr)).'),
    preview: (_out, _i, _e, o) =>
      page(
        `<div style="height:100vh;box-sizing:border-box;padding:8px;background:#f3f4f8;display:grid;grid-template-columns:${escapeHtml(safeCss(o.cols, tr('Columnas')))};grid-auto-rows:${escapeHtml(safeCss(o.rows, tr('Filas')))};gap:${nz(o.gap)}px;overflow:auto">${boxes(Math.min(24, Math.max(1, nz(o.items, 6))))}</div>`,
      ),
    run: (_i, _e, o) =>
      `display: grid;\ngrid-template-columns: ${safeCss(o.cols, tr('Columnas'))};\ngrid-auto-rows: ${safeCss(o.rows, tr('Filas'))};\ngap: ${Math.max(0, nz(o.gap))}px;`,
  },
  {
    id: 'css-filter',
    name: 'CSS Filter Generator',
    desc: tr('Combina filtros CSS (blur, brillo, contraste, sepia…) con vista previa.'),
    category: 'Diseño',
    icon: '◍',
    sample: '',
    noInput: true,
    options: [
      { id: 'blur', label: 'Blur (px)', type: 'number', default: 0, min: 0 },
      { id: 'brightness', label: tr('Brillo %'), type: 'number', default: 100, min: 0 },
      { id: 'contrast', label: tr('Contraste %'), type: 'number', default: 100, min: 0 },
      { id: 'grayscale', label: tr('Grises %'), type: 'number', default: 0, min: 0, max: 100 },
      { id: 'hue', label: 'Tono (°)', type: 'number', default: 0 },
      { id: 'invert', label: tr('Invertir %'), type: 'number', default: 0, min: 0, max: 100 },
      { id: 'opacity', label: tr('Opacidad %'), type: 'number', default: 100, min: 0, max: 100 },
      { id: 'saturate', label: tr('Saturación %'), type: 'number', default: 100, min: 0 },
      { id: 'sepia', label: 'Sepia %', type: 'number', default: 0, min: 0, max: 100 },
    ],
    preview: (out) =>
      page(`<div style="height:100vh;background:linear-gradient(90deg,#e63946,#f4a261,#e9c46a,#2a9d8f,#457b9d,#7565ff);${out}"></div>`),
    run(_i, _e, o) {
      const f: string[] = [],
        g = (k: string, d: number) => nz(o[k], d);
      if (g('blur', 0)) f.push(`blur(${g('blur', 0)}px)`);
      if (g('brightness', 100) !== 100) f.push(`brightness(${g('brightness', 100)}%)`);
      if (g('contrast', 100) !== 100) f.push(`contrast(${g('contrast', 100)}%)`);
      if (g('grayscale', 0)) f.push(`grayscale(${g('grayscale', 0)}%)`);
      if (g('hue', 0)) f.push(`hue-rotate(${g('hue', 0)}deg)`);
      if (g('invert', 0)) f.push(`invert(${g('invert', 0)}%)`);
      if (g('opacity', 100) !== 100) f.push(`opacity(${g('opacity', 100)}%)`);
      if (g('saturate', 100) !== 100) f.push(`saturate(${g('saturate', 100)}%)`);
      if (g('sepia', 0)) f.push(`sepia(${g('sepia', 0)}%)`);
      return `filter: ${f.join(' ') || 'none'};`;
    },
  },
];

export default [...tools0, tool0, ...tools2] as ToolDef[];
