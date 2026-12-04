import type { ToolDef } from '../types';
import { parseColor, toHex } from '../lib/color';
import { dflt } from '../lib/interop';
import { escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { qrPayload } from '../lib/qrpayload';

/* eslint-disable @typescript-eslint/no-explicit-any */
const svgPage = (svg: string) => page(`<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa">${svg.replace(/^<svg /, '<svg style="max-width:92%;max-height:92%;height:auto" ')}</div>`);
const hex = (v: unknown, label: string) => { try { return toHex(parseColor(String(v))); } catch { throw new Error(`Color no válido en «${label}».`); } };
const int = (v: unknown, min: number, max: number, d: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

const BARCODE_HELP: Record<string, string> = {
  CODE128: 'Admite caracteres ASCII.', EAN13: 'Necesita 12 o 13 dígitos (el último es el dígito de control).', EAN8: 'Necesita 7 u 8 dígitos.',
  UPC: 'Necesita 11 o 12 dígitos.', CODE39: 'Solo A–Z, 0–9, espacio y - . $ / + %.', ITF14: 'Necesita 13 o 14 dígitos.',
};

const tools: ToolDef[] = [
  {
    id: 'qr', name: 'QR Code Generator', desc: 'Genera códigos QR en SVG: texto, URL, Wi-Fi, correo o teléfono.', category: 'Generadores', icon: '▚',
    sample: 'https://example.com/ayuda', inputLabel: 'Contenido (URL/texto, SSID en tipo Wi-Fi, correo o teléfono)', secondLabel: 'Contraseña Wi-Fi (solo tipo Wi-Fi) o mensaje SMS', secondSample: '',
    options: [
      { id: 'type', label: 'Tipo', type: 'select', default: 'text', choices: [{ value: 'text', label: 'Texto / URL' }, { value: 'wifi', label: 'Wi-Fi' }, { value: 'email', label: 'Correo' }, { value: 'tel', label: 'Teléfono' }, { value: 'sms', label: 'SMS' }] },
      { id: 'wifiSec', label: 'Seguridad Wi-Fi', type: 'select', default: 'WPA', choices: [{ value: 'WPA', label: 'WPA/WPA2/WPA3' }, { value: 'WEP', label: 'WEP' }, { value: 'nopass', label: 'Sin contraseña' }] },
      { id: 'hidden', label: 'Red oculta', type: 'checkbox', default: false },
      { id: 'ecl', label: 'Corrección de errores', type: 'select', default: 'M', choices: [{ value: 'L', label: 'L (7 %)' }, { value: 'M', label: 'M (15 %)' }, { value: 'Q', label: 'Q (25 %)' }, { value: 'H', label: 'H (30 %)' }] },
      { id: 'margin', label: 'Margen (módulos)', type: 'number', default: 4, min: 0, max: 20 },
      { id: 'size', label: 'Ancho (px)', type: 'number', default: 256, min: 64, max: 2048 },
      { id: 'dark', label: 'Color', type: 'text', default: '#000000' }, { id: 'light', label: 'Fondo', type: 'text', default: '#ffffff' },
    ],
    export: { ext: 'svg', mime: 'image/svg+xml' }, preview: (out) => svgPage(out),
    tip: 'Para que se lea bien, el color debe ser mucho más oscuro que el fondo (no inviertas los colores) y deja un margen de 4 módulos.',
    async run(input, extra, o) {
      const text = qrPayload(input, extra, { type: String(o.type), wifiSec: String(o.wifiSec), hidden: Boolean(o.hidden) });
      const QR = dflt<any>(await import('qrcode'));
      try {
        return (await QR.toString(text, { type: 'svg', errorCorrectionLevel: String(o.ecl), margin: int(o.margin, 0, 20, 4), width: int(o.size, 64, 2048, 256), color: { dark: hex(o.dark, 'Color'), light: hex(o.light, 'Fondo') } })) as string;
      } catch (e) {
        if (/too big|amount of data/i.test((e as Error).message)) throw new Error('Hay demasiados datos para un código QR (el máximo es ~2900 bytes con corrección L). Acorta el contenido o baja el nivel de corrección.');
        throw e;
      }
    },
  },
  {
    id: 'barcode', name: 'Barcode Generator', desc: 'Genera códigos de barras SVG: Code 128, EAN-13, EAN-8, UPC-A, Code 39 e ITF-14.', category: 'Generadores', icon: '|||',
    sample: 'Producto-0042',
    options: [
      { id: 'format', label: 'Formato', type: 'select', default: 'CODE128', choices: [{ value: 'CODE128', label: 'Code 128' }, { value: 'EAN13', label: 'EAN-13' }, { value: 'EAN8', label: 'EAN-8' }, { value: 'UPC', label: 'UPC-A' }, { value: 'CODE39', label: 'Code 39' }, { value: 'ITF14', label: 'ITF-14' }] },
      { id: 'bw', label: 'Ancho de barra (px)', type: 'number', default: 2, min: 1, max: 8 }, { id: 'height', label: 'Alto (px)', type: 'number', default: 80, min: 20, max: 300 },
      { id: 'margin', label: 'Margen (px)', type: 'number', default: 10, min: 0, max: 50 }, { id: 'text', label: 'Mostrar el valor', type: 'checkbox', default: true },
      { id: 'fg', label: 'Barras', type: 'text', default: '#000000' }, { id: 'bg', label: 'Fondo', type: 'text', default: '#ffffff' },
    ],
    export: { ext: 'svg', mime: 'image/svg+xml' }, preview: (out) => svgPage(out),
    tip: 'En EAN-13, EAN-8, UPC-A e ITF-14 el dígito de control se calcula solo si lo omites. Para uso comercial real, los EAN/UPC deben asignarse por GS1.',
    async run(input, _e, o) {
      const value = input.trim();
      const fmt = String(o.format);
      if (!value) throw new Error('Escribe el valor del código de barras.');
      const JsBarcode = dflt<any>(await import('jsbarcode'));
      const data: any = {};
      let valid = true;
      try { JsBarcode(data, value, { format: fmt, valid: (v: boolean) => { valid = v; } }); } catch { valid = false; }
      if (!valid || !data.encodings?.length) throw new Error(`Valor no válido para ${fmt}. ${BARCODE_HELP[fmt]}`);
      const bw = int(o.bw, 1, 8, 2), h = int(o.height, 20, 300, 80), m = int(o.margin, 0, 50, 10), fs = 16;
      const showText = Boolean(o.text);
      const modules = (data.encodings as { data: string }[]).reduce((s, e) => s + e.data.length, 0);
      const W = modules * bw + 2 * m, H = 2 * m + h + (showText ? fs + 4 : 0);
      let x = m, path = '', texts = '';
      for (const e of data.encodings as { data: string; text: string; options: { textAlign?: string } }[]) {
        const w = e.data.length * bw;
        for (let k = 0; k < e.data.length;) {
          if (e.data[k] !== '1') { k++; continue; }
          let r = k; while (r < e.data.length && e.data[r] === '1') r++;
          path += `M${x + k * bw} ${m}h${(r - k) * bw}v${h}h-${(r - k) * bw}z`;
          k = r;
        }
        if (showText && e.text) {
          const al = e.options?.textAlign ?? 'center';
          const tx = al === 'left' ? x : al === 'right' ? x + w : x + w / 2;
          texts += `<text x="${tx}" y="${m + h + fs}" text-anchor="${al === 'left' ? 'start' : al === 'right' ? 'end' : 'middle'}">${escapeHtml(e.text)}</text>`;
        }
        x += w;
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="${hex(o.bg, 'Fondo')}"/><path d="${path}" fill="${hex(o.fg, 'Barras')}"/><g font-family="monospace" font-size="${fs}" fill="${hex(o.fg, 'Barras')}">${texts}</g></svg>`;
    },
  },
];
export default tools;
