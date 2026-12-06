# Cambios

## 1.4.1 — Saneamiento (fase 0 de la hoja de ruta)

### Corregido
- **Text Extractor** se bloqueaba con líneas largas sin «@» (300 KB ≈ 46 s: expresión de correos de coste cuadrático). Ahora es lineal (≈ 1 ms) y devuelve los mismos resultados.
- **YAML Formatter / YAML ↔ JSON**: con ≈ 900 niveles de anidamiento la librería `yaml` podía cerrar el proceso entero (falta de memoria al compilar una regex), a veces solo en el segundo intento. Se rechazan de antemano los documentos anidados a más de 400 niveles con un mensaje claro.
- Los errores por anidamiento excesivo en JSON, YAML, XML o JS ya no muestran «Maximum call stack size exceeded», sino un mensaje comprensible (`src/lib/errors.ts`).
- **Service worker:** las navegaciones de un `iframe` se trataban como la app: sin conexión devolvían el `index.html` y, con conexión, su HTML sobrescribía el `index.html` guardado. Ahora se sirven como un archivo más.

### Seguridad y privacidad
- Fuentes autoalojadas (`src/assets/fonts`, OFL): ya no se pide nada a Google Fonts, y funcionan sin conexión desde la primera instalación.
- Nuevo `public/_headers` para Cloudflare Pages: CSP estricta (sin scripts en línea ni de terceros), `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, caché inmutable de `/assets/*` y `sw.js` siempre revalidado.
- **JavaScript Playground** reescrito para convivir con la CSP: el código se ejecuta en `sandbox/run.htm` (sin red) o `sandbox/run-net.htm` (con red), con su propia política y aislamiento por la directiva `sandbox`, en lugar de `srcdoc`. La página se niega a ejecutar si no está aislada. Funciona sin conexión.
- Metadatos (`canonical`, Open Graph) y `id` del manifiesto apuntando a https://devtools-dgh.pages.dev/.

### Mantenimiento
- `src/tools/defs/` reorganizado por tema: 25 archivos → 12 (mismo catálogo de 117 herramientas, mismo orden).
- Prettier (`npm run format`), `.editorconfig` y `.nvmrc`; el código se reformateó en un solo paso mecánico.
- CI en GitHub Actions (formato, tipos, pruebas, build) y Dependabot.
- Dependencias de solo desarrollo movidas a `devDependencies`; `engines` exige Node ≥ 22.12.
- Se eliminó `public/sw.js` (resto del service worker antiguo; el real lo genera el build).
- Presupuesto del trozo de entrada: 620 kB → 540 kB (hoy ≈ 523 kB).

### Pruebas (261 → 312)
- `robustness.test.ts`: regresión del extractor, anidamiento extremo (incluido el cierre del proceso con YAML) y presupuesto de tiempo para **todas** las herramientas con entradas de 300 KB.
- `misc-tools.test.ts` y `components/frames.test.tsx`: Fake Data, CSS Selector Tester, HTML Live Preview, CSS Gradient y SQL Playground, más los atributos de seguridad de los iframes.
- `build/headers.test.ts`: interpreta `_headers` con la semántica de Cloudflare y valida la CSP; el test de integración del build comprueba que no hay referencias a CDNs ni a servidores de fuentes.

## 1.4.0
Versión de partida de esta revisión (117 herramientas, 12 categorías).
