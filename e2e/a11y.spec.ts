import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, openTool, result, runBtn, setField, test, waitForPrecache } from './helpers';

// Accesibilidad con axe-core (WCAG 2.0/2.1 A y AA) sobre las vistas y diálogos principales, en tema claro y oscuro, escritorio y móvil.
// Falla con cualquier infracción de impacto «serious» o «critical»; las «moderate» y «minor» se anotan en el informe.

/** Las transiciones CSS a medias dan colores intermedios falsos: se espera a que no quede ninguna animación. */
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().length === 0);

async function scan(page: Page) {
  await settle(page);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const line = (v: (typeof violations)[number]) =>
    `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) p. ej. ${v.nodes[0]?.target.join(' ')}`;
  for (const v of violations.filter((x) => x.impact === 'moderate' || x.impact === 'minor'))
    test.info().annotations.push({ type: 'a11y-menor', description: line(v) });
  return violations.filter((x) => x.impact === 'serious' || x.impact === 'critical').map(line);
}

const viewports = { escritorio: { width: 1280, height: 720 }, móvil: { width: 390, height: 800 } } as const;

for (const theme of ['light', 'dark'] as const) {
  for (const [vpName, viewport] of Object.entries(viewports)) {
    test.describe(`axe-core · ${theme} · ${vpName}`, () => {
      test.use({ colorScheme: theme, viewport });

      test('inicio (explorador y herramienta por defecto)', async ({ page }) => {
        await openTool(page, 'json');
        expect(await scan(page)).toEqual([]);
      });

      if (vpName === 'móvil')
        test('menú lateral abierto', async ({ page }) => {
          await openTool(page, 'json');
          await page.getByRole('button', { name: 'Abrir menú' }).click();
          await expect(page.locator('aside.sidebar.show')).toBeVisible();
          expect(await scan(page)).toEqual([]);
        });

      test('paleta de búsqueda', async ({ page }) => {
        await openTool(page, 'json');
        await page.locator('.search-trigger').click();
        await expect(page.getByRole('dialog')).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });

      test('ajustes y ayuda', async ({ page }) => {
        await openTool(page, 'json');
        await page.getByRole('button', { name: 'Ajustes y ayuda' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });

      test('ajustes con los paquetes opcionales del modo sin conexión', async ({ page }) => {
        await openTool(page, 'json');
        await waitForPrecache(page); // la sección solo aparece cuando el service worker controla la página
        await page.getByRole('button', { name: 'Ajustes y ayuda' }).click();
        const dlg = page.getByRole('dialog');
        await expect(dlg.getByText('Paquetes opcionales')).toBeVisible({ timeout: 15_000 });
        await dlg.getByRole('checkbox', { name: /^Terser/ }).check(); // estado con cambios pendientes
        await expect(dlg.getByText(/Se descargarán/)).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });

      test('historial y snippets', async ({ page }) => {
        await openTool(page, 'json');
        await page.getByRole('button', { name: 'Historial y snippets' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });

      test('resultado de una herramienta (JSON y certificado)', async ({ page }) => {
        await openTool(page, 'json');
        await runBtn(page).click();
        await expect(result(page)).not.toHaveText(/^El resultado aparecerá/);
        expect(await scan(page)).toEqual([]);
        await openTool(page, 'x509');
        await runBtn(page).click();
        await expect(result(page)).toContainText('Certificado 1');
        expect(await scan(page)).toEqual([]);
      });

      test('estado de error', async ({ page }) => {
        await openTool(page, 'regex');
        await setField(page, 0, '(');
        await runBtn(page).click();
        await expect(page.locator('pre.result.error')).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });

      test('árbol JSON', async ({ page }) => {
        await openTool(page, 'json-viewer');
        await runBtn(page).click();
        await expect(page.locator('.jt-row').first()).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });
    });
  }
}

test.describe('comportamiento accesible', () => {
  test.use({ viewport: viewports.móvil });
  test('Escape cierra el menú lateral en móvil', async ({ page }) => {
    await openTool(page, 'json');
    await page.getByRole('button', { name: 'Abrir menú' }).click();
    await expect(page.locator('aside.sidebar.show')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('aside.sidebar.show')).toHaveCount(0);
  });
  test('el buscador conserva su nombre accesible cuando el texto se oculta', async ({ page }) => {
    await openTool(page, 'json');
    await expect(page.locator('.search-trigger span')).toBeHidden();
    await expect(page.getByRole('button', { name: /^Buscar herramientas…/ })).toBeVisible();
  });
});

test.describe('barra lateral en ventanas bajas', () => {
  test.use({ viewport: { width: 1280, height: 600 } });
  test('todo su contenido es alcanzable (tiene scroll propio)', async ({ page }) => {
    await openTool(page, 'json');
    const side = page.locator('aside.sidebar');
    const m = await side.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight, overflow: getComputedStyle(el).overflowY }));
    expect(m.scroll, 'el contenido no cabe en 600 px: debe poder desplazarse').toBeGreaterThan(m.client);
    expect(m.overflow).toBe('auto');
    await page.locator('.sidebar .version').scrollIntoViewIfNeeded();
    const box = await page.locator('.sidebar .version').boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(600);
    // y la última categoría también
    await page.locator('.category').last().scrollIntoViewIfNeeded();
    await expect(page.locator('.category').last()).toBeInViewport();
  });
});
