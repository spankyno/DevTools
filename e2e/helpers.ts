import { expect, test as base, type Page } from '@playwright/test';

type Win = Window & {
  __csp: string[];
  __w: { created: number; terminated: number };
  __ticks: number[];
  __tick: ReturnType<typeof setInterval>;
};

/**
 * `test` con tres redes de seguridad en TODAS las pruebas:
 *  - cualquier violación de CSP hace fallar la prueba;
 *  - cualquier excepción no capturada de la página también;
 *  - se cuentan los Workers creados y cerrados por la app (independiente del navegador; ver workerStats).
 */
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.addInitScript(() => {
        const w = window as unknown as Win;
        w.__csp = [];
        w.__w = { created: 0, terminated: 0 };
        document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
        const Orig = window.Worker;
        window.Worker = class extends Orig {
          constructor(...a: ConstructorParameters<typeof Worker>) {
            super(...a);
            w.__w.created++;
            const t = this.terminate.bind(this);
            this.terminate = () => {
              w.__w.terminated++;
              t();
            };
          }
        };
      });
      await use();
      const csp = (await page.evaluate(() => (window as unknown as Win).__csp).catch(() => [])) ?? []; // sin página abierta no hay nada que comprobar
      expect(csp, 'violaciones de CSP').toEqual([]);
      expect(errors, 'excepciones de la página').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const workspace = (page: Page) => page.locator('section.workspace');
export const runBtn = (page: Page) => page.locator('.run-btn');
export const result = (page: Page) => page.locator('pre.result, pre.empty-result');
export const cancelBtn = (page: Page) => page.getByRole('button', { name: /Cancelar/ });
const PLACEHOLDER = /^El resultado aparecerá/;

/** Abre una herramienta y espera a que su definición esté cargada (el marcador de carga lleva aria-busy). */
export async function openTool(page: Page, id: string) {
  await page.goto('/#' + id);
  await page.reload();
  await expect(page.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 25_000 });
}
export const setField = (page: Page, index: number, value: string) => page.locator('section.workspace textarea').nth(index).fill(value);

/** Texto del resultado una vez que deja de ser el marcador «El resultado aparecerá…». */
export async function resultText(page: Page, timeout = 30_000): Promise<string> {
  await expect(result(page)).not.toHaveText(PLACEHOLDER, { timeout });
  return (await result(page).textContent()) ?? '';
}

/** Mide el mayor hueco entre latidos de 50 ms del hilo principal mientras ocurre `during`. */
export async function responsiveness(page: Page, during: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as Win;
    w.__ticks = [];
    w.__tick = setInterval(() => w.__ticks.push(performance.now()), 50);
  });
  await during();
  return page.evaluate(() => {
    const w = window as unknown as Win;
    clearInterval(w.__tick);
    let gap = 0;
    for (let k = 1; k < w.__ticks.length; k++) gap = Math.max(gap, w.__ticks[k] - w.__ticks[k - 1]);
    return { beats: w.__ticks.length, maxGap: Math.round(gap) };
  });
}

/** Workers que la app ha creado y cerrado (el cierre es el `terminate()` pedido; la muerte real del hilo puede tardar). */
export const workerStats = (page: Page) => page.evaluate(() => (window as unknown as Win).__w);

/** Espera a que el service worker haya guardado el núcleo (hay trozos de definiciones en la caché). */
export async function waitForPrecache(page: Page) {
  // Sin `navigator.serviceWorker.ready`: en WebKit esa promesa a veces no se resuelve nunca y la prueba
  // muere por timeout antes de comprobar nada. Se sondea el estado real: SW controlando + núcleo en caché.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          if (!navigator.serviceWorker.controller) return false;
          const out: string[] = [];
          for (const k of await caches.keys()) out.push(...(await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname));
          return ['/assets/text-', '/assets/web-', '/assets/security-', '/assets/engine.worker-', '/assets/regex.engine-'].every((p) =>
            out.some((u) => u.startsWith(p)),
          );
        }),
      { timeout: 30_000, message: 'el service worker no terminó de precachear el núcleo' },
    )
    .toBe(true);
}
