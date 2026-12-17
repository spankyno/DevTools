import { fromBase64, toBase64, toHex } from './bytes';
import { tr } from '../../i18n/core';

/** Inspección de datos comprimidos (gzip RFC 1952, zlib RFC 1950, deflate crudo RFC 1951 y Brotli si el navegador lo soporta). */
export type Format = 'gzip' | 'zlib' | 'deflate' | 'brotli';

export const MAX_OUTPUT = 8 * 1024 * 1024; // protección contra «bombas de descompresión»
export const MAX_INPUT = 20 * 1024 * 1024;

let table: Uint32Array | undefined;
export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function adler32(data: Uint8Array): number {
  let a = 1,
    b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

const hex32 = (n: number) => '0x' + n.toString(16).padStart(8, '0');

/** Decodifica la entrada de texto: Base64 (estándar o URL-safe) o hexadecimal. */
export function decodeInput(text: string, enc: string): Uint8Array {
  const t = text.trim();
  if (!t) throw new Error(tr('Pega los datos comprimidos (Base64 o hexadecimal) o elige un archivo.'));
  const hexOnly = /^(?:0x)?[0-9a-fA-F\s:]+$/.test(t);
  const asHex = () => {
    const h = t.replace(/^0x/, '').replace(/[\s:]/g, '');
    if (!/^[0-9a-fA-F]*$/.test(h) || h.length % 2) throw new Error(tr('Hexadecimal no válido (debe tener un número par de dígitos).'));
    return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
  };
  if (enc === 'hex') return asHex();
  if (enc === 'base64') return fromBase64(t);
  // Automático: la cabecera gzip en hexadecimal («1f8b08…») también es Base64 válido, así que se decide por lo que sale.
  if (hexOnly && t.replace(/^0x/, '').replace(/[\s:]/g, '').length % 2 === 0) {
    const h = asHex();
    if ((h[0] === 0x1f && h[1] === 0x8b) || looksZlib(h)) return h;
  }
  return fromBase64(t);
}

const looksZlib = (b: Uint8Array) => b.length >= 2 && (b[0] & 0x0f) === 8 && b[0] >> 4 <= 7 && ((b[0] << 8) | b[1]) % 31 === 0;

export const detectFormat = (b: Uint8Array): Format => (b[0] === 0x1f && b[1] === 0x8b ? 'gzip' : looksZlib(b) ? 'zlib' : 'deflate');

const OS = [
  'FAT (MS-DOS/Windows)',
  'Amiga',
  'VMS',
  'Unix',
  'VM/CMS',
  'Atari TOS',
  'HPFS (OS/2)',
  'Macintosh',
  'Z-System',
  'CP/M',
  'TOPS-20',
  'NTFS (Windows)',
  'QDOS',
  'Acorn RISCOS',
];

export type GzipHeader = {
  method: number;
  flags: string[];
  mtime: Date | null;
  level: string;
  os: string;
  name?: string;
  comment?: string;
  extraBytes?: number;
  headerBytes: number;
  headerCrcOk?: boolean;
  trailer?: { crc: number; isize: number };
  problems: string[];
};

const latin1 = (b: Uint8Array) => [...b].map((c) => String.fromCharCode(c)).join('');

export function parseGzip(b: Uint8Array): GzipHeader {
  if (b.length < 18) throw new Error(tr('Datos demasiado cortos para ser un gzip (mínimo 18 bytes).'));
  if (b[0] !== 0x1f || b[1] !== 0x8b) throw new Error(tr('No empieza por la firma gzip (1f 8b).'));
  const problems: string[] = [];
  const flg = b[3];
  if (flg & 0xe0) problems.push(tr('Hay bits reservados activos en las banderas: el archivo puede no ser un gzip estándar.'));
  const flags = [
    flg & 1 && tr('texto (FTEXT)'),
    flg & 2 && tr('CRC de cabecera'),
    flg & 4 && tr('campo extra'),
    flg & 8 && tr('nombre'),
    flg & 16 && tr('comentario'),
  ].filter(Boolean) as string[];
  const mt = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
  let i = 10;
  const out: GzipHeader = {
    method: b[2],
    flags,
    mtime: mt ? new Date(mt * 1000) : null,
    level: b[8] === 2 ? tr('máxima compresión') : b[8] === 4 ? tr('compresión más rápida') : tr('normal / no indicado'),
    os: b[9] === 255 ? tr('desconocido') : (OS[b[9]] ?? tr('código {0}', b[9])),
    headerBytes: 10,
    problems,
  };
  const need = (n: number) => {
    if (i + n > b.length) throw new Error(tr('La cabecera gzip está truncada.'));
  };
  const cstr = () => {
    const s = i;
    while (i < b.length && b[i] !== 0) i++;
    if (i >= b.length) throw new Error(tr('La cabecera gzip está truncada (cadena sin terminar).'));
    return latin1(b.subarray(s, i++));
  };
  if (flg & 4) {
    need(2);
    const xlen = b[i] | (b[i + 1] << 8);
    i += 2;
    need(xlen);
    out.extraBytes = xlen;
    i += xlen;
  }
  if (flg & 8) out.name = cstr();
  if (flg & 16) out.comment = cstr();
  if (flg & 2) {
    need(2);
    const stored = b[i] | (b[i + 1] << 8);
    out.headerCrcOk = (crc32(b.subarray(0, i)) & 0xffff) === stored;
    i += 2;
  }
  out.headerBytes = i;
  if (b.length - i >= 8) {
    const t = b.subarray(b.length - 8);
    out.trailer = {
      crc: (t[0] | (t[1] << 8) | (t[2] << 16) | (t[3] << 24)) >>> 0,
      isize: (t[4] | (t[5] << 8) | (t[6] << 16) | (t[7] << 24)) >>> 0,
    };
  }
  return out;
}

export type Inflated = { data: Uint8Array; truncated: boolean; error?: string; recovered?: boolean };

/** Descomprime con un tope de salida y conserva lo ya descomprimido si el flujo está dañado a mitad. */
// Ojo con los nombres de la API de streams: 'deflate' es zlib (con cabecera) y 'deflate-raw' es el flujo crudo.
const STREAM_NAME: Record<Format, string> = { gzip: 'gzip', zlib: 'deflate', deflate: 'deflate-raw', brotli: 'brotli' };

export async function inflate(bytes: Uint8Array, format: Format, limit = MAX_OUTPUT): Promise<Inflated> {
  const name = STREAM_NAME[format];
  if (typeof DecompressionStream === 'undefined')
    throw new Error(tr('Este navegador no incluye DecompressionStream: no puede descomprimir.'));
  let ds: DecompressionStream;
  try {
    ds = new DecompressionStream(name as CompressionFormat);
  } catch {
    throw new Error(name === 'brotli' ? tr('Este navegador no soporta descomprimir Brotli.') : tr('Formato no soportado: {0}.', name));
  }
  const w = ds.writable.getWriter();
  w.write(bytes as BufferSource).catch(() => {});
  w.close().catch(() => {});
  const r = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  let error: string | undefined;
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      if (total + value.length > limit) {
        chunks.push(value.subarray(0, limit - total));
        total = limit;
        truncated = true;
        await r.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.length;
    }
  } catch (e) {
    error = (e as Error).message || tr('datos corruptos');
  }
  const data = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    data.set(c, o);
    o += c.length;
  }
  return { data, truncated, error };
}

/**
 * Plan B cuando el descompresor del navegador rechaza un flujo gzip/zlib (CRC o Adler falsos) y no entrega nada:
 * inflar el cuerpo deflate «a pelo» con fflate, que no comprueba sumas, y con el mismo tope de salida.
 */
export async function inflateLenient(body: Uint8Array, limit = MAX_OUTPUT): Promise<Inflated | null> {
  const { Inflate } = await import('fflate');
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  const STOP = new Error('limit');
  try {
    const inf = new Inflate((chunk) => {
      if (total + chunk.length > limit) {
        chunks.push(chunk.subarray(0, limit - total));
        total = limit;
        truncated = true;
        throw STOP;
      }
      chunks.push(chunk);
      total += chunk.length;
    });
    inf.push(body, true);
  } catch (e) {
    if (e !== STOP) return null;
  }
  const data = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    data.set(c, o);
    o += c.length;
  }
  return { data, truncated, recovered: true };
}

/**
 * Plan B para gzip con varios miembros concatenados (RFC 1952 lo permite): algunos descompresores se detienen
 * al final del primer miembro y rechazan el resto como «trailing junk». El Gunzip de fflate los recorre todos.
 */
export async function inflateGzipMembers(bytes: Uint8Array, limit = MAX_OUTPUT): Promise<Inflated | null> {
  const { Gunzip } = await import('fflate');
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  const STOP = new Error('limit');
  try {
    const gun = new Gunzip((chunk) => {
      if (total + chunk.length > limit) {
        chunks.push(chunk.subarray(0, limit - total));
        total = limit;
        truncated = true;
        throw STOP;
      }
      chunks.push(chunk);
      total += chunk.length;
    });
    gun.push(bytes, true);
  } catch (e) {
    if (e !== STOP && !total) return null;
  }
  const data = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    data.set(c, o);
    o += c.length;
  }
  return { data, truncated, recovered: true };
}

export async function deflateBytes(data: Uint8Array, format: 'gzip' | 'zlib' | 'deflate'): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') throw new Error(tr('Este navegador no incluye CompressionStream: no puede comprimir.'));
  const cs = new CompressionStream(format === 'deflate' ? 'deflate-raw' : format === 'zlib' ? 'deflate' : 'gzip');
  const w = cs.writable.getWriter();
  w.write(data as BufferSource).catch(() => {});
  w.close().catch(() => {});
  const chunks: Uint8Array[] = [];
  const r = cs.readable.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

const fmtBytes = (n: number) => (n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(1)} KB (${n} bytes)`);
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)} %` : '—');

function preview(data: Uint8Array): string {
  if (!data.length) return tr('(vacío)');
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, 4000));
    return tr('Contenido (texto UTF-8, primeros {0} caracteres):\n', Math.min(2000, [...text].length)) + [...text].slice(0, 2000).join('');
  } catch {
    /* binario */
  }
  const head = data.subarray(0, 128);
  const lines: string[] = [];
  for (let i = 0; i < head.length; i += 16) {
    const row = head.subarray(i, i + 16);
    lines.push(
      i.toString(16).padStart(4, '0') +
        '  ' +
        [...row]
          .map((x) => x.toString(16).padStart(2, '0'))
          .join(' ')
          .padEnd(47) +
        '  ' +
        [...row].map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join(''),
    );
  }
  return tr('Contenido (binario, primeros 128 bytes):\n') + lines.join('\n');
}

export async function inspectCompressed(bytes: Uint8Array, requested: string): Promise<string> {
  if (bytes.length > MAX_INPUT)
    throw new Error(tr('Datos demasiado grandes ({0}): el máximo es {1}.', fmtBytes(bytes.length), fmtBytes(MAX_INPUT)));
  const format: Format = requested === 'auto' ? detectFormat(bytes) : (requested as Format);
  const L: string[] = [];
  const warn: string[] = [];
  let expectCrc: { label: string; value: number; fn: (d: Uint8Array) => number } | null = null;
  let expectSize: number | null = null;

  if (format === 'gzip') {
    const h = parseGzip(bytes);
    L.push(tr('Formato: gzip (RFC 1952)'));
    L.push(tr('Método: {0}', h.method === 8 ? 'deflate' : tr('desconocido (') + h.method + ')'));
    L.push(tr('Fecha de modificación: {0}', h.mtime ? h.mtime.toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : tr('no indicada')));
    L.push(tr('Nivel (XFL): {0}', h.level));
    L.push(tr('Sistema de origen: {0}', h.os));
    if (h.name !== undefined) L.push(tr('Nombre original: {0}', h.name));
    if (h.comment !== undefined) L.push(tr('Comentario: {0}', h.comment));
    if (h.extraBytes !== undefined) L.push(tr('Campo extra: {0} bytes', h.extraBytes));
    L.push(tr('Banderas: {0}', h.flags.length ? h.flags.join(', ') : tr('ninguna')));
    L.push(tr('Cabecera: {0} bytes', h.headerBytes));
    if (h.headerCrcOk !== undefined) L.push(tr('CRC de cabecera: {0}', h.headerCrcOk ? tr('✓ correcto') : tr('✗ NO coincide')));
    warn.push(...h.problems);
    if (h.trailer) {
      expectCrc = { label: 'CRC-32', value: h.trailer.crc, fn: crc32 };
      expectSize = h.trailer.isize;
    }
  } else if (format === 'zlib') {
    if (!looksZlib(bytes)) throw new Error(tr('La cabecera zlib no es válida (CMF/FLG incorrectos).'));
    const cinfo = bytes[0] >> 4;
    const level = [tr('más rápido'), tr('rápido'), tr('por defecto'), tr('máxima compresión')][bytes[1] >> 6];
    L.push(tr('Formato: zlib (RFC 1950)'));
    L.push(tr('Método: deflate'));
    L.push(`Ventana: ${2 ** (cinfo + 8)} bytes`);
    L.push(tr('Nivel (FLEVEL): {0}', level));
    if (bytes[1] & 0x20) {
      L.push(
        tr('Diccionario predefinido: sí (id Adler-32 ') +
          hex32(((bytes[2] << 24) | (bytes[3] << 16) | (bytes[4] << 8) | bytes[5]) >>> 0) +
          ')',
      );
      throw new Error(L.join('\n') + tr('\n\nEste flujo necesita un diccionario externo: no se puede descomprimir sin él.'));
    }
    if (bytes.length >= 6)
      expectCrc = {
        label: 'Adler-32',
        value:
          ((bytes[bytes.length - 4] << 24) | (bytes[bytes.length - 3] << 16) | (bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1]) >>>
          0,
        fn: adler32,
      };
  } else if (format === 'deflate') {
    L.push(tr('Formato: deflate crudo (RFC 1951), sin cabecera ni suma de comprobación'));
  } else {
    L.push(tr('Formato: Brotli (RFC 7932)'));
  }
  L.push(tr('Tamaño comprimido: {0}', fmtBytes(bytes.length)));

  let res = await inflate(bytes, format);
  if (res.error && format === 'gzip') {
    // Varios miembros concatenados: si el plan B saca más contenido que el primer miembro, es el bueno.
    const rec = await inflateGzipMembers(bytes);
    if (rec && rec.data.length > res.data.length) res = { ...rec, error: res.error };
  }
  if (res.error && !res.data.length && (format === 'gzip' || format === 'zlib')) {
    const body = format === 'gzip' ? bytes.subarray(parseGzip(bytes).headerBytes, bytes.length - 8) : bytes.subarray(2, bytes.length - 4);
    const rec = await inflateLenient(body);
    if (rec && rec.data.length) res = { ...rec, error: res.error };
  }
  if (res.error && !res.data.length)
    throw new Error(
      L.join('\n') +
        tr(
          '\n\n✗ No se pudo descomprimir: {0}{1}',
          res.error,
          format === 'deflate'
            ? tr('\n(Con «Automático» se asume deflate crudo cuando no hay cabecera gzip ni zlib: ¿es el formato correcto?)')
            : '',
        ),
    );
  L.push(
    tr(
      'Tamaño descomprimido: {0}{1}{2}',
      res.truncated ? tr('más de ') : '',
      fmtBytes(res.data.length),
      res.truncated ? tr(' (se detuvo al llegar al límite de ') + fmtBytes(MAX_OUTPUT) + ')' : '',
    ),
  );
  if (!res.truncated && res.data.length) L.push(tr('Relación comprimido/original: {0}', pct(bytes.length, res.data.length)));
  if (res.error)
    warn.push(
      res.recovered
        ? tr(
            'El descompresor del navegador rechaza estos datos («{0}»), pero se han podido leer ignorando las sumas de comprobación.',
            res.error,
          )
        : tr('El flujo se interrumpe: {0}. Se muestra lo descomprimido hasta ese punto.', res.error),
    );
  if (res.truncated) warn.push(tr('Posible «bomba de descompresión»: los datos se expanden muchísimo más que su tamaño comprimido.'));
  if (!res.truncated) {
    // También con el flujo dañado: el descompresor ya rechaza un CRC falso, pero aquí se enseña qué no coincide.
    if (expectCrc) {
      const got = expectCrc.fn(res.data);
      L.push(
        tr(
          '{0}: {1} (declarado {2}{3})',
          expectCrc.label,
          got === expectCrc.value ? tr('✓ coincide') : tr('✗ NO coincide'),
          hex32(expectCrc.value),
          got === expectCrc.value ? '' : tr(', calculado ') + hex32(got),
        ),
      );
      // Solo tiene sentido sospechar de varios miembros si el tamaño tampoco cuadra (si cuadra, lo que falla es el contenido).
      if (got !== expectCrc.value && format === 'gzip' && expectSize !== res.data.length >>> 0)
        warn.push(tr('Si el archivo tiene varios miembros gzip concatenados, solo el último trae el CRC que se compara aquí.'));
    }
    if (expectSize !== null) {
      const got = res.data.length >>> 0;
      L.push(
        tr(
          'Tamaño original declarado (ISIZE): {0} ({1}{2})',
          got === expectSize ? tr('✓ coincide') : tr('✗ NO coincide'),
          expectSize,
          got === expectSize ? '' : ', real ' + got,
        ),
      );
    }
  }
  if (res.error && !res.truncated && expectCrc && res.data.length) {
    const sizeOk = expectSize === res.data.length >>> 0;
    warn.push(
      sizeOk
        ? tr('El tamaño coincide pero la suma de comprobación no: el contenido parece alterado.')
        : tr('Ni el tamaño ni la suma coinciden: lo normal es un archivo truncado o dañado.'),
    );
  }
  if (warn.length) L.push('', ...warn.map((w) => '⚠ ' + w));
  L.push('', preview(res.data));
  return L.join('\n');
}

export async function compressReport(text: string, format: 'gzip' | 'zlib' | 'deflate', enc: string): Promise<string> {
  const raw = new TextEncoder().encode(text);
  const out = await deflateBytes(raw, format);
  const body = enc === 'hex' ? toHex(out) : toBase64(out);
  return [
    tr('Formato: {0}', format === 'deflate' ? tr('deflate crudo') : format),
    `Original: ${fmtBytes(raw.length)}`,
    tr('Comprimido: {0} ({1} del original)', fmtBytes(out.length), pct(out.length, raw.length)),
    '',
    `${enc === 'hex' ? 'Hexadecimal' : 'Base64'}:`,
    body,
  ].join('\n');
}
