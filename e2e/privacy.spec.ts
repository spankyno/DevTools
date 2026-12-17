import { expect, openTool, runBtn, test } from './helpers';

// Promesa de privacidad: la app no habla con otro origen (sin CDNs ni fuentes externas), tampoco desde los Workers,
// el service worker ni las vistas previas. ÚNICA excepción: la analítica propia de visitas (tracker.js, sin cookies), que se declara en
// la página «Privacidad y Licencia». Aun así, usar las herramientas NO debe generar peticiones nuevas a ese origen más allá de la propia visita.
// El test del build ya impide referencias a CDNs en el código; esto lo comprueba en ejecución.
const ANALYTICS = 'https://aitors-hub-dashboard.asanchezgu.workers.dev';
const TOOLS = ['json', 'x509', 'regex', 'code-format', 'js-minify', 'svg-optimize', 'text-diff', 'jwt', 'hash', 'uuid', 'sql', 'qr'];

test('ninguna petición sale del propio origen al usar herramientas de todas las familias', async ({ page, baseURL, context }) => {
  const foreign: string[] = [];
  const analytics: string[] = [];
  const own = new URL(baseURL!).origin;
  const check = (url: string) => {
    if (/^(data|blob|about):/.test(url)) return;
    const origin = new URL(url).origin;
    if (origin === ANALYTICS) analytics.push(url);
    else if (origin !== own) foreign.push(url);
  };
  context.on('request', (r) => check(r.url())); // incluye las del service worker y las de los Workers
  page.on('request', (r) => check(r.url()));
  for (const id of TOOLS) {
    await openTool(page, id);
    const run = runBtn(page);
    if (await run.count()) await run.click().catch(() => undefined);
    await page.waitForTimeout(150);
  }
  expect(foreign, 'peticiones a otros orígenes').toEqual([]);
  // la analítica solo ve la visita (el script y, como mucho, un par de avisos de la carga): nunca una petición por herramienta usada
  expect(analytics.length, 'peticiones a la analítica').toBeLessThanOrEqual(4);
});
