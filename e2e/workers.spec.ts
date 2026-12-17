import { cancelBtn, expect, openTool, responsiveness, result, resultText, runBtn, setField, test, workerStats } from './helpers';

const REDOS = '(a+)+$';
const BAIT = 'a'.repeat(40) + '!';

test.describe('Regex Tester: ReDoS contenido por el Worker', () => {
  test('una regex catastrófica se corta a los 10 s y la pestaña sigue respondiendo', async ({ page, browserName }) => {
    await openTool(page, 'regex');
    // referencia informativa (varía mucho entre motores de regex): la misma búsqueda en el hilo principal
    const base = await page.evaluate(() => {
      const t = performance.now();
      /(a+)+$/.test('a'.repeat(25) + '!');
      return Math.round(performance.now() - t);
    });
    test
      .info()
      .annotations.push({ type: 'referencia', description: `${browserName}: (a+)+$ con 25 «a» en el hilo principal = ${base} ms` });

    await setField(page, 0, REDOS);
    await setField(page, 1, BAIT);
    const t0 = Date.now();
    const ui = await responsiveness(page, async () => {
      await runBtn(page).click();
      // WebKit (JavaScriptCore) resuelve esta regex sin retroceso catastrófico y acaba con «Sin coincidencias.»:
      // también es un resultado válido, lo que se prueba es que la pestaña no se congela.
      await expect(result(page)).toContainText(/superó el tiempo máximo \(10 s\)|Sin coincidencias\./, { timeout: 25_000 });
    });
    if ((await result(page).textContent())?.includes('Sin coincidencias.')) {
      expect(ui.maxGap).toBeLessThan(400);
      await expect(runBtn(page)).not.toContainText('Procesando');
      await expect(cancelBtn(page)).toHaveCount(0);
      return;
    }
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeGreaterThan(9000);
    expect(elapsed).toBeLessThan(15_000);
    expect(ui.maxGap, `hueco máximo entre latidos (${ui.beats} latidos)`).toBeLessThan(400);
    expect(ui.beats).toBeGreaterThan(100);
    await expect(result(page)).toContainText('retroceso catastrófico');
    await expect(runBtn(page)).not.toContainText('Procesando');
    await expect(cancelBtn(page)).toHaveCount(0);
  });

  test('«Cancelar» detiene la ejecución al instante, no es un error, y la herramienta sigue sirviendo', async ({ page }) => {
    await openTool(page, 'regex');
    await setField(page, 0, REDOS);
    await setField(page, 1, BAIT);
    const t0 = Date.now();
    const ui = await responsiveness(page, async () => {
      await runBtn(page).click();
      // Sin espera fija: en WebKit la regex puede terminar antes de 1,2 s y el botón «Cancelar» ya no existe.
      // Se espera a lo primero que ocurra: botón visible (se cancela) o resultado final (nada que cancelar).
      await expect
        .poll(
          async () => (await cancelBtn(page).count()) > 0 || ((await result(page).textContent()) ?? '').includes('Sin coincidencias.'),
          { timeout: 5000 },
        )
        .toBe(true);
      if ((await cancelBtn(page).count()) > 0) {
        await page.waitForTimeout(300);
        await cancelBtn(page).click();
        await expect(result(page)).toHaveText('Ejecución cancelada.', { timeout: 3000 });
      } else {
        await expect(result(page)).toContainText('Sin coincidencias.');
      }
    });
    expect(Date.now() - t0).toBeLessThan(4500);
    expect(ui.maxGap).toBeLessThan(400);
    await expect(page.locator('pre.result.error')).toHaveCount(0);
    await expect(runBtn(page)).toBeEnabled();

    await setField(page, 0, '\\b\\w+@\\w+\\.\\w+\\b');
    await setField(page, 1, 'a ana@correo.es y luis@ejemplo.com');
    await runBtn(page).click();
    // No resultText(): el resultado anterior («Ejecución cancelada.») ya no es el marcador, así que
    // devolvería el texto viejo antes de que acabe la segunda ejecución (en Firefox el Worker tarda más en arrancar).
    await expect(result(page)).toContainText('2 coincidencia(s)', { timeout: 15_000 });
    await expect(result(page)).toContainText('ana@correo.es');
  });

  test('cada ejecución crea y cierra su propio Worker; cambiar de herramienta cierra el que siga en marcha', async ({ page }) => {
    await openTool(page, 'regex');
    for (let i = 0; i < 3; i++) {
      await runBtn(page).click();
      await resultText(page);
    }
    await expect.poll(() => workerStats(page).then((w) => w.created - w.terminated)).toBe(0);
    expect((await workerStats(page)).created).toBeGreaterThanOrEqual(3);

    await setField(page, 0, REDOS);
    await setField(page, 1, BAIT);
    await runBtn(page).click();
    await expect.poll(() => workerStats(page).then((w) => w.created - w.terminated)).toBe(1);
    await page.evaluate(() => {
      location.hash = 'uuid';
    });
    await expect.poll(() => workerStats(page).then((w) => w.created - w.terminated), { timeout: 3000 }).toBe(0);
  });

  test('el hilo del Worker ocupado acaba muriendo (Chromium: se observa con page.workers())', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.workers() solo lista Workers de forma fiable en Chromium');
    await openTool(page, 'regex');
    await setField(page, 0, REDOS);
    await setField(page, 1, BAIT);
    await runBtn(page).click();
    await expect.poll(() => page.workers().length).toBe(1);
    await cancelBtn(page).click();
    // un Worker ocupado en una regex catastrófica tarda ≈ 2 s en morir tras terminate(): V8 solo atiende la interrupción de vez en cuando
    await expect.poll(() => page.workers().length, { timeout: 10_000 }).toBe(0);
  });
});

test.describe('los cinco motores en un Worker', () => {
  const cases: [string, string, RegExp][] = [
    ['code-format', 'Prettier', /\n/],
    ['js-minify', 'Terser', /bytes →/],
    ['svg-optimize', 'SVGO', /<!--[^]*bytes/],
    ['text-diff', 'diff', /^[ +-]/m],
    ['regex', 'regex', /coincidencia/],
  ];
  for (const [id, label, re] of cases) {
    test(`${label}: la muestra se ejecuta, dos veces seguidas`, async ({ page }) => {
      await openTool(page, id);
      await runBtn(page).click();
      const first = await resultText(page);
      expect(first).not.toMatch(/^Error/);
      expect(first).toMatch(re);
      await runBtn(page).click();
      await expect(result(page)).toContainText(first.slice(0, 20));
      await expect.poll(() => workerStats(page).then((w) => w.created - w.terminated)).toBe(0);
    });
  }
});

test.describe('contención de fallos', () => {
  test('un SVG con 60 000 niveles de anidamiento no tumba la pestaña y la herramienta sigue funcionando', async ({ page }) => {
    await openTool(page, 'svg-optimize');
    const deep =
      '<svg xmlns="http://www.w3.org/2000/svg">' + '<g>'.repeat(60_000) + '<path d="M0 0h1"/>' + '</g>'.repeat(60_000) + '</svg>';
    await setField(page, 0, deep);
    const ui = await responsiveness(page, async () => {
      await runBtn(page).click();
      const r = await resultText(page, 45_000);
      expect(r.length).toBeGreaterThan(0);
      expect(r).not.toMatch(/undefined|\[object/);
      await expect(runBtn(page)).not.toContainText('Procesando', { timeout: 45_000 });
    });
    expect(ui.maxGap).toBeLessThan(2000);
    await setField(page, 0, '<svg xmlns="http://www.w3.org/2000/svg"><g><path d="M0 0h1"/></g></svg>');
    await runBtn(page).click();
    await expect(result(page)).toContainText('<svg', { timeout: 15_000 });
  });
});
