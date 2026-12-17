import { TOOL_INDEX } from '../src/tools/index.generated';
import { expect, runBtn, test } from './helpers';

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
  // Un solo listener, en el contexto: incluye las peticiones de la página, del service worker y de los Workers.
  // (Registrarlo también en `page` contaba cada petición dos veces.)
  context.on('request', (r) => {
    const url = r.url();
    if (/^(data|blob|about):/.test(url)) return;
    const origin = new URL(url).origin;
    if (origin === ANALYTICS) analytics.push(url);
    else if (origin !== own) foreign.push(url);
  });

  // Una única carga de la app: la analítica ve esa visita (el script y su aviso) y nada más.
  await page.goto('/#' + TOOLS[0]);
  await expect(page.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 25_000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(500);
  foreign.length = 0;
  analytics.length = 0;

  // Cambiar de herramienta por el hash, sin recargar: usarlas no debe generar ni una petición nueva a la analítica
  // (con recarga por herramienta, cada recarga es una visita nueva y el tracker avisa en cada una).
  for (const id of TOOLS) {
    await page.evaluate((tool) => {
      window.location.hash = tool;
    }, id);
    const name = TOOL_INDEX.find((t) => t.id === id)!.name;
    await expect(page.locator(`section.workspace[aria-label=${JSON.stringify(name)}]:not([aria-busy="true"]) .run-btn`)).toBeVisible({
      timeout: 25_000,
    });
    const run = runBtn(page);
    if (await run.count()) await run.click().catch(() => undefined);
    await page.waitForTimeout(150);
  }
  expect(foreign, 'peticiones a otros orígenes').toEqual([]);
  expect(analytics, 'peticiones a la analítica al usar herramientas').toEqual([]);
});
