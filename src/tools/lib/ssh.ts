import { fromBase64 } from './bytes';
import { md5 } from './md5';
import { tr } from '../../i18n/core';

/** Análisis de claves PÚBLICAS SSH (formato OpenSSH / authorized_keys y RFC 4716). Nunca acepta claves privadas. */
export type SshKey = {
  /** Opciones de authorized_keys que preceden a la clave (from="…", command="…"…). */
  options: string;
  /** Tipo declarado en la línea (ssh-ed25519, ssh-rsa…). */
  type: string;
  algorithm: string;
  bits: number | null;
  comment: string;
  /** Detalles específicos (exponente, curva, aplicación FIDO…). */
  details: string[];
  warnings: string[];
  sha256: string;
  md5: string;
  blobBytes: number;
};

const MAX_KEYS = 200;
const MAX_LINE = 20_000;
const TYPE_RE = /^(?:ssh-[a-z0-9-]+|ecdsa-sha2-[a-z0-9]+|sk-[a-z0-9@.-]+)$/;

class Reader {
  private i = 0;
  constructor(private b: Uint8Array) {}
  get rest() {
    return this.b.length - this.i;
  }
  u32(): number {
    if (this.rest < 4) throw new Error(tr('La clave está truncada o dañada.'));
    const v = ((this.b[this.i] << 24) | (this.b[this.i + 1] << 16) | (this.b[this.i + 2] << 8) | this.b[this.i + 3]) >>> 0;
    this.i += 4;
    return v;
  }
  bytes(): Uint8Array {
    const n = this.u32();
    if (n > this.rest) throw new Error(tr('La clave está truncada o dañada (longitud interna incorrecta).'));
    const out = this.b.subarray(this.i, this.i + n);
    this.i += n;
    return out;
  }
  string(): string {
    return new TextDecoder().decode(this.bytes());
  }
}

/** Longitud en bits de un entero sin signo (big-endian), ignorando ceros a la izquierda. */
export function bitLength(b: Uint8Array): number {
  let i = 0;
  while (i < b.length && b[i] === 0) i++;
  if (i === b.length) return 0;
  return (b.length - i - 1) * 8 + (32 - Math.clz32(b[i]));
}

const big = (b: Uint8Array) => (b.length ? BigInt('0x' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('')) : 0n);

const sha256b64 = async (blob: Uint8Array) => {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', blob as BufferSource));
  let s = '';
  for (const x of d) s += String.fromCharCode(x);
  return 'SHA256:' + btoa(s).replace(/=+$/, '');
};
const md5colon = (blob: Uint8Array) => 'MD5:' + (md5(blob).match(/../g) ?? []).join(':');

const CURVES: Record<string, number> = { nistp256: 256, nistp384: 384, nistp521: 521 };

function describe(type: string, blob: Uint8Array) {
  const r = new Reader(blob);
  const inner = r.string();
  const details: string[] = [];
  const warnings: string[] = [];
  let bits: number | null = null;
  let algorithm = inner;

  if (inner === 'ssh-rsa') {
    algorithm = 'RSA';
    const e = r.bytes();
    const n = r.bytes();
    bits = bitLength(n);
    const ev = big(e);
    details.push(tr('Exponente público: {0}', ev));
    if (bits < 2048)
      warnings.push(
        tr('RSA de {0} bits: demasiado corta, se considera insegura. Genera una nueva (Ed25519, o RSA de 3072 bits o más).', bits),
      );
    else if (bits < 3072) details.push(tr('2048 bits es aceptable hoy; para claves nuevas lo habitual es Ed25519.'));
    if (ev < 65537n) warnings.push(tr('Exponente público inusualmente pequeño ({0}): el estándar es 65537.', ev));
  } else if (inner === 'ssh-dss') {
    algorithm = 'DSA';
    const p = r.bytes();
    r.bytes(); // q
    r.bytes(); // g
    r.bytes(); // y
    bits = bitLength(p);
    warnings.push(tr('DSA está obsoleto: OpenSSH lo desactiva por defecto desde la versión 7.0 y solo admite claves de 1024 bits.'));
  } else if (inner === 'ssh-ed25519') {
    algorithm = 'Ed25519';
    const k = r.bytes();
    bits = 256;
    if (k.length !== 32) warnings.push(tr('La clave Ed25519 debería medir 32 bytes y mide {0}: está dañada.', k.length));
  } else if (inner.startsWith('ecdsa-sha2-')) {
    const curve = r.string();
    const point = r.bytes();
    const nominal = CURVES[curve];
    algorithm = tr('ECDSA ') + (nominal ? 'P-' + nominal : curve);
    bits = nominal ?? null;
    details.push(tr('Curva: {0}', curve));
    if (!nominal) warnings.push(tr('Curva desconocida: «{0}».', curve));
    else {
      if (inner !== `ecdsa-sha2-${curve}`) warnings.push(tr('El tipo ({0}) no coincide con la curva ({1}).', inner, curve));
      if (point[0] !== 4 || point.length !== 1 + 2 * Math.ceil(nominal / 8))
        warnings.push(tr('El punto de la curva no tiene el formato esperado (sin comprimir): la clave parece dañada.'));
    }
  } else if (inner === 'sk-ssh-ed25519@openssh.com') {
    algorithm = tr('Ed25519 en clave de seguridad FIDO');
    r.bytes();
    details.push(tr('Aplicación: {0}', r.string()));
    bits = 256;
    details.push(tr('Clave de seguridad FIDO: la clave privada no sale del dispositivo.'));
  } else if (inner === 'sk-ecdsa-sha2-nistp256@openssh.com') {
    algorithm = tr('ECDSA P-256 en clave de seguridad FIDO');
    r.string();
    r.bytes();
    details.push(tr('Aplicación: {0}', r.string()));
    bits = 256;
    details.push(tr('Clave de seguridad FIDO: la clave privada no sale del dispositivo.'));
  } else {
    warnings.push(tr('Tipo de clave no reconocido («{0}»): solo se calculan las huellas.', inner));
  }
  if (inner !== type) warnings.push(tr('El tipo declarado en la línea ({0}) no coincide con el contenido de la clave ({1}).', type, inner));
  if (r.rest > 0) warnings.push(tr('Hay {0} bytes de más tras la clave: el formato no es el esperado.', r.rest));
  return { algorithm, bits, details, warnings };
}

async function analyse(type: string, b64: string, comment: string, options: string): Promise<SshKey> {
  const blob = fromBase64(b64);
  if (blob.length < 8) throw new Error(tr('La clave está truncada o dañada.'));
  const d = describe(type, blob);
  return { options, type, ...d, comment, sha256: await sha256b64(blob), md5: md5colon(blob), blobBytes: blob.length };
}

/** Separa «opciones, tipo, base64, comentario» de una línea de authorized_keys (las opciones pueden llevar espacios entre comillas). */
export function splitLine(line: string): { options: string; type: string; b64: string; comment: string } | null {
  const toks: { text: string; start: number; end: number }[] = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i])) i++;
    if (i >= line.length) break;
    const start = i;
    let q = false;
    while (i < line.length && (q || !/\s/.test(line[i]))) {
      if (line[i] === '\\' && q) i++;
      else if (line[i] === '"') q = !q;
      i++;
    }
    toks.push({ text: line.slice(start, i), start, end: i });
  }
  const k = toks.findIndex((t) => TYPE_RE.test(t.text));
  if (k === -1 || !toks[k + 1]) return null;
  return {
    options: k > 0 ? line.slice(toks[0].start, toks[k - 1].end) : '',
    type: toks[k].text,
    b64: toks[k + 1].text,
    comment: toks[k + 2] ? line.slice(toks[k + 2].start).trim() : '',
  };
}

const rfc4716 = (block: string): { b64: string; comment: string } => {
  const lines = block.split(/\r?\n/);
  let comment = '';
  const body: string[] = [];
  let header = true;
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i].trim();
    if (!l) continue;
    if (header && /^[A-Za-z-]+:/.test(l)) {
      while (l.endsWith('\\') && i + 1 < lines.length) l = l.slice(0, -1) + lines[++i].trim(); // cabecera continuada
      const m = /^Comment:\s*"?(.*?)"?$/i.exec(l);
      if (m) comment = m[1];
      continue;
    }
    header = false;
    body.push(l);
  }
  return { b64: body.join(''), comment };
};

export async function inspectSshKeys(input: string): Promise<SshKey[]> {
  const text = input.trim();
  if (!text) throw new Error(tr('Pega una o varias claves públicas SSH (una por línea).'));
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(text) || /^PuTTY-User-Key-File-/m.test(text))
    throw new Error(
      tr(
        'Esto parece una clave PRIVADA. No la pegues en ninguna web: esta herramienta solo analiza claves públicas (ssh-ed25519 AAAA…, ssh-rsa AAAA…). Si ya la has pegado en algún sitio, considérala comprometida y genera una nueva.',
      ),
    );
  if (/-----BEGIN (?:RSA )?PUBLIC KEY-----/.test(text))
    throw new Error(
      tr('Formato PEM no soportado. Conviértelo antes con: ssh-keygen -i -m PKCS8 -f clave.pem (o -m PEM para «RSA PUBLIC KEY»).'),
    );

  const out: SshKey[] = [];
  const rfc = [...text.matchAll(/-{4,5} BEGIN SSH2 PUBLIC KEY -{4,5}([\s\S]*?)-{4,5} END SSH2 PUBLIC KEY -{4,5}/g)];
  if (rfc.length) {
    for (const m of rfc.slice(0, MAX_KEYS)) {
      const { b64, comment } = rfc4716(m[1]);
      const blob = fromBase64(b64);
      const type = new Reader(blob).string();
      out.push(await analyse(type, b64, comment, ''));
    }
    return out;
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (lines.length > MAX_KEYS) throw new Error(tr('Demasiadas claves ({0}): el máximo son {1}.', lines.length, MAX_KEYS));
  for (const [i, line] of lines.entries()) {
    const where = lines.length > 1 ? tr('Línea {0}: ', i + 1) : '';
    if (line.length > MAX_LINE) throw new Error(tr('{0}la línea es demasiado larga para ser una clave pública.', where));
    const p = splitLine(line);
    if (!p) throw new Error(tr('{0}no es una clave pública SSH. Formato esperado: «ssh-ed25519 AAAA… comentario».', where));
    try {
      out.push(await analyse(p.type, p.b64, p.comment, p.options));
    } catch (e) {
      throw new Error(where + (e as Error).message);
    }
  }
  return out;
}
