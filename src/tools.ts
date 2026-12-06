import { format as formatSQL } from 'sql-formatter';
export const tools = [
  ['json', 'JSON Formatter', 'Formatea y valida JSON.', 'Datos', '{}'],
  ['json-diff', 'JSON Diff', 'Compara dos documentos JSON.', 'Datos', '⇄'],
  ['base64', 'Base64 Encoder / Decoder', 'Codifica y decodifica Base64.', 'Codificación', '64'],
  ['url', 'URL Encoder / Decoder', 'Codifica y decodifica componentes URL.', 'Codificación', '↗'],
  ['jwt', 'JWT Decoder', 'Inspecciona header y payload JWT.', 'Seguridad', '◇'],
  ['hash', 'Hash Generator', 'Genera SHA-256.', 'Seguridad', '#'],
  ['uuid', 'UUID Generator', 'Genera UUID v4.', 'Generadores', '✳'],
  ['password', 'Password Generator', 'Contraseñas seguras aleatorias.', 'Generadores', '•••'],
  ['regex', 'Regex Tester', 'Prueba expresiones regulares.', 'Texto', '.*'],
  ['timestamp', 'Timestamp Converter', 'Convierte fechas y timestamps Unix.', 'Fecha y hora', '◷'],
  ['cron', 'Cron Helper', 'Ayuda con expresiones cron.', 'Fecha y hora', '◴'],
  ['text-diff', 'Text Diff', 'Compara textos línea a línea.', 'Texto', '⇄'],
  ['case', 'Case Converter', 'Transforma mayúsculas y formatos.', 'Texto', 'Aa'],
  ['markdown', 'Markdown Preview', 'Previsualiza Markdown.', 'Texto', 'M↓'],
  ['html', 'HTML Formatter', 'Indenta código HTML.', 'Código', '</>'],
  ['css', 'CSS Formatter', 'Indenta reglas CSS.', 'Código', '#'],
  ['gradient', 'CSS Gradient Generator', 'Crea degradados CSS.', 'Diseño', '◒'],
  ['color', 'Color Converter', 'Convierte HEX, RGB y HSL.', 'Diseño', '◉'],
  ['contrast', 'Color Contrast Checker', 'Comprueba contraste WCAG.', 'Accesibilidad', '◐'],
  ['preview', 'HTML Live Preview', 'Previsualiza HTML aislado.', 'Código', '▣'],
  ['sql', 'SQL Formatter', 'Formatea consultas SQL.', 'Datos', '▤'],
  ['sql-play', 'SQL Playground', 'Consola SQL demostrativa.', 'Datos', '⌘'],
  ['csv', 'CSV / JSON Converter', 'Convierte CSV y JSON sencillos.', 'Datos', '⇆'],
  ['xml', 'XML / JSON Converter', 'Convierte XML básico a JSON.', 'Datos', '<>'],
  ['api', 'API Request Tester', 'Envía peticiones HTTP desde el navegador.', 'Red', '⇢'],
  ['status', 'HTTP Status Codes', 'Consulta códigos HTTP frecuentes.', 'Red', '200'],
  ['url-parser', 'URL Parser', 'Descompone una URL.', 'Red', '⌕'],
  ['cidr', 'CIDR Calculator', 'Calcula red y rango IPv4.', 'Red', '⌗'],
  ['gitignore', '.gitignore Generator', 'Genera reglas por tecnología.', 'Generadores', 'git'],
  ['fake-data', 'Fake Data Generator', 'Genera datos ficticios JSON.', 'Generadores', '✧'],
].map(([id, name, desc, category, icon]) => ({ id, name, desc, category, icon }));
export const categories = ['Todas', ...new Set(tools.map((t) => t.category))];
const rgb = (h: string) => {
  let s = h.replace('#', '');
  if (s.length === 3) s = [...s].map((c) => c + c).join('');
  const n = parseInt(s, 16);
  if (!Number.isFinite(n)) throw Error('HEX no válido');
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};
const lum = (c: any) => {
  const f = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
export function runTool(id: string, input: string, extra = ''): string {
  try {
    switch (id) {
      case 'json':
        return JSON.stringify(JSON.parse(input), null, 2);
      case 'json-diff': {
        let a = JSON.parse(input),
          b = JSON.parse(extra);
        return JSON.stringify({ iguales: JSON.stringify(a) === JSON.stringify(b), primero: a, segundo: b }, null, 2);
      }
      case 'base64':
        return input.startsWith('decode:') ? decodeURIComponent(escape(atob(input.slice(7)))) : btoa(unescape(encodeURIComponent(input)));
      case 'url':
        return input.startsWith('decode:') ? decodeURIComponent(input.slice(7)) : encodeURIComponent(input);
      case 'jwt': {
        let p = input.split('.');
        if (p.length !== 3) throw Error('JWT debe tener tres segmentos');
        let d = (s: string) => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
        return JSON.stringify({ header: d(p[0]), payload: d(p[1]), nota: 'No verifica la firma.' }, null, 2);
      }
      case 'hash':
        return 'Pulsa Ejecutar para calcular SHA-256.';
      case 'uuid':
        return Array.from({ length: Math.max(1, Math.min(100, +input || 1)) }, () => crypto.randomUUID()).join('\\n');
      case 'password': {
        let n = Math.max(8, Math.min(128, +input || 20)),
          s = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*_-+=',
          a = new Uint32Array(n);
        crypto.getRandomValues(a);
        return [...a].map((x) => s[x % s.length]).join('');
      }
      case 'regex': {
        let [p, f = 'g'] = input.split('\\n');
        return [...extra.matchAll(new RegExp(p, f))].map((m) => `${m[0]} @ ${m.index}`).join('\\n') || 'Sin coincidencias';
      }
      case 'timestamp': {
        let n = +input,
          d = new Date(Number.isFinite(n) ? (Math.abs(n) < 1e12 ? n * 1000 : n) : input);
        if (isNaN(d.getTime())) throw Error('Fecha inválida');
        return JSON.stringify(
          { iso: d.toISOString(), local: d.toString(), unix_segundos: Math.floor(d.getTime() / 1000), unix_ms: d.getTime() },
          null,
          2,
        );
      }
      case 'cron':
        return 'Formato: minuto hora día mes día-semana\\nEjemplo: 0 9 * * 1-5 = laborables a las 09:00\\nExpresión: ' + input;
      case 'text-diff': {
        let a = input.split('\\n'),
          b = extra.split('\\n');
        return (
          [...a.filter((x) => !b.includes(x)).map((x) => '- ' + x), ...b.filter((x) => !a.includes(x)).map((x) => '+ ' + x)].join('\\n') ||
          'Sin diferencias'
        );
      }
      case 'case':
        return JSON.stringify(
          {
            upper: input.toUpperCase(),
            lower: input.toLowerCase(),
            title: input.toLowerCase().replace(/\\b\\w/g, (c) => c.toUpperCase()),
            snake: input.toLowerCase().replace(/\\W+/g, '_'),
            kebab: input.toLowerCase().replace(/\\W+/g, '-'),
          },
          null,
          2,
        );
      case 'markdown':
        return input;
      case 'html':
        return input
          .replace(/>\\s*</g, '>\\n<')
          .split('\\n')
          .map((x) => x.trim())
          .join('\\n');
      case 'css':
        return input
          .replace(/\\s*{\\s*/g, ' {\\n  ')
          .replace(/;\\s*/g, ';\\n  ')
          .replace(/\\s*}\\s*/g, '\\n}\\n');
      case 'gradient':
        return `background:linear-gradient(135deg,${input || '#7565ff'},${extra || '#24c9a2'});`;
      case 'color': {
        let c = rgb(input || '#7565ff'),
          ma = Math.max(c.r, c.g, c.b) / 255,
          mi = Math.min(c.r, c.g, c.b) / 255,
          d = ma - mi,
          l = (ma + mi) / 2,
          h = 0,
          s = 0;
        if (d) {
          s = d / (1 - Math.abs(2 * l - 1));
          h =
            ma === c.r / 255
              ? 60 * (((c.g - c.b) / 255 / d) % 6)
              : ma === c.g / 255
                ? 60 * ((c.b - c.r) / 255 / d + 2)
                : 60 * ((c.r - c.g) / 255 / d + 4);
        }
        return JSON.stringify(
          {
            hex: '#' + [c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, '0')).join(''),
            rgb: `rgb(${c.r},${c.g},${c.b})`,
            hsl: `hsl(${Math.round((h + 360) % 360)},${Math.round(s * 100)}%,${Math.round(l * 100)}%)`,
          },
          null,
          2,
        );
      }
      case 'contrast': {
        let a = lum(rgb(input || '#111111')),
          b = lum(rgb(extra || '#ffffff')),
          r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        return JSON.stringify({ ratio: r.toFixed(2) + ':1', AA: r >= 4.5, AAA: r >= 7 }, null, 2);
      }
      case 'preview':
        return input;
      case 'sql':
        return formatSQL(input, { language: 'sql' });
      case 'sql-play':
        return 'Demo: no ejecuta SQL ni se conecta a una base de datos.\\nConsulta recibida:\\n' + input;
      case 'csv': {
        if (input.trim().startsWith('[') || input.trim().startsWith('{')) {
          let a = JSON.parse(input),
            rows = Array.isArray(a) ? a : [a],
            keys = [...new Set(rows.flatMap((x: any) => Object.keys(x)))];
          return [keys.join(','), ...rows.map((r: any) => keys.map((k) => JSON.stringify(r[k] ?? '')).join(','))].join('\\n');
        }
        let [head, ...lines] = input.trim().split(/\\r?\\n/),
          keys = head.split(',');
        return JSON.stringify(
          lines.map((line) => Object.fromEntries(line.split(',').map((v, i) => [keys[i], v]))),
          null,
          2,
        );
      }
      case 'xml': {
        let d = new DOMParser().parseFromString(input, 'application/xml');
        if (d.querySelector('parsererror')) throw Error('XML no válido');
        let walk = (e: Element): any =>
          e.children.length ? Object.fromEntries([...e.children].map((c) => [c.tagName, walk(c)])) : e.textContent?.trim();
        return JSON.stringify({ [d.documentElement.tagName]: walk(d.documentElement) }, null, 2);
      }
      case 'api':
        return 'Pulsa Enviar petición para ejecutar.';
      case 'status': {
        let m: any = {
          200: 'OK',
          201: 'Created',
          204: 'No Content',
          301: 'Moved Permanently',
          302: 'Found',
          304: 'Not Modified',
          400: 'Bad Request',
          401: 'Unauthorized',
          403: 'Forbidden',
          404: 'Not Found',
          409: 'Conflict',
          422: 'Unprocessable Content',
          429: 'Too Many Requests',
          500: 'Internal Server Error',
          502: 'Bad Gateway',
          503: 'Service Unavailable',
          504: 'Gateway Timeout',
        };
        return m[input.trim()] || 'Código no incluido en la tabla rápida';
      }
      case 'url-parser': {
        let u = new URL(input);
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
      }
      case 'cidr': {
        let [ip, bs] = input.split('/'),
          bits = +bs,
          p = ip.split('.').map(Number);
        if (p.length !== 4 || p.some((x) => x < 0 || x > 255) || bits < 0 || bits > 32)
          throw Error('IPv4/CIDR no válida, ejemplo 192.168.1.10/24');
        let n = p.reduce((a, x) => (a * 256 + x) >>> 0, 0) >>> 0,
          mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0,
          net = (n & mask) >>> 0,
          bc = (net | ~mask) >>> 0,
          fmt = (x: number) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255].join('.');
        return JSON.stringify(
          {
            mascara: fmt(mask),
            red: fmt(net),
            broadcast: fmt(bc),
            primer_host: fmt(bits >= 31 ? net : net + 1),
            ultimo_host: fmt(bits >= 31 ? bc : bc - 1),
            hosts: bits >= 31 ? 2 : 2 ** (32 - bits) - 2,
          },
          null,
          2,
        );
      }
      case 'gitignore':
        return (
          (
            {
              Node: 'node_modules/\\ndist/\\n.env\\n*.log',
              React: 'node_modules/\\ndist/\\n.env\\n.vite/',
              Python: '__pycache__/\\n*.py[cod]\\n.venv/\\n.env',
              Java: '*.class\\ntarget/\\n.idea/',
              'Visual Studio Code': '.vscode/\\n!.vscode/extensions.json',
            } as any
          )[input] || 'node_modules/\\ndist/\\n.env\\n.DS_Store\\n*.log'
        );
      case 'fake-data':
        return JSON.stringify(
          Array.from({ length: Math.max(1, Math.min(100, +input || 10)) }, (_, i) => ({
            id: i + 1,
            nombre: ['Alex', 'Sam', 'Lucía', 'Daniel', 'Noa', 'Mario'][i % 6],
            email: `usuario${i + 1}@example.test`,
            activo: i % 3 !== 0,
          })),
          null,
          2,
        );
      default:
        return input;
    }
  } catch (e) {
    return 'Error: ' + (e instanceof Error ? e.message : String(e));
  }
}
