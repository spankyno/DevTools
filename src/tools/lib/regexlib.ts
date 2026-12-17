import { tr } from '../../i18n/core';
/** Biblioteca de patrones habituales (sintaxis JavaScript). Cada uno lleva ejemplos que se comprueban en las pruebas. */
export type Pattern = {
  id: string;
  name: string;
  source: string;
  flags: string;
  desc: string;
  /** Palabras para el buscador, sin tildes. */
  tags: string;
  valid: string[];
  invalid: string[];
};

export const PATTERNS: Pattern[] = [
  {
    id: 'email',
    name: tr('Correo electrónico (práctico)'),
    source: String.raw`^[^\s@]+@[^\s@]+\.[^\s@]{2,}$`,
    flags: '',
    desc: tr('La forma habitual de un correo. No intenta cubrir todo el RFC 5322: la única validación real es enviar un mensaje.'),
    tags: 'email correo mail arroba',
    valid: [tr('ana@correo.es'), tr('x.y+z@host.example.com')],
    invalid: ['ana@correo', tr('@correo.es'), tr('a b@c.es')],
  },
  {
    id: 'url',
    name: 'URL http(s)',
    source: String.raw`^https?:\/\/[^\s/$.?#][^\s]*$`,
    flags: 'i',
    desc: tr('Direcciones web con http o https. Para analizar una URL en piezas usa mejor new URL().'),
    tags: 'url enlace link web http https',
    valid: ['https://devtools-dgh.pages.dev/', 'http://localhost:3000/a?b=1#c'],
    invalid: [tr('ftp://x.es'), 'https://', tr('www.ejemplo.es')],
  },
  {
    id: 'domain',
    name: tr('Nombre de dominio'),
    source: String.raw`^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$`,
    flags: 'i',
    desc: tr('Dominio con al menos un punto; etiquetas de hasta 63 caracteres sin guion al principio ni al final.'),
    tags: 'dominio host dns',
    valid: [tr('ejemplo.es'), 'sub.dominio-largo.example.com'],
    invalid: [tr('-malo.es'), 'sin_punto', tr('a..es'), 'x.e'],
  },
  {
    id: 'ipv4',
    name: 'IPv4',
    source: String.raw`^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$`,
    flags: '',
    desc: tr('Cuatro números de 0 a 255 separados por puntos, sin ceros a la izquierda.'),
    tags: 'ip ipv4 direccion red',
    valid: ['192.168.0.1', '0.0.0.0', '255.255.255.255'],
    invalid: ['256.1.1.1', '1.2.3', '01.2.3.4', '1.2.3.4.5'],
  },
  {
    id: 'mac',
    name: tr('Dirección MAC'),
    source: String.raw`^(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$`,
    flags: '',
    desc: tr('Seis pares hexadecimales separados por «:» o «-».'),
    tags: 'mac hardware red ethernet',
    valid: ['00:1A:2b:3C:4d:5E', '00-1a-2b-3c-4d-5e'],
    invalid: ['00:1A:2B:3C:4D', '00:1A:2B:3C:4D:5G'],
  },
  {
    id: 'uuid',
    name: tr('UUID (versiones 1 a 8)'),
    source: String.raw`^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`,
    flags: 'i',
    desc: tr('UUID con guiones, comprobando versión y variante RFC 9562.'),
    tags: 'uuid guid identificador',
    valid: ['123e4567-e89b-12d3-a456-426614174000', 'F47AC10B-58CC-4372-A567-0E02B2C3D479'],
    invalid: ['123e4567-e89b-02d3-a456-426614174000', '123e4567e89b12d3a456426614174000'],
  },
  {
    id: 'hexcolor',
    name: tr('Color hexadecimal CSS'),
    source: String.raw`^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$`,
    flags: 'i',
    desc: tr('#RGB, #RGBA, #RRGGBB o #RRGGBBAA.'),
    tags: 'color hex css rgb',
    valid: ['#fff', '#7565FF', '#11223344'],
    invalid: ['fff', '#ff', '#12345', '#gggggg'],
  },
  {
    id: 'date',
    name: tr('Fecha ISO (AAAA-MM-DD)'),
    source: String.raw`^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$`,
    flags: '',
    desc: tr(
      'Comprueba el rango de mes y día, pero no la longitud de cada mes (2025-02-31 pasa). Para validar de verdad, interpreta la fecha.',
    ),
    tags: 'fecha date iso dia mes',
    valid: ['2026-12-08', '1999-01-31'],
    invalid: ['2026-13-01', '2026-00-10', '26-12-08', '2026-12-32'],
  },
  {
    id: 'time',
    name: tr('Hora 24 h (HH:MM)'),
    source: String.raw`^(?:[01]\d|2[0-3]):[0-5]\d$`,
    flags: '',
    desc: tr('Horas de 00 a 23 y minutos de 00 a 59.'),
    tags: 'hora tiempo reloj',
    valid: ['00:00', '09:30', '23:59'],
    invalid: ['24:00', '9:30', '12:60'],
  },
  {
    id: 'semver',
    name: tr('Versión semántica (semver)'),
    source: String.raw`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$`,
    flags: '',
    desc: tr('Expresión oficial de semver.org, con grupos para mayor, menor, parche, prerelease y metadatos de compilación.'),
    tags: 'semver version release paquete npm',
    valid: ['1.4.1', '2.0.0-rc.1+build.5', '0.0.1-alpha'],
    invalid: ['1.4', '01.2.3', 'v1.2.3', '1.2.3-'],
  },
  {
    id: 'slug',
    name: tr('Slug de URL'),
    source: String.raw`^[a-z0-9]+(?:-[a-z0-9]+)*$`,
    flags: '',
    desc: tr('Minúsculas, números y guiones sueltos, sin guiones al principio, al final ni dobles.'),
    tags: 'slug url permalink',
    valid: [tr('mi-primer-post'), 'v2', 'a-b-c'],
    invalid: ['-mal', 'mal-', 'dos--guiones', 'Mayusculas'],
  },
  {
    id: 'jwt',
    name: tr('Forma de un JWT'),
    source: String.raw`^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$`,
    flags: '',
    desc: tr('Solo comprueba la forma (tres partes Base64URL). No valida la firma ni el contenido.'),
    tags: 'jwt token bearer',
    valid: ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln', 'aaa.bbb.'],
    invalid: ['aaa.bbb', 'aa a.bbb.ccc', 'a.b.c.d'],
  },
  {
    id: 'base64',
    name: tr('Base64 (con relleno)'),
    source: String.raw`^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$`,
    flags: '',
    desc: tr('Base64 estándar con «=» de relleno. La variante URL-safe usa «-» y «_».'),
    tags: 'base64 codificacion',
    valid: ['SG9sYQ==', 'SG9sYSE=', 'AAAA', ''],
    invalid: ['SG9sYQ=', 'SG9s YQ==', 'SG9sYQ==x'],
  },
  {
    id: 'decimal',
    name: tr('Número decimal (punto o coma)'),
    source: String.raw`^-?\d+(?:[.,]\d+)?$`,
    flags: '',
    desc: tr('Entero o decimal con «.» o «,» como separador, sin separadores de millares.'),
    tags: 'numero decimal flotante',
    valid: ['42', '-3,14', '0.5'],
    invalid: ['1.000,5', '.5', '5.', '1e3'],
  },
  {
    id: 'password',
    name: tr('Contraseña: 8+ con mayúscula, minúscula y número'),
    source: String.raw`^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$`,
    flags: '',
    desc: tr(
      'Ejemplo de «lookaheads». Las reglas de composición dan poca seguridad real: la longitud importa más (y comprobarla contra listas de contraseñas filtradas).',
    ),
    tags: 'password contrasena clave seguridad lookahead',
    valid: ['Abcdefg1', 'zZ9zzzzzzz'],
    invalid: ['abcdefg1', 'ABCDEFG1', 'Abcdefgh', 'Ab1'],
  },
  {
    id: 'es-phone',
    name: tr('Teléfono de España'),
    source: String.raw`^(?:(?:\+|00)34[\s.-]?)?[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}$`,
    flags: '',
    desc: tr('Móviles y fijos de 9 cifras que empiezan por 6–9, con prefijo +34/0034 opcional y separadores opcionales.'),
    tags: 'telefono movil espana +34 phone',
    valid: ['612345678', '+34 612 345 678', '0034-912-345-678'],
    invalid: ['512345678', '61234567', '+33 612345678'],
  },
  {
    id: 'es-dni',
    name: tr('DNI español (formato)'),
    source: String.raw`^\d{8}[A-HJ-NP-TV-Z]$`,
    flags: 'i',
    desc: tr('Ocho cifras y una letra válida. NO comprueba que la letra sea la correcta para el número.'),
    tags: 'dni nif espana identificacion',
    valid: ['12345678Z', '00000000T'],
    invalid: ['12345678I', '1234567Z', '12345678'],
  },
  {
    id: 'es-nie',
    name: tr('NIE español (formato)'),
    source: String.raw`^[XYZ]\d{7}[A-HJ-NP-TV-Z]$`,
    flags: 'i',
    desc: tr('X, Y o Z, siete cifras y una letra. No comprueba la letra de control.'),
    tags: 'nie extranjero espana identificacion',
    valid: ['X1234567L', 'z7654321A'],
    invalid: ['A1234567L', 'X123456L'],
  },
  {
    id: 'es-cp',
    name: tr('Código postal de España'),
    source: String.raw`^(?:0[1-9]|[1-4]\d|5[0-2])\d{3}$`,
    flags: '',
    desc: tr('Cinco cifras con provincia válida (01–52).'),
    tags: 'codigo postal espana cp',
    valid: ['28001', '08001', '52006'],
    invalid: ['00100', '53000', '2800'],
  },
  {
    id: 'iban',
    name: tr('IBAN (formato)'),
    source: String.raw`^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$`,
    flags: '',
    desc: tr('País, dígitos de control y cuenta. NO verifica el dígito de control (módulo 97).'),
    tags: 'iban banco cuenta',
    valid: ['ES9121000418450200051332', 'GB29NWBK60161331926819'],
    invalid: ['es9121000418450200051332', 'ES91', '9121ES000418450200051332'],
  },
  {
    id: 'trailing',
    name: tr('Espacios al final de cada línea'),
    source: String.raw`(?<![ \t])[ \t]+$`,
    flags: 'gm',
    desc: tr(
      'Para buscar y reemplazar (sustituir por nada). Necesita la bandera «m». El «lookbehind» inicial evita un coste cuadrático con rachas largas de espacios (la versión ingenua «[ \\t]+$» tarda segundos con 50 KB).',
    ),
    tags: 'espacios limpiar linea reemplazar',
    valid: ['hola  ', 'a\tb \t'],
    invalid: ['hola', ''],
  },
  {
    id: 'multispace',
    name: tr('Espacios repetidos'),
    source: String.raw`[ ]{2,}`,
    flags: 'g',
    desc: tr('Dos o más espacios seguidos (para reducirlos a uno).'),
    tags: 'espacios multiples limpiar reemplazar',
    valid: ['a  b', 'x     y'],
    invalid: ['a b', 'ab'],
  },
];

const test = (p: Pattern, s: string) => new RegExp(p.source, p.flags.replace(/[gy]/g, '')).test(s);

export const matches = (p: Pattern, s: string) => test(p, s);

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function search(q: string): Pattern[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return PATTERNS;
  return PATTERNS.filter((p) => {
    const hay = norm(`${p.id} ${p.name} ${p.desc} ${p.tags}`);
    return words.every((w) => hay.includes(w));
  });
}

export function format(p: Pattern, style: 'literal' | 'string'): string {
  if (style === 'string') return `new RegExp(${JSON.stringify(p.source)}${p.flags ? ', ' + JSON.stringify(p.flags) : ''})`;
  return `/${p.source}/${p.flags}`;
}
