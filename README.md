# DevTools Toolbox

Aplicación web React + TypeScript + Vite. Incluye catálogo de herramientas, búsqueda, categorías, favoritos, recientes, tema oscuro/claro y PWA con modo offline tras la primera visita.

## Requisitos
Node.js 22.12+ (ver `.nvmrc`) y npm.

## Ejecutar
```bash
npm install
npm run dev
```

## Compilar 
```bash
npm run build
npm run preview
```
Salida de producción: `dist/`.

## Publicar en Cloudflare Pages (gratis)
Producción: <https://devtools-dgh.pages.dev/>

1. Sube el proyecto a GitHub.
2. Cloudflare → Workers & Pages → Create → Pages → Connect to Git.
3. Build command: `npm run build`
4. Build output directory: `dist`
5. Despliega. `public/_redirects` configura el fallback de la SPA y `public/_headers` las cabeceras de seguridad y de caché (ver [Seguridad y cabeceras](#seguridad-y-cabeceras)). La versión de Node se toma de `.nvmrc`.

**Comprobación tras desplegar** (el comportamiento de Cloudflare con `_headers` y `_redirects` no se puede probar en local):
```bash
curl -s https://devtools-dgh.pages.dev/about/ | grep -c "Acerca de DevTools"   # → 1 (la página propia, no el index.html de la SPA)
curl -sI https://devtools-dgh.pages.dev/about | grep -i "^location"            # → /about/ (301)
curl -s https://devtools-dgh.pages.dev/robots.txt | head -3                    # → User-agent / Allow / Disallow
# CSP: el script-src debe incluir SOLO 'self', el origen del tracker, 'unsafe-eval' y 'wasm-unsafe-eval'
curl -sI https://devtools-dgh.pages.dev/ | grep -i content-security-policy
# → una política con script-src 'self' 'unsafe-eval' (sin 'unsafe-inline')
curl -sI https://devtools-dgh.pages.dev/sandbox/run.htm | grep -i content-security-policy
# → UNA sola política, que empieza por «sandbox allow-scripts; default-src 'none'…»
curl -sI https://devtools-dgh.pages.dev/sandbox/run-net.htm | grep -i content-security-policy
# → UNA sola política, con «sandbox allow-scripts; default-src * …»
curl -sI https://devtools-dgh.pages.dev/sw.js | grep -i cache-control   # → no-cache
```
Si `sandbox/run.htm` respondiera con una redirección (308) o con dos políticas, el JavaScript Playground no funcionaría (fallaría de forma visible, no insegura): revisa `public/_headers`.

## Páginas del sitio, SEO y analítica
El sitio tiene **tres páginas con URL real** (para poder indexarse; el resto de la navegación entre herramientas usa `#id`): la aplicación (`/`), **Acerca de** (`/about/`, scrollytelling con CSS `animation-timeline` y respaldo con `IntersectionObserver`) y **Privacidad y Licencia** (`/legal/`). Cada una es una entrada de Vite (`index.html`, `about/index.html`, `legal/index.html`) con su canónica, Open Graph, Twitter Cards y JSON-LD.
- **Textos legales:** la política vive en `src/legal/PoliticaPrivacidad.md` (se convierte a HTML al compilar con `build/markdown-plugin.ts`) y la licencia es el `LICENSE` de la raíz; la página `/legal/` muestra ambos tal cual. Para actualizar un texto basta editar el archivo.
- **Imagen social:** `public/og-image.png` (1200×630) y sus variantes `og-image-{480,768,1200}.webp` para la página «Acerca de».
- **Analítica propia (sin cookies):** el `<script … tracker.js … async>` de cada HTML envía a un Worker de Cloudflare la IP, el navegador, la página y la fecha de la visita (detalle en `/legal/`). **Nunca** el contenido de las herramientas. La CSP (`public/_headers`) permite solo ese origen externo y `e2e/privacy.spec.ts` comprueba que usar las herramientas no genera más peticiones a él. Si cambias el origen, actualiza los tres HTML, `public/_headers` y los tests `build/seo.test.ts` y `build/headers.test.ts`.
- **SEO técnico:** `public/robots.txt`, `public/sitemap.xml` (añade aquí cualquier página nueva), etiqueta de verificación de Google en `index.html`, bloque `<noscript>` rastreable y `theme-color` por esquema de color.
- **Core Web Vitals:** las fuentes principales se precargan, el trozo de la aplicación se precarga desde el HTML (`build/preload-plugin.ts`: quita un salto de la cascada de carga), las animaciones solo usan `opacity` y `transform` (sin saltos de diseño) y la imagen reserva su tamaño con `width`/`height`. El script de analítica es `async`: no bloquea el pintado.

## Añadir herramientas
Cada herramienta es un objeto `ToolDef` (ver `src/tools/types.ts`). Los archivos de `src/tools/defs/` exportan por defecto una herramienta o un array de ellas, y `src/tools/registry.ts` las descubre solas. La interfaz **no** carga esas definiciones al arrancar: usa un índice ligero generado (`src/tools/index.generated.ts`) y pide la definición al abrir la herramienta (`loadTool` en `src/tools/catalog.ts`). `npm run dev` y `npm run build` regeneran el índice solos; después de añadir o renombrar una herramienta, **incluye en el commit el índice regenerado** (`npm run gen:index`): una prueba y el CI fallan si está desactualizado. Para que sigan cargándose bajo demanda, la lógica pesada de una herramienta nueva va en `await import('../lib/…')` dentro de `run`. Si el cálculo puede tardar mucho o colgarse (regex del usuario, parsers, formateadores, diff), va a un **motor** (`src/tools/engines/<nombre>.engine.ts`, módulo puro sin DOM) que se ejecuta en un Worker con tiempo máximo de 10 s y botón «Cancelar»: añade el nombre a `EngineName` en `src/tools/lib/engineclient.ts`, marca la herramienta con `cancelable: true` y llama a `callEngine('<nombre>', job, ctx)` desde `run`. Hay **un archivo por categoría** (`text.ts`, `network.ts`, `databases.ts`, `json-xml-yaml.ts`, `web.ts`, `design.ts`, `encoding.ts`, `security.ts`, `generators.ts`, `dev-tools.ts`, `convert.ts`, `dates.ts`): añade la herramienta al archivo de su categoría (la que indica su `category`); una categoría nueva lleva su propio archivo. Una prueba (`catalog.test.ts`) falla si un archivo mezcla categorías o una categoría se reparte en varios, porque el archivo es la unidad de carga.

```ts
// src/tools/defs/mi-herramienta.ts
import type { ToolDef } from '../types';
const tool: ToolDef = {
  id: 'reverse', name: 'Text Reverser', desc: 'Invierte un texto.',
  category: 'Texto', icon: '↔', sample: 'hola',
  options: [{ id: 'lines', label: 'Por líneas', type: 'checkbox', default: false }],
  run: (input, _extra, o) => (o.lines ? input.split('\n').map((l) => [...l].reverse().join('')).join('\n') : [...input].reverse().join('')),
};
export default tool;
```
Campos útiles: `secondLabel`/`secondSample` (segundo campo), `options` (selectores, números, casillas), `noInput` (herramientas solo con opciones), `view: 'html' | 'tree'` (vista previa o árbol), `fileInput` + `runFile` (archivos), `hint` y `tip`. Las librerías pesadas deben cargarse con `await import('...')` dentro de `run`.
Las categorías válidas están en `CATEGORY_ORDER`.

## Pruebas
```bash
npm test            # toda la batería (≈ 45 s): herramientas, librerías, interfaz, service worker, cabeceras y build real
npm run typecheck   # comprueba los tipos también en las pruebas
npm run format      # Prettier (formatea src, build y la configuración)
npm run gen:index   # regenera src/tools/index.generated.ts (con -- --check solo comprueba)
npm run e2e         # pruebas en navegador real con Playwright: Chromium, Firefox y WebKit (ver e2e/README.md; antes: npx playwright install)
npm run check       # lo mismo que ejecuta el CI: índice, formato, tipos, pruebas y build
```
El CI de GitHub Actions (`.github/workflows/ci.yml`) ejecuta esos cuatro pasos en cada push y pull request; Dependabot propone las actualizaciones de dependencias.
- `src/tools/__tests__`: lógica de las herramientas (una prueba ejecuta la muestra de **todas**) y `robustness.test.ts`: errores comprensibles con entradas muy anidadas y un presupuesto de tiempo para **todas** las herramientas con entradas hostiles de 300 KB.
- `src/lib/__tests__`: búsqueda, detección del portapapeles, historial, snippets, exportación, atajos, privacidad y rendimiento frente a entradas adversarias (regex sin retroceso catastrófico).
- `src/App.ui.test.tsx`: interfaz completa con jsdom y Testing Library (paleta, atajos, historial, snippets, exportación, portapapeles, ajustes, avisos de actualización y accesibilidad).
- `build/`: el service worker se ejecuta contra una caché simulada; una prueba hace el **build real de Vite** en memoria para comprobar que `sw.js` lista exactamente los archivos que existen, que el trozo de entrada respeta su presupuesto de tamaño (`ENTRY_BUDGET`) y que nada referencia CDNs ni servidores de fuentes; y `headers.test.ts` interpreta `public/_headers` como lo hace Cloudflare y valida la CSP.
Las pruebas de navegador real (`e2e/`, Playwright: carga diferida, modo sin conexión, Workers, accesibilidad con axe-core, cero peticiones externas y los paquetes sin conexión) corren en el CI en Chromium, Firefox y WebKit; Firefox y WebKit informan sin bloquear hasta confirmar que pasan. No hay pruebas visuales (capturas): revisa el aspecto tras desplegar.

## Catálogo
126 utilidades en 12 categorías. Casi todas funcionan en el navegador sin enviar datos (la excepción es el probador de API).

- **JSON, XML y YAML (10):** JSON Formatter/Validator, JSON Viewer, JSON Diff, JSON Schema, JSONPath, CSV↔JSON, XML↔JSON, XML Formatter, YAML Formatter, YAML↔JSON.
- **Codificación (6):** Base64, URL, HTML Entities, Unicode, Punycode, Gzip/Deflate Inspector.
- **Seguridad (9):** JWT, Hash (MD5/SHA), Hash Checker, HMAC, Password Strength, RSA Key Generator, AES Encrypt/Decrypt, SSH Key Inspector, Certificate Inspector (X.509).
- **Generadores (7):** UUID v4/v7, Password, Fake Data, Lorem Ipsum, Random Number, QR (Wi-Fi, URL…), Código de barras.
- **Texto (15):** Counter, Sorter, Duplicate Remover, Line Breaks, Whitespace, Reverser, Slug, String Escape, Extractor, Regex, Regex Library, Text Diff, Case Converter, Markdown Preview, HTML→Markdown.
- **Fecha y hora (10):** Timestamp, Cron, Cron Builder, Date Calculator, Date Difference, Timezone, ISO 8601, Unix Time Now, Working Days, Leap Year.
- **Conversión y cálculo (11):** Scientific Calculator, Number Base, Text↔Hex/Binary, Byte, Percentage, Unit, CSS Units, Aspect Ratio, DPI/PPI, Data Transfer, Color Temperature.
- **HTML, CSS y JS (16):** HTML/CSS Formatter, Code Formatter (Prettier), JS Minifier (Terser), CSS Minifier, HTML Validator, HTML Preview, JavaScript Playground, Specificity, Selector Tester, SVG Optimizer, SVG Placeholder, SVG→Data URI, Image Base64, Data URI, Meta Tags.
- **Red y HTTP (12):** API Tester, HTTP Status, URL Parser, CIDR, Query String, IPv4/IPv6, IP Info, User-Agent, HTTP Headers, MIME, Puertos, DNS.
- **Diseño (10):** Gradient, Color Converter, Palette, Contrast, Box Shadow, Border Radius, Flexbox, Grid, CSS Filter, Favicon Generator (ZIP).
- **Bases de datos (10):** SQL Formatter, SQL Minifier, INSERT Generator, CREATE TABLE Generator, Test Data Generator, Connection String, **SQL Playground** (SQLite real), SQL to JSON, SQL to CSV, SQL Schema Viewer.
- **Git y desarrollo (10):** .gitignore, Cheat Sheet, Command Builder, Commit Builder, Git Diff Viewer, SemVer, Licencias, README, Changelog, package.json Inspector.

## Productividad
- **Búsqueda rápida (Ctrl/⌘ + K):** encuentra cualquier herramienta o acción escribiendo («guid» → UUID, «terser» → JS Minifier). Funciona sin tildes y con sinónimos en español e inglés (`src/lib/keywords.ts`).
- **Español e inglés:** el idioma se elige en Ajustes (por defecto español; al cambiarlo se recarga la página). El inglés cubre interfaz, herramientas, muestras, resultados y errores. Ver «Traducciones» más abajo.
- **Atajos:** con el foco fuera de un campo de texto: `?` ayuda · `/` buscador · `F` favorita · `H` historial · `S` snippets · `C` copiar resultado · `E` exportar · `V` pegar y sugerir herramienta · `T` tema · `,` ajustes. Con `Ctrl/⌘ + Enter` se ejecuta la herramienta desde cualquier campo. La lista vive en `src/lib/hotkeys.ts` (`SHORTCUTS`) y es la misma que muestra la ayuda.
- **Historial:** guarda entradas y opciones (no los resultados) de las últimas 100 ejecuciones, con filtro y borrado. Restaurar una entrada abre la herramienta con sus valores, sin ejecutarla.
- **Snippets:** guarda entradas que uses a menudo con su nombre; se pueden renombrar, exportar a un archivo `.json` e importar en otro equipo.
- **Exportar:** el resultado como archivo en su formato nativo (txt, html, svg…), JSON formateado, CSV (si es una tabla; protegido contra inyección de fórmulas) o «sesión completa» con la entrada y las opciones.
- **Portapapeles:** botones «Pegar» en cada campo, «Copiar como» (bloque Markdown, cadena JSON, entrada) y «Pegar y sugerir herramienta», que detecta el contenido (JSON, JWT, SQL, cron, CSV, IP…) y propone dónde abrirlo. El portapapeles solo se lee cuando lo pides.
- **URL por herramienta:** `#json`, `#qr`… abren esa herramienta directamente (sirve para marcadores y para el botón Atrás).

## Privacidad de los datos locales
Lo único que se guarda (en `localStorage`, en este dispositivo y sin cifrar) son: tus favoritas, las herramientas recientes, los ajustes, el historial y los snippets. **No se guardan nunca** las herramientas marcadas como sensibles (toda la categoría Seguridad, más el generador de contraseñas, las cadenas de conexión y las cabeceras HTTP) ni ningún contenido que parezca una credencial (JWT, claves privadas, `password=…`, tokens de GitHub/AWS/Slack, cabeceras `Authorization`, URLs con usuario y contraseña…). Para marcar una herramienta nueva como sensible usa `sensitive: true` en su definición. En *Ajustes* puedes desactivar el historial y borrar cada tipo de dato o todos a la vez.

## Uso sin conexión (PWA)
La app es instalable (manifiesto e iconos incluidos) y funciona sin conexión tras la primera visita. El service worker se genera en cada build (`build/sw-plugin.ts`): precachea el núcleo (HTML, JS de entrada, CSS, fuentes, iconos y las páginas del sandbox del Playground), guarda cada trozo diferido la primera vez que se usa y borra las cachés de versiones anteriores. Una versión nueva **no se activa por sorpresa**: aparece un aviso con el botón «Actualizar». En *Ajustes → Uso sin conexión → Paquetes opcionales* se eligen qué librerías grandes dejar guardadas (15 paquetes con su tamaño de descarga y de disco; todo son ≈ 1,4 MB de descarga y 4,9 MB en disco) y los elegidos se vuelven a descargar solos tras una actualización; «Preparar todo» baja todo de una vez. Los paquetes se definen en `build/offline-packages.ts` (un archivo opcional sin paquete rompe el test del build). El service worker solo se registra en el build de producción.

## Librerías y carga diferida
Las herramientas pesadas descargan su librería **solo la primera vez que se usan** (`await import(...)` dentro de `run`), así que no engordan la carga inicial: `yaml`, `jsonpath-plus`, `ajv`, `fast-xml-parser`, `papaparse`, `marked`, `turndown`, `diff`, `qrcode`, `jsbarcode`, `prettier`, `terser`, `svgo`, `fflate` y `sql-formatter`. Hay trozos grandes (plugin de TypeScript de Prettier ≈ 0,9 MB en disco, SVGO ≈ 0,6 MB) que solo se descargan si eliges esa opción. Por eso el modo offline de una herramienta pesada funciona solo tras haberla usado una vez con conexión, o tras guardar su paquete en Ajustes.

## Limitaciones y privacidad
La mayoría de operaciones se ejecutan localmente. El probador API contacta con un servidor remoto y puede verse limitado por CORS. JWT Decoder no verifica firmas. SQL Playground ejecuta SQLite (no PostgreSQL ni MySQL: hay diferencias de funciones y tipos) y no tiene FTS5. IP Address Info clasifica rangos reservados en local: no da geolocalización. Password Strength es orientativo (no usa diccionarios). El formato de AES Encrypt (`dtb1.…`) es propio y no es compatible con OpenSSL. HTML Validator no sustituye al validador oficial del W3C. Las fuentes (DM Sans, DM Mono y Manrope) están incluidas en la app (`src/assets/fonts`, licencia OFL): no se pide nada a Google Fonts. Un bucle infinito en JavaScript Playground o un documento enorme pueden congelar la pestaña salvo en las herramientas que corren en un Worker con tiempo máximo y «Cancelar» (Regex Tester, Code Formatter, JS Minifier, SVG Optimizer y Text Diff). Markdown Preview escapa el HTML y neutraliza enlaces `javascript:`/`data:` salvo que actives «Permitir HTML».

## Seguridad y cabeceras
`public/_headers` define, para Cloudflare Pages:

- **CSP estricta** en toda la app: sin scripts en línea ni de terceros (`script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'`), `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, fuentes solo propias. Más `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` y `COOP`.
- **`'unsafe-eval'`** está permitido por un único motivo: JSON Schema (Ajv) compila los esquemas con `new Function`. Si algún día se sustituye por un validador sin `eval`, se puede quitar. **`'wasm-unsafe-eval'`** permite compilar WebAssembly (SQLite) pero no evaluar texto como JavaScript.
- **Motor SQL** (SQL Playground, SQL to JSON/CSV, Schema Viewer): SQLite compilado a WASM (`sql.js`) en un **Worker** nuevo por ejecución, con tiempo máximo (por defecto 5 s; pasado ese tiempo se cierra el Worker y la página sigue respondiendo). Cada ejecución usa una base de datos nueva en memoria que se descarta. Límites: 64 MB de memoria (`hard_heap_limit`), tope de tamaño de la base (`max_page_count`), 1.000 sentencias, 500.000 caracteres. `ATTACH`, `VACUUM INTO` y los `PRAGMA` que cambian esos límites están bloqueados (una prueba demostró que sin ello un script podía quitarlos). El WASM (≈ 690 kB) se descarga la primera vez que se usa y queda en la caché del service worker.
- **`connect-src https:` y `localhost`**: el probador de API llama a la URL que escribas; es la única excepción a «nada sale del navegador» respecto al contenido que procesas. Aparte, el sitio mide las visitas con la analítica propia descrita arriba (y autorizada en la CSP). Las imágenes remotas (`img-src https:`) solo se cargan si tu propio HTML de la vista previa las incluye.
- **JavaScript Playground** no usa `srcdoc` (heredaría la CSP de la página y no podría ejecutar código): carga `sandbox/run.htm` (sin red) o `sandbox/run-net.htm` (con red) en un iframe, cada una con su propia CSP y la directiva `sandbox allow-scripts` (origen opaco: sin acceso a la app, cookies ni almacenamiento), y recibe el código por `postMessage`. El aislamiento se da en la cabecera y no con el atributo `sandbox` del iframe porque Chromium no pasa por el service worker las navegaciones de un iframe con ese atributo (sin conexión no cargaría). Si la página no está aislada, se niega a ejecutar nada. En `npm run dev`/`preview` el plugin de `build/headers.ts` aplica esas mismas cabeceras. Los `.htm` llevan esa extensión a propósito: Cloudflare redirige los `.html` a su versión sin extensión y la redirección rompería la regla y el service worker.
- **Caché:** `/assets/*` inmutable (nombres con huella) y `/sw.js` siempre revalidado.

Licencia de uso **no comercial** (estilo MIT): ver [`LICENSE`](LICENSE), que también se publica en `/legal/`.

## Traducciones

El texto fuente está en **español** y es la clave del diccionario `src/i18n/en.ts` (español → inglés):

```ts
import { pl, tr } from '../i18n/core';
tr('Texto en español');                        // es: igual · en: su traducción
tr('Hay {0} elementos en {1}', n, nombre);     // marcadores {0}, {1}… (deben coincidir en ambos idiomas)
pl(n, 'archivo', 'archivos');                  // singular/plural, sin número
```

- **Cualquier texto que vea la persona** (etiquetas, ayudas, errores, resultados, muestras) va dentro de `tr()`. **No** se traducen: `id`, `value`, `category`, `type`… ni las claves de lógica interna; las categorías y las vistas «Todas/Favoritos/Recientes» se traducen **solo al mostrarlas** (`tr(category)`).
- Añade la traducción en `src/i18n/en.ts`. `npm test` falla si falta una entrada, si sobra, si cambian los marcadores `{n}` o si una ficha o un resultado queda en español en el barrido en inglés.
- Las constantes de módulo pueden usar `tr()` (el idioma se fija antes de cargar la aplicación). Dentro de un Worker usa `../i18n/core` (nunca `../i18n`, que arrastraría el diccionario): la página le pasa el idioma y el diccionario con cada trabajo.
- El comportamiento no depende del idioma: no compares nunca con un texto traducido (usa los `id`).
