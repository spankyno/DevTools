# Cambios

## 1.8.2 — Dependencias
- `npm audit`: 3 avisos moderados (`css-what` vía `svgo`) → 0, con `overrides` de `css-what` ^8.1.0 (ver SECURITY.md). El CI audita las dependencias de producción (`--audit-level=high`).

## 1.8.1 — Revisión de seguridad
- **API Request Tester:** solo `http(s)`, tiempo máximo de 15 s, respuesta limitada a 2 MB (se cancela la descarga), sin credenciales, sin `Referer` y sin caché. Pruebas nuevas.
- **Cabeceras:** `Strict-Transport-Security`, `Cross-Origin-Resource-Policy: same-origin` (solo las imágenes OG son `cross-origin`), `X-Permitted-Cross-Domain-Policies` y `Permissions-Policy` ampliada.
- **`/.well-known/security.txt`** (RFC 9116, caduca el 2027-06-30: la prueba fallará a partir de entonces para recordar renovarlo) y **`SECURITY.md`** con el modelo de amenazas, el riesgo del script de analítica y la guía de endurecimiento del Worker.

## 1.8.0 — Acerca de, Privacidad y Licencia, pie de página y SEO

### Páginas nuevas
- **`/about/` — Acerca de:** stack tecnológico, características, privacidad, autor y contacto. Scrollytelling con CSS nativo (`animation-timeline: scroll()/view()`): capítulos con columna `sticky`, tarjetas que se atenúan al entrar y salir, parallax sutil en la portada y en los resplandores, barra de progreso de lectura y un hilo vertical que se rellena a medida que se avanza por el stack. Solo anima `opacity` y `transform`. **Respaldo** con `IntersectionObserver` si el navegador no soporta `animation-timeline`, y todo queda visible y quieto con «reducir movimiento». Traducida al inglés.
- **`/legal/` — Privacidad y Licencia:** publica `src/legal/PoliticaPrivacidad.md` (convertida a HTML al compilar; `marked` no llega al navegador) y el `LICENSE` de la raíz.
- **Imagen Open Graph** (`og-image.png`, 1200×630) en Open Graph y Twitter Cards (`summary_large_image`) de las tres páginas y, adaptada con `srcset` (480/768/1200 px en WebP), en «Acerca de».
- **Pie de página común** (`SiteFooter`): Acerca de · Blog · Aitor Hub · Contacto · Privacidad y Licencia + copyright. Sustituye al pie anterior de la aplicación.
- **Licencia:** el `LICENSE` pasa a ser la licencia de uso no comercial (antes MIT).

### Analítica propia, privacidad y CSP
- Script `tracker.js` (Worker de Cloudflare) en las tres páginas, con `async`. La CSP añade **únicamente** ese origen a `script-src`; los scripts en línea siguen prohibidos.
- Ajustes → Privacidad declara la medición de visitas y enlaza a la política. `e2e/privacy.spec.ts` ya no exige «cero peticiones externas», sino «solo el origen de la analítica y sin una petición por herramienta».

### SEO y rendimiento
- Título, descripción, canónica, `og:*`/`twitter:*`, `theme-color` por esquema, `robots`, `<noscript>` rastreable, **JSON-LD** (`WebSite`, `SoftwareApplication`, `Person`, `AboutPage`, `BreadcrumbList`), verificación de Google, `robots.txt` y `sitemap.xml`.
- **LCP:** `modulepreload` del trozo de la aplicación desde el HTML (se quita un escalón de la cascada main → idioma → App) y precarga de las fuentes principales; fondo inicial según el esquema de color (sin destello blanco).

### Service worker
- Cada página HTML guarda y sirve su propio archivo sin conexión (antes toda navegación se trataba como `index.html` y habría pisado la app con «Acerca de»). Los trozos de `About`/`Legal` entran en el núcleo.

### Pruebas (735 en total)
- `build/seo.test.ts` (metadatos, JSON-LD, imagen, sitemap, CSP), `src/about/About.test.tsx`, `src/legal/Legal.test.tsx`, caso nuevo en `build/sw.test.ts` y comprobaciones de las tres páginas y del `modulepreload` en `build/integration.test.ts` (que ahora identifica la entrada principal por nombre).
- **Pendiente de comprobar tras desplegar:** el comportamiento de `_redirects` y `_headers` en Cloudflare Pages (ver README) y las animaciones en navegador real: no hay navegador en el entorno de CI de esta fase.

## 1.7.0 — Inglés completo + `defs/` por categoría

### Idioma inglés (fase C)
- **Selector de idioma en Ajustes** (Español / English). **Por defecto siempre español** hasta que la persona elija: no se lee el idioma del navegador. El idioma se guarda en los ajustes y cambiarlo recarga la página (así todos los textos son coherentes y `tr()` es síncrona incluso en constantes de módulo). `<html lang>` se actualiza.
- **Se traduce todo lo que ve la persona:** interfaz, fichas de las 126 herramientas (nombre, descripción, opciones, ayudas), muestras de entrada, resultados, errores, avisos del validador HTML, motores en Workers (regex, Prettier, Terser, SVGO, diff y SQL), nombres de meses y días, fechas y números (`locale()`), referencias (HTTP, puertos, DNS, Git) y la lista de paquetes sin conexión.
- **Cómo funciona:** el texto fuente sigue en español y es la clave: `tr('Texto en español')` o `tr('Hay {0} elementos', n)`; `pl(n, 'archivo', 'archivos')` para plurales. El diccionario `src/i18n/en.ts` (≈ 2.500 entradas, 75 kB gzip) es un trozo perezoso que solo se descarga en inglés y es un paquete opcional del modo sin conexión («Interfaz en inglés»). `src/i18n/core.ts` (sin dependencias) se usa también dentro de los Workers, a los que la página pasa el idioma y el diccionario con cada trabajo.
- **Entrada de la aplicación:** `main.tsx` fija el idioma antes de importar `App` (la entrada baja de 333 a 223 kB y `App` pasa a un trozo aparte de 112 kB; total equivalente).
- **Analizadores bilingües:** *Meta Tags* y *README Generator* aceptan las claves en inglés (`title:`, `name:`…) además de las españolas (`titulo:`, `nombre:`).
- **Pruebas nuevas** (705 en total): paridad estricta entre cada `tr()`/`pl()` del código, el índice, las categorías y los paquetes ↔ el diccionario (falla si falta o sobra una entrada, o si cambian los marcadores `{n}`); barrido de las 123 herramientas ejecutables en español e inglés (mismo estado, mismas líneas, nada sin traducir, fichas sin palabras españolas); y la interfaz completa en inglés con jsdom (arranque, filtro por categoría, abrir y ejecutar una herramienta, ajustes).
- **Lecciones:** (1) un detector de «texto en español» por palabras vacías o por vocabulario se deja cadenas; lo que más rindió fue comparar con listas de frecuencia (`wordfreq`) y volcar los textos de todas las herramientas en inglés. (2) Un filtro para ignorar `Set.add('x')` también ignoraba la función local `add('…')` del validador HTML. (3) Los identificadores internos de vista («Todas», «Favoritos», «Recientes») y de categoría no se traducen: solo su etiqueta visible.

### `defs/` reorganizado: un archivo por categoría

Refactor sin cambios para el usuario: el catálogo es idéntico (126 herramientas, mismo orden, mismos metadatos; comprobado comparando el índice con el de la 1.6.4).
- **11 herramientas cambian de archivo** para que cada archivo de `src/tools/defs/` contenga una sola categoría: `html-entities`, `unicode` y `punycode` → `encoding.ts`; `password-strength` → `security.ts`; `lorem` y `random-number` → `generators.ts`; `css-minify`, `selector-tester` y `specificity` → `web.ts`; `gitignore` y `git-diff` → `dev-tools.ts`. Los ayudantes que solo usaban se movieron con ellas; los compartidos se copiaron (sin duplicar `clamp`).
- **Efecto medido (build real):** el trozo mayor, `text`, baja de 30,8 a 19,3 kB (12,4 → 7,8 kB gzip); el mayor pasa a ser `web` (31 kB). Entrada 333,1 → 333,2 kB (+0,05 kB, el nombre de archivo de cada ficha del índice).
- **Prueba nueva** en `catalog.test.ts`: un archivo = una categoría y una categoría = un archivo (comprobada con una mutación).
- **Lección:** al reescribir los imports, `import type { X }` pasó a `import { type X }`; con `verbatimModuleSyntax` eso **conserva** el import y metía `ssh` y `x509` (≈ 25 kB) en el trozo de `security`. Lo detectó la prueba del build (archivos sin paquete offline) y el aviso `INEFFECTIVE_DYNAMIC_IMPORT` de Rollup, no las pruebas funcionales. Los imports solo de tipo deben seguir siendo `import type { … }`.

## 1.6.4 — Fase B: paquetes del modo sin conexión (tamaño y elección)

### Qué ve el usuario
**Ajustes → Uso sin conexión → Paquetes opcionales.** Las librerías grandes (Prettier por lenguaje, Terser, SVGO, SQLite, Ajv, sql-formatter, YAML/XML/CSV, Markdown, QR…) se agrupan en **15 paquetes** con su nombre, las herramientas que los usan, el tamaño de **descarga** (comprimido) y el de **disco**, y su estado en texto (Guardado / Parcial / No guardado). Se marcan los que se quieren y «Aplicar» deja guardados exactamente esos: descarga lo que falta y libera lo que sobra. Antes solo existía «Preparar todo», que además avisaba de «varios MB».
- **Dato que corrige una creencia:** todo lo opcional son **4,9 MB en disco pero ≈ 1,4 MB de descarga** (Brotli, lo que sirve Cloudflare Pages); el plugin de TypeScript de Prettier, el archivo más grande, baja 269 kB. El texto de Ajustes ahora lo dice con la cifra real.
- **El resumen dice exactamente qué hará «Aplicar»** antes de pulsarlo («Se descargarán 1 archivo(s) (≈ 270 kB). Se quitarán 1 archivo(s) (160 kB en disco).») y el botón se desactiva si no hay cambios, o si hay que descargar y no hay conexión (quitar sí se puede sin red).
- **Los archivos compartidos se tratan bien:** el núcleo de Prettier lo usan sus seis paquetes de lenguaje; al quitar uno, ese archivo solo se borra si ningún otro paquete guardado lo necesita.
- **Los paquetes elegidos sobreviven a las actualizaciones:** al instalarse una versión nueva la caché empieza vacía; los paquetes que el usuario dejó guardados se vuelven a descargar solos y en silencio (solo descarga, nunca borra lo guardado por uso; se omite sin conexión o con el ahorro de datos activado, y entonces queda visible como pendiente en Ajustes). «Borrar todos mis datos» también olvida esta preferencia.
- **El mensaje de error sin conexión ahora sirve de algo:** si falta una librería, dice «déjala guardada antes en Ajustes → Uso sin conexión» en vez de solo «recarga la página».

### Cómo está hecho
- **`build/offline-packages.ts`:** define los paquetes y reparte los archivos del build (un archivo puede estar en varios). Los trozos de la app se reconocen por los módulos que contienen; los del Worker, por **nombres explícitos** que ahora les da `vite.config.ts` (`pkg-prettier-babel-HASH.js`, `pkg-terser-…`): con los nombres por defecto de Vite («main», «libesm»…) una actualización de una librería los habría cambiado en silencio.
- **Service worker:** el `sw.js` lleva los paquetes con el tamaño de cada archivo (en disco y estimación Brotli) y responde a dos mensajes nuevos, `PACKAGES_STATUS` y `SET_PACKAGES`. Este último rechaza una petición mal formada **sin vaciar la caché** (una lista inválida no se interpreta como «ninguno»), nunca toca el núcleo, es idempotente e ignora ids desconocidos informando de ellos.
- **Un archivo sin paquete rompe el test del build** (`build/integration.test.ts`) con el mensaje «clasifícalos en build/offline-packages.ts». Hubo cinco al principio (módulos comunes y utilidades SQL/Cron) y la comprobación los detectó. También hay un presupuesto del peso total opcional (disco < 5,6 MB, descarga < 1,7 MB).
- Entrada: 327,8 → **333,1 kB** (presupuesto 345 kB; margen restante ≈ 12 kB).

### Verificación
- **Cada uno de los 15 paquetes, guardado solo, deja funcionando sin conexión todas sus herramientas** (Chromium real, contexto nuevo por paquete, caché comprobada archivo a archivo: ni uno más ni uno menos). Incluye HTML de Prettier con CSS y JavaScript incrustados, y SQLite (WASM) sin red.
- **Mutaciones:** quitar `postcss` del paquete HTML y `estree` del de TypeScript hace fallar sus pruebas con el mensaje claro; restaurado, pasan.
- Controles: con solo YAML guardado, formatear TypeScript sin conexión da el mensaje que apunta a Ajustes; y desmarcar un paquete libera su espacio conservando lo que otro paquete guardado aún usa.
- **Accesibilidad de la sección nueva** (axe-core, claro y oscuro, escritorio y móvil): 0 infracciones graves; revisada además con capturas.
- Pruebas unitarias 644 → **694**: clasificación de paquetes (dependencias exactas de cada lenguaje de Prettier), protocolo del service worker (14 casos), utilidades de selección, resincronización del hook (no hace nada sin fijados, con todo completo, sin conexión o con ahorro de datos; solo una vez por sesión) y la interfaz de Ajustes (10 casos). Playwright: 47 → **69** en Chromium.

### Lecciones
- **Un test de «cobertura de clasificación» vale más que la clasificación:** que cada archivo opcional deba pertenecer a un paquete convierte «se me olvidó» en un fallo con instrucciones, y obliga a revisar cada librería nueva.
- **Medir antes de decidir qué mostrar:** el peso real de descarga (1,4 MB) era una tercera parte de lo que sugería el tamaño en disco (4,9 MB).
- **Las dependencias entre archivos solo se ven ejecutando:** HTML de Prettier necesita también los plugins de CSS y JavaScript; ninguna revisión de código lo habría confirmado, pero la prueba «solo este paquete, sin conexión» sí.
- Un fieldset deshabilitado no pone `disabled` en sus casillas (la propiedad refleja solo el atributo propio): las pruebas comprueban `:disabled`.

## 1.6.3 — Fase B: Playwright en el CI y accesibilidad (WCAG AA)

### Accesibilidad: lo que encontró axe-core y ya está corregido
Primer análisis automático de accesibilidad de la app (axe-core, WCAG 2.0/2.1 A y AA, 8 vistas y estados × tema claro y oscuro × escritorio y móvil): **2 793 nodos con contraste insuficiente y 3 reglas graves incumplidas**. Los más importantes, que ya eran fallos reales y no matices:
- **Modo claro: el texto del resultado era casi ilegible** (`#b9c9dd` sobre casi blanco: contraste 1,6:1). También los errores en rojo claro (2,3:1), el árbol JSON (cadenas 2,0:1, booleanos 2,4:1), el botón «Peligro» y el aviso amarillo (1,9:1). Ahora tienen colores propios para el tema claro (≥ 4,7:1 calculado sobre cada fondo real).
- **La barra lateral no tenía scroll:** su contenido necesita 918 px de alto, así que en cualquier ventana más baja (la mayoría de portátiles) las últimas categorías, la tarjeta de privacidad y la versión quedaban cortadas e inalcanzables. Ahora la barra se desplaza.
- **Colores «apagados» repetidos por toda la interfaz** (etiquetas, contadores, pie, versión, metadatos de las tarjetas, texto secundario: 3,6–4,3:1) pasan a dos variables nuevas (`--faint`, y `--muted` oscurecida en el tema claro) con ≥ 4,7:1 sobre todos los fondos.
- **El botón de búsqueda perdía su nombre accesible en móvil** (el texto se oculta). Su nombre ahora siempre incluye el texto visible («Buscar herramientas… Ctrl K», WCAG 2.5.3). Un primer arreglo mío lo empeoró (dejó el botón sin nombre en móvil, impacto crítico) y lo detectó la propia suite: ver «Lecciones».
- **La zona de resultado con scroll no se podía enfocar con teclado** (WCAG 2.1.1): ahora es una región con nombre «Resultado» y `tabindex=0`.
- **Escape no cerraba el menú lateral en móvil:** ahora sí.
- Tras las correcciones: **0 infracciones graves o críticas** en todos los estados analizados (se anotan las de impacto menor; no hay ninguna). Se comprobó con una mutación (quitar la regla del resultado en modo claro) que la suite falla con el contraste de 1,6:1.

### Playwright en el CI
- `@playwright/test` y `@axe-core/playwright` (solo desarrollo; `npm audit --omit=dev` no cambia). Sustituyen a los guiones provisionales de Puppeteer.
- **`e2e/serve.mjs`:** servidor sin dependencias que aplica `public/_headers` (CSP incluida) y la redirección SPA, como Cloudflare Pages. `vite preview` no aplica `_headers`, así que no servía para vigilar la CSP.
- **`e2e/helpers.ts`:** el `test` base hace fallar **cualquier** prueba ante una violación de CSP o una excepción no capturada de la página, y cuenta los Workers que la app crea y cierra (válido en cualquier navegador).
- **47 pruebas** (en Chromium; carga diferida y sin conexión 3, Workers 10, accesibilidad y comportamiento accesible 33, cero peticiones externas 1). La de «cero peticiones externas» abre y ejecuta 12 herramientas de todas las familias y comprueba que ninguna petición, tampoco las de los Workers y el service worker, sale del propio origen. El tiempo de espera del precache ya no es un `sleep`: se espera a que el service worker tenga el núcleo en caché.
- **CI:** tres trabajos (`e2e (chromium|firefox|webkit)`) con informe HTML y trazas como artefactos. **Chromium bloquea; Firefox y WebKit informan sin bloquear** hasta confirmar que pasan (ver «Limitaciones»).
- `npm run e2e` (los tres), `npm run e2e:chromium`, y `PW_CHROMIUM_PATH` para entornos sin descarga de navegadores. El formato (`format`, `format:check`) ahora también cubre `e2e/`.

### Pruebas unitarias (642 → 644)
- Interfaz: nombre accesible del buscador (contiene el texto visible), zona de resultado enfocable y con nombre, y Escape en el menú lateral (cierra, y no hace nada si está cerrado).

### Lecciones
- Un arreglo de accesibilidad puede introducir otro fallo peor si no se prueba en cada contexto: quitar el `aria-label` del buscador resolvió el aviso de escritorio y dejó el botón **sin nombre en móvil**. Por eso la suite analiza escritorio *y* móvil.
- Un elemento fuera de la ventana hace que axe calcule un fondo blanco falso: la pista era `elementFromPoint = undefined`, y llevó al fallo real de la barra lateral sin scroll.
- Las transiciones CSS a medias dan colores intermedios falsos: la suite espera a que `document.getAnimations()` esté vacío antes de analizar.

## 1.6.2 — Fase B: ejecución en Workers (Regex, Prettier, Terser, SVGO, diff)

### Qué cambia para quien usa la app
- **El Regex Tester ya no puede bloquear la pestaña.** Una expresión con retroceso catastrófico (p. ej. `(a+)+$` sobre 40 «a» y un «!») se cancela a los 10 s con un mensaje que explica la causa. Medido en Chromium: sin Worker, esa misma expresión con solo 27 «a» congelaba la pestaña 1,9 s; con Worker, durante los 10 s la pestaña respondió (hueco máximo entre latidos: 54 ms).
- **Botón «Cancelar»** mientras se ejecuta Regex Tester, Code Formatter, JS Minifier, SVG Optimizer o Text Diff. La cancelación se muestra como aviso neutro («Ejecución cancelada.»), no como error, no entra en el historial y libera la interfaz al instante aunque el motor tarde en morir.
- Cambiar de herramienta cancela lo que siga en marcha. Un fallo duro del motor (p. ej. un SVG con 60 000 niveles de anidamiento) queda contenido en el Worker y llega como un error legible.
- El Regex Tester detalla como máximo 5000 coincidencias (el recuento es completo) para que un patrón como `.` sobre un texto enorme no genere un resultado de millones de líneas.

### Cómo está hecho
- **Motores** (`src/tools/engines/*.engine.ts`): módulos puros, sin DOM, con el cálculo de cada herramienta (código movido, no reescrito). Solo los carga el Worker, así Prettier, Terser, SVGO y diff existen **una única vez** en el build (una prueba lo vigila) y no hay duplicados en la caché sin conexión.
- **Cliente genérico** `callEngine` (`src/tools/lib/engineclient.ts`) y **Worker genérico** (`engine.worker.ts`): un Worker nuevo por llamada, tiempo máximo de 10 s contado desde que se envía el trabajo (20 s de margen de arranque), cancelación por `AbortSignal`, y errores claros para tiempo agotado, caída del Worker, resultado ilegible y motor no disponible sin conexión. Se conservan el nombre y el mensaje del error original (`RangeError`, `SyntaxError`…) para que la interfaz los traduzca como antes.
- Sin `Worker` (pruebas en Node/jsdom) el motor se ejecuta en el propio proceso, de modo que **las pruebas existentes de estas cinco herramientas siguen validando la lógica sin tocarlas**.
- `ToolDef` gana `cancelable` y `run(input, extra, opts, ctx?)` con `ctx.signal`. Para añadir otra herramienta pesada: crear `src/tools/engines/<nombre>.engine.ts`, añadir el nombre a `EngineName` y llamar a `callEngine` desde `run` (la prueba de contrato comprueba que cada motor existe, exporta una función y no usa el DOM).
- **Sin conexión:** el Worker y el motor `regex` (sin librerías) van en el núcleo del service worker, así que el Regex Tester sigue funcionando nada más instalar, como antes. Los motores con librería diferida conservan su comportamiento anterior (sin conexión tras usarlos una vez o con «Descargar todo»). Entrada: 327,2 → 327,5 kB.
- **Verificado en Chromium real** (nuevo `e2e/`, `npm run e2e`, 29 + 5 comprobaciones): ReDoS, «Cancelar», cierre del Worker al cambiar de herramienta, los cinco motores con su muestra (la primera ejecución tarda 137–534 ms; las siguientes, 17–32 ms con la caché caliente), un fallo duro de SVGO, Regex y diff sin conexión, y cero violaciones de CSP. También cierra lo que quedó pendiente en 1.6.1: la carga diferida de definiciones y el modo sin conexión funcionan en navegador real.

### Pruebas (611 → 642)
- Cliente de motores con un `Worker` simulado (17): envío tras «ready», un Worker por llamada, tiempo máximo (configurable y contado desde el envío), arranque lento, cancelación (también con la señal ya cancelada y sin escuchas colgadas), errores con su tipo, caída del Worker, resultado ilegible, mensajes tardíos, y la ruta sin Worker.
- Motores (8): contrato (uno por nombre, función por defecto, sin DOM), regex (grupos, nombrados, tope de 5000, coincidencias vacías), diff y salida exacta de Prettier/Terser/SVGO.
- Workspace (6): «Cancelar» solo aparece mientras corre y solo si la herramienta es cancelable, la cancelación no es un error ni entra en el historial, desmontar aborta, y el resultado de una ejecución cancelada no pisa a la siguiente (incluso si la herramienta ignora la señal).
- Build: el Worker y el motor regex son núcleo, los demás no; ninguna librería pesada duplicada entre la app y el Worker; el Worker no importa estáticamente otros archivos.

### Hallazgos
- Un Worker **ocupado** (regex catastrófica) tarda ≈ 2 s en morir tras `terminate()` en Chromium (el motor de regex de V8 solo atiende la interrupción de vez en cuando). La pestaña no se resiente y no hay fuga, pero si se encadenan cancelaciones y ejecuciones puede haber brevemente más de un hilo ocupado.
- En una carrera de tiempos la regex puede terminar justo al cancelar: el resultado tardío se ignora por identificador de ejecución.

## 1.6.1 — Cierra la fase A (Certificate Inspector) y arranca la fase B (definiciones diferidas) · 125 → 126 herramientas

### Certificate Inspector (X.509) — nueva (Seguridad)
- Analiza certificados **públicos** en PEM (uno o una cadena completa, también la salida de `openssl x509 -text`), DER en Base64 o hexadecimal. **Analizador DER propio**, sin dependencias, cargado bajo demanda (28 kB que solo se descargan al usarlo).
- Muestra sujeto, emisor (autofirmado), serie, versión, validez con **estado respecto a hoy** (vigente, días que quedan, caducado, aún no válido), clave pública (RSA, ECDSA con su curva, Ed25519, Ed448, DSA), firma, CA y profundidad, uso de la clave y uso ampliado, nombres alternativos (DNS, IPv4/IPv6, correo, URI), SKI/AKI, CRL, OCSP, AIA, políticas (DV/OV/EV), OCSP must-staple, SCT de Certificate Transparency, extensiones críticas, huellas SHA-256 y SHA-1 (las de `openssl x509 -fingerprint`) y el **pin SPKI** (HPKP/pinning).
- **Cadenas:** comprueba que cada certificado encadene con el siguiente por nombre y por AKI/SKI, y avisa si el emisor no es una CA. No verifica firmas ni confianza (lo dice en pantalla).
- **Avisos:** RSA < 2048 bits, exponente pequeño, firma MD5/SHA-1, validez > 398 días (TLS público desde sept. 2020), sin `subjectAltName`, CA sin `keyCertSign` o sin `basicConstraints` crítica, autofirmado, extensiones duplicadas, algoritmo de cabecera ≠ cuerpo.
- **Privacidad:** rechaza claves privadas (PKCS#8, RSA, EC, cifradas, OpenSSH, PuTTY) **sin repetir nada de su contenido**, incluso si vienen junto a un certificado (`fullchain` + clave); también CSR y otros PEM con un mensaje que explica qué hacer. Herramienta sensible: nunca va al historial ni a snippets.
- El portapapeles inteligente sugiere la herramienta al pegar un certificado PEM.

### Fase B: definiciones diferidas (el trozo de entrada baja un 40 %)
- **Entrada: 543,6 kB → 326,7 kB** (gzip ≈ 105 kB). Antes, el código, las muestras y los consejos de las 126 herramientas viajaban siempre en la entrada; ahora solo va un **índice ligero** (`src/tools/index.generated.ts`: id, nombre, descripción, categoría, icono) y cada herramienta se carga al abrirla (`loadTool`, un trozo por archivo de `src/tools/defs/`).
- **Sin conexión sigue funcionando todo:** los 12 trozos de definiciones forman parte del *núcleo* precacheado por el service worker (no pesan en la primera carga, pero se guardan en la instalación). Una prueba del build lo comprueba.
- La cabecera de la herramienta (nombre, descripción, favorito, «Privada») sale del índice y es idéntica mientras carga: sin saltos de diseño. Si la carga falla (p. ej. trozo no disponible sin conexión) hay un mensaje claro con «Reintentar». Las tarjetas precargan la herramienta al pasar el ratón o recibir el foco.
- **Generador del índice:** `npm run gen:index` (lo ejecutan solos `predev` y `prebuild`; `-- --check` falla si está desactualizado y lo usa el CI). Carga las definiciones con el propio Vite, así que el índice no puede discrepar del código real. `registry.ts` (versión ansiosa) queda solo para pruebas y generador; una prueba impide que la interfaz lo vuelva a importar.
- `ENTRY_BUDGET` **550 kB → 345 kB**: un tope pegado a la cifra real convierte cualquier regresión en un fallo inmediato.

### Pruebas (550 → 611)
- **Certificados (48):** 15 certificados generados con la librería `cryptography` de Python (cadena raíz P-384 → intermedia P-256 → hoja con SAN, AIA, CRL, políticas y must-staple; RSA 2048/4096, P-521, Ed25519, Ed448, nombres UTF-8 con ñ y japonés, fechas de 1999 y 2051, serie con bit alto, CA incoherente, caducado, futuro, validez larga) y con `openssl` (RSA 1024 + SHA-1; v1 sin extensiones). Subject, emisor, serie, fechas, SAN, firma y huellas SHA-256/SHA-1/SPKI se comparan con lo que calculó Python; las huellas SHA-256 se cruzaron además con `openssl x509 -fingerprint` (0 diferencias en 15). El reloj se fija al instante de generación para que el estado (vigente/caducado) no dependa del día en que se ejecute la prueba.
- **Robustez:** 810 mutaciones reproducibles de certificados válidos (bytes cambiados, truncados) → cada una da un resultado o un error en español; ninguna produce un error interno (`undefined`, `TypeError`…). Longitud interna falsa de 4 GB, longitud indefinida, datos de más, Base64 inválido, 300 KB de basura (< 3 s).
- **Carga diferida (12):** índice idéntico a las definiciones (mismo orden y datos), cada herramienta apunta al archivo que la contiene, las 126 se cargan y coinciden, caché, `useTool` (carga, parpadeo, respuesta tardía descartada, fallo y reintento), clasificación del service worker (incluye rutas de Windows y falsos positivos), y que la entrada no contiene las muestras pero los trozos sí. Se comprobó con mutaciones que las pruebas fallan cuando el índice queda obsoleto o la interfaz importa el registro ansioso.
- Las pruebas de interfaz esperan ahora a que la herramienta termine de cargar (`aria-busy`) en lugar de asumirlo.

### Hallazgos
- Con la base de avisos actual, `npm audit --omit=dev` da **3 avisos moderados** (`svgo → css-select → css-what`, selectores anidados que desbordan la pila). No vienen de este cambio (el `package-lock.json` es idéntico) y el arreglo que propone npm degrada svgo a la 3.x, así que no se aplica; ver la hoja de ruta.
- `cryptography` 50 ya no firma con SHA-1: los vectores débiles salen de `openssl`.

## 1.6.0 — Fase A, segundo bloque: SQL real (122 → 125 herramientas)

### SQL Playground real
- **SQL Playground** deja de ser una demostración: ejecuta SQLite (sql.js, WASM; SQLite 3.54 con JSON, funciones de ventana, CTE recursivos y `RETURNING`) en un **Worker** nuevo por ejecución, con tiempo máximo configurable. Una consulta infinita se cancela con un mensaje claro y la página no se congela (comprobado en Chromium: 42 latidos del hilo principal en 2 s). Resultado en tablas, JSON o CSV.
- **SQL to JSON** y **SQL to CSV** (RFC 4180, separador a elegir, protección opcional contra inyección de fórmulas): exportan la última consulta. Si el resultado supera «Máx. filas» fallan en lugar de recortar en silencio. BLOB en base64 (JSON) o hexadecimal (CSV); enteros mayores de 2^53 exactos.
- **SQL Schema Viewer**: tablas, vistas, disparadores, columnas (tipo, PK, NOT NULL, DEFAULT, generadas), claves foráneas (resolviendo las implícitas), índices y relaciones, en texto o como diagrama **Mermaid** (`erDiagram`). Lo lee SQLite mediante PRAGMA, no un analizador aproximado.
- Los errores nombran la sentencia que falló, también los de preparación (tabla o columna inexistente, sintaxis), donde SQLite no entrega la sentencia.

### Seguridad del motor
- Memoria acotada a 64 MB (`hard_heap_limit`: un `randomblob(900000000)` da «out of memory» en vez de tumbar el motor) y tamaño de la base acotado (`max_page_count`: «database or disk is full»).
- **Hallazgo de las pruebas:** un script podía subir `max_page_count` y poner `hard_heap_limit = 0` e insertar 30 millones de filas. Ahora `ATTACH`, `DETACH`, `VACUUM INTO` y los `PRAGMA` que cambian los límites se bloquean.
- CSP: añadido `'wasm-unsafe-eval'` (compilar WebAssembly; no permite evaluar texto como JavaScript). Pruebas de cabeceras actualizadas.

### Pruebas (486 → 550)
- 26 consultas (agregados, ventanas, CTE recursivos, JSON, fechas, aritmética y NULL, enteros de 64 bits, BLOB, `RETURNING`…) con resultado **idéntico al del SQLite de Python 3.45** (otro build de SQLite).
- Esquema comparado con lo que leen los mismos PRAGMA en Python en 5 esquemas (claves compuestas, `WITHOUT ROWID`, `STRICT`, columnas generadas, índices parciales, nombres con espacios y ñ, FK a tablas inexistentes, script con error a medias).
- Mermaid validado con el **parser real de Mermaid** (7 esquemas, nombres raros, más un control negativo). JSON y CSV (tres separadores) parseados con `json` y `csv` de Python: 0 diferencias con los datos del `sqlite3` de Python, con saltos de línea, comillas, emoji, BLOB y NULL.
- Recorrido en Chromium real (17 comprobaciones): Worker, consulta infinita, bloqueos, memoria, **modo sin conexión** (Worker y WASM desde la caché del service worker), sin violaciones de CSP ni peticiones externas.

### Mantenimiento
- Eliminado `src/tools.ts`: resto del catálogo de la v1.0 que ningún archivo importaba (comprobado con tipos, pruebas y build).
- El camino de ejecución sin Worker (solo pruebas en Node) no se empaqueta: ahorra 56 kB de código muerto en el navegador.
- `ENTRY_BUDGET` 540 → 550 kB: el trozo de entrada llega a 539 kB porque todas las definiciones viven en él. **No volver a subirlo sin cargar las definiciones bajo demanda** (fase B).

## 1.5.0 — Fase A, primer bloque: cerrar el catálogo (117 → 122 herramientas)

### Nuevas herramientas
- **SSH Key Inspector** (Seguridad): tipo, tamaño, huellas SHA-256 y MD5 (las de `ssh-keygen -lf`), opciones de `authorized_keys`, formato RFC 4716 y avisos (RSA corta, exponente raro, DSA obsoleto, tipo falsificado). **Rechaza claves privadas** sin procesarlas ni repetirlas en el mensaje.
- **Gzip / Deflate Inspector** (Codificación): cabecera gzip (nombre, fecha, SO, extra), zlib y deflate crudo, comprobación de CRC-32/Adler-32/ISIZE, vista previa del contenido (texto o volcado hexadecimal), entrada por Base64, hexadecimal o archivo, y modo «comprimir». Tope de 8 MB de salida contra bombas de descompresión; si el descompresor del navegador rechaza un CRC falso, recupera los datos con `fflate` para mostrar la diferencia. Brotli si el navegador lo soporta.
- **Cron Expression Builder** (Fecha y hora): construye la expresión desde la frecuencia, la explica, da las variantes Quartz/Spring y AWS EventBridge, avisa de casos engañosos (día 31, 30 de febrero, intervalos que no dividen 60) y calcula las próximas ejecuciones.
- **Scientific Calculator** (Conversión y cálculo): analizador propio, sin `eval`; 40 funciones, constantes, variables, `ans`, factorial, multiplicación implícita, grados/radianes y cifras significativas. Errores por línea sin detener las demás.
- **Regex Library** (Texto): 22 patrones habituales (correo, URL, IPv4, UUID, semver, DNI/NIE, IBAN…) con ejemplos que sí y que no encajan. Sustituye al «Regex Generator» del catálogo original.
- El portapapeles inteligente sugiere SSH Key y Gzip al pegar una clave pública o datos gzip.

### Corregido
- Patrón de «espacios al final de línea» (`[ \t]+$`): coste cuadrático (3,6 s con 50 KB). La biblioteca incluye la versión lineal, y una prueba comprueba que **ningún** patrón sufre retroceso catastrófico.

### Pruebas (312 → 486)
- Todos los vectores de referencia se generan con herramientas **independientes** de este código: claves SSH reales de la librería `cryptography` de Python con huellas calculadas con `hashlib`; archivos gzip/zlib/deflate construidos a mano, con `zlib`, con el módulo `gzip` de Python y con la utilidad `gzip` del sistema; 72 expresiones de la calculadora evaluadas con el módulo `math`; próximas ejecuciones de 13 expresiones cron contra una simulación minuto a minuto (que de paso valida el motor de Cron Helper); y los 22 patrones regex contrastados con el motor `re` de Python.
- Recorrido en Chromium real de las cinco herramientas con la CSP de producción: sin violaciones ni peticiones externas.

### Rendimiento
- Las cinco herramientas cargan su código bajo demanda: el trozo de entrada pasa de 522 a 532 kB (sin ello habría pasado a 565 kB y habría roto el presupuesto de 540 kB).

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
