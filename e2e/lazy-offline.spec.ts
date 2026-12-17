import { cancelBtn, expect, openTool, resultText, runBtn, test, waitForPrecache } from './helpers';

test.describe('carga diferida y modo sin conexión', () => {
  test('solo se pide el trozo de definiciones de la herramienta abierta y esta funciona', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (r) => requested.push(new URL(r.url()).pathname));
    await openTool(page, 'x509');
    const defs = requested.filter((p) =>
      /\/assets\/(text|web|security|convert|dates|design|databases|encoding|generators|json-xml-yaml|network|dev-tools)-/.test(p),
    );
    // la carga inicial + el reload piden el mismo trozo: nunca los 12
    expect(new Set(defs.map((p) => p.split('/').pop()?.split('-')[0]))).toEqual(new Set(['security']));
    await runBtn(page).click();
    expect(await resultText(page)).toContain('Certificado 1');
  });

  test('sin conexión abre y ejecuta herramientas que nunca se habían usado (definiciones y Worker en el núcleo)', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await waitForPrecache(page);
    await context.setOffline(true);
    const p2 = await context.newPage();
    await p2.goto('/#uuid');
    await expect(p2.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 20_000 });
    await p2.locator('.run-btn').click();
    await expect(p2.locator('pre.result')).toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    // el Regex Tester necesita el Worker y su motor: ambos están en el núcleo
    await p2.goto('/#regex');
    await p2.reload();
    await expect(p2.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 20_000 });
    await p2.locator('.run-btn').click();
    await expect(p2.locator('pre.result')).toContainText(/coincidencia/);
    await context.setOffline(false);
  });

  test('un motor con librería diferida no usado antes da un error claro sin conexión (y «Cancelar» no se queda colgado)', async ({
    page,
    context,
    browserName,
  }) => {
    // En Firefox, el «sin conexión» de Playwright no llega a las peticiones del service worker: el motor
    // se descarga del servidor local pese a setOffline y la herramienta funciona, así que no hay error que ver.
    // El comportamiento sin conexión real lo cubren Chromium y WebKit.
    test.skip(browserName === 'firefox', 'setOffline no bloquea el fetch del service worker en Firefox (Playwright)');
    await page.goto('/');
    await waitForPrecache(page);
    await context.setOffline(true);
    const p2 = await context.newPage();
    await p2.bringToFront(); // en Firefox una pestaña en segundo plano estrangula los temporizadores del motor
    await p2.goto('/#js-minify');
    await expect(p2.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 20_000 });
    await p2.locator('.run-btn').click();
    await expect(p2.locator('pre.result.error')).toContainText(/No se pudo cargar el motor|iniciarse|sin conexión/i, { timeout: 30_000 });
    await expect(p2.locator('.run-btn')).toBeEnabled();
    await expect(cancelBtn(p2)).toHaveCount(0);
    await context.setOffline(false);
  });
});
