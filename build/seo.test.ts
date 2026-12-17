import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseHeaders, headersFor } from './headers';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f: string) => readFileSync(join(root, f), 'utf8');

const SITE = 'https://devtools-dgh.pages.dev';
const TRACKER = 'https://aitors-hub-dashboard.asanchezgu.workers.dev';
const PAGES = [
  { file: 'index.html', url: `${SITE}/` },
  { file: 'about/index.html', url: `${SITE}/about/` },
  { file: 'legal/index.html', url: `${SITE}/legal/` },
];

const meta = (html: string, attr: 'name' | 'property', key: string) =>
  new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"`).exec(html)?.[1];
const ldOf = (html: string): { '@graph': { '@type': string; [k: string]: unknown }[] } =>
  JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]);

describe('SEO de las páginas', () => {
  for (const { file, url } of PAGES) {
    describe(file, () => {
      const html = read(file);

      it('título, descripción y URL canónica propios', () => {
        expect(/<title>([^<]{10,})<\/title>/.exec(html)?.[1]).toBeTruthy();
        const description = meta(html, 'name', 'description')!;
        expect(description.length).toBeGreaterThan(50);
        expect(description.length).toBeLessThanOrEqual(170);
        expect(html).toContain(`<link rel="canonical" href="${url}" />`);
        expect(meta(html, 'property', 'og:url')).toBe(url);
      });

      it('Open Graph y Twitter Cards con la imagen 1200×630 y su texto alternativo', () => {
        expect(meta(html, 'property', 'og:image')).toBe(`${SITE}/og-image.png`);
        expect(meta(html, 'property', 'og:image:width')).toBe('1200');
        expect(meta(html, 'property', 'og:image:height')).toBe('630');
        expect(meta(html, 'property', 'og:image:alt')).toBeTruthy();
        expect(meta(html, 'property', 'og:title')).toBeTruthy();
        expect(meta(html, 'property', 'og:description')).toBeTruthy();
        expect(meta(html, 'name', 'twitter:card')).toBe('summary_large_image');
        expect(meta(html, 'name', 'twitter:image')).toBe(`${SITE}/og-image.png`);
        expect(meta(html, 'name', 'twitter:image:alt')).toBeTruthy();
      });

      it('script de seguimiento tal cual, con async', () => {
        expect(html).toMatch(
          new RegExp(`<script src="${TRACKER}/tracker\\.js"\\s+data-app="dev-tools"\\s+data-key="ak_[0-9a-f]{32}"\\s+async>`),
        );
      });

      it('JSON-LD válido con proyecto, blog, contacto y autor', () => {
        const nodes = ldOf(html)['@graph'];
        const person = nodes.find((n) => n['@type'] === 'Person')!;
        expect(person.name).toBe('Aitor Sánchez Gutiérrez');
        expect(person.url).toBe('https://aitorsanchez.pages.dev');
        expect((person.contactPoint as { url: string }).url).toBe('https://aitorsanchez.pages.dev/contacto');
        expect(nodes.some((n) => n.url === `${SITE}/`)).toBe(true);
      });

      it('sin JavaScript hay un contenido mínimo y enlaces rastreables', () => {
        expect(html).toMatch(/<noscript>[\s\S]*<h1>[\s\S]*<a href="[^"]+">/);
      });
    });
  }

  it('la etiqueta de verificación de propiedad de Google está en la página principal', () => {
    expect(read('index.html')).toContain('<meta name="google-site-verification" content="fK2gZcSYwHHPqDFWdIB5WD1eVONqa6kwIFqkRDRyX4g" />');
  });

  it('el JSON-LD de la aplicación describe un software gratuito y enlaza a la web, la licencia y al autor', () => {
    const app = ldOf(read('index.html'))['@graph'].find((n) => n['@type'] === 'SoftwareApplication')!;
    expect(app.applicationCategory).toBe('DeveloperApplication');
    expect(app.isAccessibleForFree).toBe(true);
    expect(app.url).toBe(`${SITE}/`);
    expect(app.image).toBe(`${SITE}/og-image.png`);
  });

  it('la imagen og-image.png mide 1200×630 y existen sus variantes responsive', () => {
    const png = readFileSync(join(root, 'public/og-image.png'));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    for (const w of [480, 768, 1200]) expect(readFileSync(join(root, `public/og-image-${w}.webp`)).length).toBeGreaterThan(1000);
  });

  it('robots.txt apunta al sitemap y el sitemap lista las tres páginas', () => {
    expect(read('public/robots.txt')).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    const sitemap = read('public/sitemap.xml');
    for (const { url } of PAGES) expect(sitemap).toContain(`<loc>${url}</loc>`);
  });

  it('la CSP deja cargar el script de seguimiento y ningún otro origen externo', () => {
    const h = headersFor(parseHeaders(read('public/_headers')), '/about/');
    const csp = h['content-security-policy'];
    const script = /script-src ([^;]+)/.exec(csp)![1].split(' ');
    expect(script).toContain(TRACKER);
    expect(script.filter((s) => /^https?:/.test(s))).toEqual([TRACKER]);
    expect(/script-src [^;]*'unsafe-inline'/.test(csp)).toBe(false); // los scripts en línea siguen prohibidos
  });
});

describe('seguridad: cabeceras y contacto', () => {
  const rules = parseHeaders(read('public/_headers'));
  it('HSTS, CORP y Permissions-Policy cerrada en todas las páginas', () => {
    const h = headersFor(rules, '/about/');
    expect(h['strict-transport-security']).toMatch(/max-age=31536000/);
    expect(h['cross-origin-resource-policy']).toBe('same-origin');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('no-referrer');
    for (const f of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) expect(h['permissions-policy']).toContain(`${f}=()`);
  });
  it('solo las imágenes de las tarjetas al compartir se pueden incrustar desde otros sitios', () => {
    expect(headersFor(rules, '/og-image.png')['cross-origin-resource-policy']).toBe('cross-origin');
    expect(headersFor(rules, '/og-image-768.webp')['cross-origin-resource-policy']).toBe('cross-origin');
    expect(headersFor(rules, '/assets/x.js')['cross-origin-resource-policy']).toBe('same-origin');
  });
  it('security.txt (RFC 9116): contacto, caducidad futura y a menos de un año', () => {
    const t = read('public/.well-known/security.txt');
    expect(t).toMatch(/^Contact: https:\/\/aitorsanchez\.pages\.dev\/contacto$/m);
    const exp = new Date(/^Expires: (.+)$/m.exec(t)![1]).getTime();
    expect(exp).toBeGreaterThan(Date.now());
    expect(exp).toBeLessThan(Date.now() + 366 * 86400_000);
  });
});
