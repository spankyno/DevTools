import type { FileResult, Opts, ToolDef } from '../types';
import { parseColor, toHex } from '../lib/color';
import { buildIco } from '../lib/ico';
import { buildHeadSnippet, buildManifest, FAVICON_SIZES } from '../lib/favicon';

const colorOrTransparent = (v: unknown, label: string) => {
  const s = String(v).trim().toLowerCase();
  if (s === '' || s === 'transparent') return null;
  try { return toHex(parseColor(s)); } catch { throw new Error(`Color no válido en «${label}» (usa #RRGGBB o «transparent»).`); }
};

type Draw = (ctx: CanvasRenderingContext2D, size: number) => void;

async function canvasPng(size: number, draw: Draw, o: Opts): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Tu navegador no permite usar canvas.');
  ctx.save();
  ctx.beginPath();
  if (o.shape === 'circle') ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  else if (o.shape === 'rounded') ctx.roundRect(0, 0, size, size, size * 0.22);
  else ctx.rect(0, 0, size, size);
  ctx.clip();
  const bg = colorOrTransparent(o.bg, 'Fondo');
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size); }
  draw(ctx, size);
  ctx.restore();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('No se pudo generar la imagen.');
  return new Uint8Array(await blob.arrayBuffer());
}

async function build(draw: Draw, o: Opts): Promise<FileResult> {
  const { zipSync } = await import('fflate');
  const png: Record<number, Uint8Array> = {};
  for (const s of FAVICON_SIZES) png[s] = await canvasPng(s, draw, o);
  const name = String(o.name).trim() || 'Mi sitio';
  const theme = colorOrTransparent(o.theme, 'Color del tema') ?? '#ffffff';
  const bg = colorOrTransparent(o.bg, 'Fondo') ?? '#ffffff';
  const manifest = buildManifest(name, theme, bg);
  const files: Record<string, Uint8Array> = {
    'favicon.ico': buildIco([16, 32, 48].map((s) => ({ size: s, data: png[s] }))),
    'favicon-16x16.png': png[16], 'favicon-32x32.png': png[32], 'apple-touch-icon.png': png[180],
    'android-chrome-192x192.png': png[192], 'android-chrome-512x512.png': png[512],
    'site.webmanifest': new TextEncoder().encode(manifest),
  };
  const zip = zipSync(files, { level: 6 });
  const text = ['Coloca los archivos del ZIP en la raíz de tu sitio y añade esto al <head>:', '', buildHeadSnippet(theme), '', 'site.webmanifest:', manifest, '', `Archivos generados (${Object.keys(files).length}): ${Object.keys(files).join(', ')}`].join('\n');
  return { text, files: [{ name: 'favicons.zip', blob: new Blob([zip as BlobPart], { type: 'application/zip' }) }] };
}

const tool: ToolDef = {
  id: 'favicon', name: 'Favicon Generator', desc: 'Crea todos los favicons (ICO, PNG, Apple Touch, Android) y el manifiesto en un ZIP.', category: 'Diseño', icon: '★',
  browserOnly: true, sample: '🚀', inputLabel: 'Emoji o texto corto (1–2 caracteres), o elige una imagen con el botón',
  fileInput: { label: 'Elegir imagen…', accept: 'image/*' },
  options: [
    { id: 'name', label: 'Nombre de la app', type: 'text', default: 'Mi sitio' },
    { id: 'shape', label: 'Forma', type: 'select', default: 'rounded', choices: [{ value: 'square', label: 'Cuadrada' }, { value: 'rounded', label: 'Esquinas redondeadas' }, { value: 'circle', label: 'Círculo' }] },
    { id: 'bg', label: 'Fondo (#hex o transparent)', type: 'text', default: '#7565ff' }, { id: 'fg', label: 'Color del texto', type: 'text', default: '#ffffff' },
    { id: 'theme', label: 'Color del tema', type: 'text', default: '#7565ff' },
    { id: 'fit', label: 'Imagen', type: 'select', default: 'contain', choices: [{ value: 'contain', label: 'Ajustar (con márgenes)' }, { value: 'cover', label: 'Rellenar (recorta)' }] },
  ],
  hint: 'Todo se genera en tu navegador (canvas). Pulsa «Descargar favicons.zip» tras generar.',
  async run(input, _e, o) {
    const t = input.trim();
    if (!t) throw new Error('Escribe un emoji o 1–2 caracteres, o elige una imagen.');
    if ([...t].length > 3) throw new Error('Para texto usa como mucho 2–3 caracteres; para algo más complejo, elige una imagen.');
    const fg = colorOrTransparent(o.fg, 'Color del texto') ?? '#ffffff';
    return build((ctx, s) => {
      ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `${Math.round(s * ([...t].length > 1 ? 0.5 : 0.66))}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(t, s / 2, s / 2 + s * 0.04);
    }, o);
  },
  async runFile(file, o) {
    const bmp = await createImageBitmap(file).catch(() => { throw new Error('No se pudo leer la imagen (usa PNG, JPG, WebP o SVG con tamaño).'); });
    return build((ctx, s) => {
      const k = (o.fit === 'cover' ? Math.max : Math.min)(s / bmp.width, s / bmp.height) * (o.fit === 'cover' ? 1 : 0.86);
      ctx.drawImage(bmp, (s - bmp.width * k) / 2, (s - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
    }, o);
  },
};
export default tool;
