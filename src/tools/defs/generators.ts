import type { ToolDef } from '../types';
import { randomInt } from '../lib/bytes';
import { parseColor, toHex } from '../lib/color';
import { dflt } from '../lib/interop';
import { escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { qrPayload } from '../lib/qrpayload';
import { tr } from '../../i18n/core';

// ───────────── generators ─────────────
function uuid7(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let ms = Date.now();
  for (let i = 5; i >= 0; i--) {
    b[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const clamp = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

const NOMBRES = ['Alex', 'Sam', tr('Lucía'), 'Daniel', 'Noa', 'Mario', 'Carla', 'Hugo', 'Elena', 'Pablo'];

const tools0: ToolDef[] = [
  {
    id: 'uuid',
    name: 'UUID Generator',
    desc: tr('Genera UUID v4 (aleatorio) y v7 (ordenable por fecha).'),
    category: 'Generadores',
    icon: '✳',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'version',
        label: tr('Versión'),
        type: 'select',
        default: 'v4',
        choices: [
          { value: 'v4', label: tr('v4 (aleatorio)') },
          { value: 'v7', label: tr('v7 (con marca de tiempo)') },
        ],
      },
      { id: 'count', label: tr('Cantidad'), type: 'number', default: 5, min: 1, max: 1000 },
      { id: 'upper', label: tr('Mayúsculas'), type: 'checkbox', default: false },
      { id: 'nodash', label: tr('Sin guiones'), type: 'checkbox', default: false },
    ],
    tip: tr('Los UUID v7 empiezan por la hora actual en milisegundos, así que se ordenan cronológicamente.'),
    run(_i, _e, o) {
      const n = clamp(o.count, 1, 1000, 5);
      const list = Array.from({ length: n }, () => (o.version === 'v7' ? uuid7() : crypto.randomUUID()));
      return list
        .map((u) => (o.nodash ? u.replace(/-/g, '') : u))
        .map((u) => (o.upper ? u.toUpperCase() : u))
        .join('\n');
    },
  },
  {
    id: 'password',
    sensitive: true,
    name: 'Password Generator',
    desc: tr('Contraseñas aleatorias seguras y configurables.'),
    category: 'Generadores',
    icon: '•••',
    sample: '',
    noInput: true,
    options: [
      { id: 'length', label: tr('Longitud'), type: 'number', default: 20, min: 8, max: 128 },
      { id: 'count', label: tr('Cantidad'), type: 'number', default: 3, min: 1, max: 50 },
      { id: 'upper', label: tr('Mayúsculas'), type: 'checkbox', default: true },
      { id: 'digits', label: tr('Números'), type: 'checkbox', default: true },
      { id: 'symbols', label: tr('Símbolos'), type: 'checkbox', default: true },
      { id: 'ambiguous', label: tr('Evitar caracteres ambiguos (0 O l 1 I)'), type: 'checkbox', default: true },
    ],
    hint: tr('Se generan con crypto.getRandomValues en tu navegador y no se guardan en ningún sitio.'),
    run(_i, _e, o) {
      const amb = (s: string) => (o.ambiguous ? s.replace(/[0O1lI]/g, '') : s);
      const sets = [amb('abcdefghijklmnopqrstuvwxyz')];
      if (o.upper) sets.push(amb('ABCDEFGHIJKLMNOPQRSTUVWXYZ'));
      if (o.digits) sets.push(amb('0123456789'));
      if (o.symbols) sets.push('!@#$%&*_-+=?');
      const pool = sets.join('');
      const len = clamp(o.length, 8, 128, 20);
      return Array.from({ length: clamp(o.count, 1, 50, 3) }, () => {
        const chars = sets.map((s) => s[randomInt(s.length)]); // al menos uno de cada tipo
        while (chars.length < len) chars.push(pool[randomInt(pool.length)]);
        for (let i = chars.length - 1; i > 0; i--) {
          const j = randomInt(i + 1);
          [chars[i], chars[j]] = [chars[j], chars[i]];
        }
        return chars.join('');
      }).join('\n');
    },
  },
  {
    id: 'fake-data',
    name: 'Fake Data Generator',
    desc: tr('Genera datos ficticios en JSON para pruebas.'),
    category: 'Generadores',
    icon: '✧',
    sample: '',
    noInput: true,
    options: [{ id: 'count', label: tr('Registros'), type: 'number', default: 10, min: 1, max: 500 }],
    hint: tr('Datos inventados; los correos usan el dominio reservado example.test.'),
    run: (_i, _e, o) =>
      JSON.stringify(
        Array.from({ length: clamp(o.count, 1, 500, 10) }, (_, i) => ({
          id: i + 1,
          [tr('nombre')]: NOMBRES[i % NOMBRES.length],
          email: `${tr('usuario')}${i + 1}@example.test`,
          [tr('edad')]: 18 + randomInt(50),
          [tr('activo')]: i % 3 !== 0,
        })),
        null,
        2,
      ),
  },
];

// ───────────── generators-pro ─────────────
/* eslint-disable @typescript-eslint/no-explicit-any */
const svgPage = (svg: string) =>
  page(
    `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa">${svg.replace(/^<svg /, '<svg style="max-width:92%;max-height:92%;height:auto" ')}</div>`,
  );
const hex = (v: unknown, label: string) => {
  try {
    return toHex(parseColor(String(v)));
  } catch {
    throw new Error(tr('Color no válido en «{0}».', label));
  }
};
const int = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

const BARCODE_HELP: Record<string, string> = {
  CODE128: tr('Admite caracteres ASCII.'),
  EAN13: tr('Necesita 12 o 13 dígitos (el último es el dígito de control).'),
  EAN8: tr('Necesita 7 u 8 dígitos.'),
  UPC: tr('Necesita 11 o 12 dígitos.'),
  CODE39: tr('Solo A–Z, 0–9, espacio y - . $ / + %.'),
  ITF14: tr('Necesita 13 o 14 dígitos.'),
};

// ---------- Lorem ipsum ----------
const LOREM =
  'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(
    ' ',
  );

function sentence(): string {
  const n = 8 + randomInt(9);
  const w = Array.from({ length: n }, word);
  if (n > 10) w[4 + randomInt(n - 8)] += ',';
  return (
    w
      .join(' ')
      .replace(/^./, (c) => c.toUpperCase())
      .replace(/,$/, '') + '.'
  );
}

const word = () => LOREM[randomInt(LOREM.length)];

const tools1: ToolDef[] = [
  {
    id: 'qr',
    name: 'QR Code Generator',
    desc: tr('Genera códigos QR en SVG: texto, URL, Wi-Fi, correo o teléfono.'),
    category: 'Generadores',
    icon: '▚',
    sample: 'https://example.com/ayuda',
    inputLabel: tr('Contenido (URL/texto, SSID en tipo Wi-Fi, correo o teléfono)'),
    secondLabel: tr('Contraseña Wi-Fi (solo tipo Wi-Fi) o mensaje SMS'),
    secondSample: '',
    options: [
      {
        id: 'type',
        label: tr('Tipo'),
        type: 'select',
        default: 'text',
        choices: [
          { value: 'text', label: tr('Texto / URL') },
          { value: 'wifi', label: 'Wi-Fi' },
          { value: 'email', label: tr('Correo') },
          { value: 'tel', label: tr('Teléfono') },
          { value: 'sms', label: 'SMS' },
        ],
      },
      {
        id: 'wifiSec',
        label: tr('Seguridad Wi-Fi'),
        type: 'select',
        default: 'WPA',
        choices: [
          { value: 'WPA', label: 'WPA/WPA2/WPA3' },
          { value: 'WEP', label: 'WEP' },
          { value: 'nopass', label: tr('Sin contraseña') },
        ],
      },
      { id: 'hidden', label: tr('Red oculta'), type: 'checkbox', default: false },
      {
        id: 'ecl',
        label: tr('Corrección de errores'),
        type: 'select',
        default: 'M',
        choices: [
          { value: 'L', label: 'L (7 %)' },
          { value: 'M', label: 'M (15 %)' },
          { value: 'Q', label: 'Q (25 %)' },
          { value: 'H', label: 'H (30 %)' },
        ],
      },
      { id: 'margin', label: tr('Margen (módulos)'), type: 'number', default: 4, min: 0, max: 20 },
      { id: 'size', label: tr('Ancho (px)'), type: 'number', default: 256, min: 64, max: 2048 },
      { id: 'dark', label: tr('Color'), type: 'text', default: '#000000' },
      { id: 'light', label: tr('Fondo'), type: 'text', default: '#ffffff' },
    ],
    export: { ext: 'svg', mime: 'image/svg+xml' },
    preview: (out) => svgPage(out),
    tip: tr(
      'Para que se lea bien, el color debe ser mucho más oscuro que el fondo (no inviertas los colores) y deja un margen de 4 módulos.',
    ),
    async run(input, extra, o) {
      const text = qrPayload(input, extra, { type: String(o.type), wifiSec: String(o.wifiSec), hidden: Boolean(o.hidden) });
      const QR = dflt<any>(await import('qrcode'));
      try {
        return (await QR.toString(text, {
          type: 'svg',
          errorCorrectionLevel: String(o.ecl),
          margin: int(o.margin, 0, 20, 4),
          width: int(o.size, 64, 2048, 256),
          color: { dark: hex(o.dark, tr('Color')), light: hex(o.light, tr('Fondo')) },
        })) as string;
      } catch (e) {
        if (/too big|amount of data/i.test((e as Error).message))
          throw new Error(
            tr(
              'Hay demasiados datos para un código QR (el máximo es ~2900 bytes con corrección L). Acorta el contenido o baja el nivel de corrección.',
            ),
          );
        throw e;
      }
    },
  },
  {
    id: 'barcode',
    name: 'Barcode Generator',
    desc: tr('Genera códigos de barras SVG: Code 128, EAN-13, EAN-8, UPC-A, Code 39 e ITF-14.'),
    category: 'Generadores',
    icon: '|||',
    sample: tr('Producto-0042'),
    options: [
      {
        id: 'format',
        label: tr('Formato'),
        type: 'select',
        default: 'CODE128',
        choices: [
          { value: 'CODE128', label: 'Code 128' },
          { value: 'EAN13', label: 'EAN-13' },
          { value: 'EAN8', label: 'EAN-8' },
          { value: 'UPC', label: 'UPC-A' },
          { value: 'CODE39', label: 'Code 39' },
          { value: 'ITF14', label: 'ITF-14' },
        ],
      },
      { id: 'bw', label: tr('Ancho de barra (px)'), type: 'number', default: 2, min: 1, max: 8 },
      { id: 'height', label: tr('Alto (px)'), type: 'number', default: 80, min: 20, max: 300 },
      { id: 'margin', label: tr('Margen (px)'), type: 'number', default: 10, min: 0, max: 50 },
      { id: 'text', label: tr('Mostrar el valor'), type: 'checkbox', default: true },
      { id: 'fg', label: tr('Barras'), type: 'text', default: '#000000' },
      { id: 'bg', label: tr('Fondo'), type: 'text', default: '#ffffff' },
    ],
    export: { ext: 'svg', mime: 'image/svg+xml' },
    preview: (out) => svgPage(out),
    tip: tr(
      'En EAN-13, EAN-8, UPC-A e ITF-14 el dígito de control se calcula solo si lo omites. Para uso comercial real, los EAN/UPC deben asignarse por GS1.',
    ),
    async run(input, _e, o) {
      const value = input.trim();
      const fmt = String(o.format);
      if (!value) throw new Error(tr('Escribe el valor del código de barras.'));
      const JsBarcode = dflt<any>(await import('jsbarcode'));
      const data: any = {};
      let valid = true;
      try {
        JsBarcode(data, value, {
          format: fmt,
          valid: (v: boolean) => {
            valid = v;
          },
        });
      } catch {
        valid = false;
      }
      if (!valid || !data.encodings?.length) throw new Error(tr('Valor no válido para {0}. {1}', fmt, BARCODE_HELP[fmt]));
      const bw = int(o.bw, 1, 8, 2),
        h = int(o.height, 20, 300, 80),
        m = int(o.margin, 0, 50, 10),
        fs = 16;
      const showText = Boolean(o.text);
      const modules = (data.encodings as { data: string }[]).reduce((s, e) => s + e.data.length, 0);
      const W = modules * bw + 2 * m,
        H = 2 * m + h + (showText ? fs + 4 : 0);
      let x = m,
        path = '',
        texts = '';
      for (const e of data.encodings as { data: string; text: string; options: { textAlign?: string } }[]) {
        const w = e.data.length * bw;
        for (let k = 0; k < e.data.length;) {
          if (e.data[k] !== '1') {
            k++;
            continue;
          }
          let r = k;
          while (r < e.data.length && e.data[r] === '1') r++;
          path += `M${x + k * bw} ${m}h${(r - k) * bw}v${h}h-${(r - k) * bw}z`;
          k = r;
        }
        if (showText && e.text) {
          const al = e.options?.textAlign ?? 'center';
          const tx = al === 'left' ? x : al === 'right' ? x + w : x + w / 2;
          texts += tr(
            '<text x="{0}" y="{1}" text-anchor="{2}">{3}</text>',
            tx,
            m + h + fs,
            al === 'left' ? 'start' : al === 'right' ? 'end' : 'middle',
            escapeHtml(e.text),
          );
        }
        x += w;
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="${hex(o.bg, tr('Fondo'))}"/><path d="${path}" fill="${hex(o.fg, tr('Barras'))}"/><g font-family="monospace" font-size="${fs}" fill="${hex(o.fg, tr('Barras'))}">${texts}</g></svg>`;
    },
  },
  {
    id: 'lorem',
    name: 'Lorem Ipsum Generator',
    desc: tr('Genera texto de relleno por párrafos, frases o palabras.'),
    category: 'Generadores',
    icon: '¶',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'unit',
        label: tr('Unidad'),
        type: 'select',
        default: 'paragraphs',
        choices: [
          { value: 'paragraphs', label: tr('Párrafos') },
          { value: 'sentences', label: tr('Frases') },
          { value: 'words', label: tr('Palabras') },
        ],
      },
      { id: 'count', label: tr('Cantidad'), type: 'number', default: 3, min: 1, max: 100 },
      { id: 'classic', label: tr('Empezar con «Lorem ipsum…»'), type: 'checkbox', default: true },
    ],
    run(_i, _e, o) {
      const n = clamp(o.count, 1, o.unit === 'words' ? 1000 : 100, 3);
      const classic = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';
      let out: string;
      if (o.unit === 'words') out = Array.from({ length: n }, word).join(' ');
      else if (o.unit === 'sentences') out = Array.from({ length: n }, sentence).join(' ');
      else out = Array.from({ length: n }, () => Array.from({ length: 3 + randomInt(4) }, sentence).join(' ')).join('\n\n');
      if (o.classic)
        out =
          o.unit === 'words'
            ? 'lorem ipsum dolor sit amet consectetur adipiscing elit'.split(' ').concat(out.split(' ')).slice(0, n).join(' ')
            : classic + ' ' + out.replace(/^[^.]*\.\s?/, '');
      return o.unit === 'words' ? out.replace(/^./, (c) => c.toUpperCase()) : out;
    },
  },
  {
    id: 'random-number',
    name: 'Random Number Generator',
    desc: tr('Números aleatorios enteros o decimales, con o sin repetición.'),
    category: 'Generadores',
    icon: '⚄',
    sample: '',
    noInput: true,
    options: [
      { id: 'min', label: tr('Mínimo'), type: 'number', default: 1 },
      { id: 'max', label: tr('Máximo'), type: 'number', default: 100 },
      { id: 'count', label: tr('Cantidad'), type: 'number', default: 5, min: 1, max: 1000 },
      { id: 'integer', label: tr('Enteros'), type: 'checkbox', default: true },
      { id: 'unique', label: tr('Sin repetir'), type: 'checkbox', default: false },
      { id: 'sort', label: tr('Ordenar'), type: 'checkbox', default: false },
    ],
    hint: tr('Usa crypto.getRandomValues, no Math.random.'),
    run(_i, _e, o) {
      let min = Number(o.min),
        max = Number(o.max);
      if (!Number.isFinite(min) || !Number.isFinite(max)) throw new Error(tr('Mínimo y máximo deben ser números.'));
      if (min > max) [min, max] = [max, min];
      const count = clamp(o.count, 1, 1000, 5);
      const out: number[] = [];
      if (o.integer) {
        min = Math.ceil(min);
        max = Math.floor(max);
        const span = max - min + 1;
        if (span < 1) throw new Error(tr('No hay enteros en ese rango.'));
        if (o.unique && count > span) throw new Error(tr('Solo hay {0} enteros distintos en ese rango.', span));
        const seen = new Set<number>();
        while (out.length < count) {
          const v =
            span <= 2 ** 32
              ? min + randomInt(span)
              : min + Math.floor((crypto.getRandomValues(new Uint32Array(2)).reduce((a, x) => a * 2 ** 32 + x, 0) / 2 ** 64) * span);
          if (o.unique) {
            if (seen.has(v)) continue;
            seen.add(v);
          }
          out.push(v);
        }
      } else {
        for (let i = 0; i < count; i++)
          out.push(Number((min + (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (max - min)).toFixed(4)));
      }
      if (o.sort) out.sort((a, b) => a - b);
      return out.join('\n');
    },
  },
];

export default [...tools0, ...tools1] as ToolDef[];
