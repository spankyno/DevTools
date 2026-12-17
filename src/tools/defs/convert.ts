import type { ToolDef } from '../types';
import { utf8 } from '../lib/bytes';
import { convertUnits, fmtNum } from '../lib/units';
import { locale, tr } from '../../i18n/core';

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const num = (s: string) => Number(s.trim().replace(',', '.'));
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

function parseBase(s: string, base: number): bigint {
  let acc = 0n;
  const b = BigInt(base);
  for (const ch of s.toLowerCase()) {
    const d = DIGITS.indexOf(ch);
    if (d < 0 || d >= base) throw new Error(tr('«{0}» no es un dígito válido en base {1}.', ch, base));
    acc = acc * b + BigInt(d);
  }
  return acc;
}
const group = (s: string, n: number) => s.replace(new RegExp(`\\B(?=(.{${n}})+$)`, 'g'), ' ');

// ---- tamaños y velocidades ----
const PREFIX: Record<string, number> = { '': 1, k: 1e3, m: 1e6, g: 1e9, t: 1e12, p: 1e15 };
function parseSize(input: string): number {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([kKmMgGtTpP]?)(i?)(b|B|bit|bits|byte|bytes)?\s*$/.exec(input);
  if (!m) throw new Error(tr('Tamaño no válido. Ejemplos: «1.5 GB», «700 MiB», «8 Mb», «4096».'));
  const [, v, p, i, u] = m;
  const bin = i === 'i';
  const mult = p ? (bin ? 1024 ** ('kmgtp'.indexOf(p.toLowerCase()) + 1) : PREFIX[p.toLowerCase()]) : 1;
  const isBits = u === 'b' || u === 'bit' || u === 'bits';
  return (num(v) * mult) / (isBits ? 8 : 1);
}
function parseRate(input: string): number {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([kKmMgGtT]?)(i?)(b|B)(?:ps|\/s)\s*$/.exec(input);
  if (!m) throw new Error(tr('Velocidad no válida. Ejemplos: «100 Mbps» (megabits/s), «12 MB/s» (megabytes/s), «1 Gbps».'));
  const [, v, p, i, u] = m;
  const mult = p ? (i ? 1024 ** ('kmgt'.indexOf(p.toLowerCase()) + 1) : PREFIX[p.toLowerCase()]) : 1;
  return (num(v) * mult) / (u === 'b' ? 8 : 1);
}
function humanDuration(sec: number): string {
  if (sec < 1) return `${fmtNum(sec * 1000)} ms`;
  const d = Math.floor(sec / 86400),
    h = Math.floor((sec % 86400) / 3600),
    mi = Math.floor((sec % 3600) / 60),
    s = Math.round(sec % 60);
  return [d && `${d} d`, h && `${h} h`, mi && `${mi} min`, (s || (!d && !h && !mi)) && `${s} s`].filter(Boolean).join(' ');
}

function kelvinToRgb(k: number): { r: number; g: number; b: number } {
  const t = k / 100,
    c = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return { r: c(r), g: c(g), b: c(b) };
}
const swatch = (out: string) => `<body style="margin:0;height:100vh;background:${/#[0-9a-f]{6}/i.exec(out)?.[0] ?? '#fff'}">`;

const tools: ToolDef[] = [
  {
    id: 'number-base',
    name: 'Number Base Converter',
    desc: tr('Binario, octal, decimal, hexadecimal y cualquier base de 2 a 36.'),
    category: 'Conversión y cálculo',
    icon: '0x',
    sample: '255',
    options: [
      {
        id: 'from',
        label: tr('Base de entrada'),
        type: 'select',
        default: 'auto',
        choices: [
          { value: 'auto', label: tr('Automática (0x, 0b, 0o o decimal)') },
          { value: '2', label: tr('Binaria (2)') },
          { value: '8', label: 'Octal (8)' },
          { value: '10', label: 'Decimal (10)' },
          { value: '16', label: 'Hexadecimal (16)' },
          { value: '36', label: 'Base 36' },
        ],
      },
    ],
    tip: tr('Admite números enteros grandes (sin límite de 53 bits) y negativos.'),
    run(input, _e, o) {
      let s = input.trim().replace(/[\s_]/g, '');
      if (!s) throw new Error(tr('Introduce un número.'));
      const neg = s.startsWith('-');
      if (neg || s.startsWith('+')) s = s.slice(1);
      let base = o.from === 'auto' ? 10 : Number(o.from);
      const pre = /^0([xbo])/i.exec(s);
      if (pre && (o.from === 'auto' || base === { x: 16, b: 2, o: 8 }[pre[1].toLowerCase() as 'x' | 'b' | 'o'])) {
        base = { x: 16, b: 2, o: 8 }[pre[1].toLowerCase() as 'x' | 'b' | 'o'];
        s = s.slice(2);
      }
      if (!s) throw new Error(tr('Falta el valor después del prefijo.'));
      const n = parseBase(s, base);
      const sg = neg && n !== 0n ? '-' : '';
      const bin = n.toString(2);
      return [
        tr('Binario       {0}{1}', sg, group(bin.padStart(Math.ceil(bin.length / 4) * 4, '0'), 4)),
        `Octal         ${sg}${n.toString(8)}`,
        `Decimal       ${sg}${n.toString(10)}`,
        `Hexadecimal   ${sg}${n.toString(16).toUpperCase()}`,
        `Base 36       ${sg}${n.toString(36).toUpperCase()}`,
        '',
        tr('Con prefijo    {0}0b{1}  {2}0o{3}  {4}0x{5}', sg, bin, sg, n.toString(8), sg, n.toString(16)),
        `Bits           ${n === 0n ? 1 : bin.length}`,
      ].join('\n');
    },
  },
  {
    id: 'text-binary',
    name: 'Text ↔ Hex / Binary',
    desc: tr('Convierte texto a hexadecimal, binario, octal o decimal (UTF-8) y viceversa.'),
    category: 'Conversión y cálculo',
    icon: '01',
    sample: 'Hola ñ',
    options: [
      {
        id: 'mode',
        label: tr('Dirección'),
        type: 'select',
        default: 'encode',
        choices: [
          { value: 'encode', label: tr('Texto → código') },
          { value: 'decode', label: tr('Código → texto') },
        ],
      },
      {
        id: 'fmt',
        label: tr('Formato'),
        type: 'select',
        default: 'hex',
        choices: [
          { value: 'hex', label: 'Hexadecimal' },
          { value: 'bin', label: tr('Binario') },
          { value: 'oct', label: 'Octal' },
          { value: 'dec', label: 'Decimal' },
        ],
      },
    ],
    run(input, _e, o) {
      const base = { hex: 16, bin: 2, oct: 8, dec: 10 }[String(o.fmt)]!;
      const width = { hex: 2, bin: 8, oct: 3, dec: 1 }[String(o.fmt)]!;
      if (o.mode === 'decode') {
        let t = input.trim();
        if (o.fmt === 'hex') t = t.replace(/0x/gi, '');
        const tokens = /[\s,;]/.test(t)
          ? t.split(/[\s,;]+/).filter(Boolean)
          : o.fmt === 'hex'
            ? (t.match(/.{1,2}/g) ?? [])
            : o.fmt === 'bin'
              ? (t.match(/.{1,8}/g) ?? [])
              : [t];
        const bytes = tokens.map((x) => {
          const v = parseInt(x, base);
          if (!/^[0-9a-f]+$/i.test(x) || Number.isNaN(v) || v > 255) throw new Error(tr('Byte no válido: «{0}».', x));
          return v;
        });
        try {
          return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
        } catch {
          throw new Error(tr('Los bytes no forman texto UTF-8 válido.'));
        }
      }
      return [...utf8(input)].map((b) => b.toString(base).toUpperCase().padStart(width, '0')).join(' ');
    },
  },
  {
    id: 'byte-converter',
    name: 'Byte Converter',
    desc: tr('Convierte bits, bytes, KB/MB/GB y KiB/MiB/GiB.'),
    category: 'Conversión y cálculo',
    icon: 'GB',
    sample: '1.5 GB',
    tip: tr('Distingue b (bits) de B (bytes), y KB (1000) de KiB (1024).'),
    run(input) {
      const bytes = parseSize(input);
      const dec = ['KB', 'MB', 'GB', 'TB', 'PB'],
        bin = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
      return [
        `Bits        ${fmtNum(bytes * 8)}`,
        `Bytes       ${fmtNum(bytes)}`,
        '',
        ...dec.map((u, i) => `${u.padEnd(11)} ${fmtNum(bytes / 1000 ** (i + 1))}`),
        '',
        ...bin.map((u, i) => `${u.padEnd(11)} ${fmtNum(bytes / 1024 ** (i + 1))}`),
      ].join('\n');
    },
  },
  {
    id: 'percentage',
    name: 'Percentage Calculator',
    desc: tr('Porcentajes de un valor, variaciones, descuentos y aumentos.'),
    category: 'Conversión y cálculo',
    icon: '%',
    sample: '15',
    inputLabel: tr('Valor A'),
    secondLabel: tr('Valor B'),
    secondSample: '200',
    options: [
      {
        id: 'mode',
        label: tr('Cálculo'),
        type: 'select',
        default: 'of',
        choices: [
          { value: 'of', label: tr('A % de B') },
          { value: 'what', label: tr('A es qué % de B') },
          { value: 'change', label: tr('Variación de A a B') },
          { value: 'add', label: tr('B aumentado un A %') },
          { value: 'sub', label: tr('B con descuento del A %') },
        ],
      },
    ],
    run(input, extra, o) {
      const a = num(input),
        b = num(extra);
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error(tr('A y B deben ser números.'));
      switch (o.mode) {
        case 'of':
          return tr('{0} % de {1} = {2}', fmtNum(a), fmtNum(b), fmtNum((a / 100) * b));
        case 'what':
          if (b === 0) throw new Error(tr('B no puede ser 0.'));
          return tr('{0} es el {1} % de {2}', fmtNum(a), fmtNum((a / b) * 100), fmtNum(b));
        case 'change': {
          if (a === 0) throw new Error(tr('A no puede ser 0.'));
          const c = ((b - a) / Math.abs(a)) * 100;
          return tr(
            'De {0} a {1}: {2} del {3} %  ({4}{5})',
            fmtNum(a),
            fmtNum(b),
            c >= 0 ? tr('aumento') : tr('descenso'),
            fmtNum(Math.abs(c)),
            c >= 0 ? '+' : '−',
            fmtNum(Math.abs(b - a)),
          );
        }
        case 'add':
          return `${fmtNum(b)} + ${fmtNum(a)} % = ${fmtNum(b * (1 + a / 100))}`;
        default:
          return tr('{0} − {1} % = {2}  (ahorro: {3})', fmtNum(b), fmtNum(a), fmtNum(b * (1 - a / 100)), fmtNum((b * a) / 100));
      }
    },
  },
  {
    id: 'unit-converter',
    name: 'Unit Converter',
    desc: tr('Longitud, masa, volumen, área, velocidad, tiempo y temperatura.'),
    category: 'Conversión y cálculo',
    icon: '⇌',
    sample: '10 km',
    tip: tr('Escribe «valor unidad»: 10 km, 5 lb, 30 C, 100 mph, 2 gal, 3 ha… Se convierte a todas las unidades de su categoría.'),
    run: (input) => convertUnits(input),
  },
  {
    id: 'css-units',
    name: 'CSS Units Converter',
    desc: tr('Convierte px, rem, em, vw, vh, %, pt, cm, mm e in.'),
    category: 'Conversión y cálculo',
    icon: 'px',
    sample: '24 px',
    options: [
      { id: 'base', label: tr('Tamaño base (px)'), type: 'number', default: 16, min: 1 },
      { id: 'vw', label: tr('Ancho viewport'), type: 'number', default: 1920, min: 1 },
      { id: 'vh', label: tr('Alto viewport'), type: 'number', default: 1080, min: 1 },
      { id: 'parent', label: tr('Padre para % (px)'), type: 'number', default: 800, min: 1 },
    ],
    run(input, _e, o) {
      const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(px|rem|em|vw|vh|vmin|vmax|%|pt|cm|mm|in)\s*$/i.exec(input);
      if (!m) throw new Error(tr('Formato: «valor unidad», por ejemplo «24 px» o «1.5 rem».'));
      const v = num(m[1]),
        base = Number(o.base) || 16,
        vw = Number(o.vw) || 1920,
        vh = Number(o.vh) || 1080,
        par = Number(o.parent) || 800;
      const toPx: Record<string, number> = {
        px: 1,
        rem: base,
        em: base,
        vw: vw / 100,
        vh: vh / 100,
        vmin: Math.min(vw, vh) / 100,
        vmax: Math.max(vw, vh) / 100,
        '%': par / 100,
        pt: 96 / 72,
        cm: 96 / 2.54,
        mm: 96 / 25.4,
        in: 96,
      };
      const px = v * toPx[m[2].toLowerCase()];
      return Object.entries(toPx)
        .filter(([u]) => u !== 'em')
        .map(([u, f]) => `${fmtNum(px / f).padStart(12)} ${u}`)
        .join('\n');
    },
  },
  {
    id: 'aspect-ratio',
    name: 'Aspect Ratio Calculator',
    desc: tr('Simplifica proporciones y calcula dimensiones al redimensionar.'),
    category: 'Conversión y cálculo',
    icon: '16:9',
    sample: '1920x1080',
    secondLabel: tr('Nueva dimensión (opcional): «ancho=1280» o «alto=720»'),
    secondSample: 'ancho=1280',
    run(input, extra) {
      const m = /^\s*(\d+(?:\.\d+)?)\s*[x×:*,\s]\s*(\d+(?:\.\d+)?)\s*$/i.exec(input);
      if (!m) throw new Error(tr('Formato: «ancho x alto», por ejemplo «1920x1080».'));
      const w = Number(m[1]),
        h = Number(m[2]);
      if (!w || !h) throw new Error(tr('Ancho y alto deben ser mayores que 0.'));
      const g = Number.isInteger(w) && Number.isInteger(h) ? gcd(w, h) : 1;
      const out = [
        tr('Proporción:  {0}:{1}', w / g, h / g),
        `Decimal:     ${(w / h).toFixed(4)}`,
        tr('Orientación: {0}', w > h ? tr('horizontal') : w < h ? tr('vertical') : tr('cuadrada')),
      ];
      const e = /^\s*(ancho|alto|w|h)?\s*=?\s*(\d+(?:[.,]\d+)?)\s*$/i.exec(extra);
      if (extra.trim()) {
        if (!e) throw new Error(tr('La nueva dimensión debe ser como «ancho=1280» o «alto=720».'));
        const val = num(e[2]);
        const isH = /^(alto|h)$/i.test(e[1] ?? '');
        out.push(
          '',
          isH
            ? tr('Con alto {0}: ancho = {1}  (≈ {2})', val, fmtNum((val * w) / h), Math.round((val * w) / h))
            : tr('Con ancho {0}: alto = {1}  (≈ {2})', val, fmtNum((val * h) / w), Math.round((val * h) / w)),
        );
      }
      out.push(
        '',
        tr('Tamaños equivalentes:'),
        ...[320, 640, 1280, 1920, 3840].map((x) => `  ${String(x).padStart(5)} × ${Math.round((x * h) / w)}`),
      );
      return out.join('\n');
    },
  },
  {
    id: 'dpi-ppi',
    name: 'Resolution / DPI / PPI',
    desc: tr('Megapíxeles, densidad de píxeles y tamaño de impresión.'),
    category: 'Conversión y cálculo',
    icon: 'dpi',
    sample: '1920x1080',
    secondLabel: tr('Diagonal de la pantalla en pulgadas (opcional)'),
    secondSample: '15.6',
    run(input, extra) {
      const m = /^\s*(\d+)\s*[x×*,\s]\s*(\d+)\s*$/i.exec(input);
      if (!m) throw new Error(tr('Formato: «ancho x alto» en píxeles, por ejemplo «1920x1080».'));
      const w = Number(m[1]),
        h = Number(m[2]);
      const out = [tr('Píxeles totales:  {0}  ({1} MP)', (w * h).toLocaleString(locale()), ((w * h) / 1e6).toFixed(2))];
      const diag = extra.trim() ? num(extra) : NaN;
      if (extra.trim()) {
        if (!(diag > 0)) throw new Error(tr('La diagonal debe ser un número mayor que 0.'));
        const ppi = Math.hypot(w, h) / diag,
          k = diag / Math.hypot(w, h);
        out.push(
          tr('Densidad:         {0} PPI', ppi.toFixed(1)),
          tr(
            'Tamaño físico:    {0} × {1} in  ({2} × {3} cm)',
            (w * k).toFixed(2),
            (h * k).toFixed(2),
            (w * k * 2.54).toFixed(1),
            (h * k * 2.54).toFixed(1),
          ),
        );
      }
      out.push(
        '',
        tr('Tamaño de impresión según DPI:'),
        ...[72, 150, 300, 600].map(
          (d) =>
            `  ${String(d).padStart(3)} DPI → ${(w / d).toFixed(2)} × ${(h / d).toFixed(2)} in  (${((w / d) * 2.54).toFixed(1)} × ${((h / d) * 2.54).toFixed(1)} cm)`,
        ),
      );
      return out.join('\n');
    },
  },
  {
    id: 'data-transfer',
    name: 'Data Transfer Calculator',
    desc: tr('Calcula cuánto tarda en transferirse un archivo según la velocidad.'),
    category: 'Conversión y cálculo',
    icon: '⇅',
    sample: '4.7 GB',
    inputLabel: tr('Tamaño'),
    secondLabel: tr('Velocidad (Mbps = megabits/s · MB/s = megabytes/s)'),
    secondSample: '100 Mbps',
    options: [{ id: 'eff', label: tr('Rendimiento real (%)'), type: 'number', default: 100, min: 1, max: 100 }],
    tip: tr('En redes reales el rendimiento útil suele ser del 80–95 % por la sobrecarga de los protocolos.'),
    run(input, extra, o) {
      const size = parseSize(input),
        rate = parseRate(extra) * ((Number(o.eff) || 100) / 100);
      if (rate <= 0) throw new Error(tr('La velocidad debe ser mayor que 0.'));
      const t = size / rate;
      return [
        tr('Tamaño:     {0} bytes', fmtNum(size)),
        tr('Velocidad:  {0} bytes/s  ({1} Mbps efectivos)', fmtNum(rate), fmtNum((rate * 8) / 1e6)),
        '',
        tr('Tiempo:     {0}', humanDuration(t)),
        tr('Segundos:   {0}', fmtNum(t)),
      ].join('\n');
    },
  },
  {
    id: 'color-temperature',
    name: 'Color Temperature',
    desc: tr('Convierte temperatura de color (Kelvin) a RGB aproximado.'),
    category: 'Conversión y cálculo',
    icon: 'K',
    sample: '2700',
    preview: swatch,
    tip: tr('Aproximación habitual (Tanner Helland) válida de 1000 K a 40000 K.'),
    run(input) {
      const k = num(input);
      if (!(k >= 1000 && k <= 40000)) throw new Error(tr('Introduce una temperatura entre 1000 y 40000 K.'));
      const { r, g, b } = kelvinToRgb(k);
      const name =
        k < 2000
          ? tr('Llama de vela')
          : k < 3300
            ? tr('Bombilla incandescente / luz cálida')
            : k < 4500
              ? tr('Luz blanca neutra')
              : k < 5800
                ? tr('Luz de día (flash, mediodía)')
                : k < 7500
                  ? tr('Cielo nublado / pantalla estándar (D65 ≈ 6500 K)')
                  : tr('Sombra / cielo azul');
      return `${Math.round(k)} K  →  ${name}\n\nHEX  #${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}\nRGB  rgb(${r}, ${g}, ${b})`;
    },
  },
  {
    id: 'calculator',
    name: 'Scientific Calculator',
    desc: tr('Calculadora científica por líneas: funciones, variables, ans, factorial y modo grados/radianes.'),
    category: 'Conversión y cálculo',
    icon: '∑',
    sample:
      tr('# Una expresión por línea. «ans» es el resultado anterior.\n') +
      '2 + 3 * 4\n' +
      'sqrt(144) + 3^2\n' +
      tr('sin(pi / 6)\n') +
      'ln(e^2)\n' +
      'r = 5\n' +
      'pi * r^2\n' +
      '10! / (3! * 7!)\n' +
      'ans * 2\n' +
      'comb(52, 5)\n' +
      '0.1 + 0.2',
    inputLabel: tr('Expresiones (una por línea)'),
    options: [
      {
        id: 'angle',
        label: tr('Ángulos'),
        type: 'select',
        default: 'rad',
        choices: [
          { value: 'rad', label: tr('Radianes') },
          { value: 'deg', label: tr('Grados') },
        ],
      },
      { id: 'precision', label: tr('Cifras significativas'), type: 'number', default: 12, min: 1, max: 17 },
    ],
    live: 300,
    hint: tr(
      'Operadores: + - * / % ^ (o **) y ! (factorial). Multiplicación implícita de izquierda a derecha: 2pi = 2*pi, pero 1/2pi = (1/2)*pi. Constantes: pi, e, tau, phi. Funciones: sin, cos, tan, asin, acos, atan, atan2, sinh, cosh, tanh, asinh, acosh, atanh, sqrt, cbrt, abs, exp, ln, log, log2, log10, pow, floor, ceil, trunc, sign, round, min, max, sum, avg, hypot, mod, gcd, lcm, fact, comb, perm, rad, deg.',
    ),
    tip: tr(
      'Nunca usa eval: el análisis es propio y todo ocurre en tu navegador. Los números son decimales de doble precisión (≈ 15–17 cifras): 0.1 + 0.2 se muestra como 0.3 gracias a las cifras significativas, pero no es aritmética exacta.',
    ),
    async run(input, _e, o) {
      const { evaluate, MAX_LINES } = await import('../lib/calc');
      const lines = evaluate(input, { angle: o.angle === 'deg' ? 'deg' : 'rad', precision: Number(o.precision) || 12 });
      if (!lines.length) throw new Error(tr('Escribe una expresión, p. ej. 2 + 3 * 4 (máximo ') + MAX_LINES + tr(' líneas).'));
      return lines
        .map((l) =>
          !l.ok ? (l.source ? `${l.source}   ⚠ ${l.text}` : l.text) : l.assign ? `${l.source}   →  ${l.text}` : `${l.source} = ${l.text}`,
        )
        .join('\n');
    },
  },
];
export default tools;
