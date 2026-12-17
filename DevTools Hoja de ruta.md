# DevTools Toolbox – Hoja de ruta (revisión 11: v1.7.0 implementada · inglés completo · Image to Base64 ampliado descartado · fase D descartada)

Producción: https://devtools-dgh.pages.dev/

La **fase 0 (saneamiento) está hecha** y la **fase A está cerrada** (las 9 herramientas pendientes, con el Certificate Inspector en v1.6.1). La **fase B está iniciada**: las definiciones diferidas (lo más urgente) están hechas y bajan la entrada de 544 a 327 kB. La fase 0 se verificó así: instalación limpia con `npm ci`, formato, tipos, pruebas y build, más recorridos en Chromium real (CSP, fuentes, Playground, Worker SQL, modo sin conexión). El detalle de cambios está en `CHANGELOG.md`.

**Decisiones de la revisión 9 (alcance):**

1. **Fase C reducida a una sola cosa: añadir el inglés** (el español sigue siendo el idioma base). Encadenado de herramientas, workspace en IndexedDB, lotes y enlaces compartibles **quedan fuera**: no se hacen.
2. **Fase D (backend): no se hace.** Webhook Inspector y el proxy del API Tester quedan descartados.
3. **Herramientas nuevas:** *Image to Base64* (ya existe una base, ver sección 6 bis) y un **compresor de imágenes simple**.
4. **«Dividir la carga por categorías»:** la separación metadatos/lógica estaba hecha desde la v1.6.1 y, en la rev. 10, **`defs/` quedó reorganizado: un archivo por categoría** (✅ hecho y verificado, sección 6 bis-1).
5. **Decisiones de la rev. 10:** el inglés cubre **todo** (interfaz, fichas, errores *y* el texto de los resultados de las herramientas); el idioma por defecto es **siempre español hasta que la persona elija**.

## 1. Punto de partida (medido, no supuesto)

| Indicador | Valor |
|---|---|
| Versión / herramientas | 1.7.0 · 126 herramientas en 12 categorías · español e inglés |
| Pruebas | **694** unitarias/integración (24 archivos, ≈55 s; dos ejecuciones seguidas sin fallos) + **69 pruebas Playwright en Chromium 158 real** (carga diferida, Workers, accesibilidad axe-core, cero peticiones externas y los 15 paquetes sin conexión) que corren en el CI en los tres navegadores. Antes de la fase 0: 261 |
| CI | GitHub Actions (formato, tipos, pruebas, build) + Dependabot |
| Typecheck / build | Sin errores · build en ≈2 s |
| Auditoría npm (producción) | ⚠ **3 avisos moderados** (`svgo → css-select → css-what`; aparecieron al actualizarse la base de avisos, el `package-lock.json` no cambió). Ver hallazgo 3 |
| Trozo de entrada | **333 kB (108 kB gzip)**; presupuesto de 345 kB. Las definiciones se cargan al abrir cada herramienta y están en el precache del núcleo. Todo lo opcional del modo sin conexión: **4,9 MB en disco, ≈ 1,4 MB de descarga**, en 15 paquetes elegibles |
| Peso de `dist/` | 5,6 MB (el WASM de SQLite ≈ 690 kB, 340 kB comprimido) |
| Código de herramientas | 12 archivos por tema en `src/tools/defs/` (antes 25), formateados con Prettier |
| Peticiones a terceros | Ninguna al arrancar ni al usar las herramientas (salvo el API Tester, por diseño) |
## 2. Hallazgos de la revisión 1 y su estado

| Hallazgo | Estado |
|---|---|
| Text Extractor cuadrático (300 KB ≈ 46 s) | ✅ Corregido (≈ 1 ms) con prueba de regresión que falla con el código antiguo |
| Sin Web Workers (las herramientas bloquean la pestaña) | 🟡 El motor SQL ya corre en un Worker con tiempo máximo (probado: una consulta infinita se cancela y la página responde). Falta generalizarlo al resto de herramientas pesadas (fase B) |
| Errores técnicos con anidamiento extremo | ✅ Mensaje comprensible central (`src/lib/errors.ts`) |
| Google Fonts externo | ✅ Fuentes propias, precacheadas para el modo sin conexión |
| Sin cabeceras de seguridad | ✅ `public/_headers` con CSP estricta. ⚠️ **Falta comprobarlo ya desplegado** (ver «Pendiente tras el despliegue») |
| `public/sw.js` obsoleto | ✅ Eliminado |
| Líneas muy largas, sin formato, `defs/` por origen | ✅ Prettier + `.editorconfig`; 25 archivos → 12 |
| Sin CI, sin Dependabot, dependencias de desarrollo en `dependencies` | ✅ Hecho; `engines` y `.nvmrc` |
| Cinco herramientas sin prueba propia | ✅ Añadidas |

**Hallazgos nuevos que aparecieron al ejecutar la fase 0**

1. **La librería `yaml` podía cerrar el proceso entero** (falta de memoria al compilar una regex) con ≈ 900 niveles de anidamiento, a veces solo en el segundo intento. Se rechaza de antemano a partir de 400 niveles (`src/tools/lib/depth.ts`). Conviene revisar si otras librerías (Prettier, Terser, SVGO) tienen un fallo parecido: la fase B de Workers lo contendría por diseño (un fallo mata el Worker, no la pestaña).
2. **El service worker trataba los iframes como la app:** sin conexión devolvía el `index.html` y, con conexión, sobrescribía el `index.html` guardado. Corregido con prueba.
3. **Una CSP estricta rompe el JavaScript Playground**, porque un iframe `srcdoc` hereda la política de la página. Se rediseñó con páginas propias (`sandbox/run.htm`, `run-net.htm`) y su propia política.
4. **Chromium no pasa por el service worker las navegaciones de un iframe con atributo `sandbox`**, así que el Playground no cargaba sin conexión. El aislamiento se da ahora con la directiva CSP `sandbox` de la respuesta, y la página se niega a ejecutar si no está aislada.
5. **Cloudflare redirige los `.html` a su versión sin extensión**, lo que rompe tanto la regla de cabeceras como el service worker: por eso las páginas del sandbox son `.htm`.

3. **`npm audit` ya no da 0.** `svgo` 4.x depende de `css-select`/`css-what`, con avisos moderados (selectores muy anidados desbordan la pila; re-emisión de delimitadores). Solo se ve afectada la propia pestaña del usuario al optimizar un SVG que él mismo pega (autodenegación, no un vector remoto), y el envoltorio de Workers de la fase B lo contendría. `npm audit fix --force` propone **degradar svgo a la 3.x** (cambio incompatible): no se aplica. Acción: vigilar la versión nueva de svgo/css-what y limitar la profundidad del SVG de entrada, como se hizo con YAML.
4. **El registro ansioso era la causa del tope de tamaño.** Las 126 definiciones (muestras y consejos incluidos) viajaban siempre en la entrada. Se resolvió con un índice generado + `loadTool` (ver fase B). Riesgo nuevo y vigilado: que alguien vuelva a importar `tools/registry` desde la interfaz (una prueba lo impide) o deje el índice desactualizado (prueba y CI).

### Pendiente tras el despliegue (5 minutos)

Ejecutar los `curl` del README (sección «Publicar en Cloudflare Pages»): que `/sandbox/run.htm` devuelva **una sola** CSP que empiece por `sandbox allow-scripts`, sin redirección. Se probó con un servidor local que imita la semántica documentada de `_headers`, no con Cloudflare real.

### Brechas frente al catálogo (`AppFull.md`)

Descartados por decisión (rev. 9): Multi-tool, Batch Processing, Workspace y Webhook Inspector. Hechos desde la revisión 1: **Certificate Inspector (X.509)**, SQL real y derivados, SSH Key Inspector, Gzip/Brotli Inspector, Scientific Calculator, Cron Builder visual; el «Regex Generator» se sustituyó por la Regex Library.
## 3. Resumen de fases

| Fase | Objetivo | Esfuerzo | Versión |
|---|---|---|---|
| 0 | Saneamiento | ✅ hecho | 1.4.1 |
| A | Cerrar el catálogo (SQL real, certificados, gzip, calculadora) | ✅ hecha (9 de 9) | 1.5–1.6.1 |
| B | Robustez y rendimiento (Workers, entrada ligera, pruebas en navegador) | 🟡 entrada ligera, Workers, Playwright, accesibilidad y paquetes offline hechos; falta confirmar Firefox/WebKit en el CI (≈ 1 día) | 1.6.1–1.6.4 |
| C | **Solo idiomas: inglés completo** (interfaz, fichas, muestras, errores y resultados; español por defecto hasta elegir) | ✅ **hecha** (rev. 11) | 1.7.0 |
| D | ~~Backend opcional~~ **No se hace** | — | — |

Las fases B y C pueden solaparse. La A es independiente de ambas.
## 4. Fase 0 – Saneamiento ✅ (v1.4.1)

| Tarea | Resultado |
|---|---|
| Regex del extractor + prueba de regresión | ✅ 46 s → ≈ 1 ms |
| Prueba de rendimiento para **todas** las herramientas (300 KB) | ✅ `robustness.test.ts` (límite holgado de 6 s: detecta regresiones cuadráticas, no milisegundos) |
| Mensaje comprensible para el anidamiento excesivo | ✅ `friendlyError` + protección de profundidad en YAML |
| Fuentes autoalojadas | ✅ Subconjunto latino, 4 archivos ≈ 91 kB en el núcleo del service worker |
| `_headers` con CSP | ✅ Decisión: **se mantiene `'unsafe-eval'`** por Ajv (documentada). Alternativa futura: validador sin `eval` |
| Borrar `public/sw.js` | ✅ |
| Prettier + `.editorconfig` + reformateo | ✅ Un único paso mecánico |
| Reorganizar `defs/` | ✅ 12 archivos; catálogo idéntico (mismo conjunto y orden de 117 herramientas, comprobado) |
| CI, `.nvmrc`, `devDependencies`, Dependabot | ✅ |
| `ENTRY_BUDGET` 620 → 540 kB | ✅ |
| Pruebas de las 5 herramientas sin ellas | ✅ |

**Extras que surgieron:** reescritura del sandbox del Playground, corrección del service worker para iframes, comprobación de «cero peticiones a CDNs» en el test del build, metadatos con la URL pública y `id` del manifiesto.
## 5. Fase A – Cerrar el catálogo (v1.5–1.6.1) ✅

| Herramienta | Estado | Notas |
|---|---|---|
| SSH Key Inspector | ✅ v1.5.0 | Huellas verificadas con 10 claves reales (RSA, Ed25519, ECDSA, DSA) generadas con Python; rechaza claves privadas |
| Gzip/Deflate Inspector | ✅ v1.5.0 | gzip, zlib, deflate crudo y Brotli si el navegador lo soporta; tope de 8 MB; modo comprimir. Verificado con compresores independientes |
| Cron Expression Builder | ✅ v1.5.0 | Con variantes Quartz y AWS; verificado contra una simulación minuto a minuto |
| Scientific Calculator | ✅ v1.5.0 | Analizador propio sin `eval`; 72 expresiones contrastadas con `math` de Python |
| Regex Library (sustituye a «Regex Generator») | ✅ v1.5.0 | 22 patrones con ejemplos y prueba anti-retroceso catastrófico |
| SQL Playground real + SQL→JSON + SQL→CSV + Schema Viewer | ✅ v1.6.0 | SQLite 3.54 (sql.js, WASM) en un Worker nuevo por ejecución con tiempo máximo. Verificado contra el SQLite de Python (26 consultas idénticas), esquema contra los mismos PRAGMA en Python, Mermaid con el parser real de Mermaid y JSON/CSV con los parsers de Python. Límites: 64 MB, bloqueo de `ATTACH`/`VACUUM INTO`/`PRAGMA` de límites |
| **Certificate Inspector (X.509)** | ✅ v1.6.1 | Analizador DER propio (sin dependencias, 28 kB bajo demanda). PEM (uno o cadena), Base64 o hex; SAN, CA, uso de la clave, AIA/CRL/OCSP, políticas, must-staple, SCT, huellas SHA-256/SHA-1 y pin SPKI; estado de validez; encadenado por nombre y AKI/SKI (**no verifica firmas**); avisos (RSA corta, SHA-1/MD5, > 398 días, sin SAN, CA incoherente). Rechaza claves privadas sin repetirlas. Verificado con 15 certificados de `cryptography` y `openssl` (huellas cruzadas con `openssl x509 -fingerprint`, 0 diferencias) y 810 mutaciones de DER sin errores internos |

**Lecciones de los paquetes del modo sin conexión**

- **Clasificar es parte de la funcionalidad:** un archivo opcional sin paquete rompe el test del build con instrucciones; se detectaron cinco al empezar. Los nombres de los trozos del Worker se fijan en `vite.config.ts` porque con los de Vite («main», «libesm») una actualización los cambiaría sin avisar.
- **Las dependencias entre archivos solo se ven ejecutando:** «solo este paquete, sin conexión» para los 15 paquetes, con la caché comprobada archivo a archivo, y mutaciones que quitan una dependencia real (postcss de HTML, estree de TypeScript) y deben fallar.
- **Medir antes de mostrar:** 1,4 MB de descarga frente a 4,9 MB en disco. Mostrar solo el segundo habría asustado sin motivo; mostrar solo el primero habría ocultado el espacio.
- Una petición mal formada al service worker nunca debe interpretarse como «no quiero nada»: una lista inválida no vacía la caché.

**Lecciones de Playwright y accesibilidad**

- **La primera pasada de axe-core encontró fallos graves que ninguna prueba funcional podía ver:** texto de resultado casi invisible en modo claro (1,6:1), una barra lateral sin scroll que dejaba contenido inalcanzable en ventanas de menos de ~920 px, un botón sin nombre en móvil y una zona de scroll inaccesible al teclado. Un análisis de accesibilidad automático debe estar en el CI desde el principio, en **tema claro y oscuro, escritorio y móvil**: el tema por defecto del desarrollador oculta justo los fallos del otro.
- **Un arreglo puede empeorar otro contexto** (quitar un `aria-label` lo dejó sin nombre en móvil): probar cada estado, no solo la vista principal.
- Pistas de diagnóstico útiles: `elementFromPoint = undefined` (elemento fuera de la ventana, que axe pinta sobre fondo blanco) y `document.getAnimations()` (transiciones a medias dan colores falsos).
- Probar contra el **build servido con las cabeceras reales** (CSP incluida) y hacer que toda prueba falle ante cualquier violación de CSP convierte un fallo difícil de ver en uno que no se puede ignorar.
- Mutaciones: tanto la suite de Workers como la de accesibilidad se comprobaron rompiendo a propósito lo que vigilan.
- **No afirmar lo que no se ha podido ejecutar:** Firefox y WebKit están escritos y configurados pero sin resultado; por eso en el CI no bloquean todavía.

**Lecciones de la ejecución en Workers**

- **Mover el código al Worker no es lo mismo que empaquetarlo una vez.** Vite construye el Worker aparte: si la app seguía importando Prettier/Terser/SVGO en el hilo principal, cada librería habría quedado dos veces en el build y en la caché sin conexión. Los motores solo los importa el Worker, y el camino «sin Worker» (pruebas) usa una ruta en una variable con `@vite-ignore` para que no se empaquete. Una prueba del build comprueba que no hay duplicados.
- **Conservar el comportamiento sin conexión es parte del cambio:** el Regex Tester funcionaba inline; al pasarlo a un Worker había que meter el Worker y su motor en el núcleo del service worker, o habría dejado de funcionar tras instalar. Los motores con librería diferida mantienen su comportamiento anterior.
- **La cancelación no puede depender de que la herramienta coopere.** Una prueba mostró que, si el `run` ignoraba la señal, la interfaz seguía «ocupada» tras pulsar Cancelar: el workspace ahora compite contra la señal y descarta el resultado tardío por identificador de ejecución.
- **Medir antes de afirmar:** «Worker cerrado» no significa «hilo libre». Un Worker ocupado en una regex catastrófica tarda ≈ 2 s en morir tras `terminate()`. No hay fuga ni afecta a la pestaña, pero la prueba e2e inicial (que contaba Workers) fallaba por esa razón hasta que se entendió.
- Dejar el contrato de un motor en una prueba (un archivo por nombre, función por defecto, **sin DOM**) evita que el siguiente motor funcione en las pruebas de Node y falle solo en el Worker.

**Lecciones del Certificate Inspector y de las definiciones diferidas**

- Un parser que recibe bytes ajenos se prueba con **mutaciones reproducibles** además de con casos buenos: 810 variantes corruptas comprobaron que todo error sale en español y ninguno es un `TypeError` interno. Los límites de longitud se validan contra lo que queda del buffer (una longitud de 4 GB no reserva nada).
- Las pruebas que dependen de «ahora» (vigente/caducado) fijan el reloj al instante en que se generaron los vectores; si no, caducan solas.
- `cryptography` 50 ya no firma con SHA-1: los vectores débiles se generan con `openssl`. Conviene tener siempre **dos orígenes independientes**.
- Pasar a carga diferida cambia lo que las pruebas pueden asumir: un marcador de carga con el mismo nombre accesible que la herramienta hacía pasar `findByRole` demasiado pronto y producía fallos **intermitentes** (según el orden de ejecución). El marcador lleva `aria-busy` y los helpers esperan a que desaparezca.
- Sacar las definiciones de la entrada **no basta para el modo sin conexión**: sin precachearlas, una herramienta no abierta antes no funcionaría. Los trozos de `defs/` van en el núcleo del service worker (se descargan al instalar, no en la primera carga).
- Un índice generado necesita tres redes: generación automática en `predev`/`prebuild`, prueba de igualdad con las definiciones y comprobación en el CI. Se verificó con mutaciones que las dos pruebas fallan de verdad.

**Lecciones del bloque anterior**

- Los vectores de prueba deben venir de herramientas **independientes** del código (Python `cryptography`, `zlib`, `math`, `re`; `gzip` y `openssl` del sistema). Así aparecieron dos fallos reales que una prueba escrita «contra uno mismo» no habría visto: en la API de streams web `'deflate'` es zlib (el crudo es `'deflate-raw'`), y el descompresor nativo descarta los datos cuando falla el CRC.
- El patrón «espacios al final de línea» más habitual en internet (`[ \t]+$`) es **cuadrático**; la misma técnica del extractor (lookbehind inicial) lo arregla. La prueba de la biblioteca lo vigila para cualquier patrón nuevo.
- **El presupuesto de bundle funcionó:** cinco herramientas llevaron la entrada de 522 a 565 kB y el test lo frenó. Se resolvió cargando cada módulo bajo demanda (`await import(...)` dentro de `run`), con un coste final de +10 kB. **Regla para el resto de la fase A: toda herramienta nueva carga su lógica bajo demanda.** El margen restante (8 kB) se acaba pronto: la fase B de «definiciones diferidas» pasa a ser más urgente.
- **El Worker de SQL demostró un riesgo real:** sin filtrar los `PRAGMA`, un script subía `max_page_count`, ponía `hard_heap_limit = 0` e insertaba 30 millones de filas. Cualquier herramienta futura que ejecute código o consultas ajenas debe tener una prueba «de ataque» de este tipo **antes** de darla por buena.
- Los errores de SQLite al *preparar* una sentencia (tabla o columna inexistente, sintaxis) no traen la sentencia: hubo que reconstruirla desde la posición en el script. Los errores sin contexto son los más comunes y los que más molestan.
- Chromium no pasa por el service worker las navegaciones de iframes con `sandbox`, pero sí los Workers y el `fetch` del WASM: tras usar el motor una vez, funciona sin conexión.
- Las herramientas `live` (calculadora, biblioteca de regex) no tienen botón «Ejecutar»; las de entrada nula (Cron Builder) usan «Generar». Útil para el guion de Playwright de la fase B.

### Sin cambios

- **Brotli (comprimir):** no existe `CompressionStream('brotli')` en navegadores; el inspector solo lo descomprime si el navegador lo soporta, y lo dice si no.

## 6. Fase B – Robustez y rendimiento (v1.6.1–)

| Tarea | Detalle | Esfuerzo |
|---|---|---|
| **Ejecución en Workers** | ✅ v1.6.2 | Motores puros (`src/tools/engines/*.engine.ts`) + `callEngine` + Worker genérico: Worker nuevo por llamada, 10 s máx., «Cancelar», contención de fallos, fallback en proceso para las pruebas. Migrados: **Regex Tester** (ReDoS: se corta a los 10 s con la pestaña respondiendo), Code Formatter (Prettier), JS Minifier (Terser), SVG Optimizer (SVGO) y Text Diff. Verificado en Chromium real. Pendiente de esta línea: YAML (ya limitado a 400 niveles), JSON Schema, Markdown/Turndown (necesita DOM → no es candidato directo) y mover el motor SQL al mismo cliente | M |
| **Tamaño por paquete en el modo sin conexión** | ✅ v1.6.4 | 15 paquetes elegibles en Ajustes con tamaño de descarga y de disco, estado en texto y un resumen de lo que hará «Aplicar»; archivos compartidos entre paquetes; los elegidos se vuelven a bajar solos tras una actualización. `build/offline-packages.ts` + mensajes `PACKAGES_STATUS`/`SET_PACKAGES` del service worker. Probado paquete a paquete sin conexión en Chromium | M |
| **Definiciones diferidas** (separar metadatos y lógica) | ✅ v1.6.1 · ✅ **por categoría desde la rev. 10** (ver 6 bis-1) | Índice generado (`index.generated.ts`) + `loadTool` por archivo de `defs/`; entrada 544 → 327 kB; trozos en el precache del núcleo (offline intacto); cabecera común (`ToolHead`) sin saltos; precarga al pasar el ratón; reintento si falla. Pendiente de esta línea: medir con un visualizador qué más pesa en la entrada (React, lucide-react, marked) | M |
| **Pruebas en navegador real** | ✅ v1.6.3 (Chromium verificado) | Playwright (`@playwright/test`) con tres proyectos contra el build servido por `e2e/serve.mjs`, que aplica `public/_headers` (CSP incluida; `vite preview` no lo hace). Cada prueba falla ante una violación de CSP o una excepción de la página. 47 pruebas. En el CI, Chromium bloquea y Firefox/WebKit informan sin bloquear **hasta confirmar que pasan**. Quedan por portar los guiones de la fase 0 que aún no están: Playground con y sin red, aislamiento de los iframes y fallo cerrado del runner | M |
| **Prueba de «cero peticiones externas»** | ✅ v1.6.3 | `e2e/privacy.spec.ts`: abre y ejecuta 12 herramientas de todas las familias y comprueba que ninguna petición (página, Workers, service worker) sale del propio origen. La CSP es una segunda barrera independiente | S |
| Accesibilidad automática | `axe-core` en las pruebas de interfaz y Lighthouse CI (PWA, accesibilidad, rendimiento) | S–M |
| Tamaño del modo offline | Mostrar en Ajustes cuánto ocupa cada paquete (TypeScript, SVGO, SQL…) y permitir fijar solo los que se quieren | M |

## 6 bis. Rev. 9 – cargas por categoría y herramientas de imagen

### 6 bis-1. «Dividir la carga por categorías: separar metadatos y lógica» → ¿está hecho?

**La separación metadatos/lógica: sí, hecha (v1.6.1).** Comprobado en el código y en un build limpio de la 1.6.4:

- `src/tools/index.generated.ts` (generado por `scripts/gen-index.mjs`, vigilado por prueba y por `npm run gen:index -- --check` en el CI) contiene solo lo necesario para *listar*: `id`, `name`, `desc`, `category`, `icon`, `order`, `sensitive` y `file`. Va en el trozo de entrada.
- La lógica y todo lo demás (`sample`, `options`, `tip`, `hint`, `run`, `preview`…) está en `src/tools/defs/*.ts` y se carga con `loadTool(id)` al abrir la herramienta (`catalog.ts`, con `import.meta.glob`). `registry.ts` (la versión ansiosa) solo lo usan las pruebas y el generador; una prueba impide importarlo desde la interfaz.
- Hay un segundo nivel: las librerías pesadas (Prettier, Terser, SVGO, SQLite, Ajv, marked, papaparse, qrcode…) se cargan dentro de `run` y/o en Workers, de modo que abrir una herramienta no las trae todas.

**Medido en el build de la 1.6.4:** entrada **333,1 kB (106 kB gzip)**; trozos de definiciones de 16 a 31 kB (el mayor, `text`: 30,8 kB / 12,4 kB gzip; `web`: 26,9 kB; `dev-tools`, `json-xml-yaml`, `databases`, `dates`: ≈ 19–21 kB).

**Reorganización por categoría: ✅ hecha en la rev. 10.** Antes la unidad de carga era el archivo de `defs/` pero los archivos no coincidían con las categorías (Codificación repartida en 3 archivos, HTML, CSS y JS en 2; `text` mezclaba 5 categorías y abrir cualquiera de sus 21 herramientas bajaba 30,8 kB). Ahora **1 archivo = 1 categoría**:

| Archivo | Categoría | Herramientas |
|---|---|---|
| `json-xml-yaml` | JSON, XML y YAML | 10 |
| `encoding` | Codificación | 6 (+`html-entities`, `unicode`, `punycode`) |
| `security` | Seguridad | 9 (+`password-strength`) |
| `generators` | Generadores | 7 (+`lorem`, `random-number`) |
| `text` | Texto | 15 |
| `dates` | Fecha y hora | 10 |
| `convert` | Conversión y cálculo | 11 |
| `web` | HTML, CSS y JS | 16 (+`css-minify`, `selector-tester`, `specificity`) |
| `network` | Red y HTTP | 12 |
| `design` | Diseño | 10 |
| `databases` | Bases de datos | 10 |
| `dev-tools` | Git y desarrollo | 10 (+`gitignore`, `git-diff`) |

**Verificado:** mismos 126 ids en el mismo orden y metadatos idénticos al índice de la 1.6.4 (solo cambia `file`); `npm run gen:index -- --check`, Prettier, `tsc` y las **694 pruebas** en verde; prueba nueva (`catalog.test.ts`) que exige un archivo por categoría (comprobada con una mutación). **Medido (build real):** `text` 30,8 → 19,3 kB; trozo mayor ahora `web` (31 kB); entrada 333,15 → 333,20 kB. Efecto real modesto (como se anticipó: unos 10 kB por apertura), pero deja la unidad de carga alineada con la de traducción (sección 7).

**Una regresión que se coló y se cazó:** al reescribir los imports, `import type { SshKey }` pasó a `import { type SshKey }`; con `verbatimModuleSyntax` eso conserva el import y metía `ssh` y `x509` (≈ 25 kB) en el trozo de `security`. No lo vio ninguna prueba funcional: lo vio la prueba del build («archivos opcionales sin paquete») y el aviso `INEFFECTIVE_DYNAMIC_IMPORT` de Rollup. Regla: los imports de solo tipo siguen siendo `import type { … }`.

Sigue pendiente de la fase B: medir con un visualizador qué más pesa en la entrada (React, lucide-react, marked).

### 6 bis-2. Herramientas de imagen (rev. 11)

- **Image to Base64 ampliado: descartado, no se hace.** `image-tool` («Image Base64 & Dimensions») queda como está.
- **Compresor de imágenes simple:** **no se implementa en la 1.7.0** (la entrega se limita a la fase C). Sigue descrito en la rev. 9 (herramienta nueva `image-compress`, canvas, JPEG/WebP, redimensionado; prueba Playwright obligatoria por ser `browserOnly`) por si se retoma; **pendiente de decisión**.

## 7. Fase C – Inglés completo ✅ (v1.7.0, rev. 11)

**Decisiones aplicadas:** se traduce **todo**; el idioma por defecto es **siempre español hasta que la persona elija** (no se lee `navigator.language`); `defs/` por categoría (ya hecho). Quedan fuera, y no se hacen, encadenado, workspace, lotes y enlaces compartibles.

**Cómo está resuelto**

| Pieza | Solución |
|---|---|
| Texto | El español es la clave: `tr('texto')`, `tr('{0} elementos', n)`, `pl(n, 'uno', 'varios')`. Diccionario `src/i18n/en.ts` (**2.486 entradas**, 205 kB / **75 kB gzip**, trozo perezoso + paquete opcional sin conexión «Interfaz en inglés») |
| Cuándo se fija | Al arrancar (`main.tsx` espera al idioma y luego importa `App`); cambiarlo en Ajustes **recarga la página**, así `tr()` es síncrona también en constantes de módulo. Entrada 333 → **223 kB** + `App` 112 kB (equivalente) |
| Workers | `src/i18n/core.ts` (sin dependencias); la página pasa idioma y diccionario con cada trabajo (regex, Prettier, Terser, SVGO, diff, SQL). Un solo trozo `en` en el build |
| Datos | Muestras de entrada, ejemplos DNS/Git, tipos de licencia y valores por defecto traducidos; *Meta Tags* y *README* aceptan claves en inglés y en español |
| Fechas y números | `locale()` (`es-ES` / `en-US`) en vez de `'es-ES'` fijo |

**Verificado (todo en este entorno):** `npm run check` completo — índice al día, Prettier, `tsc`, **705 pruebas** y build (presupuestos y clasificación de paquetes sin conexión incluidos). Pruebas nuevas: paridad estricta `tr()`/`pl()` ↔ diccionario y marcadores `{n}` (comprobada quitando una entrada a propósito); barrido de las 123 herramientas ejecutables en español e inglés (mismo estado, mismas líneas, nada sin traducir, fichas sin palabras españolas); interfaz completa en inglés con jsdom (arranque, filtro por categoría, abrir y ejecutar una herramienta, selector de idioma).

**Lo que NO se ha podido verificar:** no hay navegador en este entorno, así que **el build no se ha probado en un navegador real** ni se ha ejecutado Playwright (ni hay prueba e2e en inglés). Conviene un recorrido manual en inglés (sobre todo el cambio de idioma con recarga, el modo sin conexión con el paquete `lang-en` y los Workers) antes de publicar.

**Límites conocidos**
- La calidad de la traducción es mía y no ha pasado por una persona nativa: revisar el tono de las ayudas largas.
- Se detectaron cadenas sin envolver con cuatro técnicas distintas (palabras vacías, vocabulario, listas de frecuencia y volcado de resultados); lo que escapó a las cuatro seguirá en español. La prueba de barrido es una red, no una prueba de completitud.
- No se traducen a propósito: datos de ejemplo (nombres propios, `ejemplo.es` de la biblioteca de regex, el certificado X.509 de prueba), palabras clave de búsqueda (son bilingües), `index.html` y el manifiesto (estáticos, en español), `README` (con una sección «Traducciones» para quien contribuya).
- Una cadena nueva en el código obliga a añadir su entrada en `en.ts` (la prueba lo exige).

## 8. Fase D – Backend: no se hace

**Decisión de la rev. 9: no hacerla.** Se retiran del catálogo objetivo el **Webhook Inspector** (no tiene alternativa sin backend) y cualquier proxy abierto para el API Tester. Consecuencias que conviene dejar escritas:

- El **API Tester** sigue llamando desde el navegador y seguirá limitado por CORS; mantener el aviso en su `hint`.
- Se mantiene el principio «nada sale del navegador» (salvo el API Tester, por diseño), lo que simplifica la privacidad y el despliegue (solo estático, Cloudflare Pages).
- Si algún día cambia la decisión, se reabre con el diseño anterior (Cloudflare Worker, límites de uso, sin guardar peticiones). No hay trabajo preparatorio pendiente.

## 9. Calendario orientativo (tiempo parcial)

| Semana | Contenido |
|---|---|
| 0 | Comprobar las cabeceras ya desplegadas (los `curl` del README) |
| 1 | ✅ Fase A: Certificate Inspector (y cerrar la fase) |
| 2 | Fase B: ✅ definiciones diferidas · ✅ envoltorio genérico de Workers |
| 3–4 | Fase B: ✅ Playwright en el CI y accesibilidad (axe-core) · pendiente: confirmar Firefox/WebKit en el CI y quitar `continue-on-error` |
| 5 | Fase B: ✅ tamaño por paquete en modo offline |
| 6 | ~~v1.6.5: Image to Base64 ampliado + compresor~~ → ampliado descartado; compresor sin implementar (pendiente de decisión) |
| 7+ | ✅ **v1.7.0 (fase C): inglés completo** (rev. 11) |

Publicar cada herramienta al terminarla, no al final de la fase.

## 10. Definición de «herramienta terminada» (ampliada)

- Funciona sin conexión y sin enviar datos fuera del navegador (salvo el API Tester).
- Muestra inicial, copiar, exportar y mensajes de error claros (sin trazas técnicas).
- Al menos una prueba con entrada y salida esperada.
- **Pasa la prueba de rendimiento genérica (entrada de 300 KB sin bloquear >1 s o ejecutándose en un Worker).**
- Aparece en el buscador, con la categoría y las palabras clave correctas.
- Se ve bien en móvil y no introduce fallos de accesibilidad automáticos.
- Si maneja datos sensibles, `sensitive: true` y nunca va a historial ni snippets.

## 11. Riesgos

- **Cabeceras sin probar en Cloudflare real:** la semántica (orden, suma con coma, `!`) se verificó contra la documentación y un servidor local equivalente, pero no contra el despliegue. Si falla, el Playground deja de funcionar de forma visible (no insegura). Comprobar tras desplegar.
- **`'unsafe-eval'` en la CSP** (por Ajv): decisión consciente y documentada; reduce, pero no elimina, el valor de la CSP frente a un XSS. Retirarlo exige otro validador de JSON Schema (sus mensajes están traducidos y probados con Ajv: es un cambio con coste).
- **`connect-src https:`** es necesario para el API Tester, así que la CSP no impide la exfiltración desde un XSS; la defensa real sigue siendo no tener inyección (React escapa, las vistas previas están aisladas).
- **Peso del modo offline:** resuelto en v1.6.4. El peso opcional es 4,9 MB en disco pero ≈ 1,4 MB de descarga, y el usuario elige qué paquetes guardar. Vigilado por un presupuesto en el test del build (disco < 5,6 MB, descarga < 1,7 MB): una librería nueva obliga a clasificarla y a decidir si cabe.
- **Presupuesto del trozo de entrada:** resuelto con las definiciones diferidas (327 de 345 kB). Quedan ≈ 18 kB de margen: ya no se agota con cada herramienta, pero el tope sigue pegado a la cifra real a propósito.
- **Versiones muy nuevas** (TypeScript 7, Vite 8, Vitest 5, marked 18): el CI y Dependabot agrupado mitigan, pero conviene revisar los PR de actualizaciones mayores.
- **Hilo principal:** hasta la fase B, un documento enorme o un bucle infinito en el Playground siguen congelando la pestaña (el presupuesto de 6 s de las pruebas es una red de seguridad, no una garantía de fluidez: minificar 300 KB tarda ≈ 1 s).
- **Privacidad del historial:** se guarda en claro en `localStorage` y el detector de secretos es heurístico (puede tener falsos negativos). Considerar «historial desactivado por defecto» o un aviso en el primer uso (hoy `recordHistory` es `true`).
- **Alcance:** el catálogo está casi cerrado y, con la rev. 9, el trabajo restante es corto (dos herramientas de imagen + inglés); el mayor riesgo es el mantenimiento. **Nuevo:** dos idiomas duplican el coste de cada cadena futura. Sin la prueba de paridad (sección 7) las traducciones se desincronizan en cuanto se añade una herramienta.
- **Inglés a medias durante la transición:** al traducir por etapas habrá versiones con la interfaz en inglés y algunos informes aún en español. Mientras dure, el idioma por defecto es el español (lo decidido) y el inglés puede marcarse como «beta» en el selector.

## 12. Limitaciones de este análisis

**Rev. 8:** las pruebas de navegador real (69) corren en **Chromium 158**; incluyen los 15 paquetes del modo sin conexión. **Firefox y Safari/WebKit siguen sin verificarse**: en este entorno solo pude obtener un Chromium (los navegadores de Playwright no se pueden descargar). Las pruebas están escritas y listadas para los tres (138 entre Firefox y WebKit) y el CI las ejecuta, pero hasta que aparezca el primer resultado en verde no se puede afirmar que pasen; es previsible que lo que más difiera sea `setOffline` con service worker y el comportamiento de los Workers de módulo. Los tiempos (primera ejecución 137–534 ms, segunda 17–32 ms; 2 s para liberar un Worker ocupado) son de este entorno, con pocos núcleos. La accesibilidad se verificó con axe-core, que **no sustituye** una revisión manual con lector de pantalla (orden de foco, anuncios dinámicos —p. ej. el resumen de «Aplicar» es `aria-live` pero no se ha escuchado—, gestión del foco al abrir y cerrar diálogos y el menú lateral). El tamaño de descarga de los paquetes es una **estimación** con Brotli nivel 9, no una medida de lo que sirve Cloudflare. No se ha probado la cuota de almacenamiento llena ni un navegador con la caché desalojada a mitad de una aplicación. El Certificate Inspector no se ha contrastado con certificados reales de CA públicas con SCT (los vectores son propios).

Las pruebas unitarias y de integración corren en Node (y jsdom); las de navegador real están en `e2e/` (Playwright, ver `e2e/README.md`) y corren en el CI.

**Rev. 9:** esta revisión solo ejecutó `npm ci` y `npm run build` sobre el ZIP de la 1.6.4 (índice al día, 126 herramientas, entrada 333,1 kB) para medir los trozos; **no se volvieron a ejecutar las 694 pruebas ni las de Playwright**. Los volúmenes de cadenas de la sección 7 son una estimación por patrones de texto (pueden fallar por exceso o por defecto) y no incluyen el texto de los resultados de las herramientas. Los esfuerzos de las secciones 6 bis y 7 son estimaciones, no medidas. La propuesta del compresor (límites, comportamiento del PNG y del GIF) está razonada pero **no implementada ni probada**.
