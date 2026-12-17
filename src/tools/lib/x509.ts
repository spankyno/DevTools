import { fromBase64, toHex } from './bytes';
import { tr } from '../../i18n/core';

/** Análisis de certificados X.509 PÚBLICOS (PEM, Base64 o hexadecimal de DER). Nunca acepta claves privadas. */

export type X509Name = { text: string; rdns: { oid: string; short: string; value: string }[] };
export type X509San = { type: string; value: string };
export type X509Cert = {
  version: number;
  serialHex: string;
  sigAlgorithm: string;
  sigAlgorithmOid: string;
  issuer: X509Name;
  subject: X509Name;
  notBefore: Date;
  notAfter: Date;
  keyAlgorithm: string;
  keyBits: number | null;
  keyDetails: string[];
  isCa: boolean | null;
  pathLen: number | null;
  keyUsage: string[];
  extKeyUsage: string[];
  san: X509San[];
  subjectKeyId: string;
  authorityKeyId: string;
  crlUrls: string[];
  ocspUrls: string[];
  caIssuersUrls: string[];
  policies: string[];
  mustStaple: boolean;
  sctCount: number;
  criticalExts: string[];
  extensions: { oid: string; name: string; critical: boolean }[];
  selfSigned: boolean;
  sha256: string;
  sha1: string;
  spkiSha256Base64: string;
  derBytes: number;
  warnings: string[];
};

const MAX_CERTS = 50;
const MAX_DER = 1_000_000;
const MAX_DEPTH = 24;

// ───────────── DER ─────────────
type Node = { tag: number; cls: number; constructed: boolean; start: number; hdr: number; len: number; body: Uint8Array; raw: Uint8Array };

function readNode(b: Uint8Array, pos: number, end = b.length): Node {
  if (pos + 2 > end) throw new Error(tr('El certificado está truncado o dañado.'));
  const first = b[pos];
  const cls = first >> 6;
  const constructed = (first & 0x20) !== 0;
  let tag = first & 0x1f;
  let i = pos + 1;
  if (tag === 0x1f) {
    tag = 0;
    let n = 0;
    do {
      if (i >= end || ++n > 4) throw new Error(tr('El certificado está dañado (etiqueta ASN.1 no válida).'));
      tag = (tag << 7) | (b[i] & 0x7f);
    } while (b[i++] & 0x80);
  }
  if (i >= end) throw new Error(tr('El certificado está truncado o dañado.'));
  let len = b[i++];
  if (len === 0x80) throw new Error(tr('El certificado usa longitud indefinida (BER), que DER no permite.'));
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n > 4) throw new Error(tr('El certificado está dañado (longitud ASN.1 excesiva).'));
    if (i + n > end) throw new Error(tr('El certificado está truncado o dañado.'));
    len = 0;
    for (let k = 0; k < n; k++) len = len * 256 + b[i++];
  }
  if (i + len > end) throw new Error(tr('El certificado está truncado o dañado (longitud interna incorrecta).'));
  return { tag, cls, constructed, start: pos, hdr: i - pos, len, body: b.subarray(i, i + len), raw: b.subarray(pos, i + len) };
}

function children(n: Node, depth = 0): Node[] {
  if (depth > MAX_DEPTH) throw new Error(tr('El certificado está dañado (anidamiento excesivo).'));
  const out: Node[] = [];
  let p = 0;
  while (p < n.body.length) {
    const c = readNode(n.body, p);
    out.push(c);
    p += c.hdr + c.len;
  }
  return out;
}

const expectTag = (n: Node | undefined, tag: number, what: string): Node => {
  if (!n || n.cls !== 0 || n.tag !== tag) throw new Error(tr('Estructura no válida: se esperaba {0}.', what));
  return n;
};

function oidOf(n: Node): string {
  expectTag(n, 6, tr('un identificador de objeto (OID)'));
  const b = n.body;
  if (!b.length) throw new Error(tr('OID vacío.'));
  const parts: string[] = [];
  let v = 0n;
  for (const x of b) {
    v = (v << 7n) | BigInt(x & 0x7f);
    if (!(x & 0x80)) {
      if (!parts.length) {
        const first = v < 40n ? 0n : v < 80n ? 1n : 2n;
        parts.push(String(first), String(v - first * 40n));
      } else parts.push(String(v));
      v = 0n;
    }
  }
  return parts.join('.');
}

const bigFrom = (b: Uint8Array) => (b.length ? BigInt('0x' + toHex(b)) : 0n);

function bitLength(b: Uint8Array): number {
  let i = 0;
  while (i < b.length && b[i] === 0) i++;
  return i === b.length ? 0 : (b.length - i - 1) * 8 + (32 - Math.clz32(b[i]));
}

// ───────────── Tablas ─────────────
const SIG_ALGS: Record<string, string> = {
  '1.2.840.113549.1.1.2': 'md2WithRSAEncryption',
  '1.2.840.113549.1.1.4': 'md5WithRSAEncryption',
  '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
  '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
  '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
  '1.2.840.113549.1.1.14': 'sha224WithRSAEncryption',
  '1.2.840.10045.4.1': 'ecdsa-with-SHA1',
  '1.2.840.10045.4.3.1': 'ecdsa-with-SHA224',
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
  '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
  '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
  '1.2.840.10040.4.3': 'dsa-with-SHA1',
  '2.16.840.1.101.3.4.3.2': 'dsa-with-SHA256',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
};
const WEAK_SIG = new Set([
  '1.2.840.113549.1.1.2',
  '1.2.840.113549.1.1.4',
  '1.2.840.113549.1.1.5',
  '1.2.840.10045.4.1',
  '1.2.840.10040.4.3',
]);

const CURVES: Record<string, { name: string; bits: number }> = {
  '1.2.840.10045.3.1.7': { name: 'P-256 (prime256v1)', bits: 256 },
  '1.3.132.0.34': { name: 'P-384 (secp384r1)', bits: 384 },
  '1.3.132.0.35': { name: 'P-521 (secp521r1)', bits: 521 },
  '1.3.132.0.10': { name: 'secp256k1', bits: 256 },
  '1.3.132.0.33': { name: 'secp224r1', bits: 224 },
  '1.2.840.10045.3.1.1': { name: 'prime192v1', bits: 192 },
  '1.3.36.3.3.2.8.1.1.7': { name: 'brainpoolP256r1', bits: 256 },
  '1.3.36.3.3.2.8.1.1.11': { name: 'brainpoolP384r1', bits: 384 },
  '1.3.36.3.3.2.8.1.1.13': { name: 'brainpoolP512r1', bits: 512 },
};

const ATTR: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.12': 'title',
  '2.5.4.15': 'businessCategory',
  '2.5.4.17': 'postalCode',
  '2.5.4.42': 'GN',
  '2.5.4.97': 'organizationIdentifier',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '0.9.2342.19200300.100.1.25': 'DC',
  '0.9.2342.19200300.100.1.1': 'UID',
  '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC',
  '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionST',
  '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionL',
};

const KEY_USAGE = [
  'digitalSignature',
  'nonRepudiation',
  'keyEncipherment',
  'dataEncipherment',
  'keyAgreement',
  'keyCertSign',
  'cRLSign',
  'encipherOnly',
  'decipherOnly',
];

const EKU: Record<string, string> = {
  '1.3.6.1.5.5.7.3.1': tr('serverAuth (TLS servidor)'),
  '1.3.6.1.5.5.7.3.2': tr('clientAuth (TLS cliente)'),
  '1.3.6.1.5.5.7.3.3': tr('codeSigning (firma de código)'),
  '1.3.6.1.5.5.7.3.4': 'emailProtection (S/MIME)',
  '1.3.6.1.5.5.7.3.8': tr('timeStamping (sellado de tiempo)'),
  '1.3.6.1.5.5.7.3.9': 'OCSPSigning',
  '2.5.29.37.0': 'anyExtendedKeyUsage',
  '1.3.6.1.4.1.311.10.3.4': 'EFS (Microsoft)',
  '1.3.6.1.4.1.311.20.2.2': 'smartcardLogon (Microsoft)',
  '1.3.6.1.5.5.7.3.17': 'ipsecIKE',
};

const EXT_NAMES: Record<string, string> = {
  '2.5.29.14': 'subjectKeyIdentifier',
  '2.5.29.15': 'keyUsage',
  '2.5.29.17': 'subjectAltName',
  '2.5.29.18': 'issuerAltName',
  '2.5.29.19': 'basicConstraints',
  '2.5.29.30': 'nameConstraints',
  '2.5.29.31': 'cRLDistributionPoints',
  '2.5.29.32': 'certificatePolicies',
  '2.5.29.35': 'authorityKeyIdentifier',
  '2.5.29.36': 'policyConstraints',
  '2.5.29.37': 'extKeyUsage',
  '2.5.29.54': 'inhibitAnyPolicy',
  '1.3.6.1.5.5.7.1.1': 'authorityInfoAccess',
  '1.3.6.1.5.5.7.1.24': 'tlsFeature (OCSP must-staple)',
  '1.3.6.1.4.1.11129.2.4.2': 'signedCertificateTimestamps (CT)',
  '1.3.6.1.4.1.11129.2.4.3': 'ctPoison (precertificado)',
};

const POLICIES: Record<string, string> = {
  '2.23.140.1.2.1': tr('DV (validación de dominio, CA/B Forum)'),
  '2.23.140.1.2.2': tr('OV (validación de organización, CA/B Forum)'),
  '2.23.140.1.2.3': tr('IV (validación de individuo, CA/B Forum)'),
  '2.23.140.1.1': tr('EV (validación extendida, CA/B Forum)'),
  '2.5.29.32.0': 'anyPolicy',
};

// ───────────── Decodificación de valores ─────────────
function str(n: Node): string {
  switch (n.tag) {
    case 12: // UTF8String
      return new TextDecoder('utf-8', { fatal: false }).decode(n.body);
    case 30: {
      // BMPString (UTF-16BE)
      let s = '';
      for (let i = 0; i + 1 < n.body.length; i += 2) s += String.fromCharCode((n.body[i] << 8) | n.body[i + 1]);
      return s;
    }
    case 28: {
      // UniversalString (UTF-32BE)
      let s = '';
      for (let i = 0; i + 3 < n.body.length; i += 4) {
        const cp = ((n.body[i] << 24) | (n.body[i + 1] << 16) | (n.body[i + 2] << 8) | n.body[i + 3]) >>> 0;
        s += cp <= 0x10ffff ? String.fromCodePoint(cp) : '\uFFFD';
      }
      return s;
    }
    default:
      // PrintableString, IA5String, T61/Teletex (latin-1), VisibleString, NumericString…
      return Array.from(n.body, (x) => String.fromCharCode(x)).join('');
  }
}

const escapeRdn = (s: string) =>
  s
    .replace(/([,+"\\<>;=])/g, '\\$1')
    .replace(/^([# ])/, '\\$1')
    .replace(/ $/, '\\ ');

function parseName(n: Node): X509Name {
  expectTag(n, 16, tr('un nombre (SEQUENCE)'));
  const rdns: X509Name['rdns'] = [];
  for (const set of children(n)) {
    expectTag(set, 17, tr('un RDN (SET)'));
    for (const atv of children(set)) {
      const [o, v] = children(expectTag(atv, 16, tr('un atributo (SEQUENCE)')));
      const oid = oidOf(o);
      if (!v) throw new Error(tr('Estructura no válida: atributo sin valor.'));
      rdns.push({ oid, short: ATTR[oid] ?? oid, value: str(v) });
    }
  }
  return { rdns, text: rdns.map((r) => `${r.short}=${escapeRdn(r.value)}`).join(', ') };
}

function parseTime(n: Node): Date {
  if (n.cls !== 0 || (n.tag !== 23 && n.tag !== 24))
    throw new Error(tr('Estructura no válida: se esperaba una fecha (UTCTime o GeneralizedTime).'));
  const s = Array.from(n.body, (x) => String.fromCharCode(x)).join('');
  const m =
    n.tag === 23
      ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(s)
      : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(s);
  if (!m) throw new Error(tr('Fecha del certificado no válida («{0}»).', s.slice(0, 20)));
  let year = Number(m[1]);
  if (n.tag === 23) year += year >= 50 ? 1900 : 2000; // RFC 5280: 50–99 → 19xx, 00–49 → 20xx
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)));
  if (Number.isNaN(d.getTime()) || d.getUTCMonth() !== Number(m[2]) - 1)
    throw new Error(tr('Fecha del certificado no válida («{0}»).', s.slice(0, 20)));
  return d;
}

const hexColon = (b: Uint8Array) => (toHex(b).toUpperCase().match(/../g) ?? []).join(':');

function ipText(b: Uint8Array): string {
  if (b.length === 4) return Array.from(b).join('.');
  if (b.length === 16) {
    const g: string[] = [];
    for (let i = 0; i < 16; i += 2) g.push(((b[i] << 8) | b[i + 1]).toString(16));
    // compresión del tramo más largo de ceros (como hacen openssl y Python)
    let best = -1,
      bl = 0;
    for (let i = 0; i < 8;) {
      if (g[i] !== '0') {
        i++;
        continue;
      }
      let j = i;
      while (j < 8 && g[j] === '0') j++;
      if (j - i > bl) ((best = i), (bl = j - i));
      i = j;
    }
    if (bl >= 2) return (g.slice(0, best).join(':') + '::' + g.slice(best + bl).join(':')).replace(/^:(?=:)/, ':');
    return g.join(':');
  }
  if (b.length === 8 || b.length === 32) return tr('rango ') + hexColon(b); // restricciones de nombre (dirección + máscara)
  return hexColon(b);
}

function generalName(n: Node): X509San {
  if (n.cls !== 2) throw new Error(tr('Estructura no válida en un nombre alternativo.'));
  const ascii = () => Array.from(n.body, (x) => String.fromCharCode(x)).join('');
  switch (n.tag) {
    case 1:
      return { type: 'email', value: ascii() };
    case 2:
      return { type: 'DNS', value: ascii() };
    case 4: {
      const [inner] = children(Object.assign({}, n, { body: n.body }));
      return { type: 'dirName', value: inner ? parseName(inner).text : '' };
    }
    case 6:
      return { type: 'URI', value: ascii() };
    case 7:
      return { type: 'IP', value: ipText(n.body) };
    case 8:
      return { type: 'RID', value: oidOf({ ...n, tag: 6, cls: 0 }) };
    case 0: {
      // otherName: OID + valor [0] EXPLICIT
      const [o, v] = children(n);
      const inner = v && v.body.length ? readNode(v.body, 0) : undefined;
      return { type: 'otherName', value: `${o ? oidOf(o) : '?'}${inner ? ' = ' + str(inner) : ''}` };
    }
    default:
      return { type: `[${n.tag}]`, value: hexColon(n.body) };
  }
}

// ───────────── Clave pública ─────────────
function parseSpki(spki: Node): { algorithm: string; bits: number | null; details: string[]; warnings: string[]; oid: string } {
  const [algId, bits] = children(expectTag(spki, 16, tr('la clave pública (SubjectPublicKeyInfo)')));
  const [algOid, params] = children(expectTag(algId, 16, tr('el algoritmo de la clave')));
  const oid = oidOf(algOid);
  expectTag(bits, 3, tr('la clave pública (BIT STRING)'));
  const key = bits.body.subarray(1); // el primer byte son los bits sobrantes
  const details: string[] = [];
  const warnings: string[] = [];
  let algorithm = oid;
  let size: number | null = null;

  if (oid === '1.2.840.113549.1.1.1') {
    algorithm = 'RSA';
    const [n, e] = children(expectTag(readNode(key, 0), 16, tr('la clave RSA')));
    size = bitLength(expectTag(n, 2, tr('el módulo RSA')).body);
    const ev = bigFrom(expectTag(e, 2, tr('el exponente RSA')).body);
    details.push(tr('Exponente público: {0}', ev));
    if (size < 2048)
      warnings.push(
        tr('RSA de {0} bits: demasiado corta, se considera insegura (los navegadores ya no la aceptan; el mínimo actual es 2048).', size),
      );
    if (ev < 65537n) warnings.push(tr('Exponente público inusualmente pequeño ({0}): el estándar es 65537.', ev));
  } else if (oid === '1.2.840.10045.2.1') {
    algorithm = tr('ECDSA');
    const curveOid = params ? oidOf(params) : '';
    const c = CURVES[curveOid];
    if (c) {
      algorithm = tr('ECDSA ') + c.name.split(' ')[0];
      size = c.bits;
      details.push(tr('Curva: {0}', c.name));
    } else details.push(tr('Curva: {0} (no reconocida)', curveOid || tr('(sin parámetros)')));
    if (key[0] !== 4 && key[0] !== 2 && key[0] !== 3) warnings.push(tr('El punto de la curva tiene un formato inesperado.'));
  } else if (oid === '1.3.101.112') {
    algorithm = 'Ed25519';
    size = 256;
    if (key.length !== 32) warnings.push(tr('La clave Ed25519 debería medir 32 bytes y mide {0}: está dañada.', key.length));
  } else if (oid === '1.3.101.113') {
    algorithm = 'Ed448';
    size = 456;
  } else if (oid === '1.3.101.110') {
    algorithm = 'X25519';
    size = 256;
  } else if (oid === '1.2.840.10040.4.1') {
    algorithm = 'DSA';
    const p = params ? children(params)[0] : undefined;
    size = p ? bitLength(p.body) : null;
    warnings.push(tr('DSA está obsoleto y no se admite en certificados TLS modernos.'));
  } else if (oid === '1.2.840.113549.1.1.10') {
    algorithm = 'RSA-PSS';
    try {
      const [n] = children(readNode(key, 0));
      size = bitLength(n.body);
    } catch {
      /* se deja sin tamaño */
    }
  } else warnings.push(tr('Algoritmo de clave no reconocido ({0}): solo se calculan las huellas.', oid));
  return { algorithm, bits: size, details, warnings, oid };
}

// ───────────── Certificado ─────────────
async function digestHex(algo: 'SHA-256' | 'SHA-1', b: Uint8Array): Promise<string> {
  return hexColon(new Uint8Array(await crypto.subtle.digest(algo, b as BufferSource)));
}
const b64 = (b: Uint8Array) => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};

export async function parseCertificate(der: Uint8Array): Promise<X509Cert> {
  if (der.length > MAX_DER) throw new Error(tr('El certificado es demasiado grande.'));
  const top = readNode(der, 0);
  if (top.hdr + top.len !== der.length) throw new Error(tr('Hay datos de más tras el certificado: el formato no es el esperado.'));
  const [tbs, sigAlg, sigVal] = children(expectTag(top, 16, tr('un certificado (SEQUENCE)')));
  expectTag(tbs, 16, tr('el cuerpo del certificado (tbsCertificate)'));
  expectTag(sigVal, 3, tr('la firma'));
  const f = children(tbs);
  let i = 0;
  let version = 1;
  if (f[0]?.cls === 2 && f[0].tag === 0) {
    version = Number(bigFrom(expectTag(readNode(f[0].body, 0), 2, tr('la versión')).body)) + 1;
    i++;
  }
  const serial = expectTag(f[i++], 2, tr('el número de serie'));
  const tbsSigAlg = expectTag(f[i++], 16, tr('el algoritmo de firma'));
  const issuerN = f[i++];
  const validity = expectTag(f[i++], 16, tr('la validez'));
  const subjectN = f[i++];
  const spki = f[i++];
  if (!issuerN || !subjectN || !spki) throw new Error(tr('Estructura no válida: faltan campos del certificado.'));

  const sigOid = oidOf(children(sigAlg)[0]);
  const sigOid2 = oidOf(children(tbsSigAlg)[0]);
  const [nb, na] = children(validity);
  const issuer = parseName(issuerN);
  const subject = parseName(subjectN);
  const warnings: string[] = [];
  if (sigOid !== sigOid2)
    warnings.push(tr('El algoritmo de firma de la cabecera no coincide con el del cuerpo: el certificado es inválido.'));
  const key = parseSpki(spki);
  warnings.push(...key.warnings);

  const cert: X509Cert = {
    version,
    serialHex: hexColon(serial.body.length > 1 && serial.body[0] === 0 ? serial.body.subarray(1) : serial.body),
    sigAlgorithm: SIG_ALGS[sigOid] ?? sigOid,
    sigAlgorithmOid: sigOid,
    issuer,
    subject,
    notBefore: parseTime(nb),
    notAfter: parseTime(na),
    keyAlgorithm: key.algorithm,
    keyBits: key.bits,
    keyDetails: key.details,
    isCa: null,
    pathLen: null,
    keyUsage: [],
    extKeyUsage: [],
    san: [],
    subjectKeyId: '',
    authorityKeyId: '',
    crlUrls: [],
    ocspUrls: [],
    caIssuersUrls: [],
    policies: [],
    mustStaple: false,
    sctCount: 0,
    criticalExts: [],
    extensions: [],
    selfSigned: false,
    sha256: await digestHex('SHA-256', der),
    sha1: await digestHex('SHA-1', der),
    spkiSha256Base64: b64(new Uint8Array(await crypto.subtle.digest('SHA-256', spki.raw as BufferSource))),
    derBytes: der.length,
    warnings,
  };

  // Extensiones ([3] EXPLICIT)
  const extWrap = f.slice(i).find((n) => n.cls === 2 && n.tag === 3);
  if (extWrap) {
    const list = children(expectTag(readNode(extWrap.body, 0), 16, tr('la lista de extensiones')));
    const seen = new Set<string>();
    for (const e of list) {
      const parts = children(expectTag(e, 16, tr('una extensión')));
      const oid = oidOf(parts[0]);
      const critical = parts[1]?.tag === 1 ? parts[1].body[0] !== 0 : false;
      const value = parts[parts[1]?.tag === 1 ? 2 : 1];
      expectTag(value, 4, tr('el valor de la extensión (OCTET STRING)'));
      if (seen.has(oid)) warnings.push(tr('La extensión {0} aparece más de una vez: el certificado es inválido.', EXT_NAMES[oid] ?? oid));
      seen.add(oid);
      cert.extensions.push({ oid, name: EXT_NAMES[oid] ?? oid, critical });
      if (critical) cert.criticalExts.push(EXT_NAMES[oid] ?? oid);
      try {
        decodeExtension(cert, oid, readNode(value.body, 0));
      } catch (err) {
        warnings.push(tr('No se pudo leer la extensión {0}: {1}', EXT_NAMES[oid] ?? oid, (err as Error).message));
      }
    }
  }
  cert.selfSigned = issuer.text === subject.text && !!subject.text;
  addWarnings(cert, sigOid);
  return cert;
}

function decodeExtension(c: X509Cert, oid: string, v: Node) {
  switch (oid) {
    case '2.5.29.19': {
      const p = children(expectTag(v, 16, 'basicConstraints'));
      c.isCa = p[0]?.tag === 1 ? p[0].body[0] !== 0 : false;
      const pl = p.find((x) => x.tag === 2);
      c.pathLen = pl ? Number(bigFrom(pl.body)) : null;
      break;
    }
    case '2.5.29.15': {
      expectTag(v, 3, 'keyUsage');
      const unused = v.body[0];
      for (let bit = 0; bit < (v.body.length - 1) * 8 - unused; bit++) {
        if (v.body[1 + (bit >> 3)] & (0x80 >> (bit & 7))) c.keyUsage.push(KEY_USAGE[bit] ?? `bit${bit}`);
      }
      break;
    }
    case '2.5.29.37':
      for (const o of children(expectTag(v, 16, 'extKeyUsage'))) {
        const id = oidOf(o);
        c.extKeyUsage.push(EKU[id] ?? id);
      }
      break;
    case '2.5.29.17':
      for (const g of children(expectTag(v, 16, 'subjectAltName'))) c.san.push(generalName(g));
      break;
    case '2.5.29.14':
      c.subjectKeyId = hexColon(expectTag(v, 4, 'subjectKeyIdentifier').body);
      break;
    case '2.5.29.35': {
      const k = children(expectTag(v, 16, 'authorityKeyIdentifier')).find((x) => x.cls === 2 && x.tag === 0);
      if (k) c.authorityKeyId = hexColon(k.body);
      break;
    }
    case '2.5.29.31':
      for (const dp of children(expectTag(v, 16, 'cRLDistributionPoints'))) {
        const first = children(dp).find((x) => x.cls === 2 && x.tag === 0); // distributionPoint [0]
        const names = first ? children(first).find((x) => x.cls === 2 && x.tag === 0) : undefined; // fullName [0]
        if (names) for (const g of children(names)) if (g.tag === 6) c.crlUrls.push(generalName(g).value);
      }
      break;
    case '1.3.6.1.5.5.7.1.1':
      for (const ad of children(expectTag(v, 16, 'authorityInfoAccess'))) {
        const [m, loc] = children(ad);
        const method = oidOf(m);
        if (loc?.tag === 6) {
          if (method === '1.3.6.1.5.5.7.48.1') c.ocspUrls.push(generalName(loc).value);
          else if (method === '1.3.6.1.5.5.7.48.2') c.caIssuersUrls.push(generalName(loc).value);
        }
      }
      break;
    case '2.5.29.32':
      for (const pi of children(expectTag(v, 16, 'certificatePolicies'))) {
        const id = oidOf(children(pi)[0]);
        c.policies.push(POLICIES[id] ? `${id}  ${POLICIES[id]}` : id);
      }
      break;
    case '1.3.6.1.5.5.7.1.24':
      c.mustStaple = children(expectTag(v, 16, 'tlsFeature')).some((x) => x.tag === 2 && bigFrom(x.body) === 5n);
      break;
    case '1.3.6.1.4.1.11129.2.4.2': {
      // lista TLS: 2 bytes de longitud total + SCT con prefijo de 2 bytes
      const b = expectTag(v, 4, 'signedCertificateTimestamps').body;
      let p = 2,
        n = 0;
      while (p + 2 <= b.length) {
        p += 2 + ((b[p] << 8) | b[p + 1]);
        n++;
      }
      c.sctCount = n;
      break;
    }
  }
}

const DAY = 86_400_000;
const iso = (d: Date) =>
  d
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d+Z$/, ' UTC');
export const fmtDate = iso;

function addWarnings(c: X509Cert, sigOid: string) {
  const w = c.warnings;
  if (WEAK_SIG.has(sigOid))
    w.push(tr('Firma con {0}: algoritmo débil (colisiones conocidas); los navegadores rechazan estos certificados.', c.sigAlgorithm));
  if (c.version !== 3 && c.extensions.length) w.push(tr('Versión {0} con extensiones: solo la v3 puede llevarlas.', c.version));
  if (c.notAfter < c.notBefore) w.push(tr('La fecha de fin es anterior a la de inicio: el certificado es inválido.'));
  const days = (c.notAfter.getTime() - c.notBefore.getTime()) / DAY;
  const isLeafTls = c.isCa !== true && (c.extKeyUsage.length === 0 || c.extKeyUsage.some((e) => e.startsWith('serverAuth')));
  if (isLeafTls && !c.selfSigned && days > 398.5 && c.notBefore.getTime() >= Date.UTC(2020, 8, 1))
    w.push(
      tr(
        'Validez de {0} días: los certificados TLS públicos emitidos desde septiembre de 2020 no pueden superar 398 días.',
        Math.round(days),
      ),
    );
  if (isLeafTls && c.version === 3 && !c.san.length)
    w.push(tr('Sin subjectAltName: los navegadores modernos ignoran el CN y rechazarían este certificado para un sitio web.'));
  if (c.isCa && c.keyUsage.length && !c.keyUsage.includes('keyCertSign'))
    w.push(tr('Es una CA (basicConstraints) pero keyUsage no incluye keyCertSign.'));
  if (c.isCa === false && c.keyUsage.includes('keyCertSign'))
    w.push(tr('keyUsage incluye keyCertSign pero basicConstraints dice que no es una CA.'));
  if (c.isCa && !c.criticalExts.includes('basicConstraints')) w.push(tr('basicConstraints de una CA debería estar marcada como crítica.'));
  if (c.selfSigned && c.isCa !== true)
    w.push(tr('Autofirmado: ningún cliente lo aceptará salvo que lo instales como de confianza (no es de una CA).'));
}

/** Estado de validez respecto a «ahora». */
export function validity(c: X509Cert, now = new Date()): { status: 'valid' | 'expired' | 'not-yet'; text: string } {
  const left = (c.notAfter.getTime() - now.getTime()) / DAY;
  if (now < c.notBefore)
    return {
      status: 'not-yet',
      text: tr('⚠ Todavía no es válido (empieza en {0} días)', Math.ceil((c.notBefore.getTime() - now.getTime()) / DAY)),
    };
  if (now > c.notAfter) return { status: 'expired', text: tr('⚠ CADUCADO hace {0} días', Math.floor(-left)) };
  const t = left < 1 ? tr('caduca en menos de un día') : tr('caduca en {0} días', Math.floor(left));
  return { status: 'valid', text: tr('Vigente: {0}{1}', t, left <= 30 ? tr(' ⚠ renovar pronto') : '') };
}

// ───────────── Entrada (PEM / Base64 / hex) ─────────────
const PRIVATE_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|^PuTTY-User-Key-File-|-----BEGIN PGP PRIVATE KEY BLOCK-----|"private_key"\s*:/m;

export function extractDer(input: string): Uint8Array[] {
  const text = input.trim();
  if (!text) throw new Error(tr('Pega un certificado en formato PEM («-----BEGIN CERTIFICATE-----»), o uno o varios en cadena.'));
  // El mensaje no repite nada del contenido pegado.
  if (PRIVATE_RE.test(text))
    throw new Error(
      tr(
        'Esto contiene una clave PRIVADA. No la pegues en ninguna web: esta herramienta solo analiza certificados públicos. Si ya la has pegado en algún sitio, considérala comprometida y genérala de nuevo.',
      ),
    );
  if (/-----BEGIN (?:NEW )?CERTIFICATE REQUEST-----/.test(text))
    throw new Error(tr('Esto es una solicitud de firma (CSR), no un certificado. Pega el certificado ya emitido.'));
  if (/-----BEGIN (?:TRUSTED )?CERTIFICATE-----/.test(text) === false && /-----BEGIN [A-Z0-9 ]+-----/.test(text))
    throw new Error(
      tr('Solo se admiten bloques «CERTIFICATE». Para otro tipo de PEM (clave pública, CRL…) usa la herramienta correspondiente.'),
    );

  const blocks = [...text.matchAll(/-----BEGIN (?:TRUSTED )?CERTIFICATE-----([\s\S]*?)-----END (?:TRUSTED )?CERTIFICATE-----/g)];
  if (blocks.length) {
    if (blocks.length > MAX_CERTS) throw new Error(tr('Demasiados certificados ({0}): el máximo son {1}.', blocks.length, MAX_CERTS));
    return blocks.map((m, k) => {
      const body = m[1].replace(/^[A-Za-z-]+:.*$/gm, '').replace(/\s+/g, '');
      try {
        return fromBase64(body);
      } catch {
        throw new Error(tr('Certificado {0}: el Base64 no es válido.', k + 1));
      }
    });
  }
  const compact = text.replace(/[\s:]/g, '');
  if (/^(?:0x)?[0-9a-f]+$/i.test(compact) && compact.replace(/^0x/i, '').length % 2 === 0 && compact.replace(/^0x/i, '').length >= 40) {
    const h = compact.replace(/^0x/i, '');
    return [Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16))];
  }
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact) && compact.length >= 60) return [fromBase64(compact)];
  throw new Error(tr('No es un certificado. Formato esperado: PEM («-----BEGIN CERTIFICATE-----…»), o el DER en Base64 o hexadecimal.'));
}

export async function inspectCertificates(input: string): Promise<X509Cert[]> {
  const ders = extractDer(input);
  const out: X509Cert[] = [];
  for (const [i, d] of ders.entries()) {
    try {
      out.push(await parseCertificate(d));
    } catch (e) {
      throw new Error((ders.length > 1 ? tr('Certificado {0}: ', i + 1) : '') + (e as Error).message);
    }
  }
  return out;
}

/** Comprueba el encadenamiento por nombre y por identificadores de clave (NO verifica firmas). */
export function chainNotes(certs: X509Cert[]): string[] {
  const notes: string[] = [];
  for (let i = 0; i + 1 < certs.length; i++) {
    const a = certs[i],
      b = certs[i + 1];
    if (a.issuer.text !== b.subject.text)
      notes.push(
        tr(
          'El certificado {0} no lo emitió el {1}: el emisor («{2}») no coincide con el sujeto del siguiente.',
          i + 1,
          i + 2,
          a.issuer.text,
        ),
      );
    else if (a.authorityKeyId && b.subjectKeyId && a.authorityKeyId !== b.subjectKeyId)
      notes.push(
        tr(
          'El certificado {0} dice estar firmado por una clave (AKI) distinta de la del {1} (SKI): el nombre coincide pero no la clave.',
          i + 1,
          i + 2,
        ),
      );
    if (b.isCa === false) notes.push(tr('El certificado {0} actúa de emisor pero no es una CA (basicConstraints).', i + 2));
  }
  return notes;
}
