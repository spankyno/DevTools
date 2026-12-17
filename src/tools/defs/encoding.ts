import type { ToolDef } from '../types';
import { fromBase64, toBase64, toBase64Url, utf8 } from '../lib/bytes';
import { domainToAscii, domainToUnicode } from '../lib/punycode';
import { decodeEntities, encodeEntities } from '../lib/entities';
import { tr } from '../../i18n/core';

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

const tools: ToolDef[] = [
  {
    id: 'base64',
    name: 'Base64 Encoder / Decoder',
    desc: tr('Codifica y decodifica Base64 (texto o archivos, estándar o URL-safe).'),
    category: 'Codificación',
    icon: '64',
    sample: tr('Hola, mundo! ¿Qué tal? 👋'),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'encode',
        choices: [
          { value: 'encode', label: tr('Codificar') },
          { value: 'decode', label: tr('Decodificar') },
        ],
      },
      { id: 'urlsafe', label: tr('URL-safe (sin + / =)'), type: 'checkbox', default: false },
    ],
    fileInput: { label: tr('Codificar un archivo…') },
    tip: tr('Al decodificar se aceptan las dos variantes de Base64, con o sin relleno «=».'),
    run(input, _e, o) {
      if (o.mode === 'decode') {
        const bytes = fromBase64(input);
        try {
          return strictUtf8.decode(bytes);
        } catch {
          throw new Error(tr('Se decodificaron {0} bytes, pero no son texto UTF-8 (¿archivo binario?).', bytes.length));
        }
      }
      const b64 = toBase64(utf8(input));
      return o.urlsafe ? toBase64Url(b64) : b64;
    },
    async runFile(file, o) {
      const b64 = toBase64(new Uint8Array(await file.arrayBuffer()));
      return o.urlsafe ? toBase64Url(b64) : b64;
    },
  },
  {
    id: 'url',
    name: 'URL Encoder / Decoder',
    desc: tr('Codifica y decodifica componentes o URLs completas.'),
    category: 'Codificación',
    icon: '↗',
    sample: tr('https://ejemplo.com/buscar?q=hola mundo&lang=es'),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'encode',
        choices: [
          { value: 'encode', label: tr('Codificar') },
          { value: 'decode', label: tr('Decodificar') },
        ],
      },
      {
        id: 'scope',
        label: tr('Alcance'),
        type: 'select',
        default: 'component',
        choices: [
          { value: 'component', label: tr('Componente (encodeURIComponent)') },
          { value: 'full', label: tr('URL completa (encodeURI)') },
        ],
      },
    ],
    run(input, _e, o) {
      try {
        if (o.mode === 'decode') return o.scope === 'full' ? decodeURI(input) : decodeURIComponent(input);
        return o.scope === 'full' ? encodeURI(input) : encodeURIComponent(input);
      } catch {
        throw new Error(tr('Secuencia % no válida en la entrada.'));
      }
    },
  },
  {
    id: 'gzip',
    name: 'Gzip / Deflate Inspector',
    desc: tr('Inspecciona y descomprime gzip, zlib y deflate (cabecera, CRC, tamaños) o comprime texto.'),
    category: 'Codificación',
    icon: 'gz',
    sample: 'H4sIGADxU2UCA25vdGFzLnR4dABjb21lbnRhcmlvIGRlIHBydWViYQDzyM9J1FFwSS0Lyc/PKVb4MH9WA5fHqNio2KgYWAwAPEesSCADAAA=',
    inputLabel: tr('Datos comprimidos (Base64 o hexadecimal) o texto a comprimir'),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'inspect',
        choices: [
          { value: 'inspect', label: tr('Inspeccionar / descomprimir') },
          { value: 'compress', label: tr('Comprimir texto') },
        ],
      },
      {
        id: 'format',
        label: tr('Formato'),
        type: 'select',
        default: 'auto',
        choices: [
          { value: 'auto', label: tr('Automático (al comprimir: gzip)') },
          { value: 'gzip', label: 'gzip' },
          { value: 'zlib', label: 'zlib' },
          { value: 'deflate', label: tr('deflate crudo') },
          { value: 'brotli', label: tr('Brotli (solo si el navegador lo soporta)') },
        ],
      },
      {
        id: 'enc',
        label: tr('Codificación'),
        type: 'select',
        default: 'auto',
        choices: [
          { value: 'auto', label: tr('Automática (Base64 o hex)') },
          { value: 'base64', label: 'Base64' },
          { value: 'hex', label: 'Hexadecimal' },
        ],
      },
    ],
    fileInput: { label: tr('Inspeccionar un archivo .gz / .zz…') },
    hint: tr('Se procesa en tu navegador. La salida descomprimida se limita a 8 MB para protegerte de «bombas de descompresión».'),
    async run(input, _e, o) {
      const { compressReport, decodeInput, inspectCompressed } = await import('../lib/gzip');
      if (o.mode === 'compress') {
        const f = o.format === 'brotli' ? 'brotli' : o.format === 'auto' ? 'gzip' : (o.format as 'gzip' | 'zlib' | 'deflate');
        if (f === 'brotli') throw new Error(tr('Comprimir con Brotli no está disponible en el navegador (solo se puede descomprimir).'));
        return compressReport(input, f, o.enc === 'hex' ? 'hex' : 'base64');
      }
      return inspectCompressed(decodeInput(input, String(o.enc)), String(o.format));
    },
    runFile: async (file, o) => (await import('../lib/gzip')).inspectCompressed(new Uint8Array(await file.arrayBuffer()), String(o.format)),
  },
  {
    id: 'html-entities',
    name: 'HTML Entities',
    desc: tr('Codifica y decodifica entidades HTML (&amp;, &eacute;, &#233;…).'),
    category: 'Codificación',
    icon: '&;',
    sample: tr('<p class="a">Café & té — 5 € © 2026 ¿Qué tal? 👋</p>'),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'basic',
        choices: [
          { value: 'basic', label: tr('Codificar (& < > " \')') },
          { value: 'named', label: tr('Codificar + nombradas (&eacute;)') },
          { value: 'numeric', label: tr('Codificar + numéricas (&#233;)') },
          { value: 'decode', label: tr('Decodificar') },
        ],
      },
    ],
    run: (input, _e, o) => (o.mode === 'decode' ? decodeEntities(input) : encodeEntities(input, o.mode as 'basic' | 'named' | 'numeric')),
  },
  {
    id: 'unicode',
    name: 'Unicode Converter',
    desc: tr('Tabla de puntos de código, escapes \\u y decodificación.'),
    category: 'Codificación',
    icon: 'U+',
    sample: 'Añ€ 😀',
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'table',
        choices: [
          { value: 'table', label: tr('Texto → tabla de caracteres') },
          { value: 'escapes', label: tr('Texto → escapes \\u') },
          { value: 'decode', label: tr('Códigos → texto') },
        ],
      },
    ],
    tip: tr('Para decodificar acepta U+1F600, \\u00e1, \\u{1F600} y &#128512; mezclados con texto.'),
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
      if (cps.length > 500) throw new Error(tr('Máximo 500 caracteres en esta vista.'));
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
        tr('Car.  Código       Decimal   UTF-8'),
        ...cps.map((ch) => {
          const cp = ch.codePointAt(0)!;
          const shown = cp < 32 || cp === 127 ? '·' : ch;
          return `${shown.padEnd(5)} ${('U+' + cp.toString(16).toUpperCase().padStart(4, '0')).padEnd(11)} ${String(cp).padEnd(9)} ${[...enc.encode(ch)].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`;
        }),
      ].join('\n');
    },
  },
  {
    id: 'punycode',
    name: 'Punycode Converter',
    desc: tr('Convierte dominios internacionales (münchen.de ↔ xn--mnchen-3ya.de).'),
    category: 'Codificación',
    icon: 'xn',
    sample: 'münchen.de\nespañol.es\n日本語.jp',
    options: [
      {
        id: 'mode',
        label: tr('Dirección'),
        type: 'select',
        default: 'toAscii',
        choices: [
          { value: 'toAscii', label: 'Unicode → Punycode' },
          { value: 'toUnicode', label: 'Punycode → Unicode' },
        ],
      },
    ],
    tip: tr('Un dominio por línea. No aplica normalización Nameprep: usa minúsculas para obtener el resultado habitual.'),
    run(input, _e, o) {
      return input
        .split(/\r?\n/)
        .map((l) => (o.mode === 'toUnicode' ? domainToUnicode(l.trim()) : domainToAscii(l.trim())))
        .join('\n');
    },
  },
];
export default tools;
