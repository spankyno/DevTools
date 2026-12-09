import type { ToolDef } from '../types';
import { CASES } from '../lib/words';
import { randomInt } from '../lib/bytes';
import { decodeEntities, encodeEntities, escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { parseUnifiedDiff } from '../lib/udiff';

// ───────────── text ─────────────
const tools0: ToolDef[] = [
  {
    id: 'regex',
    name: 'Regex Tester',
    desc: 'Prueba expresiones regulares y muestra coincidencias y grupos.',
    category: 'Texto',
    icon: '.*',
    sample: '\\b\\w+@\\w+\\.\\w+\\b',
    secondLabel: 'Texto donde buscar',
    secondSample: 'Escribe a ana@correo.es o a luis@ejemplo.com para más info.',
    options: [{ id: 'flags', label: 'Flags', type: 'text', default: 'g' }],
    hint: 'Una expresión con retroceso excesivo puede bloquear la pestaña. Evita patrones como (a+)+.',
    run(input, extra, o) {
      if (!input) throw new Error('Escribe una expresión regular en el primer campo.');
      const flags = String(o.flags).includes('g') ? String(o.flags) : String(o.flags) + 'g';
      const ms = [...extra.matchAll(new RegExp(input, flags))];
      if (!ms.length) return 'Sin coincidencias.';
      return (
        `${ms.length} coincidencia(s)\n\n` +
        ms
          .map((m, i) => {
            const groups = m.slice(1).map((g, k) => `    grupo ${k + 1}: ${g ?? '(sin captura)'}`);
            const named = m.groups ? Object.entries(m.groups).map(([k, v]) => `    «${k}»: ${v ?? '(sin captura)'}`) : [];
            return [`#${i + 1}  «${m[0]}»  @ ${m.index}`, ...groups, ...named].join('\n');
          })
          .join('\n')
      );
    },
  },
  {
    id: 'case',
    name: 'Case Converter',
    desc: 'camelCase, PascalCase, snake_case, kebab-case, MAYÚSCULAS y más.',
    category: 'Texto',
    icon: 'Aa',
    sample: 'DevTools toolbox: herramientas para desarrolladores',
    options: [
      {
        id: 'mode',
        label: 'Formato',
        type: 'select',
        default: 'all',
        choices: [{ value: 'all', label: 'Todos' }, ...CASES.map((c) => ({ value: c.id, label: c.label }))],
      },
    ],
    tip: 'Reconoce palabras en camelCase, PascalCase, snake_case y kebab-case de la entrada.',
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

// ---------- Contraseñas ----------
const COMMON = [
  'password',
  'contraseña',
  'contrasena',
  'qwerty',
  'admin',
  'letmein',
  'welcome',
  'iloveyou',
  'monkey',
  'dragon',
  'football',
  'abc123',
  'login',
  'master',
  'sunshine',
  'princess',
  'azerty',
  '123456',
  '12345678',
  '111111',
  '000000',
  'secreto',
  'hola',
];
const SEQ = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
function humanTime(sec: number): string {
  if (sec < 1) return 'menos de un segundo';
  const u: [number, string][] = [
    [60, 'segundos'],
    [60, 'minutos'],
    [24, 'horas'],
    [365, 'días'],
    [100, 'años'],
    [Infinity, 'siglos'],
  ];
  let v = sec,
    i = 0;
  while (i < u.length - 1 && v >= u[i][0]) {
    v /= u[i][0];
    i++;
  }
  return v >= 1e6 ? 'millones de ' + u[i][1] : `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i][1]}`;
}
function strength(pw: string) {
  const low = pw.toLowerCase();
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/\d/.test(pw)) pool += 10;
  if (/[ -/:-@[-`{-~]/.test(pw)) pool += 33;
  if (/[^\x00-\x7f]/.test(pw)) pool += 30;
  let bits = pw.length * Math.log2(Math.max(pool, 1));
  const issues: string[] = [];
  if (COMMON.some((c) => low === c || low.replace(/[\d!@#$%^&*._-]+$/g, '') === c)) {
    bits = Math.min(bits, 12);
    issues.push('Es una contraseña muy común o una variación trivial de una.');
  }
  const body = low.replace(/[\d\W_]{1,4}$/, '');
  const leet = body
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b');
  if (/^[a-z]{5,}$/.test(leet) && bits > 34) {
    bits = 34;
    issues.push('Parece una palabra con sustituciones (0→o, 4→a…) y un sufijo: es un patrón muy típico que los atacantes prueban primero.');
  }
  if (/(.)\1{2,}/.test(pw)) {
    bits -= 6;
    issues.push('Tiene caracteres repetidos seguidos.');
  }
  if (
    SEQ.some((s) => {
      for (let i = 0; i + 4 <= s.length; i++) {
        const q = s.slice(i, i + 4);
        if (low.includes(q) || low.includes([...q].reverse().join(''))) return true;
      }
      return false;
    })
  ) {
    bits -= 8;
    issues.push('Contiene una secuencia predecible (abcd, 1234, qwer…).');
  }
  if (pw.length < 12) issues.push('Es corta: lo ideal son 12 caracteres o más.');
  if (pool <= 26) issues.push('Mezcla más tipos de caracteres, o usa una frase larga.');
  return { bits: Math.max(0, bits), pool, issues };
}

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
        throw new Error('Cadena JSON no válida (¿hay comillas sin escapar?).');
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

// ---------- Lorem ipsum ----------
const LOREM =
  'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(
    ' ',
  );
const word = () => LOREM[randomInt(LOREM.length)];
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

const tools1: ToolDef[] = [
  {
    id: 'text-counter',
    name: 'Text Counter',
    desc: 'Cuenta caracteres, palabras, líneas, párrafos y tiempo de lectura.',
    category: 'Texto',
    icon: 'Σ',
    sample: 'Escribe o pega un texto.\nEsta es la segunda línea.\n\nY un segundo párrafo con acentos y emojis 👋.',
    run(input) {
      const words = input.match(/\S+/g)?.length ?? 0;
      const chars = [...input].length;
      const paragraphs = input.split(/\n\s*\n/).filter((p) => p.trim()).length;
      const sentences = input.split(/[.!?…]+(?:\s|$)/).filter((p) => p.trim()).length;
      const min = words / 200;
      return [
        `Caracteres:             ${chars}`,
        `Sin espacios:           ${input.replace(/\s/g, '').length}`,
        `Palabras:               ${words}`,
        `Frases:                 ${sentences}`,
        `Líneas:                 ${input ? lines(input).length : 0}`,
        `Párrafos:               ${paragraphs}`,
        `Bytes (UTF-8):          ${new TextEncoder().encode(input).length}`,
        `Lectura (200 ppm):      ${words ? (min < 1 ? 'menos de 1 min' : `${Math.ceil(min)} min`) : '–'}`,
      ].join('\n');
    },
  },
  {
    id: 'text-sorter',
    name: 'Text Sorter',
    desc: 'Ordena líneas alfabética, natural o aleatoriamente.',
    category: 'Texto',
    icon: 'A↓',
    sample: 'banana\nManzana\ncereza\narchivo10\narchivo2\n\nálamo',
    options: [
      {
        id: 'order',
        label: 'Orden',
        type: 'select',
        default: 'asc',
        choices: [
          { value: 'asc', label: 'A → Z' },
          { value: 'desc', label: 'Z → A' },
          { value: 'natural', label: 'Natural (archivo2 < archivo10)' },
          { value: 'length', label: 'Por longitud' },
          { value: 'reverse', label: 'Invertir el orden' },
          { value: 'shuffle', label: 'Aleatorio' },
        ],
      },
      { id: 'ignoreCase', label: 'Ignorar mayúsculas', type: 'checkbox', default: true },
      { id: 'trim', label: 'Recortar espacios', type: 'checkbox', default: true },
      { id: 'removeEmpty', label: 'Quitar líneas vacías', type: 'checkbox', default: true },
    ],
    run(input, _e, o) {
      let l = lines(input);
      if (o.trim) l = l.map((x) => x.trim());
      if (o.removeEmpty) l = l.filter(Boolean);
      const col = new Intl.Collator('es', { sensitivity: o.ignoreCase ? 'base' : 'variant', numeric: o.order === 'natural' });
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
    desc: 'Elimina líneas duplicadas o informa de cuáles se repiten.',
    category: 'Texto',
    icon: '⊜',
    sample: 'uno\ndos\nUno\ntres\ndos\ndos',
    options: [
      {
        id: 'mode',
        label: 'Modo',
        type: 'select',
        default: 'remove',
        choices: [
          { value: 'remove', label: 'Quitar duplicados (conserva la 1.ª)' },
          { value: 'unique', label: 'Dejar solo las que no se repiten' },
          { value: 'report', label: 'Informe de repetidas' },
        ],
      },
      { id: 'ignoreCase', label: 'Ignorar mayúsculas', type: 'checkbox', default: false },
      { id: 'trim', label: 'Recortar espacios', type: 'checkbox', default: true },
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
        return out.length ? out.join('\n') : '✓ No hay líneas repetidas.';
      }
      const seen = new Set<string>();
      return l.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true))).join('\n');
    },
  },
  {
    id: 'line-breaks',
    name: 'Line Break Converter',
    desc: 'Convierte saltos de línea (LF, CRLF, CR) o une líneas.',
    category: 'Texto',
    icon: '↵',
    sample: 'Línea 1\r\nLínea 2\nLínea 3\rLínea 4',
    options: [
      {
        id: 'to',
        label: 'Convertir a',
        type: 'select',
        default: 'lf',
        choices: [
          { value: 'lf', label: 'LF (Linux/macOS)' },
          { value: 'crlf', label: 'CRLF (Windows)' },
          { value: 'cr', label: 'CR (Mac clásico)' },
          { value: 'space', label: 'Unir con espacios' },
          { value: 'none', label: 'Unir sin separador' },
        ],
      },
    ],
    tip: 'CRLF y CR no se ven en pantalla, pero se conservan al copiar o exportar.',
    run(input, _e, o) {
      const l = input.split(/\r\n|\r|\n/);
      return l.join({ lf: '\n', crlf: '\r\n', cr: '\r', space: ' ', none: '' }[String(o.to)] ?? '\n');
    },
  },
  {
    id: 'whitespace',
    name: 'Whitespace Cleaner',
    desc: 'Limpia espacios sobrantes, tabulaciones y líneas vacías.',
    category: 'Texto',
    icon: '␣',
    sample: '   Texto   con   espacios\textra   \n\n\n   y líneas vacías   ',
    options: [
      { id: 'trim', label: 'Recortar cada línea', type: 'checkbox', default: true },
      { id: 'collapse', label: 'Reducir espacios repetidos', type: 'checkbox', default: true },
      { id: 'removeEmpty', label: 'Quitar líneas vacías', type: 'checkbox', default: true },
      { id: 'tabs', label: 'Tabuladores → espacios', type: 'checkbox', default: false },
      { id: 'all', label: 'Quitar TODO el espacio en blanco', type: 'checkbox', default: false },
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
    desc: 'Invierte caracteres, palabras o líneas.',
    category: 'Texto',
    icon: '↔',
    sample: 'Hola mundo\nSegunda línea',
    options: [
      {
        id: 'mode',
        label: 'Invertir',
        type: 'select',
        default: 'chars',
        choices: [
          { value: 'chars', label: 'Caracteres' },
          { value: 'words', label: 'Orden de palabras' },
          { value: 'lines', label: 'Orden de líneas' },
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
    desc: 'Convierte títulos en slugs para URLs.',
    category: 'Texto',
    icon: '-',
    sample: '¡Cómo crear una URL amigable! Niño & café',
    options: [
      {
        id: 'sep',
        label: 'Separador',
        type: 'select',
        default: '-',
        choices: [
          { value: '-', label: 'Guion ( - )' },
          { value: '_', label: 'Guion bajo ( _ )' },
          { value: '.', label: 'Punto ( . )' },
        ],
      },
      { id: 'lower', label: 'Minúsculas', type: 'checkbox', default: true },
      { id: 'max', label: 'Longitud máx. (0 = sin límite)', type: 'number', default: 0, min: 0, max: 200 },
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
    desc: 'Escapa o desescapa texto para JSON, JS, HTML, XML, regex, SQL o CSV.',
    category: 'Texto',
    icon: '\\"',
    sample: 'Dijo: "hola"\nLínea 2 con \\ y \'comillas\'',
    options: [
      {
        id: 'format',
        label: 'Formato',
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
        label: 'Acción',
        type: 'select',
        default: 'escape',
        choices: [
          { value: 'escape', label: 'Escapar' },
          { value: 'unescape', label: 'Desescapar' },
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
    desc: 'Extrae correos, URLs, teléfonos, IPs, números, fechas y más de un texto.',
    category: 'Texto',
    icon: '⌕',
    sample:
      'Contacto: ana@correo.es y luis.p@ejemplo.com. Web: https://ejemplo.com/ayuda?id=3.\nTel: +34 612 345 678. Servidor 192.168.1.20. Fecha 2026-11-26 #devtools @ana_dev',
    options: [
      {
        id: 'type',
        label: 'Extraer',
        type: 'select',
        default: 'emails',
        choices: [
          { value: 'emails', label: 'Correos' },
          { value: 'urls', label: 'URLs' },
          { value: 'phones', label: 'Teléfonos' },
          { value: 'ipv4', label: 'IPv4' },
          { value: 'numbers', label: 'Números' },
          { value: 'hashtags', label: 'Hashtags' },
          { value: 'mentions', label: 'Menciones' },
          { value: 'dates', label: 'Fechas' },
          { value: 'uuids', label: 'UUIDs' },
        ],
      },
      { id: 'unique', label: 'Sin repetidos', type: 'checkbox', default: true },
    ],
    run(input, _e, o) {
      const def = EXTRACT[String(o.type)];
      let found = (input.match(def.re) ?? []).map((m) => (def.clean ? def.clean(m) : m)).filter((m): m is string => !!m);
      if (o.unique) found = [...new Set(found)];
      return found.length ? `${found.length} resultado(s)\n\n${found.join('\n')}` : 'No se encontró nada de ese tipo.';
    },
  },
  {
    id: 'lorem',
    name: 'Lorem Ipsum Generator',
    desc: 'Genera texto de relleno por párrafos, frases o palabras.',
    category: 'Generadores',
    icon: '¶',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'unit',
        label: 'Unidad',
        type: 'select',
        default: 'paragraphs',
        choices: [
          { value: 'paragraphs', label: 'Párrafos' },
          { value: 'sentences', label: 'Frases' },
          { value: 'words', label: 'Palabras' },
        ],
      },
      { id: 'count', label: 'Cantidad', type: 'number', default: 3, min: 1, max: 100 },
      { id: 'classic', label: 'Empezar con «Lorem ipsum…»', type: 'checkbox', default: true },
    ],
    run(_i, _e, o) {
      const n = clampInt(o.count, 1, o.unit === 'words' ? 1000 : 100, 3);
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
    desc: 'Números aleatorios enteros o decimales, con o sin repetición.',
    category: 'Generadores',
    icon: '⚄',
    sample: '',
    noInput: true,
    options: [
      { id: 'min', label: 'Mínimo', type: 'number', default: 1 },
      { id: 'max', label: 'Máximo', type: 'number', default: 100 },
      { id: 'count', label: 'Cantidad', type: 'number', default: 5, min: 1, max: 1000 },
      { id: 'integer', label: 'Enteros', type: 'checkbox', default: true },
      { id: 'unique', label: 'Sin repetir', type: 'checkbox', default: false },
      { id: 'sort', label: 'Ordenar', type: 'checkbox', default: false },
    ],
    hint: 'Usa crypto.getRandomValues, no Math.random.',
    run(_i, _e, o) {
      let min = Number(o.min),
        max = Number(o.max);
      if (!Number.isFinite(min) || !Number.isFinite(max)) throw new Error('Mínimo y máximo deben ser números.');
      if (min > max) [min, max] = [max, min];
      const count = clampInt(o.count, 1, 1000, 5);
      const out: number[] = [];
      if (o.integer) {
        min = Math.ceil(min);
        max = Math.floor(max);
        const span = max - min + 1;
        if (span < 1) throw new Error('No hay enteros en ese rango.');
        if (o.unique && count > span) throw new Error(`Solo hay ${span} enteros distintos en ese rango.`);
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
  {
    id: 'html-entities',
    name: 'HTML Entities',
    desc: 'Codifica y decodifica entidades HTML (&amp;, &eacute;, &#233;…).',
    category: 'Codificación',
    icon: '&;',
    sample: '<p class="a">Café & té — 5 € © 2026 ¿Qué tal? 👋</p>',
    options: [
      {
        id: 'mode',
        label: 'Modo',
        type: 'select',
        default: 'basic',
        choices: [
          { value: 'basic', label: 'Codificar (& < > " \')' },
          { value: 'named', label: 'Codificar + nombradas (&eacute;)' },
          { value: 'numeric', label: 'Codificar + numéricas (&#233;)' },
          { value: 'decode', label: 'Decodificar' },
        ],
      },
    ],
    run: (input, _e, o) => (o.mode === 'decode' ? decodeEntities(input) : encodeEntities(input, o.mode as 'basic' | 'named' | 'numeric')),
  },
  {
    id: 'unicode',
    name: 'Unicode Converter',
    desc: 'Tabla de puntos de código, escapes \\u y decodificación.',
    category: 'Codificación',
    icon: 'U+',
    sample: 'Añ€ 😀',
    options: [
      {
        id: 'mode',
        label: 'Modo',
        type: 'select',
        default: 'table',
        choices: [
          { value: 'table', label: 'Texto → tabla de caracteres' },
          { value: 'escapes', label: 'Texto → escapes \\u' },
          { value: 'decode', label: 'Códigos → texto' },
        ],
      },
    ],
    tip: 'Para decodificar acepta U+1F600, \\u00e1, \\u{1F600} y &#128512; mezclados con texto.',
    run(input, _e, o) {
      if (o.mode === 'decode') {
        return input.replace(
          /U\+([0-9a-fA-F]{1,6})|\\u\{([0-9a-fA-F]{1,6})\}|\\u([0-9a-fA-F]{4})|&#x([0-9a-fA-F]+);|&#(\d+);/g,
          (m, a, b, c, d, e) => {
            const cp = a ? parseInt(a, 16) : b ? parseInt(b, 16) : c ? parseInt(c, 16) : d ? parseInt(d, 16) : Number(e);
            return cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : m;
          },
        );
      }
      const cps = [...input];
      if (cps.length > 500) throw new Error('Máximo 500 caracteres en esta vista.');
      if (o.mode === 'escapes')
        return cps
          .map((ch) => {
            const cp = ch.codePointAt(0)!;
            return cp < 128
              ? ch
              : cp > 0xffff
                ? `\\u{${cp.toString(16).toUpperCase()}}`
                : `\\u${cp.toString(16).toUpperCase().padStart(4, '0')}`;
          })
          .join('');
      const enc = new TextEncoder();
      return [
        'Car.  Código       Decimal   UTF-8',
        ...cps.map((ch) => {
          const cp = ch.codePointAt(0)!;
          const shown = cp < 32 || cp === 127 ? '·' : ch;
          return `${shown.padEnd(5)} ${('U+' + cp.toString(16).toUpperCase().padStart(4, '0')).padEnd(11)} ${String(cp).padEnd(9)} ${[...enc.encode(ch)].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`;
        }),
      ].join('\n');
    },
  },
  {
    id: 'password-strength',
    name: 'Password Strength Checker',
    desc: 'Estima la fortaleza y el tiempo de ataque de una contraseña.',
    category: 'Seguridad',
    icon: '▰',
    sample: 'Tr0ub4dor&3',
    hint: 'Se evalúa solo en tu navegador y nunca se guarda ni se envía. Aun así, evita pegar contraseñas reales que uses en servicios importantes. No usa diccionarios: si contiene palabras o nombres, es más débil de lo que indica.',
    tip: 'Es una estimación orientativa (fuerza bruta con un atacante rápido), no una garantía.',
    run(input) {
      if (!input) throw new Error('Escribe una contraseña para evaluarla.');
      const pw = lines(input)[0];
      const { bits, pool, issues } = strength(pw);
      const label = bits < 28 ? 'Muy débil' : bits < 36 ? 'Débil' : bits < 60 ? 'Media' : bits < 80 ? 'Fuerte' : 'Muy fuerte';
      const seconds = 2 ** bits / 1e10 / 2;
      return [
        `Fortaleza:   ${label}  (~${Math.round(bits)} bits de entropía)`,
        `Longitud:    ${[...pw].length} caracteres · alfabeto estimado de ${pool}`,
        `Tiempo medio de ataque offline (10.000 millones de intentos/s): ${humanTime(seconds)}`,
        '',
        ...(issues.length
          ? ['Problemas detectados:', ...issues.map((i) => '  • ' + i)]
          : ['✓ No se detectaron patrones débiles evidentes.']),
      ].join('\n');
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
    desc: 'Previsualiza Markdown (GFM: tablas, tareas, tachado) y obtén el HTML saneado.',
    category: 'Texto',
    icon: 'M↓',
    view: 'html',
    sample:
      '# Hola\n\nEscribe **Markdown** aquí con ~~tachado~~ y `código`.\n\n- [x] Tarea hecha\n- [ ] Tarea pendiente\n\n| Lenguaje | Año |\n|---|---|\n| JavaScript | 1995 |\n\n> Una cita\n\n[Un enlace](https://example.com)',
    options: [
      {
        id: 'out',
        label: 'Salida',
        type: 'select',
        default: 'page',
        choices: [
          { value: 'page', label: 'Página con estilos' },
          { value: 'fragment', label: 'Solo el HTML (fragmento)' },
        ],
      },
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
    desc: 'Convierte HTML a Markdown limpio.',
    category: 'Texto',
    icon: 'H→M',
    sample:
      '<h1>Título</h1>\n<p>Texto con <strong>negrita</strong>, <em>cursiva</em> y un <a href="https://example.com">enlace</a>.</p>\n<ul><li>Uno</li><li>Dos</li></ul>\n<pre><code>const x = 1;</code></pre>',
    options: [
      {
        id: 'heading',
        label: 'Títulos',
        type: 'select',
        default: 'atx',
        choices: [
          { value: 'atx', label: '# ATX' },
          { value: 'setext', label: 'Subrayados (Setext)' },
        ],
      },
      {
        id: 'bullet',
        label: 'Viñetas',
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
        label: 'Bloques de código',
        type: 'select',
        default: 'fenced',
        choices: [
          { value: 'fenced', label: 'Con ``` (fenced)' },
          { value: 'indented', label: 'Con sangría' },
        ],
      },
    ],
    tip: 'Los <script> y <style> se descartan. Las tablas HTML no se convierten a tablas Markdown.',
    async run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce HTML.');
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
const CSS =
  '<style>body{margin:0;font:12px/1.5 ui-monospace,Menlo,monospace;color:#1d2332}.r{white-space:pre-wrap;padding:0 8px;min-height:1.5em}.a{background:#e6ffec}.d{background:#ffebe9}.h{background:#ddf4ff;color:#0550ae}.f{background:#f0f1f5;font-weight:600;padding:4px 8px;border-top:1px solid #d0d4de}.n{display:inline-block;width:34px;color:#8a90a2;text-align:right;margin-right:8px;user-select:none}ins{background:#abf2bc;text-decoration:none}del{background:#ffc1bb}.m{color:#8a90a2}</style>';
const norm = (s: string) => (s === '' || s.endsWith('\n') ? s : s + '\n');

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
    desc: 'Compara dos textos por líneas, palabras o caracteres, o genera un parche unificado.',
    category: 'Texto',
    icon: '⇄',
    sample: 'Primera línea\nLínea que cambia\nFin',
    secondLabel: 'Segundo texto',
    secondSample: 'Primera línea\nLínea cambiada\nFin\nLínea nueva',
    inputLabel: 'Texto original',
    options: [
      {
        id: 'mode',
        label: 'Modo',
        type: 'select',
        default: 'lines',
        choices: [
          { value: 'lines', label: 'Por líneas' },
          { value: 'words', label: 'Por palabras' },
          { value: 'chars', label: 'Por caracteres' },
          { value: 'patch', label: 'Parche unificado (git apply)' },
        ],
      },
      { id: 'ws', label: 'Ignorar espacios en blanco', type: 'checkbox', default: false },
      { id: 'context', label: 'Contexto (parche)', type: 'number', default: 3, min: 0, max: 20 },
    ],
    tip: 'En palabras y caracteres lo borrado se marca [-así-] y lo añadido {+así+}.',
    preview: (out, _i, _e, o) => previewText(String(o.mode), out),
    async run(input, extra, o) {
      const D = await import('diff');
      const a = input.replace(/\r\n/g, '\n'),
        b = extra.replace(/\r\n/g, '\n');
      const same = '✓ Sin diferencias.';
      if (o.mode === 'patch') {
        const ctx = Math.min(20, Math.max(0, Math.floor(Number(o.context)) || 0));
        const p = D.createTwoFilesPatch('a/texto', 'b/texto', norm(a), norm(b), '', '', { context: ctx, ignoreWhitespace: Boolean(o.ws) });
        return p.includes('@@') ? p.replace(/^=+\n/, '') : same;
      }
      if (o.mode === 'words' || o.mode === 'chars') {
        const parts = o.mode === 'words' ? (o.ws ? D.diffWords(a, b) : D.diffWordsWithSpace(a, b)) : D.diffChars(a, b);
        if (parts.every((p) => !p.added && !p.removed)) return same;
        return parts.map((p) => (p.added ? `{+${p.value}+}` : p.removed ? `[-${p.value}-]` : p.value)).join('');
      }
      const parts = D.diffLines(norm(a), norm(b), { ignoreWhitespace: Boolean(o.ws) });
      if (parts.every((p) => !p.added && !p.removed)) return same;
      return parts
        .flatMap((p) =>
          p.value
            .replace(/\n$/, '')
            .split('\n')
            .map((l) => (p.added ? '+ ' : p.removed ? '- ' : '  ') + l),
        )
        .join('\n');
    },
  },
  {
    id: 'git-diff',
    name: 'Git Diff Viewer',
    desc: 'Visualiza un diff unificado (git diff, diff -u) con colores y estadísticas por archivo.',
    category: 'Git y desarrollo',
    icon: '±',
    sample:
      'diff --git a/src/app.js b/src/app.js\nindex 83db48f..bf2a1c3 100644\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1,5 +1,6 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n+const c = 4;\n console.log(a, b);\n \ndiff --git a/README.md b/README.md\nnew file mode 100644\n--- /dev/null\n+++ b/README.md\n@@ -0,0 +1,2 @@\n+# Proyecto\n+Descripción\n',
    inputLabel: 'Pega aquí la salida de «git diff»',
    tip: 'La vista de colores aparece bajo el resultado. El análisis es local: el diff no se envía a ningún sitio.',
    preview(_o, input) {
      const files = parseUnifiedDiff(input);
      return page(
        CSS +
          files
            .map((f) => {
              const name = f.status === 'R' ? `${f.oldName} → ${f.newName}` : f.status === 'D' ? f.oldName : f.newName || f.oldName;
              let body = f.status === 'B' ? '<div class="r m">Archivo binario</div>' : '';
              for (const h of f.hunks) {
                let o = h.oldStart,
                  n = h.newStart;
                body += `<div class="r h">${escapeHtml(h.header)}</div>`;
                for (const l of h.lines) {
                  const t = l[0],
                    txt = escapeHtml(l.slice(1)) || ' ';
                  if (t === '+') body += `<div class="r a"><span class="n"></span><span class="n">${n++}</span>+ ${txt}</div>`;
                  else if (t === '-') body += `<div class="r d"><span class="n">${o++}</span><span class="n"></span>- ${txt}</div>`;
                  else if (t === '\\') body += `<div class="r m">${escapeHtml(l)}</div>`;
                  else body += `<div class="r"><span class="n">${o++}</span><span class="n">${n++}</span>  ${txt}</div>`;
                }
              }
              return `<div class="f">${escapeHtml(name)}  <span style="color:#1a7f37">+${f.add}</span> <span style="color:#cf222e">−${f.del}</span></div>${body}`;
            })
            .join(''),
      );
    },
    run(input) {
      if (!input.trim()) throw new Error('Pega un diff unificado.');
      const files = parseUnifiedDiff(input);
      if (!files.length) throw new Error('No se reconoció un diff unificado (busca líneas «@@ -1,3 +1,4 @@»).');
      const add = files.reduce((s, f) => s + f.add, 0),
        del = files.reduce((s, f) => s + f.del, 0);
      const label = { M: 'modificado', A: 'nuevo', D: 'eliminado', R: 'renombrado', B: 'binario' } as const;
      return [
        `${files.length} archivo${files.length === 1 ? '' : 's'} cambiado${files.length === 1 ? '' : 's'}, +${add} −${del}`,
        '',
        ...files.map(
          (f) =>
            `${f.status}  ${(f.status === 'R' ? `${f.oldName} → ${f.newName}` : f.status === 'D' ? f.oldName : f.newName || f.oldName).padEnd(36)} +${f.add} −${f.del}  (${label[f.status]}, ${f.hunks.length} bloque${f.hunks.length === 1 ? '' : 's'})`,
        ),
      ].join('\n');
    },
  },
  {
    id: 'regex-library',
    name: 'Regex Library',
    desc: 'Patrones habituales (correo, URL, IP, UUID, semver, DNI…) con ejemplos que sí y que no encajan.',
    category: 'Texto',
    icon: '.*',
    sample: 'correo',
    inputLabel: 'Buscar (vacío = todos)',
    options: [
      {
        id: 'style',
        label: 'Mostrar como',
        type: 'select',
        default: 'literal',
        choices: [
          { value: 'literal', label: 'Literal /…/flags' },
          { value: 'string', label: 'new RegExp("…") (barras escapadas)' },
        ],
      },
    ],
    live: 300,
    hint: 'Sintaxis de JavaScript. Pruébalos y adáptalos en Regex Tester. Una regex valida la FORMA de un dato, no que exista (un correo, un IBAN o un DNI con formato correcto pueden ser falsos).',
    async run(input, _e, o) {
      const { format: formatPattern, search: searchPatterns } = await import('../lib/regexlib');
      const found = searchPatterns(input);
      if (!found.length)
        throw new Error(`Ningún patrón coincide con «${input.trim()}». Prueba con una palabra más corta (correo, ip, fecha, uuid…).`);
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
          .join('\n\n') + (found.length > 1 ? `\n\n(${found.length} patrones)` : '')
      );
    },
  },
];

export default [...tools0, ...tools1, ...tools2, ...tools3] as ToolDef[];
