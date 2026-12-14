// Servidor estático SIN dependencias para las pruebas e2e: sirve dist/ con las reglas de public/_headers (CSP incluida)
// y la redirección SPA, igual que Cloudflare Pages. (`vite preview` no aplica _headers, así que no sirve para probar la CSP.)
import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const port = Number(process.env.PORT ?? 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function parseHeaders(file) {
  const rules = [];
  let cur = null;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      cur = { pat: raw.trim(), ops: [] };
      rules.push(cur);
    } else cur.ops.push(raw.trim());
  }
  return rules;
}
const matches = (pat, path) => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(path);

if (!existsSync(join(dist, 'index.html'))) {
  console.error('No existe dist/: ejecuta antes `npm run build`.');
  process.exit(1);
}
const rules = parseHeaders(join(root, 'public/_headers'));

http
  .createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = normalize(join(dist, path));
    if (!file.startsWith(dist + sep) && file !== dist) {
      res.writeHead(403);
      return res.end('no');
    }
    if (!existsSync(file) || statSync(file).isDirectory()) file = path.startsWith('/assets/') ? null : join(dist, 'index.html');
    if (!file || !existsSync(file)) {
      res.writeHead(404);
      return res.end('no');
    }
    const h = {};
    for (const r of rules)
      if (matches(r.pat, path))
        for (const op of r.ops) {
          if (op.startsWith('!')) delete h[op.slice(1).trim().toLowerCase()];
          else {
            const i = op.indexOf(':');
            const k = op.slice(0, i).trim().toLowerCase();
            h[k] = (h[k] ? h[k] + ', ' : '') + op.slice(i + 1).trim();
          }
        }
    h['content-type'] = MIME[extname(file)] ?? 'application/octet-stream';
    res.writeHead(200, h);
    res.end(readFileSync(file));
  })
  .listen(port, '127.0.0.1', () => console.log(`dist/ en http://localhost:${port}`));
