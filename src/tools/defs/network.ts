import type { ToolDef } from '../types';
import { HTTP_STATUS, DNS_TYPES, MIME, PORTS } from '../lib/refdata';
import { classifyV4, classifyV6, compressIPv6, expandIPv6, ipv4ToStr, parseIPv4, parseIPv6 } from '../lib/ip';
import { tr } from '../../i18n/core';

// ───────────── network ─────────────
const API_TIMEOUT_MS = 15_000;
const API_MAX_BYTES = 2_000_000;

/** Lee el cuerpo de la respuesta como texto, deteniéndose (y cancelando la descarga) al llegar al tope de bytes. */
async function readCapped(r: Response, max: number): Promise<{ text: string; truncated: boolean }> {
  if (!r.body) {
    const t = await r.text();
    return t.length > max ? { text: t.slice(0, max), truncated: true } : { text: t, truncated: false };
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let text = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { text: text + dec.decode(), truncated: false };
    bytes += value.length;
    if (bytes > max) {
      await reader.cancel().catch(() => undefined);
      return { text: text + dec.decode(value.subarray(0, value.length - (bytes - max))), truncated: true };
    }
    text += dec.decode(value, { stream: true });
  }
}
const tools0: ToolDef[] = [
  {
    id: 'api',
    browserOnly: true,
    name: 'API Request Tester',
    desc: tr('Envía una petición GET desde el navegador y muestra la respuesta.'),
    category: 'Red y HTTP',
    icon: '⇢',
    sample: 'https://jsonplaceholder.typicode.com/todos/1',
    runLabel: tr('Enviar petición'),
    hint: tr('La petición sale de tu navegador hacia un servidor remoto y puede bloquearse por CORS.'),
    tip: tr('El navegador puede bloquear solicitudes por CORS.'),
    async run(input) {
      // Endurecimiento: solo http(s); tiempo máximo; tope de tamaño (una respuesta enorme no debe agotar la memoria de la pestaña);
      // sin cookies ni credenciales, sin cabecera Referer y sin caché. La petición sigue saliendo de tu navegador hacia la URL que escribes.
      let url: URL;
      try {
        url = new URL(input.trim());
      } catch {
        throw new Error(tr('URL no válida (incluye el protocolo, p. ej. https://).'));
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(tr('Solo se permiten direcciones http:// o https://.'));
      const t0 = performance.now();
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), API_TIMEOUT_MS);
      try {
        const r = await fetch(url.href, {
          method: 'GET',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          signal: ctl.signal,
        });
        const { text, truncated } = await readCapped(r, API_MAX_BYTES);
        const note = truncated ? '\n\n' + tr('… respuesta recortada a {0} kB.', Math.round(API_MAX_BYTES / 1000)) : '';
        return `HTTP ${r.status} ${r.statusText}  ·  ${Math.round(performance.now() - t0)} ms\n\n${text}${note}`;
      } catch (e) {
        if (ctl.signal.aborted) return tr('La petición superó el tiempo máximo de {0} s.', API_TIMEOUT_MS / 1000);
        return tr('Petición fallida: puede ser CORS, red o URL incorrecta.\n') + String(e);
      } finally {
        clearTimeout(timer);
      }
    },
  },
  {
    id: 'status',
    name: 'HTTP Status Codes',
    desc: tr('Catálogo completo de códigos de estado HTTP con su significado.'),
    category: 'Red y HTTP',
    icon: '200',
    sample: '404',
    tip: tr('Busca por código (404), por clase (4xx) o por texto (redirect, timeout…). Vacío = todos.'),
    run(input) {
      const q = input.trim().toLowerCase();
      const fmt = ([c, n, d]: [number, string, string]) => `${c}  ${n}\n     ${d}`;
      let list = HTTP_STATUS;
      if (/^\d{3}$/.test(q)) list = HTTP_STATUS.filter(([c]) => c === Number(q));
      else if (/^[1-5](xx)?$/.test(q)) list = HTTP_STATUS.filter(([c]) => String(c)[0] === q[0]);
      else if (q) list = HTTP_STATUS.filter(([c, n, d]) => `${c} ${n} ${d}`.toLowerCase().includes(q));
      if (!list.length) return /^\d{3}$/.test(q) ? tr('El código {0} no está en el catálogo estándar.', q) : tr('Sin resultados.');
      return list.map(fmt).join('\n\n');
    },
  },
  {
    id: 'url-parser',
    name: 'URL Parser',
    desc: tr('Descompone una URL en sus partes.'),
    category: 'Red y HTTP',
    icon: '⌕',
    sample: tr('https://ejemplo.com:8080/ruta?busqueda=dev&pagina=2#resultados'),
    run(input) {
      let u: URL;
      try {
        u = new URL(input.trim());
      } catch {
        throw new Error(tr('URL no válida (incluye el protocolo, p. ej. https://).'));
      }
      return JSON.stringify(
        {
          href: u.href,
          protocol: u.protocol,
          host: u.host,
          hostname: u.hostname,
          port: u.port,
          pathname: u.pathname,
          search: u.search,
          hash: u.hash,
          params: Object.fromEntries(u.searchParams),
        },
        null,
        2,
      );
    },
  },
  {
    id: 'cidr',
    name: 'CIDR Calculator',
    desc: tr('Calcula red, máscara y rango de hosts IPv4.'),
    category: 'Red y HTTP',
    icon: '⌗',
    sample: '192.168.1.10/24',
    run(input) {
      const [ip, bs] = input.trim().split('/');
      const bits = Number(bs),
        p = ip.split('.').map(Number);
      if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255) || !Number.isInteger(bits) || bits < 0 || bits > 32)
        throw new Error(tr('IPv4/CIDR no válida, ejemplo: 192.168.1.10/24'));
      const n = p.reduce((a, x) => (a * 256 + x) >>> 0, 0);
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      const net = (n & mask) >>> 0,
        bc = (net | ~mask) >>> 0;
      const f = (x: number) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255].join('.');
      return JSON.stringify(
        {
          mascara: f(mask),
          red: f(net),
          broadcast: f(bc),
          primer_host: f(bits >= 31 ? net : net + 1),
          ultimo_host: f(bits >= 31 ? bc : bc - 1),
          hosts: bits >= 31 ? 2 ** (32 - bits) : 2 ** (32 - bits) - 2,
        },
        null,
        2,
      );
    },
  },
];

// ───────────── network-tools ─────────────
const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

// ---------- User-Agent ----------
function parseUA(ua: string) {
  const m = (re: RegExp) => re.exec(ua)?.[1];
  let browser = tr('Desconocido'),
    version = '';
  const tests: [RegExp, string][] = [
    [/Edg(?:e|A|iOS)?\/([\d.]+)/, 'Microsoft Edge'],
    [/(?:OPR|Opera)\/([\d.]+)/, 'Opera'],
    [/SamsungBrowser\/([\d.]+)/, 'Samsung Internet'],
    [/(?:Firefox|FxiOS)\/([\d.]+)/, 'Firefox'],
    [/CriOS\/([\d.]+)/, 'Chrome (iOS)'],
    [/Chrome\/([\d.]+)/, 'Chrome / Chromium'],
    [/Version\/([\d.]+).*Safari/, 'Safari'],
    [/(?:MSIE |rv:)([\d.]+).*Trident|Trident.*rv:([\d.]+)/, 'Internet Explorer'],
  ];
  for (const [re, name] of tests) {
    const r = re.exec(ua);
    if (r) {
      browser = name;
      version = r[1] ?? r[2] ?? '';
      break;
    }
  }
  let os = tr('Desconocido');
  const win = m(/Windows NT ([\d.]+)/);
  if (win) os = tr('Windows ') + (({ '10.0': '10 / 11', '6.3': '8.1', '6.2': '8', '6.1': '7' } as Record<string, string>)[win] ?? win);
  else if (/Android/.test(ua)) os = 'Android ' + (m(/Android ([\d.]+)/) ?? '');
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS ' + (m(/OS ([\d_]+)/)?.replace(/_/g, '.') ?? '');
  else if (/Mac OS X/.test(ua)) os = 'macOS ' + (m(/Mac OS X ([\d_.]+)/)?.replace(/_/g, '.') ?? '');
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  const bot = /bot|crawler|spider|slurp|facebookexternalhit|curl|wget|python-requests/i.test(ua);
  const device = bot
    ? tr('Bot / cliente automático')
    : /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
      ? 'Tablet'
      : /Mobi|iPhone|Android/.test(ua)
        ? tr('Móvil')
        : tr('Escritorio');
  const engine = /Trident/.test(ua)
    ? 'Trident'
    : /Firefox|FxiOS/.test(ua) && /Gecko\//.test(ua)
      ? 'Gecko'
      : /AppleWebKit/.test(ua)
        ? /Chrome|Edg|OPR|CriOS/.test(ua) && !/CriOS/.test(ua)
          ? 'Blink'
          : 'WebKit'
        : tr('Desconocido');
  return { browser, version, os, device, engine };
}

// ---------- Cabeceras HTTP ----------
const HEADERS: Record<string, string> = {
  'content-type': tr('Tipo de medio del cuerpo (y codificación de caracteres).'),
  'content-length': tr('Tamaño del cuerpo en bytes.'),
  'content-encoding': tr('Compresión aplicada al cuerpo (gzip, br…).'),
  'content-language': tr('Idioma del contenido.'),
  'content-disposition': tr('Si se muestra en el navegador o se descarga, y el nombre del archivo.'),
  'cache-control': tr('Reglas de caché para navegadores y proxies.'),
  etag: tr('Identificador de versión del recurso, para validar la caché.'),
  'last-modified': tr('Fecha de la última modificación del recurso.'),
  expires: tr('Fecha a partir de la cual la respuesta caduca (anticuada: usa Cache-Control).'),
  age: tr('Segundos que lleva la respuesta en una caché intermedia.'),
  vary: tr('Cabeceras de petición que cambian la respuesta (afecta a la caché).'),
  location: tr('URL de destino de una redirección o recurso creado.'),
  server: tr('Software del servidor (revela información).'),
  'x-powered-by': tr('Tecnología del servidor (revela información; conviene ocultarla).'),
  date: tr('Momento en que se generó la respuesta.'),
  'set-cookie': tr('Crea una cookie en el navegador.'),
  'access-control-allow-origin': tr('CORS: orígenes autorizados a leer la respuesta.'),
  'access-control-allow-methods': tr('CORS: métodos permitidos.'),
  'access-control-allow-headers': tr('CORS: cabeceras que se pueden enviar.'),
  'access-control-allow-credentials': tr('CORS: permite enviar cookies o credenciales.'),
  'access-control-max-age': tr('CORS: segundos que se cachea el preflight.'),
  'strict-transport-security': tr('HSTS: obliga a usar HTTPS durante un tiempo.'),
  'content-security-policy': tr('CSP: restringe de dónde se cargan scripts, estilos, imágenes…'),
  'x-content-type-options': tr('Con «nosniff» impide que el navegador adivine el tipo MIME.'),
  'x-frame-options': tr('Controla si la página puede mostrarse en un iframe (anticlickjacking).'),
  'referrer-policy': tr('Qué información de origen se envía en la cabecera Referer.'),
  'permissions-policy': tr('Activa o desactiva funciones del navegador (cámara, geolocalización…).'),
  'cross-origin-opener-policy': tr('COOP: aísla el contexto de navegación frente a ventanas de otros orígenes.'),
  'cross-origin-resource-policy': tr('CORP: quién puede cargar este recurso.'),
  'cross-origin-embedder-policy': tr('COEP: exige que los recursos incrustados lo permitan.'),
  'x-xss-protection': tr('Obsoleta; los navegadores modernos la ignoran. Usa CSP.'),
  'retry-after': tr('Cuánto esperar antes de reintentar (429, 503).'),
  'www-authenticate': tr('Esquema de autenticación requerido (401).'),
  'accept-ranges': tr('Indica si el servidor admite peticiones parciales (Range).'),
  link: tr('Enlaces relacionados (preload, paginación…).'),
  'alt-svc': tr('Servicios alternativos, p. ej. HTTP/3.'),
  'x-request-id': tr('Identificador de la petición para trazabilidad.'),
  'cf-ray': tr('Identificador de la petición en Cloudflare.'),
  'transfer-encoding': tr('Codificación de transferencia (p. ej. chunked).'),
  connection: tr('Control de la conexión (keep-alive, close).'),
};
const SEC = [
  ['strict-transport-security', tr('Falta Strict-Transport-Security (HSTS).')],
  ['content-security-policy', tr('Falta Content-Security-Policy.')],
  ['x-content-type-options', tr('Falta X-Content-Type-Options: nosniff.')],
  ['referrer-policy', tr('Falta Referrer-Policy.')],
  ['permissions-policy', tr('Falta Permissions-Policy.')],
] as const;

function analyzeHeaders(input: string): string {
  const out: string[] = [],
    warn: string[] = [];
  const present = new Map<string, string>();
  for (const raw of input.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || /^HTTP\/[\d.]+/i.test(l) || /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /.test(l)) continue;
    const i = l.indexOf(':');
    if (i < 1) {
      warn.push(tr('Línea sin formato «Nombre: valor»: {0}', l.slice(0, 50)));
      continue;
    }
    const name = l.slice(0, i).trim().toLowerCase(),
      value = l.slice(i + 1).trim();
    if (name !== 'set-cookie') present.set(name, value);
    out.push(`■ ${l.slice(0, i).trim()}: ${value.length > 90 ? value.slice(0, 90) + '…' : value}`);
    if (HEADERS[name]) out.push(`    ${HEADERS[name]}`);
    if (name === 'cache-control') {
      for (const d of value.split(',').map((x) => x.trim().toLowerCase())) {
        const [k, v] = d.split('=');
        const e: Record<string, string> = {
          'no-store': tr('no se guarda en ninguna caché'),
          'no-cache': tr('se puede guardar, pero hay que revalidar antes de usarla'),
          public: tr('cacheable por cualquier caché'),
          private: tr('solo la caché del navegador'),
          'must-revalidate': tr('una vez caducada, hay que revalidar'),
          immutable: tr('no cambiará mientras esté vigente'),
          'max-age': tr('vigente {0} s ({1} h)', v, Math.round((Number(v) / 3600) * 10) / 10),
          's-maxage': tr('vigencia en cachés compartidas: {0} s', v),
          'stale-while-revalidate': tr('sirve caducada hasta {0} s mientras revalida', v),
        };
        if (e[k]) out.push(`    · ${d}: ${e[k]}`);
      }
    }
    if (name === 'set-cookie') {
      const attrs = value.split(';').map((x) => x.trim().toLowerCase());
      if (!attrs.includes('secure')) warn.push(tr('Cookie «{0}» sin Secure.', value.split('=')[0]));
      if (!attrs.includes('httponly')) warn.push(tr('Cookie «{0}» sin HttpOnly (accesible desde JavaScript).', value.split('=')[0]));
      if (!attrs.some((a) => a.startsWith('samesite'))) warn.push(tr('Cookie «{0}» sin SameSite.', value.split('=')[0]));
    }
    if (name === 'strict-transport-security') {
      const age = Number(/max-age=(\d+)/i.exec(value)?.[1] ?? 0);
      if (age < 31536000) warn.push(tr('HSTS con max-age inferior a 1 año (31536000).'));
    }
    if (name === 'content-security-policy') {
      if (/unsafe-inline|unsafe-eval/.test(value))
        warn.push(tr("CSP permite 'unsafe-inline' o 'unsafe-eval', lo que debilita la protección."));
      if (/(^|[\s;])\*(\s|;|$)/.test(value)) warn.push(tr('CSP con comodín * en alguna directiva.'));
    }
    if (name === 'x-xss-protection') warn.push(tr('X-XSS-Protection está obsoleta; sustitúyela por una buena CSP.'));
    if ((name === 'server' || name === 'x-powered-by') && /\d/.test(value))
      warn.push(tr('{0} revela la versión («{1}»).', l.slice(0, i), value));
  }
  if (!out.length) throw new Error(tr('No se encontró ninguna cabecera. Pega líneas «Nombre: valor».'));
  if (present.get('access-control-allow-origin') === '*' && present.get('access-control-allow-credentials')?.toLowerCase() === 'true')
    warn.push(tr('CORS: «*» junto a credenciales no es válido ni seguro.'));
  for (const [h, msg] of SEC) if (!present.has(h)) warn.push(msg);
  if (!present.has('x-frame-options') && !/frame-ancestors/.test(present.get('content-security-policy') ?? ''))
    warn.push(tr('Sin X-Frame-Options ni frame-ancestors en la CSP (riesgo de clickjacking).'));
  return [...out, '', warn.length ? tr('AVISOS DE SEGURIDAD') : tr('✓ Sin avisos de seguridad'), ...warn.map((w) => '  ⚠ ' + w)].join('\n');
}

const tools1: ToolDef[] = [
  {
    id: 'query-builder',
    name: 'Query String Builder',
    desc: tr('Construye o analiza query strings de URLs.'),
    category: 'Red y HTTP',
    icon: '?=',
    sample: tr('q=hola mundo\nlang=es\ntag=a&b\ntag=ñ'),
    inputLabel: tr('Parámetros (clave=valor, uno por línea) o la URL a analizar'),
    secondLabel: tr('URL base (opcional)'),
    secondSample: tr('https://ejemplo.com/buscar'),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'build',
        choices: [
          { value: 'build', label: tr('Construir') },
          { value: 'parse', label: tr('Analizar') },
        ],
      },
      { id: 'plus', label: tr('Espacio como «+»'), type: 'checkbox', default: false },
    ],
    tip: tr('Las claves repetidas (tag=a, tag=b) se mantienen. Los valores se codifican automáticamente.'),
    run(input, extra, o) {
      if (o.mode === 'parse') {
        const q = input.trim().replace(/#.*$/, '');
        const sp = new URLSearchParams(q.includes('?') ? q.slice(q.indexOf('?') + 1) : q.replace(/^\?/, ''));
        const entries = [...sp.entries()];
        if (!entries.length) return tr('No hay parámetros.');
        return [
          ...entries.map(([k, v]) => `${k} = ${v}`),
          '',
          JSON.stringify(
            Object.fromEntries([...new Set(entries.map(([k]) => k))].map((k) => [k, sp.getAll(k).length > 1 ? sp.getAll(k) : sp.get(k)])),
            null,
            2,
          ),
        ].join('\n');
      }
      const sp = new URLSearchParams();
      for (const l of input.split(/\r?\n/)) {
        if (!l.trim()) continue;
        const i = l.indexOf('=');
        sp.append(i < 0 ? l : l.slice(0, i), i < 0 ? '' : l.slice(i + 1));
      }
      let qs = sp.toString();
      if (!o.plus) qs = qs.replace(/\+/g, '%20');
      const base = extra.trim();
      return base ? `${base}${base.includes('?') ? '&' : '?'}${qs}` : qs;
    },
  },
  {
    id: 'ip-converter',
    name: 'IPv4 / IPv6 Converter',
    desc: tr('Convierte IPv4 a decimal, hex y binario; expande y comprime IPv6.'),
    category: 'Red y HTTP',
    icon: 'IP',
    sample: '192.168.1.10\n2001:db8:0:0:0:0:0:1\n3232235786',
    tip: tr('Una por línea. Un número entero se interpreta como IPv4 en formato decimal.'),
    run(input) {
      return lines(input)
        .map((l) => {
          const asInt = /^\d+$/.test(l) && Number(l) <= 0xffffffff ? Number(l) : null;
          const v4 = asInt ?? parseIPv4(l);
          if (v4 !== null) {
            return [
              `IPv4  ${ipv4ToStr(v4)}`,
              `  Decimal       ${v4}`,
              `  Hexadecimal   0x${v4.toString(16).toUpperCase().padStart(8, '0')}`,
              tr(
                '  Binario       {0}',
                ipv4ToStr(v4)
                  .split('.')
                  .map((x) => Number(x).toString(2).padStart(8, '0'))
                  .join('.'),
              ),
              `  IPv6 mapeada  ::ffff:${((v4 >>> 16) & 0xffff).toString(16)}:${(v4 & 0xffff).toString(16)}  (::ffff:${ipv4ToStr(v4)})`,
            ].join('\n');
          }
          const v6 = parseIPv6(l);
          if (v6)
            return [
              `IPv6  ${l}`,
              tr('  Completa      {0}', expandIPv6(v6)),
              `  Comprimida    ${compressIPv6(v6)}`,
              tr('  Tipo          {0}', classifyV6(v6)),
            ].join('\n');
          return tr('✗ «{0}» no es una IPv4 ni una IPv6 válida.', l);
        })
        .join('\n\n');
    },
  },
  {
    id: 'ip-info',
    name: 'IP Address Info',
    desc: tr('Clasifica una IP (privada, pública, loopback…). Análisis local, sin consultas externas.'),
    category: 'Red y HTTP',
    icon: 'ⓘ',
    sample: '10.0.0.5\n8.8.8.8\nfe80::1',
    hint: tr('No consulta servicios externos: no da geolocalización ni proveedor, solo el tipo de dirección según los rangos reservados.'),
    run(input) {
      return lines(input)
        .map((l) => {
          const v4 = parseIPv4(l);
          if (v4 !== null) {
            const first = v4 >>> 24,
              cls = first < 128 ? 'A' : first < 192 ? 'B' : first < 224 ? 'C' : first < 240 ? tr('D (multicast)') : tr('E (reservada)');
            const t = classifyV4(v4);
            return [
              `${l}  (IPv4)`,
              tr('  Tipo         {0}', t),
              tr('  Clase        {0} (clasificación histórica)', cls),
              tr('  Enrutable    {0}', t.startsWith('Pública') ? tr('sí, en Internet') : tr('no')),
              tr('  DNS inverso  {0}.in-addr.arpa', ipv4ToStr(v4).split('.').reverse().join('.')),
            ].join('\n');
          }
          const v6 = parseIPv6(l);
          if (v6)
            return [
              `${compressIPv6(v6)}  (IPv6)`,
              tr('  Tipo         {0}', classifyV6(v6)),
              tr('  Completa     {0}', expandIPv6(v6)),
              tr('  DNS inverso  {0}.ip6.arpa', expandIPv6(v6).replace(/:/g, '').split('').reverse().join('.')),
            ].join('\n');
          return tr('✗ «{0}» no es una IP válida.', l);
        })
        .join('\n\n');
    },
  },
  {
    id: 'user-agent',
    name: 'User-Agent Parser',
    desc: tr('Identifica navegador, sistema, dispositivo y motor de un User-Agent.'),
    category: 'Red y HTTP',
    icon: 'UA',
    sample: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    tip: tr(
      'Si lo dejas vacío analiza el de tu propio navegador. Los navegadores modernos reducen la información del UA, así que versiones y sistema pueden ser aproximados.',
    ),
    run(input) {
      const ua = input.trim() || (typeof navigator !== 'undefined' ? navigator.userAgent : '');
      if (!ua) throw new Error(tr('Pega un User-Agent.'));
      const r = parseUA(ua);
      return [
        tr('Navegador:    {0} {1}', r.browser, r.version).trimEnd(),
        tr('Sistema:      {0}', r.os),
        tr('Dispositivo:  {0}', r.device),
        tr('Motor:        {0}', r.engine),
        '',
        tr('User-Agent analizado:'),
        ua,
      ].join('\n');
    },
  },
  {
    id: 'http-headers',
    sensitive: true,
    name: 'HTTP Headers Analyzer',
    desc: tr('Explica cabeceras HTTP y detecta problemas de seguridad.'),
    category: 'Red y HTTP',
    icon: 'H:',
    sample:
      "HTTP/1.1 200 OK\nContent-Type: text/html; charset=utf-8\nCache-Control: public, max-age=3600\nServer: nginx/1.24.0\nStrict-Transport-Security: max-age=300\nContent-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'\nSet-Cookie: sid=abc123; Path=/",
    hint: tr('Se analiza en tu navegador. Antes de pegar cabeceras reales, quita cookies o tokens de sesión.'),
    run: analyzeHeaders,
  },
  {
    id: 'mime',
    name: 'MIME Type Lookup',
    desc: tr('Busca el tipo MIME de una extensión o las extensiones de un tipo.'),
    category: 'Red y HTTP',
    icon: 'mime',
    sample: 'png\n.webp\nfoto.JPG\napplication/json',
    tip: tr('Admite extensión (png, .png), nombre de archivo, tipo MIME (image/png) o texto parcial (image).'),
    run(input) {
      return lines(input)
        .map((l) => {
          const q = l.toLowerCase();
          if (q.includes('/')) {
            const ext = Object.entries(MIME)
              .filter(([, t]) => t === q)
              .map(([e]) => '.' + e);
            return ext.length ? `${q}  →  ${ext.join(', ')}` : tr('{0}  →  (sin extensión conocida en la tabla)', q);
          }
          const ext = q.includes('.') ? q.slice(q.lastIndexOf('.') + 1) : q;
          if (MIME[ext]) return `.${ext}  →  ${MIME[ext]}`;
          const part = Object.entries(MIME).filter(([e, t]) => e.includes(ext) || t.includes(q));
          return part.length
            ? tr('Coincidencias para «{0}»:\n', l) + part.map(([e, t]) => `  .${e.padEnd(12)} ${t}`).join('\n')
            : tr('{0}  →  no está en la tabla (se usaría application/octet-stream).', l);
        })
        .join('\n');
    },
  },
  {
    id: 'ports',
    name: 'Port Reference',
    desc: tr('Puertos TCP/UDP habituales y los servicios que los usan.'),
    category: 'Red y HTTP',
    icon: ':80',
    sample: '443',
    tip: tr('Busca por número (443), servicio (redis) o texto (correo). Vacío = todos.'),
    run(input) {
      const q = input.trim().toLowerCase();
      const list = q ? PORTS.filter(([p, pr, s, d]) => String(p) === q || `${pr} ${s} ${d}`.toLowerCase().includes(q)) : PORTS;
      if (!list.length) return tr('Sin resultados. La tabla incluye los puertos más habituales, no todos los registrados por IANA.');
      return list.map(([p, pr, s, d]) => `${String(p).padStart(5)}  ${pr.padEnd(8)} ${s.padEnd(22)} ${d}`).join('\n');
    },
  },
  {
    id: 'dns-ref',
    name: 'DNS Record Reference',
    desc: tr('Guía de tipos de registro DNS con ejemplos.'),
    category: 'Red y HTTP',
    icon: 'DNS',
    sample: 'MX',
    tip: tr('Escribe un tipo (A, MX, TXT…) o un texto para filtrar. Vacío = todos.'),
    run(input) {
      const q = input.trim().toLowerCase();
      const list = q ? DNS_TYPES.filter(([t, d]) => t.toLowerCase() === q || `${t} ${d}`.toLowerCase().includes(q)) : DNS_TYPES;
      if (!list.length) return tr('Sin resultados.');
      return list.map(([t, d, e]) => tr('{0}\n  {1}\n  Ejemplo: {2}', t, d, e)).join('\n\n');
    },
  },
];

export default [...tools0, ...tools1] as ToolDef[];
