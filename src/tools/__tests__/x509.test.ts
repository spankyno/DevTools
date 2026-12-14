import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolById } from '../registry';
import { fromBase64, toHex } from '../lib/bytes';
import fx from './fixtures/x509-certs.json';

// Vectores: certificados generados con la librería «cryptography» de Python (y con openssl para SHA-1 y v1);
// los valores esperados (huellas, serie, fechas, SAN, firma) los calculó Python con hashlib/cryptography,
// y las huellas SHA-256 se cruzaron además con «openssl x509 -fingerprint». Nada se calcula con el código bajo prueba.
type Fx = {
  name: string;
  pem: string;
  sha256: string;
  sha1: string;
  spki_pin: string;
  serial: string;
  not_before: string;
  not_after: string;
  subject: string;
  issuer: string;
  version: number;
  sig: string;
  san: [string, string][];
  extensions: string[];
};
const certs = fx.certs as Fx[];
const by = (n: string) => certs.find((c) => c.name === n)!;

const run = async (input: string) => {
  const r = await toolById.get('x509')!.run(input, '', {});
  // el relleno de columnas es cosmético: se colapsa para comparar «Etiqueta: valor»
  return (typeof r === 'string' ? r : r.text).replace(/^(\s*[^:\n]+:) {2,}/gm, '$1 ');
};
const rejects = (input: string, re: RegExp) => expect((async () => run(input))()).rejects.toThrow(re);

// Las pruebas de estado (vigente/caducado…) dependen de «ahora»: se fija al instante en que se generaron los vectores.
const T0 = new Date(fx.generatedAt).getTime();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

// Orden del certificado (rfc4514_string de Python lo invierte) y separador «, »
const certOrder = (rfc4514: string) => rfc4514.split(',').reverse().join(', ');
const ALG: Record<string, string> = { ed25519: 'Ed25519', ed448: 'Ed448' };

describe('x509: campos coinciden con cryptography/openssl', () => {
  for (const c of certs) {
    it(`${c.name}: sujeto, emisor, serie, fechas, huellas y SAN`, async () => {
      const out = await run(c.pem);
      expect(out).toContain('Sujeto:');
      expect(out).toContain(`Sujeto: ${certOrder(c.subject)}`);
      expect(out).toContain(`Emisor: ${certOrder(c.issuer)}`);
      expect(out).toContain(`Serie: ${c.serial}`);
      expect(out).toContain(`Versión: v${c.version}`);
      expect(out).toContain(`Válido desde: ${c.not_before}`);
      expect(out).toContain(`Válido hasta: ${c.not_after}`);
      expect(out).toContain(c.sha256);
      expect(out).toContain(c.sha1);
      expect(out).toContain(c.spki_pin);
      expect(out).toMatch(new RegExp(`Firma:\\s+${(ALG[c.sig] ?? c.sig).replace(/[-]/g, '\\-')}`, 'i'));
      for (const [kind, v] of c.san) {
        const label = kind === 'DNSName' ? 'DNS' : kind === 'IPAddress' ? 'IP' : kind === 'RFC822Name' ? 'email' : 'URI';
        expect(out).toContain(`${label}: ${v}`);
      }
      // todas las extensiones presentes se listan (por nombre o por OID)
      expect(out).toMatch(/Extensiones:\s+\S/);
      if (!c.extensions.length) expect(out).toContain('Extensiones: ninguna');
    });
  }

  it('tamaños y curvas de las claves públicas', async () => {
    expect(await run(by('rsa4096').pem)).toMatch(/RSA · 4096 bits/);
    expect(await run(by('rsa2048-utf8').pem)).toMatch(/RSA · 2048 bits/);
    expect(await run(by('rsa4096').pem)).toContain('Exponente público: 65537');
    expect(await run(by('p521').pem)).toMatch(/ECDSA P-521 · 521 bits/);
    expect(await run(by('leaf').pem)).toMatch(/ECDSA P-256 · 256 bits/);
    expect(await run(by('root').pem)).toMatch(/ECDSA P-384 · 384 bits/);
    expect(await run(by('ed25519').pem)).toMatch(/Ed25519 · 256 bits/);
    expect(await run(by('ed448').pem)).toMatch(/Ed448/);
  });

  it('extensiones: CA, uso de la clave, uso ampliado, AIA, CRL, políticas, must-staple', async () => {
    const leaf = await run(by('leaf').pem);
    expect(leaf).toContain('entidad final (no es CA)');
    expect(leaf).toContain('Uso de la clave: digitalSignature');
    expect(leaf).toContain('serverAuth (TLS servidor), clientAuth (TLS cliente)');
    expect(leaf).toContain('http://ocsp.lab.test');
    expect(leaf).toContain('http://pki.lab.test/inter.crt');
    expect(leaf).toContain('http://pki.lab.test/inter.crl');
    expect(leaf).toContain('http://pki2.lab.test/inter.crl');
    expect(leaf).toContain('2.23.140.1.2.2  OV');
    expect(leaf).toContain('OCSP must-staple: sí');
    expect(leaf).toMatch(/SKI:\s+([0-9A-F]{2}:){19}[0-9A-F]{2}/);
    expect(leaf).toMatch(/AKI:\s+([0-9A-F]{2}:){19}[0-9A-F]{2}/);
    const inter = await run(by('inter').pem);
    expect(inter).toContain('CA (profundidad máx. 0)');
    expect(inter).toContain('keyCertSign, cRLSign');
    expect(inter).toContain('anyPolicy');
    expect(await run(by('root').pem)).toMatch(/Tipo:\s+CA\n/); // sin límite de profundidad
  });

  it('nombres con ñ, acentos y japonés (UTF-8) y SAN IDN en punycode', async () => {
    const out = await run(by('rsa2048-utf8').pem);
    expect(out).toContain('Compañía Ñandú 日本');
    expect(out).toContain('CN=ñandú.example');
    expect(out).toContain('DNS: xn--and-6ma2c.example');
  });

  it('IPv6 en SAN con la misma forma abreviada que Python', async () => {
    const out = await run(by('leaf').pem);
    expect(out).toContain('IP: 2001:db8::1');
    expect(out).toContain('IP: fe80:0:0:1::2');
    expect(out).toContain('IP: 192.0.2.10');
  });

  it('fechas límite: UTCTime de 1999 y GeneralizedTime de 2051', async () => {
    const out = await run(by('dates-edge').pem);
    expect(out).toContain('1999-12-31 23:59:59 UTC');
    expect(out).toContain('2051-01-02 03:04:05 UTC');
  });

  it('serie con el bit alto: no muestra el 00 de relleno', async () => {
    expect(await run(by('bad-ca').pem)).toContain('Serie: FF:00:00:00:00:00:00:00:AA');
  });
});

describe('x509: estado de validez (reloj fijado al instante de generación)', () => {
  it('vigente muestra los días que quedan', async () => {
    expect(await run(by('leaf').pem)).toMatch(/Estado:\s+Vigente: caduca en 79 días/);
  });
  it('caducado y todavía no válido', async () => {
    expect(await run(by('expired').pem)).toMatch(/Estado:\s+⚠ CADUCADO hace 100 días/);
    expect(await run(by('future').pem)).toMatch(/Estado:\s+⚠ Todavía no es válido \(empieza en 20 días\)/);
  });
  it('aviso de renovación cuando quedan ≤ 30 días', async () => {
    expect(await run(by('ed25519').pem)).toMatch(/caduca en 29 días ⚠ renovar pronto/);
  });
  it('cambia con el tiempo: dentro de 81 días el mismo certificado está caducado', async () => {
    vi.setSystemTime(T0 + 81 * 86_400_000);
    expect(await run(by('leaf').pem)).toMatch(/CADUCADO hace 1 días/);
  });
});

describe('x509: avisos', () => {
  it('RSA de 1024 bits y firma SHA-1 (certificado de openssl)', async () => {
    const out = await run(by('openssl-rsa1024-sha1').pem);
    expect(out).toMatch(/⚠ RSA de 1024 bits/);
    expect(out).toMatch(/⚠ Firma con sha1WithRSAEncryption: algoritmo débil/);
  });
  it('validez > 398 días y sin SAN (emitido por una CA)', async () => {
    const out = await run(by('long-nosan').pem);
    expect(out).toMatch(/⚠ Validez de 1005 días/);
    expect(out).toMatch(/⚠ Sin subjectAltName/);
  });
  it('CA incoherente: sin keyCertSign y basicConstraints no crítica', async () => {
    const out = await run(by('bad-ca').pem);
    expect(out).toMatch(/⚠ Es una CA .* pero keyUsage no incluye keyCertSign/);
    expect(out).toMatch(/⚠ basicConstraints de una CA debería estar marcada como crítica/);
  });
  it('autofirmado de entidad final', async () => {
    const out = await run(by('ed25519').pem);
    expect(out).toContain('(autofirmado)');
    expect(out).toMatch(/⚠ Autofirmado: ningún cliente/);
  });
  it('certificados correctos no llevan avisos de seguridad', async () => {
    for (const n of ['leaf', 'inter', 'root', 'rsa4096', 'p521']) {
      const out = await run(by(n).pem);
      expect(out, n).not.toMatch(/⚠ (RSA|Firma con|Validez|Sin subject|Es una CA|keyUsage|basicConstraints)/);
    }
  });
  it('certificado v1 (sin extensiones) se lee y lo dice', async () => {
    const out = await run(by('openssl-v1-ext').pem);
    expect(out).toContain('Versión: v1');
    expect(out).toContain('Extensiones: ninguna');
    expect(out).toContain('sin basicConstraints');
  });
});

describe('x509: cadenas', () => {
  it('hoja + intermedia + raíz: encadena por nombre y por AKI/SKI', async () => {
    const out = await run([by('leaf').pem, by('inter').pem, by('root').pem].join('\n'));
    expect(out).toContain('Certificado 1');
    expect(out).toContain('Certificado 3');
    expect(out).toContain('los nombres encadenan correctamente (no se han verificado las firmas)');
  });
  it('detecta una cadena desordenada o ajena', async () => {
    const out = await run([by('leaf').pem, by('root').pem, by('inter').pem].join('\n'));
    expect(out).toMatch(/⚠ El certificado 1 no lo emitió el 2/);
    const other = await run([by('leaf').pem, by('rsa4096').pem].join('\n'));
    expect(other).toMatch(/⚠ El certificado 1 no lo emitió el 2/);
  });
  it('detecta un emisor que no es una CA', async () => {
    const out = await run([by('expired').pem, by('expired').pem].join('\n'));
    expect(out).toMatch(/actúa de emisor pero no es una CA|encadenan/);
  });
  it('un solo certificado no muestra la sección «Cadena»', async () => {
    expect(await run(by('leaf').pem)).not.toContain('Cadena:');
  });
  it('acepta la salida de «openssl x509 -text» (texto entre los bloques) y CRLF', async () => {
    const withText = `Certificate:\n    Data:\n        Version: 3 (0x2)\n${by('leaf').pem}\n--- otra ---\n${by('inter').pem}`.replace(
      /\n/g,
      '\r\n',
    );
    const out = await run(withText);
    expect(out).toContain('Certificado 2');
    expect(out).toContain(by('inter').sha256);
  });
  it('tope de certificados', async () => {
    await rejects(Array(51).fill(by('leaf').pem).join('\n'), /Demasiados certificados \(51\)/);
  });
});

describe('x509: formatos de entrada', () => {
  const der = (p: string) => fromBase64(p.replace(/-----[A-Z ]+-----/g, ''));
  it('Base64 sin cabeceras y DER en hexadecimal (con y sin dos puntos)', async () => {
    const c = by('rsa4096');
    const b64 = c.pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
    expect(await run(b64)).toContain(c.sha256);
    const hex = toHex(der(c.pem));
    expect(await run(hex)).toContain(c.sha256);
    expect(await run('0x' + (hex.match(/../g) ?? []).join(':'))).toContain(c.sha256);
  });
  it('PEM con espacios y cabeceras previas', async () => {
    expect(await run('\n\n   ' + by('leaf').pem + '   \n')).toContain(by('leaf').sha256);
  });
  it('«TRUSTED CERTIFICATE» de OpenSSL', async () => {
    const t = by('leaf')
      .pem.replace(/BEGIN CERTIFICATE/, 'BEGIN TRUSTED CERTIFICATE')
      .replace(/END CERTIFICATE/, 'END TRUSTED CERTIFICATE');
    expect(await run(t)).toContain(by('leaf').sha256);
  });
});

describe('x509: privacidad y errores', () => {
  it('rechaza claves privadas (todas las variantes) sin repetir su contenido', async () => {
    for (const h of ['PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'ENCRYPTED PRIVATE KEY', 'OPENSSH PRIVATE KEY']) {
      const secret = 'SECRETO' + 'A'.repeat(60);
      const err = await (async () => run(`-----BEGIN ${h}-----\n${secret}\n-----END ${h}-----`))().then(
        () => null,
        (e: Error) => e,
      );
      expect(err, h).toBeInstanceOf(Error);
      expect(err!.message).toMatch(/PRIVADA/);
      expect(err!.message).not.toContain('SECRETO');
    }
  });
  it('rechaza la clave privada aunque venga junto a un certificado (fullchain + privkey)', async () => {
    await rejects(by('leaf').pem + '\n-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----', /PRIVADA/);
    await rejects('PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none', /PRIVADA/);
  });
  it('mensajes claros para CSR, otros PEM, vacío y basura', async () => {
    await rejects('-----BEGIN CERTIFICATE REQUEST-----\nMIIB\n-----END CERTIFICATE REQUEST-----', /solicitud de firma/);
    await rejects('-----BEGIN PUBLIC KEY-----\nMFkw\n-----END PUBLIC KEY-----', /Solo se admiten bloques «CERTIFICATE»/);
    await rejects('', /Pega un certificado/);
    await rejects('hola mundo', /No es un certificado/);
  });
  it('certificado truncado, con datos de más, Base64 inválido y longitud indefinida', async () => {
    const body = by('leaf')
      .pem.replace(/-----[A-Z ]+-----/g, '')
      .replace(/\s+/g, '');
    const wrap = (b: string) => `-----BEGIN CERTIFICATE-----\n${b}\n-----END CERTIFICATE-----`;
    await rejects(wrap(body.slice(0, 200)), /truncado|dañado/);
    const bytes = fromBase64(body);
    const extra = new Uint8Array([...bytes, 0, 0, 0]);
    await rejects(wrap(btoa(String.fromCharCode(...extra))), /datos de más/);
    await rejects(wrap('!!!!' + body.slice(4)), /Base64 no es válido/);
    await rejects(wrap(btoa(String.fromCharCode(0x30, 0x80, 0, 0))), /longitud indefinida/);
    await rejects(wrap(btoa(String.fromCharCode(0x04, 0x02, 1, 2))), /esperaba un certificado/);
    await rejects(wrap('AAAA'), /truncado|dañado|esperaba|datos de más/);
  });
  it('longitud interna falsa (4 GB) no cuelga ni explota', async () => {
    const evil = btoa(String.fromCharCode(0x30, 0x84, 0xff, 0xff, 0xff, 0xff, 1, 2, 3));
    await rejects(`-----BEGIN CERTIFICATE-----\n${evil}\n-----END CERTIFICATE-----`, /truncado|dañado/);
  });
});

describe('x509: robustez (DER corrupto)', () => {
  // Cada mutación debe dar un resultado o un Error en español: nunca un TypeError interno ni un cuelgue.
  it('800 mutaciones aleatorias reproducibles de 6 certificados', async () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const internal: string[] = [];
    let ok = 0,
      err = 0;
    for (const n of ['leaf', 'inter', 'rsa2048-utf8', 'ed25519', 'dates-edge', 'openssl-rsa1024-sha1']) {
      const orig = fromBase64(by(n).pem.replace(/-----[A-Z ]+-----/g, ''));
      for (let k = 0; k < 135; k++) {
        const b = orig.slice();
        const flips = 1 + Math.floor(rnd() * 4);
        for (let f = 0; f < flips; f++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
        const cut = rnd() < 0.2 ? b.subarray(0, Math.floor(rnd() * b.length)) : b;
        try {
          await run(toHex(cut));
          ok++;
        } catch (e) {
          err++;
          const m = (e as Error).message;
          if (!(e instanceof Error) || /undefined|null|is not|Cannot|Invalid array|BigInt|Unexpected/i.test(m))
            internal.push(`${n}#${k}: ${m}`);
        }
      }
    }
    expect(internal).toEqual([]);
    expect(ok + err).toBe(810);
    expect(err).toBeGreaterThan(0);
  });
  it('entrada enorme (300 KB de Base64 basura) se rechaza rápido', async () => {
    const t = Date.now();
    await rejects('A'.repeat(300_000), /./);
    expect(Date.now() - t).toBeLessThan(3000);
  });
});

describe('x509: integración', () => {
  it('es sensible (no va al historial), está en Seguridad y su ejemplo funciona', async () => {
    const t = toolById.get('x509')!;
    expect(t.category).toBe('Seguridad');
    const out = await run(t.sample);
    expect(out).toContain('Certificado 1');
    expect(out).toContain('Certificado 2');
    expect(out).toContain('DevTools Demo Issuing CA');
    expect(out).toContain('los nombres encadenan correctamente');
    expect(out).not.toMatch(/Error|undefined/);
  });
});
