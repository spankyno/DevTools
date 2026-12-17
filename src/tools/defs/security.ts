import type { ToolDef } from '../types';
import { fromBase64, fromUtf8, toBase64, toHex, utf8, toBase64Url } from '../lib/bytes';
import { md5 } from '../lib/md5';
import type { SshKey } from '../lib/ssh'; // el análisis se carga bajo demanda (ver run)
import type { X509Cert } from '../lib/x509'; // idem
import { tr } from '../../i18n/core';

// ───────────── ssh-key ─────────────
function sshReport(k: SshKey, n: number): string {
  const row = (label: string, v: string) => `  ${(label + ':').padEnd(15)}${v}`;
  return [
    n ? tr('Clave {0}', n) : tr('Clave'),
    row(tr('Tipo'), `${k.type} (${k.algorithm})`),
    ...(k.bits ? [row(tr('Tamaño'), `${k.bits} bits`)] : []),
    row(tr('Comentario'), k.comment || tr('(sin comentario)')),
    ...(k.options ? [row(tr('Opciones'), k.options)] : []),
    row(tr('Huella SHA256'), k.sha256),
    row(tr('Huella MD5'), k.md5 + tr('  (antigua; solo para comparar con sistemas viejos)')),
    ...k.details.map((d) => `  · ${d}`),
    ...k.warnings.map((w) => `  ⚠ ${w}`),
  ].join('\n');
}

// ───────────── x509 ─────────────
function certReport(c: X509Cert, n: number, v: { text: string }, fmtDate: (d: Date) => string): string {
  const row = (label: string, val: string) => `  ${(label + ':').padEnd(21)}${val}`;
  const list = (label: string, items: string[]) => (items.length ? [`  ${label}:`, ...items.map((x) => `    · ${x}`)] : []);
  return [
    n ? tr('Certificado {0}', n) : tr('Certificado'),
    row(tr('Sujeto'), c.subject.text || tr('(vacío)')),
    row(tr('Emisor'), c.issuer.text || tr('(vacío)')) + (c.selfSigned ? tr('  (autofirmado)') : ''),
    row(tr('Serie'), c.serialHex),
    row(tr('Versión'), `v${c.version}`),
    row(tr('Válido desde'), fmtDate(c.notBefore)),
    row(tr('Válido hasta'), fmtDate(c.notAfter)),
    row(tr('Estado'), v.text),
    row(tr('Clave pública'), `${c.keyAlgorithm}${c.keyBits ? ` · ${c.keyBits} bits` : ''}`),
    ...c.keyDetails.map((d) => `  ${''.padEnd(21)}${d}`),
    row(tr('Firma'), c.sigAlgorithm),
    row(
      tr('Tipo'),
      c.isCa === null
        ? tr('sin basicConstraints')
        : c.isCa
          ? `CA${c.pathLen !== null ? tr(' (profundidad máx. {0})', c.pathLen) : ''}`
          : tr('entidad final (no es CA)'),
    ),
    ...(c.keyUsage.length ? [row(tr('Uso de la clave'), c.keyUsage.join(', '))] : []),
    ...(c.extKeyUsage.length ? [row(tr('Uso ampliado'), c.extKeyUsage.join(', '))] : []),
    ...list(
      tr('Nombres alternativos ({0})', c.san.length),
      c.san.map((s) => `${s.type}: ${s.value}`),
    ),
    ...(c.subjectKeyId ? [row('SKI', c.subjectKeyId)] : []),
    ...(c.authorityKeyId ? [row('AKI', c.authorityKeyId)] : []),
    ...list(tr('Distribución de CRL'), c.crlUrls),
    ...list('OCSP', c.ocspUrls),
    ...list(tr('Emisor (AIA)'), c.caIssuersUrls),
    ...list(tr('Políticas'), c.policies),
    ...(c.mustStaple ? [row(tr('OCSP must-staple'), tr('sí'))] : []),
    ...(c.sctCount ? [row(tr('Transparencia (CT)'), tr('{0} SCT incrustados', c.sctCount))] : []),
    row(
      tr('Extensiones'),
      c.extensions.length ? c.extensions.map((e) => e.name + (e.critical ? tr(' (crítica)') : '')).join(', ') : tr('ninguna'),
    ),
    row(tr('Huella SHA-256'), c.sha256),
    row(tr('Huella SHA-1'), c.sha1 + tr('  (antigua; solo para comparar)')),
    row('Pin SPKI (SHA-256)', c.spkiSha256Base64),
    row(tr('Tamaño DER'), `${c.derBytes} bytes`),
    ...c.warnings.map((w) => `  ⚠ ${w}`),
  ].join('\n');
}

// ───────────── security ─────────────
const ALGOS = [
  { id: 'MD5', weak: true },
  { id: 'SHA-1', weak: true },
  { id: 'SHA-256', weak: false },
  { id: 'SHA-384', weak: false },
  { id: 'SHA-512', weak: false },
];
const HEX_LEN: Record<number, string> = { 32: 'MD5', 40: 'SHA-1', 64: 'SHA-256', 96: 'SHA-384', 128: 'SHA-512' };

async function digest(algo: string, data: Uint8Array): Promise<string> {
  if (algo === 'MD5') return md5(data);
  return toHex(await crypto.subtle.digest(algo, data as BufferSource));
}
const WEAK_NOTE = tr(
  '⚠ MD5 y SHA-1 no son recomendables para seguridad (colisiones conocidas). Úsalos solo para comprobar sumas heredadas.',
);

async function hashAll(data: Uint8Array, algo: string): Promise<string> {
  const list = algo === 'all' ? ALGOS : ALGOS.filter((a) => a.id === algo);
  const lines = await Promise.all(list.map(async (a) => `${a.id.padEnd(8)} ${await digest(a.id, data)}${a.weak ? '  ⚠' : ''}`));
  return lines.join('\n') + (list.some((a) => a.weak) ? '\n\n' + WEAK_NOTE : '');
}

const algoChoices = [
  { value: 'all', label: tr('Todos') },
  ...ALGOS.map((a) => ({ value: a.id, label: a.id + (a.weak ? tr(' (no recomendado)') : '') })),
];

function b64urlJson(seg: string): unknown {
  return JSON.parse(fromUtf8(fromBase64(seg)));
}
const fmtDate = (s: number) => new Date(s * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
function rel(ms: number) {
  const abs = Math.abs(ms) / 1000;
  const [v, u] =
    abs < 3600 ? [Math.round(abs / 60), 'min'] : abs < 86400 ? [Math.round(abs / 3600), 'h'] : [Math.round(abs / 86400), tr('días')];
  return `${v} ${u}`;
}

const tools0: ToolDef[] = [
  {
    id: 'jwt',
    name: 'JWT Decoder / Inspector',
    desc: tr('Decodifica un JWT y analiza sus fechas (exp, iat, nbf).'),
    category: 'Seguridad',
    icon: '◇',
    sample:
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkRldlRvb2xzIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjE3MDAwMDM2MDB9.firma-de-ejemplo',
    hint: tr('Todo se decodifica en tu navegador y no se guarda. No pegues tokens de producción en equipos que no sean tuyos.'),
    tip: tr('El decodificador JWT no verifica la firma.'),
    run(input) {
      const p = input
        .trim()
        .replace(/^Bearer\s+/i, '')
        .split('.');
      if (p.length !== 3) throw new Error(tr('Un JWT tiene tres segmentos separados por puntos.'));
      let header: Record<string, unknown>, payload: Record<string, unknown>;
      try {
        header = b64urlJson(p[0]) as Record<string, unknown>;
        payload = b64urlJson(p[1]) as Record<string, unknown>;
      } catch {
        throw new Error(tr('No se pudo decodificar la cabecera o el payload (¿es un JWT válido?).'));
      }
      const now = Date.now();
      const fechas: string[] = [];
      for (const [k, label] of [
        ['iat', tr('Emitido (iat)')],
        ['nbf', tr('No válido antes de (nbf)')],
        ['exp', tr('Caduca (exp)')],
      ] as const) {
        const v = payload[k];
        if (typeof v === 'number') {
          let extra = '';
          if (k === 'exp')
            extra =
              v * 1000 < now ? tr('  → CADUCADO hace {0}', rel(now - v * 1000)) : tr('  → válido, caduca en {0}', rel(v * 1000 - now));
          if (k === 'nbf' && v * 1000 > now) extra = tr('  → aún no válido (empieza en {0})', rel(v * 1000 - now));
          fechas.push(`${label}: ${fmtDate(v)}${extra}`);
        }
      }
      const avisos: string[] = [];
      if (String(header.alg).toLowerCase() === 'none') avisos.push(tr('⚠ alg=none: el token no está firmado.'));
      if (typeof payload.exp !== 'number') avisos.push(tr('⚠ No tiene fecha de caducidad (exp).'));
      return [
        tr('CABECERA'),
        JSON.stringify(header, null, 2),
        '',
        'PAYLOAD',
        JSON.stringify(payload, null, 2),
        '',
        tr('FECHAS'),
        fechas.join('\n') || tr('(sin claims de fecha)'),
        ...(avisos.length ? ['', tr('AVISOS'), ...avisos] : []),
        '',
        tr('Firma: no verificada (la clave no se envía a ningún sitio).'),
      ].join('\n');
    },
  },
  {
    id: 'hash',
    name: 'Hash Generator',
    desc: tr('MD5, SHA-1, SHA-256, SHA-384 y SHA-512 de texto o archivos.'),
    category: 'Seguridad',
    icon: '#',
    sample: tr('Texto para resumir'),
    options: [{ id: 'algo', label: tr('Algoritmo'), type: 'select', default: 'all', choices: algoChoices }],
    fileInput: { label: tr('Calcular de un archivo…') },
    hint: tr('Se calcula localmente. MD5 y SHA-1 se marcan como no recomendados para seguridad.'),
    run: (input, _e, o) => hashAll(utf8(input), String(o.algo)),
    runFile: async (file, o) =>
      `${file.name} (${file.size} bytes)\n\n` + (await hashAll(new Uint8Array(await file.arrayBuffer()), String(o.algo))),
  },
  {
    id: 'hash-check',
    name: 'Hash Checker',
    desc: tr('Comprueba si un texto coincide con un hash dado.'),
    category: 'Seguridad',
    icon: '✓#',
    sample: tr('Texto para resumir'),
    secondLabel: tr('Hash esperado (hexadecimal)'),
    secondSample: tr('0afd0c5b4cbec1c5b63b3975da856891928279f38d078d9b83a4dbb7d39d88b9'),
    tip: tr('El algoritmo se detecta por la longitud del hash (32 → MD5, 40 → SHA-1, 64 → SHA-256…).'),
    async run(input, extra) {
      const expected = extra.trim().toLowerCase().replace(/^0x/, '');
      if (!expected) throw new Error(tr('Pega el hash esperado en el segundo campo.'));
      if (!/^[0-9a-f]+$/.test(expected)) throw new Error(tr('El hash esperado debe ser hexadecimal.'));
      const algo = HEX_LEN[expected.length];
      if (!algo) throw new Error(tr('Longitud no reconocida ({0} caracteres). Esperaba 32, 40, 64, 96 o 128.', expected.length));
      const got = await digest(algo, utf8(input));
      const weak = ALGOS.find((a) => a.id === algo)?.weak;
      return (
        tr('{0} ({1})\n\nCalculado: {2}\nEsperado:  {3}', got === expected ? tr('✓ COINCIDE') : tr('✗ NO COINCIDE'), algo, got, expected) +
        (weak ? '\n\n' + WEAK_NOTE : '')
      );
    },
  },
  {
    id: 'hmac',
    name: 'HMAC Generator',
    desc: tr('Genera HMAC con SHA-256, SHA-384 o SHA-512.'),
    category: 'Seguridad',
    icon: 'HM',
    sample: tr('mensaje a firmar'),
    secondLabel: tr('Clave secreta'),
    secondSample: tr('clave-de-ejemplo'),
    options: [
      {
        id: 'algo',
        label: tr('Algoritmo'),
        type: 'select',
        default: 'SHA-256',
        choices: ['SHA-256', 'SHA-384', 'SHA-512'].map((v) => ({ value: v, label: v })),
      },
    ],
    hint: tr('La clave nunca sale del navegador ni se guarda. Usa claves de prueba si no estás en tu equipo.'),
    async run(input, extra, o) {
      if (!extra) throw new Error(tr('Escribe la clave secreta en el segundo campo.'));
      const key = await crypto.subtle.importKey('raw', utf8(extra) as BufferSource, { name: 'HMAC', hash: String(o.algo) }, false, [
        'sign',
      ]);
      const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(input) as BufferSource));
      return `HMAC-${o.algo}\n\nHex:    ${toHex(sig)}\nBase64: ${toBase64(sig)}`;
    },
  },
];

// ───────────── crypto-tools ─────────────
const bs = (u: Uint8Array) => u as unknown as BufferSource;
const b64u = (u: Uint8Array) => toBase64Url(toBase64(u));
const pem = (label: string, der: Uint8Array) =>
  `-----BEGIN ${label}-----\n${(toBase64(der).match(/.{1,64}/g) ?? []).join('\n')}\n-----END ${label}-----`;
const MIN_ITER = 10_000,
  MAX_ITER = 5_000_000;

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', bs(utf8(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: bs(salt), iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// ---------- Contraseñas ----------
const COMMON = [
  'password',
  tr('contraseña'),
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
  if (sec < 1) return tr('menos de un segundo');
  const u: [number, string][] = [
    [60, tr('segundos')],
    [60, tr('minutos')],
    [24, tr('horas')],
    [365, tr('días')],
    [100, tr('años')],
    [Infinity, tr('siglos')],
  ];
  let v = sec,
    i = 0;
  while (i < u.length - 1 && v >= u[i][0]) {
    v /= u[i][0];
    i++;
  }
  return v >= 1e6 ? tr('millones de ') + u[i][1] : `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i][1]}`;
}

// ───────────── text-tools ─────────────
const lines = (s: string) => s.split(/\r?\n/);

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
    issues.push(tr('Es una contraseña muy común o una variación trivial de una.'));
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
    issues.push(
      tr('Parece una palabra con sustituciones (0→o, 4→a…) y un sufijo: es un patrón muy típico que los atacantes prueban primero.'),
    );
  }
  if (/(.)\1{2,}/.test(pw)) {
    bits -= 6;
    issues.push(tr('Tiene caracteres repetidos seguidos.'));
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
    issues.push(tr('Contiene una secuencia predecible (abcd, 1234, qwer…).'));
  }
  if (pw.length < 12) issues.push(tr('Es corta: lo ideal son 12 caracteres o más.'));
  if (pool <= 26) issues.push(tr('Mezcla más tipos de caracteres, o usa una frase larga.'));
  return { bits: Math.max(0, bits), pool, issues };
}

const tools1: ToolDef[] = [
  {
    id: 'rsa-keygen',
    name: 'RSA Key Generator',
    desc: tr('Genera pares de claves RSA (PEM o JWK) en tu navegador con Web Crypto.'),
    category: 'Seguridad',
    icon: 'RSA',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'bits',
        label: tr('Tamaño'),
        type: 'select',
        default: '2048',
        choices: [
          { value: '2048', label: '2048 bits' },
          { value: '3072', label: '3072 bits' },
          { value: '4096', label: tr('4096 bits (más lento)') },
        ],
      },
      {
        id: 'format',
        label: tr('Formato'),
        type: 'select',
        default: 'pem',
        choices: [
          { value: 'pem', label: 'PEM (SPKI / PKCS#8)' },
          { value: 'jwk', label: 'JWK (JSON)' },
        ],
      },
    ],
    hint: tr(
      'Las claves se generan localmente y no se envían ni se guardan. Es una herramienta para desarrollo y pruebas: para producción, genera las claves en el sistema que las va a usar y protege la privada.',
    ),
    async run(_i, _e, o) {
      const bits = Number(o.bits);
      if (![2048, 3072, 4096].includes(bits)) throw new Error(tr('Tamaño no admitido.'));
      const kp = await crypto.subtle.generateKey(
        { name: 'RSA-OAEP', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
        true,
        ['encrypt', 'decrypt'],
      );
      const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
      const fp = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bs(spki)))).replace(/(..)(?!$)/g, '$1:');
      if (o.format === 'jwk') {
        const pub = await crypto.subtle.exportKey('jwk', kp.publicKey),
          priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
        return tr(
          '── Clave pública (JWK) ──\n{0}\n\n── Clave privada (JWK) — no la compartas ──\n{1}\n\nHuella SHA-256 de la pública:\n{2}',
          JSON.stringify(pub, null, 2),
          JSON.stringify(priv, null, 2),
          fp,
        );
      }
      const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
      return tr(
        '── Clave pública (PEM, SPKI) ──\n{0}\n\n── Clave privada (PEM, PKCS#8) — no la compartas ──\n{1}\n\nHuella SHA-256 de la pública:\n{2}',
        pem('PUBLIC KEY', spki),
        pem('PRIVATE KEY', pkcs8),
        fp,
      );
    },
  },
  {
    id: 'aes-crypt',
    name: 'AES Encrypt / Decrypt',
    desc: tr('Cifra y descifra texto con AES-256-GCM y una contraseña (PBKDF2).'),
    category: 'Seguridad',
    icon: 'AES',
    sample: tr('Mensaje secreto de prueba'),
    inputLabel: tr('Texto (o el texto cifrado, si vas a descifrar)'),
    secondLabel: tr('Contraseña'),
    secondSample: tr('contraseña-de-ejemplo'),
    options: [
      {
        id: 'mode',
        label: tr('Acción'),
        type: 'select',
        default: 'encrypt',
        choices: [
          { value: 'encrypt', label: tr('Cifrar') },
          { value: 'decrypt', label: tr('Descifrar') },
        ],
      },
      { id: 'iter', label: tr('Iteraciones PBKDF2'), type: 'number', default: 600000, min: MIN_ITER, max: MAX_ITER },
    ],
    hint: tr(
      'Todo ocurre en tu navegador; la contraseña no se guarda ni se envía. El formato de salida (dtb1.…) es propio de esta herramienta y no es compatible con OpenSSL ni con otras aplicaciones. Si pierdes la contraseña no hay forma de recuperar el texto.',
    ),
    async run(input, extra, o) {
      if (!extra) throw new Error(tr('Escribe una contraseña en el segundo campo.'));
      if (o.mode === 'decrypt') {
        const p = input.trim().split('.');
        if (p.length !== 5 || p[0] !== 'dtb1' || !/^\d+$/.test(p[1]))
          throw new Error(tr('El texto cifrado no tiene el formato esperado (dtb1.iteraciones.sal.iv.datos).'));
        const iter = Number(p[1]);
        if (iter < MIN_ITER || iter > MAX_ITER) throw new Error(tr('Número de iteraciones fuera de rango ({0}–{1}).', MIN_ITER, MAX_ITER));
        let salt: Uint8Array, iv: Uint8Array, ct: Uint8Array;
        try {
          [salt, iv, ct] = [fromBase64(p[2]), fromBase64(p[3]), fromBase64(p[4])];
        } catch {
          throw new Error(tr('El texto cifrado está dañado (Base64 no válido).'));
        }
        if (salt.length !== 16 || iv.length !== 12 || ct.length < 16)
          throw new Error(tr('El texto cifrado está dañado (longitudes incorrectas).'));
        try {
          const key = await deriveKey(extra, salt, iter);
          return fromUtf8(
            new Uint8Array(
              await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(utf8(`dtb1.${iter}`)) }, key, bs(ct)),
            ),
          );
        } catch {
          throw new Error(tr('Contraseña incorrecta o datos manipulados.'));
        }
      }
      const iter = Math.floor(Number(o.iter));
      if (!(iter >= MIN_ITER && iter <= MAX_ITER)) throw new Error(tr('Las iteraciones deben estar entre {0} y {1}.', MIN_ITER, MAX_ITER));
      const salt = crypto.getRandomValues(new Uint8Array(16)),
        iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveKey(extra, salt, iter);
      const ct = new Uint8Array(
        await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(utf8(`dtb1.${iter}`)) }, key, bs(utf8(input))),
      );
      return `dtb1.${iter}.${b64u(salt)}.${b64u(iv)}.${b64u(ct)}`;
    },
  },
  {
    id: 'ssh-key',
    name: 'SSH Key Inspector',
    desc: tr('Analiza claves públicas SSH: tipo, tamaño, huellas SHA-256/MD5, opciones y avisos.'),
    category: 'Seguridad',
    icon: '⚷',
    sample:
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDrBnFuKios1aEkIYTjkvnQQ32JzKJZ+/ctTVIXJr8Kh luis@host\n' +
      'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAAAgQDg0BuC1L767FalfvtEXAZt/kgtgn4Fw+CvnEa8u2CxCnsnJ5lFmA/NrDK/kKHX7pcJUDQLrJ8kWWZfjWoOMfIZyPxm8Tds0PIFjq50CDT37gq4r/adHBIJVyvDhSNCCYOskoEUpn0JVchHD/LC77q1N0IwjTzLoQC0IdVutgcGfw== old@laptop',
    inputLabel: tr('Claves públicas (una por línea, o formato RFC 4716)'),
    hint: tr(
      'Solo claves PÚBLICAS. Si pegas una privada, la herramienta la rechaza sin procesarla. Las huellas coinciden con «ssh-keygen -lf».',
    ),
    async run(input) {
      const { inspectSshKeys } = await import('../lib/ssh');
      const keys = await inspectSshKeys(input);
      return keys.map((k, i) => sshReport(k, keys.length > 1 ? i + 1 : 0)).join('\n\n');
    },
  },
  {
    id: 'x509',
    name: 'Certificate Inspector (X.509)',
    desc: tr('Analiza certificados públicos en PEM: sujeto, emisor, validez, SAN, uso de la clave, huellas, cadena y avisos.'),
    category: 'Seguridad',
    icon: '🔏',
    sample:
      '-----BEGIN CERTIFICATE-----\n' +
      'MIIC5jCCAoygAwIBAgIUQbIdUJjwvbVqcAJMaDp1hCM5WEEwCgYIKoZIzj0EAwIw\n' +
      'SDELMAkGA1UEBhMCRVMxFjAUBgNVBAoMDURldlRvb2xzIERlbW8xITAfBgNVBAMM\n' +
      'GERldlRvb2xzIERlbW8gSXNzdWluZyBDQTAeFw0yNjEyMDEwMDAwMDBaFw0yODAx\n' +
      'MDMwMDAwMDBaMD8xCzAJBgNVBAYTAkVTMRUwEwYDVQQKDAxFamVtcGxvIFMuTC4x\n' +
      'GTAXBgNVBAMMEHd3dy5lamVtcGxvLnRlc3QwWTATBgcqhkjOPQIBBggqhkjOPQMB\n' +
      'BwNCAASHaX4B24Ex2RsLAiF7Oi3wA9yLJ8otDOgeumCb+bIQI8fQGTqgypSgIHN5\n' +
      'DkfqWU+khGRzHekOjFMyFBRYYIdLo4IBWzCCAVcwDAYDVR0TAQH/BAIwADAvBgNV\n' +
      'HREEKDAmghB3d3cuZWplbXBsby50ZXN0ggxlamVtcGxvLnRlc3SHBMAAAgowDgYD\n' +
      'VR0PAQH/BAQDAgeAMB0GA1UdJQQWMBQGCCsGAQUFBwMBBggrBgEFBQcDAjAdBgNV\n' +
      'HQ4EFgQUWcgVYQmSiZa09jIFwEzn0phrfGkwHwYDVR0jBBgwFoAUBdjFOV0FkdVb\n' +
      'M5HE5mPh0xaiYM8wXwYIKwYBBQUHAQEEUzBRMCEGCCsGAQUFBzABhhVodHRwOi8v\n' +
      'b2NzcC5kZW1vLnRlc3QwLAYIKwYBBQUHMAKGIGh0dHA6Ly9wa2kuZGVtby50ZXN0\n' +
      'L2lzc3VpbmcuY3J0MDEGA1UdHwQqMCgwJqAkoCKGIGh0dHA6Ly9wa2kuZGVtby50\n' +
      'ZXN0L2lzc3VpbmcuY3JsMBMGA1UdIAQMMAowCAYGZ4EMAQICMAoGCCqGSM49BAMC\n' +
      'A0gAMEUCICv1bi2o21CpGnHOT8HA1G3pwTr+r7eIagver2myK1ArAiEAvgupy5dE\n' +
      tr('y/MX01uiX/VSxrUbrKJyWy12CO281QXF4ww=\n') +
      '-----END CERTIFICATE-----\n' +
      '-----BEGIN CERTIFICATE-----\n' +
      'MIICYjCCAgigAwIBAgIUeUIUtjriv1pyJiz5DSHsi5wehY0wCgYIKoZIzj0EAwIw\n' +
      'RTELMAkGA1UEBhMCRVMxFjAUBgNVBAoMDURldlRvb2xzIERlbW8xHjAcBgNVBAMM\n' +
      'FURldlRvb2xzIERlbW8gUm9vdCBDQTAeFw0yNjEyMDEwMDAwMDBaFw0zNjExMjgw\n' +
      'MDAwMDBaMEgxCzAJBgNVBAYTAkVTMRYwFAYDVQQKDA1EZXZUb29scyBEZW1vMSEw\n' +
      'HwYDVQQDDBhEZXZUb29scyBEZW1vIElzc3VpbmcgQ0EwWTATBgcqhkjOPQIBBggq\n' +
      'hkjOPQMBBwNCAARUzYpnPyTDO5oCAhGmCeJzIhPv5P2VYy8PNRN9DIv7Z+2/Z60q\n' +
      'YNIgIi40ZXPK5cl6pOgiH3/4E3nGEUx/HZKmo4HSMIHPMBIGA1UdEwEB/wQIMAYB\n' +
      'Af8CAQAwDgYDVR0PAQH/BAQDAgEGMB0GA1UdDgQWBBQF2MU5XQWR1VszkcTmY+HT\n' +
      'FqJgzzAfBgNVHSMEGDAWgBTC4t6Ru1RGV7iFLgePIH4cFOm1uDA5BggrBgEFBQcB\n' +
      'AQQtMCswKQYIKwYBBQUHMAKGHWh0dHA6Ly9wa2kuZGVtby50ZXN0L3Jvb3QuY3J0\n' +
      'MC4GA1UdHwQnMCUwI6AhoB+GHWh0dHA6Ly9wa2kuZGVtby50ZXN0L3Jvb3QuY3Js\n' +
      'MAoGCCqGSM49BAMCA0gAMEUCIEretgsgfTdPKX3QCtcuLoZjee+YeI6PJ8I/KfnE\n' +
      '+QurAiEA0B/yjq14X3h/M+zwRLeSzMWWrrJcBHumC0CPEhmBkXE=\n' +
      '-----END CERTIFICATE-----',
    inputLabel: tr('Certificado(s) en PEM (uno o una cadena completa)'),
    hint: tr(
      'Solo certificados PÚBLICOS (-----BEGIN CERTIFICATE-----). Si pegas una clave privada, la herramienta la rechaza sin procesarla. Las huellas coinciden con «openssl x509 -fingerprint». No verifica firmas ni la confianza de la cadena.',
    ),
    async run(input) {
      const { inspectCertificates, chainNotes, validity, fmtDate } = await import('../lib/x509');
      const certs = await inspectCertificates(input);
      const now = new Date();
      const body = certs.map((c, i) => certReport(c, certs.length > 1 ? i + 1 : 0, validity(c, now), fmtDate)).join('\n\n');
      const notes = certs.length > 1 ? chainNotes(certs) : [];
      return (
        body +
        (certs.length > 1
          ? tr(
              '\n\nCadena: {0}{1}',
              notes.length ? '' : tr('los nombres encadenan correctamente (no se han verificado las firmas).'),
              notes.map((x) => `\n  ⚠ ${x}`).join(''),
            )
          : '')
      );
    },
  },
  {
    id: 'password-strength',
    name: 'Password Strength Checker',
    desc: tr('Estima la fortaleza y el tiempo de ataque de una contraseña.'),
    category: 'Seguridad',
    icon: '▰',
    sample: 'Tr0ub4dor&3',
    hint: tr(
      'Se evalúa solo en tu navegador y nunca se guarda ni se envía. Aun así, evita pegar contraseñas reales que uses en servicios importantes. No usa diccionarios: si contiene palabras o nombres, es más débil de lo que indica.',
    ),
    tip: tr('Es una estimación orientativa (fuerza bruta con un atacante rápido), no una garantía.'),
    run(input) {
      if (!input) throw new Error(tr('Escribe una contraseña para evaluarla.'));
      const pw = lines(input)[0];
      const { bits, pool, issues } = strength(pw);
      const label =
        bits < 28 ? tr('Muy débil') : bits < 36 ? tr('Débil') : bits < 60 ? tr('Media') : bits < 80 ? tr('Fuerte') : tr('Muy fuerte');
      const seconds = 2 ** bits / 1e10 / 2;
      return [
        tr('Fortaleza:   {0}  (~{1} bits de entropía)', label, Math.round(bits)),
        tr('Longitud:    {0} caracteres · alfabeto estimado de {1}', [...pw].length, pool),
        tr('Tiempo medio de ataque offline (10.000 millones de intentos/s): {0}', humanTime(seconds)),
        '',
        ...(issues.length
          ? [tr('Problemas detectados:'), ...issues.map((i) => '  • ' + i)]
          : [tr('✓ No se detectaron patrones débiles evidentes.')]),
      ].join('\n');
    },
  },
];

export default [...tools0, ...tools1] as ToolDef[];
