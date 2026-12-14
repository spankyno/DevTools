import { expect, openTool, runBtn, test } from './helpers';

// Promesa de privacidad: la app NUNCA habla con otro origen (sin CDNs, sin analítica, sin fuentes externas), tampoco desde los Workers,
// el service worker ni las vistas previas. El test del build ya impide referencias a CDNs en el código; esto lo comprueba en ejecución.
const TOOLS = ['json', 'x509', 'regex', 'code-format', 'js-minify', 'svg-optimize', 'text-diff', 'jwt', 'hash', 'uuid', 'sql', 'qr'];

test('ninguna petición sale del propio origen al usar herramientas de todas las familias', async ({ page, baseURL, context }) => {
  const foreign: string[] = [];
  const own = new URL(baseURL!).origin;
  const check = (url: string) => {
    if (/^(data|blob|about):/.test(url)) return;
    if (new URL(url).origin !== own) foreign.push(url);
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
});
