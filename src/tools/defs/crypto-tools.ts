import type { ToolDef } from '../types';
import { fromBase64, toBase64, toBase64Url, toHex, utf8, fromUtf8 } from '../lib/bytes';

const bs = (u: Uint8Array) => u as unknown as BufferSource;
const b64u = (u: Uint8Array) => toBase64Url(toBase64(u));
const pem = (label: string, der: Uint8Array) => `-----BEGIN ${label}-----\n${(toBase64(der).match(/.{1,64}/g) ?? []).join('\n')}\n-----END ${label}-----`;
const MIN_ITER = 10_000, MAX_ITER = 5_000_000;

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', bs(utf8(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bs(salt), iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const tools: ToolDef[] = [
  {
    id: 'rsa-keygen', name: 'RSA Key Generator', desc: 'Genera pares de claves RSA (PEM o JWK) en tu navegador con Web Crypto.', category: 'Seguridad', icon: 'RSA', sample: '', noInput: true,
    options: [
      { id: 'bits', label: 'Tamaño', type: 'select', default: '2048', choices: [{ value: '2048', label: '2048 bits' }, { value: '3072', label: '3072 bits' }, { value: '4096', label: '4096 bits (más lento)' }] },
      { id: 'format', label: 'Formato', type: 'select', default: 'pem', choices: [{ value: 'pem', label: 'PEM (SPKI / PKCS#8)' }, { value: 'jwk', label: 'JWK (JSON)' }] },
    ],
    hint: 'Las claves se generan localmente y no se envían ni se guardan. Es una herramienta para desarrollo y pruebas: para producción, genera las claves en el sistema que las va a usar y protege la privada.',
    async run(_i, _e, o) {
      const bits = Number(o.bits);
      if (![2048, 3072, 4096].includes(bits)) throw new Error('Tamaño no admitido.');
      const kp = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
      const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
      const fp = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bs(spki)))).replace(/(..)(?!$)/g, '$1:');
      if (o.format === 'jwk') {
        const pub = await crypto.subtle.exportKey('jwk', kp.publicKey), priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
        return `── Clave pública (JWK) ──\n${JSON.stringify(pub, null, 2)}\n\n── Clave privada (JWK) — no la compartas ──\n${JSON.stringify(priv, null, 2)}\n\nHuella SHA-256 de la pública:\n${fp}`;
      }
      const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
      return `── Clave pública (PEM, SPKI) ──\n${pem('PUBLIC KEY', spki)}\n\n── Clave privada (PEM, PKCS#8) — no la compartas ──\n${pem('PRIVATE KEY', pkcs8)}\n\nHuella SHA-256 de la pública:\n${fp}`;
    },
  },
  {
    id: 'aes-crypt', name: 'AES Encrypt / Decrypt', desc: 'Cifra y descifra texto con AES-256-GCM y una contraseña (PBKDF2).', category: 'Seguridad', icon: 'AES',
    sample: 'Mensaje secreto de prueba', inputLabel: 'Texto (o el texto cifrado, si vas a descifrar)', secondLabel: 'Contraseña', secondSample: 'contraseña-de-ejemplo',
    options: [
      { id: 'mode', label: 'Acción', type: 'select', default: 'encrypt', choices: [{ value: 'encrypt', label: 'Cifrar' }, { value: 'decrypt', label: 'Descifrar' }] },
      { id: 'iter', label: 'Iteraciones PBKDF2', type: 'number', default: 600000, min: MIN_ITER, max: MAX_ITER },
    ],
    hint: 'Todo ocurre en tu navegador; la contraseña no se guarda ni se envía. El formato de salida (dtb1.…) es propio de esta herramienta y no es compatible con OpenSSL ni con otras aplicaciones. Si pierdes la contraseña no hay forma de recuperar el texto.',
    async run(input, extra, o) {
      if (!extra) throw new Error('Escribe una contraseña en el segundo campo.');
      if (o.mode === 'decrypt') {
        const p = input.trim().split('.');
        if (p.length !== 5 || p[0] !== 'dtb1' || !/^\d+$/.test(p[1])) throw new Error('El texto cifrado no tiene el formato esperado (dtb1.iteraciones.sal.iv.datos).');
        const iter = Number(p[1]);
        if (iter < MIN_ITER || iter > MAX_ITER) throw new Error(`Número de iteraciones fuera de rango (${MIN_ITER}–${MAX_ITER}).`);
        let salt: Uint8Array, iv: Uint8Array, ct: Uint8Array;
        try { [salt, iv, ct] = [fromBase64(p[2]), fromBase64(p[3]), fromBase64(p[4])]; } catch { throw new Error('El texto cifrado está dañado (Base64 no válido).'); }
        if (salt.length !== 16 || iv.length !== 12 || ct.length < 16) throw new Error('El texto cifrado está dañado (longitudes incorrectas).');
        try {
          const key = await deriveKey(extra, salt, iter);
          return fromUtf8(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(utf8(`dtb1.${iter}`)) }, key, bs(ct))));
        } catch { throw new Error('Contraseña incorrecta o datos manipulados.'); }
      }
      const iter = Math.floor(Number(o.iter));
      if (!(iter >= MIN_ITER && iter <= MAX_ITER)) throw new Error(`Las iteraciones deben estar entre ${MIN_ITER} y ${MAX_ITER}.`);
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveKey(extra, salt, iter);
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(utf8(`dtb1.${iter}`)) }, key, bs(utf8(input))));
      return `dtb1.${iter}.${b64u(salt)}.${b64u(iv)}.${b64u(ct)}`;
    },
  },
];
export default tools;
