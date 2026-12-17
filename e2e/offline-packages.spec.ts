import type { Page } from '@playwright/test';
import { PACKAGES } from '../build/offline-packages';
import { expect, test, waitForPrecache } from './helpers';

// Cada paquete opcional, guardado SOLO, debe dejar funcionando sin conexión todas las herramientas que dice atender.
// Es la comprobación de que las dependencias entre archivos (p. ej. HTML de Prettier necesita los plugins de CSS y JavaScript) están completas.

type Step = {
  tool: string;
  setup?: (page: Page) => Promise<void>;
  expect: RegExp;
  /** Comprobación propia para las herramientas que no muestran el resultado en el <pre> (vista previa en iframe aislado). */
  check?: (page: Page) => Promise<void>;
};
const code = (lang: string, input: string, out: RegExp): Step => ({
  tool: 'code-format',
  setup: async (page) => {
    await page.getByLabel('Lenguaje').selectOption(lang);
    await page.locator('section.workspace textarea').first().fill(input);
  },
  expect: out,
});
const ANY = /[\s\S]+/; // el resultado existe y no es un error (se comprueba aparte)

const SCENARIOS: Record<string, Step[]> = {
  // El diccionario inglés, guardado solo, deja cambiar el idioma sin conexión: al elegir English la página se
  // recarga y debe arrancar en inglés con el trozo `en` servido desde la caché (si no estuviera, se quedaría en español).
  'lang-en': [
    {
      tool: 'json',
      setup: async (page) => {
        await page.getByRole('button', { name: 'Ajustes y ayuda' }).click();
        // click, no check: al elegir idioma la página se recarga a los 150 ms y el diálogo se cierra,
        // así que la comprobación de estado de check() llega tarde («did not change its state»).
        await page.getByRole('radio', { name: 'English' }).click();
        await expect(page.getByRole('button', { name: 'Settings and help' })).toBeVisible({ timeout: 20_000 });
        await expect.poll(() => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 }).toBe('en');
        await expect(page.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 20_000 });
      },
      expect: ANY,
    },
  ],
  'prettier-js': [code('javascript', 'const a={b:1}', /const a = \{ b: 1 \};/)],
  'prettier-ts': [code('typescript', 'let x:number=1', /let x: number = 1;/)],
  'prettier-css': [code('css', 'a{color:red}', /color: red;/)],
  // HTML con CSS y JavaScript incrustados: usa los plugins de postcss y babel por dentro
  'prettier-html': [
    code('html', '<div><p>hola</p><style>a{color:red}</style><script>let a=1</script></div>', /color: red;[\s\S]*let a = 1;/),
  ],
  'prettier-md': [code('markdown', '#  Hola\n\n*  uno\n*  dos\n\n```js\nlet a=1\n```', /- uno[\s\S]*let a = 1;/)],
  'prettier-yaml': [code('yaml', 'a:    1\nb:\n   - x', /a: 1\nb:\n {2}- x/)],
  terser: [{ tool: 'js-minify', expect: /bytes →/ }],
  svgo: [{ tool: 'svg-optimize', expect: /bytes/ }],
  sqlite: ['sql-play', 'sql-json', 'sql-csv', 'sql-schema'].map((tool) => ({ tool, expect: ANY })),
  'sql-format': ['sql', 'sql-minify'].map((tool) => ({ tool, expect: ANY })),
  'json-schema': [{ tool: 'json-schema', expect: ANY }],
  'data-formats': ['yaml-json', 'yaml-format', 'xml', 'xml-format', 'csv', 'jsonpath'].map((tool) => ({ tool, expect: ANY })),
  'markdown-html': [
    {
      tool: 'markdown',
      expect: ANY,
      // «Markdown Preview» pinta el HTML en un iframe aislado: el encabezado de la muestra debe aparecer renderizado
      check: async (p) => {
        await expect(p.frameLocator('section.workspace iframe').locator('h1').first()).toBeVisible({ timeout: 20_000 });
      },
    },
    { tool: 'html-markdown', expect: ANY },
  ],
  codes: ['qr', 'barcode'].map((tool) => ({ tool, expect: ANY })),
  misc: ['text-diff', 'x509', 'ssh-key', 'gzip', 'calculator', 'regex-library', 'cron-builder'].map((tool) => ({ tool, expect: ANY })),
};

type Status = { packages: { id: string; files: { f: string; cached: boolean }[] }[] };
const swStatus = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Status>((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => e.data.type === 'result' && resolve(e.data.value);
        navigator.serviceWorker.controller!.postMessage({ type: 'PACKAGES_STATUS' }, [ch.port2]);
      }),
  );

test.describe('cada paquete, guardado solo, deja sus herramientas funcionando sin conexión', () => {
  test('todos los paquetes definidos tienen escenario (y viceversa)', () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual(PACKAGES.map((p) => p.id).sort());
  });

  for (const def of PACKAGES) {
    test(def.label, async ({ page, context }) => {
      test.setTimeout(120_000);
      await page.goto('/');
      await waitForPrecache(page);

      // Ajustes → Uso sin conexión: se marca solo este paquete y se aplica
      await page.getByRole('button', { name: 'Ajustes y ayuda' }).click();
      const dlg = page.getByRole('dialog');
      const box = dlg.getByRole('checkbox', { name: new RegExp('^' + def.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
      await expect(box).toBeVisible({ timeout: 15_000 });
      await expect(dlg.getByText(/Sin cambios pendientes/)).toBeVisible();
      await box.check();
      await expect(dlg.getByText(/Se descargarán \d+ archivo/)).toBeVisible();
      await dlg.getByRole('button', { name: 'Aplicar' }).click();
      await expect(dlg.getByText(/Listo\./)).toBeVisible({ timeout: 60_000 });
      await expect(dlg.getByText(/Sin cambios pendientes/)).toBeVisible();
      await page.keyboard.press('Escape');

      // en la caché hay exactamente los archivos de este paquete (ni uno más, ni uno menos)
      const st = await swStatus(page);
      const cached = new Set(st.packages.flatMap((p) => p.files.filter((f) => f.cached).map((f) => f.f)));
      expect([...cached].sort()).toEqual(
        st.packages
          .find((p) => p.id === def.id)!
          .files.map((f) => f.f)
          .sort(),
      );

      // sin conexión, cada herramienta del paquete funciona
      await context.setOffline(true);
      for (const step of SCENARIOS[def.id]) {
        const p = await context.newPage();
        await p.goto('/#' + step.tool);
        await expect(p.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 20_000 });
        await step.setup?.(p);
        await p.locator('.run-btn').click();
        if (step.check) {
          await step.check(p);
          await p.close();
          continue;
        }
        const out = p.locator('pre.result, pre.empty-result');
        await expect(out, `${step.tool}: sin resultado`).not.toHaveText(/^El resultado aparecerá/, { timeout: 30_000 });
        const text = (await out.textContent()) ?? '';
        expect(text, `${step.tool}: ${text.slice(0, 120)}`).not.toMatch(/^Error/);
        expect(text, step.tool).toMatch(step.expect);
        await p.close();
      }
    });
  }

  test('control: con solo YAML guardado, formatear TypeScript sin conexión da un mensaje claro que apunta a Ajustes', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'setOffline no bloquea el fetch del service worker en Firefox (Playwright)');
    test.setTimeout(90_000);
    await page.goto('/');
    await waitForPrecache(page);
    await page.getByRole('button', { name: 'Ajustes y ayuda' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('checkbox', { name: /^Prettier: YAML/ }).check();
    await dlg.getByRole('button', { name: 'Aplicar' }).click();
    await expect(dlg.getByText(/Listo\./)).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('Escape');
    await context.setOffline(true);
    const p = await context.newPage();
    await p.bringToFront();
    await p.goto('/#code-format');
    await expect(p.locator('section.workspace:not([aria-busy="true"]) .run-btn')).toBeVisible({ timeout: 20_000 });
    await p.getByLabel('Lenguaje').selectOption('typescript');
    await p.locator('section.workspace textarea').first().fill('let x:number=1');
    await p.locator('.run-btn').click();
    await expect(p.locator('pre.result.error')).toContainText('Ajustes → Uso sin conexión', { timeout: 30_000 });
    await expect(p.locator('pre.result.error')).not.toContainText('http');
  });

  test('desmarcar un paquete libera su espacio pero conserva lo que otro paquete guardado aún usa', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await waitForPrecache(page);
    await page.getByRole('button', { name: 'Ajustes y ayuda' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('checkbox', { name: /^Prettier: CSS/ }).check();
    await dlg.getByRole('checkbox', { name: /^Prettier: YAML/ }).check();
    await dlg.getByRole('button', { name: 'Aplicar' }).click();
    await expect(dlg.getByText(/Listo\./)).toBeVisible({ timeout: 60_000 });
    // se quita CSS: su plugin sale, el núcleo de Prettier se queda porque YAML lo usa
    await dlg.getByRole('checkbox', { name: /^Prettier: CSS/ }).uncheck();
    await expect(dlg.getByText(/Se quitarán 1 archivo\(s\)/)).toBeVisible();
    await dlg.getByRole('button', { name: 'Aplicar' }).click();
    await expect(dlg.getByText(/1 archivo\(s\) quitados/)).toBeVisible({ timeout: 30_000 });
    const st = await swStatus(page);
    const cached = new Set(st.packages.flatMap((p) => p.files.filter((f) => f.cached).map((f) => f.f)));
    expect([...cached].sort()).toEqual(
      st.packages
        .find((p) => p.id === 'prettier-yaml')!
        .files.map((f) => f.f)
        .sort(),
    );
  });
});
