# Pruebas en navegador real (Playwright)

Comprueban lo que Node/jsdom no pueden: carga diferida de definiciones, modo sin conexión con el service worker, Workers de motores (tiempo máximo, «Cancelar», contención de fallos), accesibilidad (axe-core, WCAG 2.0/2.1 A y AA) y la CSP real de `public/_headers`. Se ejecutan contra el **build de producción** servido por `e2e/serve.mjs`, que aplica `_headers` y la redirección SPA igual que Cloudflare Pages (`vite preview` no aplica `_headers`).

```bash
npx playwright install chromium firefox webkit   # una vez
npm run build
npm run e2e                  # los tres navegadores
npm run e2e:chromium         # solo Chromium
```

Sin poder descargar navegadores (red restringida): `PW_CHROMIUM_PATH=/ruta/a/chromium npm run e2e:chromium`.

| Archivo | Qué comprueba |
|---|---|
| `lazy-offline.spec.ts` | Solo se pide el trozo de la herramienta abierta; sin conexión se abren herramientas nunca usadas; error claro de un motor con librería diferida sin conexión |
| `workers.spec.ts` | ReDoS en el Regex Tester (corte a los 10 s con la pestaña respondiendo), «Cancelar», un Worker por ejecución y cierre al cambiar de herramienta, los cinco motores, un SVG con 60 000 niveles de anidamiento |
| `a11y.spec.ts` | axe-core en 8 vistas/estados × tema claro y oscuro × escritorio y móvil; Escape en el menú lateral; barra lateral alcanzable en ventanas bajas |
| `privacy.spec.ts` | Ninguna petición (página, Workers, service worker) sale del propio origen al usar 12 herramientas de todas las familias |
| `helpers.ts` | `test` con red de seguridad: **toda** prueba falla ante una violación de CSP o una excepción de la página |

## En el CI
Tres trabajos (`e2e (chromium|firefox|webkit)`). **Chromium bloquea**; Firefox y WebKit informan sin bloquear hasta confirmar que pasan (ver el comentario de `.github/workflows/ci.yml`). Cada trabajo sube el informe HTML y las trazas.

## Notas
- Los umbrales de tiempo (10 s ± 5, huecos de respuesta < 400 ms) son generosos a propósito; se midieron en un entorno de pocos núcleos.
- Un Worker ocupado en una regex catastrófica tarda ≈ 2 s en morir tras `terminate()`; por eso la prueba de «cierre del Worker» cuenta los `terminate()` pedidos por la app (válido en cualquier navegador) y la de «muerte real del hilo» solo corre en Chromium.
