import { defineConfig, devices } from '@playwright/test';

// Pruebas en navegador real contra el build de producción servido con las cabeceras de public/_headers (CSP incluida).
//   npm run build && npx playwright install chromium firefox webkit && npm run e2e
// En un entorno sin descarga de navegadores, PW_CHROMIUM_PATH apunta a un Chromium ya instalado (solo se ejecuta el proyecto «chromium»).
const chromiumPath = process.env.PW_CHROMIUM_PATH;
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // Un solo proceso: las pruebas miden tiempos de respuesta de la pestaña y no deben competir por la CPU entre sí.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', serviceWorkers: 'allow' },
  webServer: {
    command: 'node e2e/serve.mjs',
    url: `http://localhost:${PORT}`,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumPath
          ? { launchOptions: { executablePath: chromiumPath, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] } }
          : {}),
      },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
