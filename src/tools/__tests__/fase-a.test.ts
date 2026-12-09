import { describe, expect, it } from 'vitest';
import { toolById } from '../registry';
import type { Opts } from '../types';
import fixtures from './fixtures/ssh-keys.json';

const defaults = (id: string): Opts => Object.fromEntries((toolById.get(id)!.options ?? []).map((o) => [o.id, o.default]));
const run = async (id: string, input = '', extra = '', opts: Opts = {}) => {
  const r = await toolById.get(id)!.run(input, extra, { ...defaults(id), ...opts });
  return typeof r === 'string' ? r : r.text;
};
const rejects = (id: string, input: string, re: RegExp, extra = '', opts: Opts = {}) =>
  expect((async () => run(id, input, extra, opts))()).rejects.toThrow(re);

type Fx = { name: string; line: string; type: string; bits: number; sha256: string; md5: string; comment: string };

describe('ssh-key (vectores generados con la librería «cryptography» de Python; huellas con hashlib)', () => {
  for (const f of fixtures as Fx[]) {
    it(`${f.name}: tipo, tamaño y huellas coinciden`, async () => {
      const out = await run('ssh-key', f.line);
      expect(out).toContain(`${f.type} (`);
      expect(out).toContain(`${f.bits} bits`);
      expect(out).toContain(f.sha256);
      expect(out).toContain(f.md5);
      expect(out).toContain(f.comment || '(sin comentario)');
    });
  }
  const by = (n: string) => (fixtures as Fx[]).find((f) => f.name === n)!;

  it('avisa de RSA corta, exponente pequeño y DSA; no avisa de Ed25519 ni RSA 4096', async () => {
    expect(await run('ssh-key', by('rsa1024').line)).toMatch(/⚠ RSA de 1024 bits/);
    expect(await run('ssh-key', by('rsa-e3').line)).toMatch(/⚠ Exponente público inusualmente pequeño \(3\)/);
    expect(await run('ssh-key', by('dsa1024').line)).toMatch(/⚠ DSA está obsoleto/);
    expect(await run('ssh-key', by('ed25519').line)).not.toContain('⚠');
    expect(await run('ssh-key', by('rsa4096').line)).not.toContain('⚠');
    expect(await run('ssh-key', by('p256').line)).not.toContain('⚠');
  });
  it('varias claves: numera cada una y acepta comentarios y líneas en blanco', async () => {
    const out = await run('ssh-key', `# mis claves\n${by('ed25519').line}\n\n${by('p384').line}`);
    expect(out).toContain('Clave 1');
    expect(out).toContain('Clave 2');
    expect(out).toContain(by('p384').sha256);
  });
  it('opciones de authorized_keys (con espacios entre comillas)', async () => {
    const [type, b64] = by('ed25519').line.split(' ');
    const out = await run('ssh-key', `command="/bin/echo hola mundo",from="10.0.0.0/8",no-pty ${type} ${b64} deploy@ci`);
    expect(out).toContain('command="/bin/echo hola mundo",from="10.0.0.0/8",no-pty');
    expect(out).toContain('deploy@ci');
    expect(out).toContain(by('ed25519').sha256);
  });
  it('formato RFC 4716 (ssh.com)', async () => {
    const b64 = by('ed25519').line.split(' ')[1];
    const rfc = `---- BEGIN SSH2 PUBLIC KEY ----\nComment: "clave de prueba"\n${b64.slice(0, 30)}\n${b64.slice(30)}\n---- END SSH2 PUBLIC KEY ----`;
    const out = await run('ssh-key', rfc);
    expect(out).toContain('clave de prueba');
    expect(out).toContain(by('ed25519').sha256);
  });
  it('rechaza claves PRIVADAS sin procesarlas ni repetirlas', async () => {
    for (const hdr of ['OPENSSH PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'PRIVATE KEY', 'ENCRYPTED PRIVATE KEY']) {
      const secret = 'MIISECRETOSECRETOSECRETO';
      const err = await (async () => run('ssh-key', `-----BEGIN ${hdr}-----\n${secret}\n-----END ${hdr}-----`))().then(
        () => null,
        (e: Error) => e,
      );
      expect(err?.message, hdr).toMatch(/clave PRIVADA/);
      expect(err?.message).not.toContain(secret);
    }
    await rejects('ssh-key', 'PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none', /PRIVADA/);
  });
  it('errores claros: PEM, texto cualquiera, clave truncada o con tipo falsificado', async () => {
    await rejects('ssh-key', '-----BEGIN PUBLIC KEY-----\nMFkw\n-----END PUBLIC KEY-----', /PEM no soportado/);
    await rejects('ssh-key', 'hola mundo', /no es una clave pública SSH/);
    await rejects('ssh-key', '', /Pega una o varias claves/);
    const b64 = by('ed25519').line.split(' ')[1];
    await rejects('ssh-key', `ssh-ed25519 ${b64.slice(0, 20)}`, /truncada|dañada/);
    await rejects('ssh-key', `ssh-ed25519 ${by('ed25519').line.split(' ')[1]}!!`, /Base64 no válido/);
    // tipo declarado distinto del contenido
    expect(await run('ssh-key', `ssh-rsa ${b64} x`)).toMatch(/⚠ El tipo declarado en la línea \(ssh-rsa\) no coincide/);
  });
  it('un blob con longitudes internas absurdas no bloquea ni desborda', async () => {
    const evil = btoa(String.fromCharCode(0, 0, 0, 7) + 'ssh-rsa' + String.fromCharCode(255, 255, 255, 255) + 'xxxx');
    await rejects('ssh-key', `ssh-rsa ${evil}`, /truncada|dañada/);
  });
});

import gz from './fixtures/gzip.json';
import { adler32, crc32, decodeInput, inflate, inflateLenient, parseGzip } from '../lib/gzip';
import { fromBase64, toBase64 } from '../lib/bytes';

const TEXT = gz.text;
const out = (fixture: keyof typeof gz, opts: Opts = {}) => run('gzip', String(gz[fixture]), '', opts);

describe('gzip: sumas de comprobación (contra zlib de Python)', () => {
  it('CRC-32 y Adler-32 coinciden', () => {
    const b = new TextEncoder().encode(TEXT);
    expect(crc32(b)).toBe(gz.crc_adler.crc);
    expect(adler32(b)).toBe(gz.crc_adler.adler);
    expect(crc32(new Uint8Array())).toBe(0);
    expect(adler32(new Uint8Array())).toBe(1);
  });
});

describe('gzip: inspección', () => {
  it('gzip con nombre, comentario y fecha (cabecera construida a mano, cuerpo de zlib)', async () => {
    const r = await out('gz_named');
    expect(r).toContain('Formato: gzip');
    expect(r).toContain('Nombre original: notas.txt');
    expect(r).toContain('Comentario: comentario de prueba');
    expect(r).toContain('Fecha de modificación: 2023-11-14 22:13:20 UTC'); // 1700000000
    expect(r).toContain('Sistema de origen: Unix');
    expect(r).toContain('máxima compresión');
    expect(r).toContain('CRC-32: ✓ coincide');
    expect(r).toContain('ISIZE): ✓ coincide');
    expect(r).toContain('Hola, DevTools 🚀');
  });
  it('gzip del módulo gzip de Python, y el de la utilidad gzip del sistema (otro compresor)', async () => {
    expect(await out('gz_python')).toContain('CRC-32: ✓ coincide');
    // echo hola | gzip -n
    const r = await run('gzip', 'H4sIAAAAAAAAA8vIz0nkAgB4rdvRBQAAAA==');
    expect(r).toContain('CRC-32: ✓ coincide');
    expect(r).toContain('Fecha de modificación: no indicada');
    expect(r).toContain('hola');
  });
  it('campo extra, sin nombre ni fecha', async () => {
    const r = await out('gz_extra');
    expect(r).toContain('Campo extra: 6 bytes');
    expect(r).not.toContain('Nombre original');
    expect(r).toContain('CRC-32: ✓ coincide');
  });
  it('zlib (niveles 1, 6 y 9) con Adler-32', async () => {
    for (const [k, lvl] of [
      ['zlib1', 'más rápido'],
      ['zlib6', 'por defecto'],
      ['zlib9', 'máxima compresión'],
    ] as const) {
      const r = await out(k);
      expect(r, k).toContain('Formato: zlib');
      expect(r, k).toContain(`Nivel (FLEVEL): ${lvl}`);
      expect(r, k).toContain('Adler-32: ✓ coincide');
      expect(r, k).toContain('Hola, DevTools');
    }
  });
  it('deflate crudo (sin cabecera)', async () => {
    const r = await out('deflate_raw');
    expect(r).toContain('Formato: deflate crudo');
    expect(r).toContain('Hola, DevTools');
  });
  it('hexadecimal: se detecta solo, y también si se fuerza', async () => {
    expect(await run('gzip', gz.hex_gz)).toContain('CRC-32: ✓ coincide');
    expect(await run('gzip', gz.hex_gz.match(/../g)!.join(' '), '', { enc: 'hex' })).toContain('CRC-32: ✓ coincide');
    expect(decodeInput('1f8b0800', 'auto')[0]).toBe(0x1f);
    expect(decodeInput('H4sI', 'auto')[0]).toBe(0x1f); // Base64 de una cabecera gzip
  });
  it('detecta CRC y tamaño falsos', async () => {
    expect(await out('gz_badcrc')).toMatch(/CRC-32: ✗ NO coincide \(declarado 0x[0-9a-f]{8}, calculado 0x[0-9a-f]{8}\)/);
    expect(await out('gz_badsize')).toMatch(/ISIZE\): ✗ NO coincide \(12345, real \d+\)/);
  });
  it('varios miembros concatenados: descomprime todo y lo advierte si el CRC no cuadra', async () => {
    const r = await out('gz_multi');
    expect(r).toContain('uno');
    expect(r).toContain('dos');
  });
  it('archivo truncado: muestra lo recuperado y avisa; no falla en silencio', async () => {
    const r = await out('gz_truncated').catch((e: Error) => e.message);
    expect(r).toMatch(/interrumpe|No se pudo descomprimir/i);
  });
  it('binario: volcado hexadecimal', async () => {
    const r = await out('gz_binary');
    expect(r).toContain('Contenido (binario');
    expect(r).toMatch(/0000 {2}00 01 02 03/);
  });
  it('zlib que exige diccionario: lo dice claramente', async () => {
    await rejects('gzip', String(gz.zlib_dict), /diccionario/);
  });
  it('bomba de descompresión (20 MB de ceros en 27 KB): se detiene en el límite y avisa', async () => {
    const t0 = performance.now();
    const r = await out('gz_bomb');
    expect(r).toContain('más de 8192.0 KB');
    expect(r).toMatch(/bomba de descompresión/);
    expect(performance.now() - t0).toBeLessThan(3000);
    const res = await inflate(fromBase64(String(gz.gz_bomb)), 'gzip', 1000);
    expect(res.truncated).toBe(true);
    expect(res.data.length).toBe(1000);
  });
  it('bomba con CRC falso (camino de recuperación con fflate): sigue acotada', async () => {
    const bytes = fromBase64(String(gz.gz_bomb));
    bytes[bytes.length - 8] ^= 0xff;
    const t0 = performance.now();
    const r = await run('gzip', toBase64(bytes));
    expect(r).toMatch(/bomba de descompresión/);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('el plan B (inflateLenient) también respeta el tope de salida', async () => {
    const b = fromBase64(String(gz.gz_bomb));
    const r = await inflateLenient(b.subarray(10, b.length - 8), 5000);
    expect(r?.truncated).toBe(true);
    expect(r?.data.length).toBe(5000);
    expect(await inflateLenient(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull(); // basura: no inventa datos
  });
  it('CRC falso con tamaño correcto: no sugiere «varios miembros»', async () => {
    const r = await out('gz_badcrc');
    expect(r).toMatch(/contenido parece alterado/);
    expect(r).not.toMatch(/varios miembros/);
    expect(await out('gz_badsize')).toMatch(/ISIZE\): ✗/);
  });
  it('entradas inválidas: errores claros', async () => {
    await rejects('gzip', '', /Pega los datos comprimidos/);
    await rejects('gzip', 'no es base64 !!!', /Base64 no válido/);
    await rejects('gzip', 'AAAAAAAAAAAAAAAA', /No se pudo descomprimir/); // 12 bytes de ceros: no es deflate
    await rejects('gzip', 'abc', /Hexadecimal no válido|Base64 no válido/, '', { enc: 'hex' });
    expect(() => parseGzip(new Uint8Array(20))).toThrow(/firma gzip/);
    expect(() => parseGzip(new Uint8Array([0x1f, 0x8b]))).toThrow(/demasiado cortos/);
  });
  it('Brotli: o funciona o dice que no está soportado (nunca falla de forma opaca)', async () => {
    const r = await run('gzip', 'CwWAaGkK', '', { format: 'brotli' }).catch((e: Error) => e.message);
    expect(r).toMatch(/Brotli/);
  });
});

describe('gzip: comprimir', () => {
  it('ida y vuelta: lo comprimido por la herramienta lo descomprime la propia herramienta (y zlib de Python)', async () => {
    for (const format of ['gzip', 'zlib', 'deflate']) {
      const c = await run('gzip', TEXT, '', { mode: 'compress', format });
      expect(c).toContain('Comprimido:');
      const b64 = c.split('Base64:\n')[1].trim();
      const back = await run('gzip', b64, '', { format });
      expect(back, format).toContain('Hola, DevTools 🚀');
      if (format !== 'deflate') expect(back, format).toMatch(/(CRC-32|Adler-32): ✓ coincide/);
    }
  });
  it('salida en hexadecimal y Brotli no disponible para comprimir', async () => {
    const c = await run('gzip', 'hola', '', { mode: 'compress', enc: 'hex' });
    expect(c).toMatch(/Hexadecimal:\n1f8b/);
    await rejects('gzip', 'hola', /Brotli/, '', { mode: 'compress', format: 'brotli' });
  });
});

import cronRuns from './fixtures/cron-runs.json';
import { nextRuns, parseCron } from '../lib/cron';
import { cronReport, compact, fields, quartz, aws, type CronBuild } from '../lib/cronbuild';

const base: CronBuild = { freq: 'daily', interval: 15, minute: 0, hour: 9, days: [1], dom: 1, month: 1 };
const exprOf = (b: Partial<CronBuild>) => fields({ ...base, ...b }).join(' ');

describe('cron-builder: expresiones', () => {
  it('cada frecuencia produce la expresión esperada y sus variantes Quartz y AWS', () => {
    const cases: [Partial<CronBuild>, string, string][] = [
      [{ freq: 'minutes', interval: 15 }, '*/15 * * * *', '0 */15 * * * ?'],
      [{ freq: 'minutes', interval: 1 }, '* * * * *', '0 * * * * ?'],
      [{ freq: 'hours', interval: 6, minute: 30 }, '30 */6 * * *', '0 30 */6 * * ?'],
      [{ freq: 'daily', hour: 23, minute: 5 }, '5 23 * * *', '0 5 23 * * ?'],
      [{ freq: 'weekdays' }, '0 9 * * 1-5', '0 0 9 ? * MON-FRI'],
      [{ freq: 'weekly', days: [1, 3, 5] }, '0 9 * * 1,3,5', '0 0 9 ? * MON,WED,FRI'],
      [{ freq: 'weekly', days: [0, 6] }, '0 9 * * 0,6', '0 0 9 ? * SUN,SAT'],
      [{ freq: 'weekly', days: [1, 2, 3, 4] }, '0 9 * * 1-4', '0 0 9 ? * MON-THU'],
      [{ freq: 'monthly', dom: 15 }, '0 9 15 * *', '0 0 9 15 * ?'],
      [{ freq: 'yearly', dom: 25, month: 12 }, '0 9 25 12 *', '0 0 9 25 DEC ?'],
    ];
    for (const [b, std, qz] of cases) {
      const full = { ...base, ...b };
      expect(exprOf(b), JSON.stringify(b)).toBe(std);
      expect(quartz(full), JSON.stringify(b)).toBe(qz);
      expect(aws(full), JSON.stringify(b)).toBe(qz.split(' ').slice(1).join(' ') + ' *');
    }
  });
  it('compact agrupa rangos de 3 o más y deja sueltos los de 1–2', () => {
    expect(compact([5, 1, 2, 3, 4])).toBe('1-5');
    expect(compact([1, 2, 4])).toBe('1,2,4');
    expect(compact([0, 6])).toBe('0,6');
    expect(compact([1, 2, 3, 5, 6, 7])).toBe('1-3,5-7');
    expect(compact([2, 2, 2])).toBe('2');
  });
  it('todo lo construido es una expresión válida que el propio Cron Helper entiende (ida y vuelta)', () => {
    const freqs: CronFreq[] = ['minutes', 'hours', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
    for (const freq of freqs)
      for (const interval of [1, 2, 7, 13, 30, 59])
        for (const dom of [1, 15, 31]) {
          const b = { ...base, freq, interval: freq === 'hours' ? Math.min(interval, 23) : interval, dom, month: 6, days: [1, 3] };
          const e = exprOf(b);
          expect(() => parseCron(e), e).not.toThrow();
          expect(parseCron(e).raw.join(' ')).toBe(e);
        }
  });
});
type CronFreq = CronBuild['freq'];

describe('cron-builder: próximas ejecuciones (contra una simulación minuto a minuto en Python)', () => {
  const now = new Date(cronRuns.now);
  for (const [expr, expected] of Object.entries(cronRuns.runs)) {
    it(expr, () => {
      const got = nextRuns(parseCron(expr), now, 5, true).map((d) => d.toISOString().replace('.000Z', 'Z'));
      expect(got).toEqual(expected);
    });
  }
});

describe('cron-builder: herramienta', () => {
  const o = (x: Opts = {}): Opts => ({ ...defaults('cron-builder'), ...x });
  it('con las opciones por defecto: lunes a viernes a las 9:00', async () => {
    const r = await run('cron-builder', '', '', o());
    expect(r).toContain('Expresión: 0 9 * * 1-5');
    expect(r).toContain('cron(0 9 ? * MON-FRI *)');
    expect(r).toContain('Quartz / Spring (con segundos):             0 0 9 ? * MON-FRI');
    expect(r).toMatch(/Próximas ejecuciones \(hora local\):\n {2} ?1\./);
  });
  it('días de la semana por casillas, en cualquier orden, y UTC', async () => {
    const r = await run(
      'cron-builder',
      '',
      '',
      o({ freq: 'weekly', d1: false, d3: true, d6: true, d0: true, tz: 'utc', hour: 7, minute: 45 }),
    );
    expect(r).toContain('Expresión: 45 7 * * 0,3,6');
    expect(r).toContain('(UTC)');
  });
  it('avisos: día 31, 30 de febrero, 60 no múltiplo del intervalo', async () => {
    expect(await run('cron-builder', '', '', o({ freq: 'monthly', dom: 31 }))).toMatch(/⚠ El día 31 no existe en todos los meses/);
    expect(await run('cron-builder', '', '', o({ freq: 'yearly', dom: 30, month: '2' }))).toMatch(/no se ejecutará nunca/);
    expect(await run('cron-builder', '', '', o({ freq: 'minutes', interval: 7 }))).toMatch(/60 no es múltiplo de 7.*0, 7, 14/);
    expect(await run('cron-builder', '', '', o({ freq: 'minutes', interval: 15 }))).not.toContain('⚠');
  });
  it('valida los rangos con mensajes claros', async () => {
    await rejects('cron-builder', '', /minuto debe ser un número entero entre 0 y 59/, '', o({ minute: 60 }));
    await rejects('cron-builder', '', /hora debe ser un número entero entre 0 y 23/, '', o({ hour: 24 }));
    await rejects('cron-builder', '', /intervalo/, '', o({ freq: 'minutes', interval: 0 }));
    await rejects('cron-builder', '', /intervalo/, '', o({ freq: 'hours', interval: 24 }));
    await rejects('cron-builder', '', /día del mes/, '', o({ freq: 'monthly', dom: 32 }));
    await rejects('cron-builder', '', /al menos un día/, '', o({ freq: 'weekly', d1: false }));
    await rejects('cron-builder', '', /minuto/, '', o({ minute: Number.NaN }));
  });
  it('la expresión que sale se puede pegar en Cron Helper y da la misma explicación', async () => {
    const built = await run('cron-builder', '', '', o({ freq: 'weekly', d1: true, d3: true, d5: true, hour: 18 }));
    const expr = /Expresión: (.+)/.exec(built)![1];
    const helper = await run('cron', expr);
    const explanation = built.split('\n\n')[1];
    expect(helper.startsWith(explanation)).toBe(true);
  });
  it('cronReport admite un «ahora» fijo (determinista)', () => {
    const r = cronReport({ ...base, freq: 'monthly', dom: 15 }, 2, true, new Date('2026-12-07T10:30:00Z'));
    expect(r).toMatch(/1\. .*15 de diciembre de 2026.*9:00/);
    expect(r).toMatch(/2\. .*15 de enero de 2027.*9:00/);
  });
});

import calcFx from './fixtures/calc.json';
import { evaluate, formatNumber, FUNCTION_NAMES } from '../lib/calc';

const calc = (input: string, angle: 'rad' | 'deg' = 'rad', precision = 17) => evaluate(input, { angle, precision });
const one = (expr: string, angle: 'rad' | 'deg' = 'rad') => calc(expr, angle)[0];

describe('calculator (valores de referencia calculados con el módulo math de Python)', () => {
  for (const c of calcFx as { expr: string; mode: 'rad' | 'deg'; value: number }[]) {
    it(`${c.expr}${c.mode === 'deg' ? '  [grados]' : ''}`, () => {
      const r = one(c.expr, c.mode);
      expect(r.ok, r.text).toBe(true);
      const got = Number(r.text);
      // 17 cifras significativas: se admite el error de redondeo habitual de la coma flotante (< 1e-12 relativo; los ceros exactos se comparan con tolerancia absoluta)
      expect(Math.abs(got - c.value)).toBeLessThanOrEqual(Math.max(1e-12 * Math.abs(c.value), 1e-14));
    });
  }
});

describe('calculator: comportamiento', () => {
  it('precedencia y asociatividad', () => {
    expect(one('2+3*4').text).toBe('14');
    expect(one('-2^2').text).toBe('-4');
    expect(one('2^3^2').text).toBe('512');
    expect(one('2^-1').text).toBe('0.5');
    expect(one('-3!').text).toBe('-6');
    expect(one('2*-3').text).toBe('-6');
    expect(one('--4').text).toBe('4');
  });
  it('multiplicación implícita: izquierda a derecha, como se documenta', () => {
    expect(Number(one('1/2pi').text)).toBeCloseTo(Math.PI / 2, 12);
    expect(one('2(3)(4)').text).toBe('24');
    expect(one('x = 3\n2x', 'rad').text).toBeDefined();
    expect(calc('x = 3\n2x')[1].text).toBe('6');
  });
  it('variables, ans y asignación', () => {
    const r = calc('a = 4\nb = a^2\nans + 1\nb - a');
    expect(r.map((x) => x.text)).toEqual(['4', '16', '17', '12']);
    expect(r[0].assign).toBe(true);
    expect(r[2].assign).toBe(false);
    expect(calc('ans')[0].text).toMatch(/Todavía no hay un resultado/);
  });
  it('los errores de una línea no impiden calcular las demás', () => {
    const r = calc('1+1\n1/0\n3*3\nfoo\n(1+2');
    expect(r.map((x) => x.ok)).toEqual([true, false, true, false, false]);
    expect(r[1].text).toBe('División entre cero.');
    expect(r[3].text).toBe('«foo» no está definido.');
    expect(r[4].text).toMatch(/Falta cerrar el paréntesis abierto en la posición 1/);
    expect(r[2].text).toBe('9');
  });
  it('dominios: raíz negativa, logaritmos, asin, tangente indefinida, factorial', () => {
    expect(one('sqrt(-1)').text).toMatch(/no es real/);
    expect(one('ln(0)').text).toMatch(/positivos/);
    expect(one('log(8, 1)').text).toMatch(/base/);
    expect(one('asin(2)').text).toMatch(/entre -1 y 1/);
    expect(one('tan(pi/2)').text).toMatch(/tangente no está definida/);
    expect(one('tan(90)', 'deg').text).toMatch(/tangente no está definida/);
    expect(one('(-8)^0.5').text).toMatch(/no es un número real/);
    expect(one('0^-1').text).toBe('División entre cero.');
    expect(one('(-1)!').text).toMatch(/enteros no negativos/);
    expect(one('2.5!').text).toMatch(/enteros no negativos/);
    expect(one('171!').text).toMatch(/desborda/);
    expect(one('1e308*10').text).toMatch(/desborda/);
    expect(one('7%0').text).toMatch(/divisor cero/);
  });
  it('ruido de coma flotante: ceros exactos en trigonometría y cifras significativas', () => {
    expect(calc('sin(pi)', 'rad', 12)[0].text).toBe('0');
    expect(calc('cos(90)', 'deg', 12)[0].text).toBe('0');
    expect(calc('0.1+0.2', 'rad', 12)[0].text).toBe('0.3');
    expect(calc('1/3', 'rad', 5)[0].text).toBe('0.33333');
    expect(calc('1/3', 'rad', 1)[0].text).toBe('0.3');
    expect(formatNumber(1e21, 12)).toBe('1e21');
    expect(formatNumber(1.5e-7, 12)).toBe('1.5e-7');
    expect(formatNumber(123456789012345680000, 12)).toBe('123456789012000000000');
    expect(formatNumber(0, 12)).toBe('0');
  });
  it('round es «mitad lejos de cero» y admite decimales; mod toma el signo del divisor; % el del dividendo', () => {
    expect(one('round(2.5)').text).toBe('3');
    expect(one('round(-2.5)').text).toBe('-3');
    expect(one('round(1.005, 2)').text).toBe('1.01');
    expect(one('round(pi, 3)').text).toBe('3.142');
    expect(one('mod(-7, 3)').text).toBe('2');
    expect(one('-7 % 3').text).toBe('-1');
  });
  it('símbolos tipográficos y constantes unicode', () => {
    expect(one('6 × 7 ÷ 3').text).toBe('14');
    expect(one('5 − 8').text).toBe('-3');
    expect(Number(one('2·π').text)).toBeCloseTo(2 * Math.PI, 12);
  });
  it('constantes y funciones reservadas no se reasignan; una función sin paréntesis lo dice', () => {
    expect(one('pi = 3').text).toMatch(/reservado/);
    expect(one('sin = 3').text).toMatch(/reservado/);
    expect(one('ans = 3').text).toMatch(/reservado/);
    expect(one('sin + 1').text).toMatch(/es una función: escribe sin\(…\)/);
  });
  it('argumentos: número incorrecto, paréntesis sin cerrar y caracteres extraños', () => {
    expect(one('sqrt(1, 2)').text).toMatch(/espera 1 argumento\(s\) y recibió 2/);
    expect(one('atan2(1)').text).toMatch(/espera 2/);
    expect(one('max()').text).toMatch(/espera 1 a 50/);
    expect(one('sqrt(4').text).toMatch(/Falta cerrar el paréntesis de sqrt\(/);
    expect(one('3 + ').text).toMatch(/incompleta/);
    expect(one('3 $ 4').text).toMatch(/Carácter no válido «\$» en la posición 3/);
    expect(one('3 4)').text).toMatch(/Paréntesis de cierre sin abrir|Sobra/);
    expect(one('2 +* 3').text).toMatch(/No se esperaba «\*»/);
  });
  it('comentarios y líneas vacías se ignoran', () => {
    expect(calc('# hola\n\n// otro\n1+1').map((x) => x.text)).toEqual(['2']);
  });
  it('nunca evalúa código: nada de eval, Function, acceso a prototipos ni a globales', () => {
    (globalThis as { __calc_pwn?: number }).__calc_pwn = 0;
    for (const evil of [
      'globalThis.__calc_pwn = 1',
      '__calc_pwn',
      'constructor',
      '(()=>1)()',
      'this',
      'process.exit()',
      'eval("1")',
      'Function("return 1")()',
      '__proto__',
      'toString',
    ]) {
      expect(one(evil).ok, evil).toBe(false);
    }
    expect((globalThis as { __calc_pwn?: number }).__calc_pwn).toBe(0);
  });
  it('entradas hostiles: anidamiento extremo, líneas enormes y muchas líneas, sin colgarse ni lanzar', () => {
    expect(one('('.repeat(1500)).text).toMatch(/anidada a demasiada profundidad/);
    expect(one('-'.repeat(1500) + '1').text).toMatch(/anidada a demasiada profundidad/);
    expect(one('2^'.repeat(900) + '1').text).toMatch(/anidada a demasiada profundidad/);
    expect(one('1+'.repeat(500000)).text).toMatch(/demasiado larga/);
    expect(one('('.repeat(20000)).text).toMatch(/demasiado larga/);
    const many = calc('1+1\n'.repeat(5000));
    expect(many.length).toBe(501);
    expect(many[500].text).toMatch(/como máximo 500 líneas/);
    expect(one('1' + '0'.repeat(60)).ok).toBe(false);
  });
  it('el consejo de la herramienta lista exactamente las funciones que existen (no se desincroniza)', () => {
    const listed = /Funciones: (.+)\.$/.exec(toolById.get('calculator')!.hint!)![1].split(', ');
    expect(listed).toEqual(FUNCTION_NAMES);
  });
  it('herramienta: formato de salida', async () => {
    const out = await run('calculator', 'r = 5\npi * r^2\nsqrt(-4)\n2 + 2', '', { angle: 'rad', precision: 12 });
    expect(out).toBe('r = 5   →  5\npi * r^2 = 78.5398163397\nsqrt(-4)   ⚠ La raíz cuadrada de un número negativo no es real.\n2 + 2 = 4');
    await rejects('calculator', '# solo comentarios', /Escribe una expresión/);
    expect(await run('calculator', 'sin(30)', '', { angle: 'deg', precision: 12 })).toBe('sin(30) = 0.5');
  });
});

import { PATTERNS, format as fmtPattern, matches, search as searchPatterns } from '../lib/regexlib';

describe('regex-library', () => {
  it('los ids son únicos y todos los patrones compilan', () => {
    expect(new Set(PATTERNS.map((p) => p.id)).size).toBe(PATTERNS.length);
    for (const p of PATTERNS) expect(() => new RegExp(p.source, p.flags), p.id).not.toThrow();
  });
  for (const p of PATTERNS) {
    it(`${p.id}: sus ejemplos válidos encajan y los inválidos no`, () => {
      expect(p.valid.length).toBeGreaterThanOrEqual(2);
      expect(p.invalid.length).toBeGreaterThanOrEqual(2);
      for (const v of p.valid) expect(matches(p, v), `debería encajar: ${JSON.stringify(v)}`).toBe(true);
      for (const v of p.invalid) expect(matches(p, v), `NO debería encajar: ${JSON.stringify(v)}`).toBe(false);
    });
  }
  it('ninguno sufre retroceso catastrófico: entradas adversarias de 50 KB en menos de 250 ms cada una', () => {
    const attacks = [
      'a'.repeat(50_000),
      '1'.repeat(50_000),
      'a@'.repeat(25_000),
      'a.'.repeat(25_000),
      '1.'.repeat(25_000),
      'a-'.repeat(25_000),
      '0'.repeat(50_000) + '!',
      'A'.repeat(50_000) + '!',
      ' '.repeat(50_000) + 'x',
      '9'.repeat(25_000) + '.' + '9'.repeat(25_000),
      'a@b.'.repeat(12_000),
      '1.2.3-'.repeat(8_000),
      'eyJ.'.repeat(12_000),
      'AAAA'.repeat(12_000) + '=',
    ];
    const slow: string[] = [];
    for (const p of PATTERNS)
      for (const a of attacks) {
        const t0 = performance.now();
        new RegExp(p.source, p.flags.replace(/[gy]/g, '')).test(a);
        const ms = performance.now() - t0;
        if (ms > 250) slow.push(`${p.id}: ${Math.round(ms)} ms con «${a.slice(0, 8)}…»`);
      }
    expect(slow).toEqual([]);
  });
  it('búsqueda: sin tildes, sin mayúsculas, varias palabras y vacía = todos', () => {
    expect(searchPatterns('').length).toBe(PATTERNS.length);
    expect(searchPatterns('CORREO').map((p) => p.id)).toContain('email');
    expect(searchPatterns('teléfono españa').map((p) => p.id)).toEqual(['es-phone']);
    expect(searchPatterns('uuid guid').map((p) => p.id)).toEqual(['uuid']);
    expect(searchPatterns('zzzz')).toEqual([]);
  });
  it('formato: literal y cadena (las barras se escapan bien y la cadena reconstruye el mismo patrón)', () => {
    for (const p of PATTERNS) {
      expect(fmtPattern(p, 'literal')).toBe(`/${p.source}/${p.flags}`);
      const s = fmtPattern(p, 'string');
      const rebuilt = new Function('return ' + s)() as RegExp;
      expect(rebuilt.source, p.id).toBe(new RegExp(p.source).source);
      expect(rebuilt.flags, p.id).toBe(new RegExp(p.source, p.flags).flags);
    }
  });
  it('herramienta: lista, filtra y avisa si no hay resultados', async () => {
    const all = await run('regex-library', '');
    expect(all).toContain(`(${PATTERNS.length} patrones)`);
    const one = await run('regex-library', 'ipv4');
    expect(one).toContain('IPv4');
    expect(one).toContain('✓ "192.168.0.1"');
    expect(one).toContain('✗ "256.1.1.1"');
    expect(one).not.toContain('patrones)');
    expect(await run('regex-library', 'ipv4', '', { style: 'string' })).toContain('new RegExp("^(?:(?:25[0-5]');
    await rejects('regex-library', 'zzzz', /Ningún patrón coincide/);
  });
});
