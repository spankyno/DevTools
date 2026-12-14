# DevTools Toolbox – Hoja de ruta (revisión 8, fase A cerrada y fase B casi cerrada · v1.6.4)

Producción: https://devtools-dgh.pages.dev/

La **fase 0 (saneamiento) está hecha** y la **fase A está cerrada** (las 9 herramientas pendientes, con el Certificate Inspector en v1.6.1). La **fase B está iniciada**: las definiciones diferidas (lo más urgente) están hechas y bajan la entrada de 544 a 327 kB. La fase 0 se verificó así: instalación limpia con `npm ci`, formato, tipos, pruebas y build, más recorridos en Chromium real (CSP, fuentes, Playground, Worker SQL, modo sin conexión). El detalle de cambios está en `CHANGELOG.md`.

## 1. Punto de partida (medido, no supuesto)

| Indicador | Valor |
|---|---|
| Versión / herramientas | 1.6.4 · 126 herramientas en 12 categorías |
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

Pendientes: Multi-tool, Batch Processing, Workspace, Webhook Inspector (fases C y D). Hechos desde la revisión 1: **Certificate Inspector (X.509)**, SQL real y derivados, SSH Key Inspector, Gzip/Brotli Inspector, Scientific Calculator, Cron Builder visual; el «Regex Generator» se sustituyó por la Regex Library.
## 3. Resumen de fases

| Fase | Objetivo | Esfuerzo | Versión |
|---|---|---|---|
| 0 | Saneamiento | ✅ hecho | 1.4.1 |
| A | Cerrar el catálogo (SQL real, certificados, gzip, calculadora) | ✅ hecha (9 de 9) | 1.5–1.6.1 |
| B | Robustez y rendimiento (Workers, entrada ligera, pruebas en navegador) | 🟡 entrada ligera, Workers, Playwright, accesibilidad y paquetes offline hechos; falta confirmar Firefox/WebKit en el CI (≈ 1 día) | 1.6.1–1.6.4 |
| C | Flujos de trabajo (encadenar herramientas, workspace, lotes, enlaces) | 2–3 semanas | 1.7 |
| D | Backend opcional | Solo bajo demanda | — |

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
| **Definiciones diferidas** | ✅ v1.6.1 | Índice generado (`index.generated.ts`) + `loadTool` por archivo de `defs/`; entrada 544 → 327 kB; trozos en el precache del núcleo (offline intacto); cabecera común (`ToolHead`) sin saltos; precarga al pasar el ratón; reintento si falla. Pendiente de esta línea: medir con un visualizador qué más pesa en la entrada (React, lucide-react, marked) | M |
| **Pruebas en navegador real** | ✅ v1.6.3 (Chromium verificado) | Playwright (`@playwright/test`) con tres proyectos contra el build servido por `e2e/serve.mjs`, que aplica `public/_headers` (CSP incluida; `vite preview` no lo hace). Cada prueba falla ante una violación de CSP o una excepción de la página. 47 pruebas. En el CI, Chromium bloquea y Firefox/WebKit informan sin bloquear **hasta confirmar que pasan**. Quedan por portar los guiones de la fase 0 que aún no están: Playground con y sin red, aislamiento de los iframes y fallo cerrado del runner | M |
| **Prueba de «cero peticiones externas»** | ✅ v1.6.3 | `e2e/privacy.spec.ts`: abre y ejecuta 12 herramientas de todas las familias y comprueba que ninguna petición (página, Workers, service worker) sale del propio origen. La CSP es una segunda barrera independiente | S |
| Accesibilidad automática | `axe-core` en las pruebas de interfaz y Lighthouse CI (PWA, accesibilidad, rendimiento) | S–M |
| Tamaño del modo offline | Mostrar en Ajustes cuánto ocupa cada paquete (TypeScript, SVGO, SQL…) y permitir fijar solo los que se quieren | M |

## 7. Fase C – Flujos de trabajo (v1.7)

| Función | Enfoque | Esfuerzo |
|---|---|---|
| **Encadenar herramientas** («Multi-tool» reinterpretado) | Botón «Abrir resultado en…» que envía la salida a otra herramienta, apoyado en `detect.ts`. Después, cadenas guardadas (por ejemplo Base64 → JSON → Formatter). Más útil y mucho más barato que ejecutar varias conversiones a la vez | M, luego L |
| **Workspace en IndexedDB** | Mover historial y snippets desde `localStorage` (síncrono, ≈5 MB), con copia de seguridad/restauración completa y ajustes por herramienta. Mantener la regla de no guardar contenido sensible | L |
| **Procesamiento por lotes** | Varios archivos → resultado en ZIP con `fflate` (ya es dependencia) para las 5 herramientas con `fileInput` | M–L |
| **Enlaces compartibles** | Entrada comprimida en el *hash* de la URL (nunca se envía al servidor), desactivado por defecto y bloqueado para herramientas sensibles | M |
| Decisión pendiente: idiomas | La interfaz está solo en español, con nombres de herramienta en inglés. Si se busca público internacional, extraer cadenas antes de que el catálogo crezca más. Si no, dejarlo escrito como decisión | – |

## 8. Fase D – Backend (opcional)

Se mantiene la recomendación anterior: no hacerla salvo demanda real. Webhook Inspector no tiene alternativa sin backend; un proxy abierto para el API Tester trae riesgo de abuso y privacidad. Si se hace: Cloudflare Worker, con límites de uso, sin guardar peticiones y con la privacidad documentada.

## 9. Calendario orientativo (tiempo parcial)

| Semana | Contenido |
|---|---|
| 0 | Comprobar las cabeceras ya desplegadas (los `curl` del README) |
| 1 | ✅ Fase A: Certificate Inspector (y cerrar la fase) |
| 2 | Fase B: ✅ definiciones diferidas · ✅ envoltorio genérico de Workers |
| 3–4 | Fase B: ✅ Playwright en el CI y accesibilidad (axe-core) · pendiente: confirmar Firefox/WebKit en el CI y quitar `continue-on-error` |
| 5 | Fase B: ✅ tamaño por paquete en modo offline |
| 6–8 | Fase C: encadenado, workspace, lotes, enlaces |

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
- **Alcance:** el catálogo está casi cerrado; el mayor riesgo pasa a ser el mantenimiento. Priorizar la B sobre más herramientas.

## 12. Limitaciones de este análisis

**Rev. 8:** las pruebas de navegador real (69) corren en **Chromium 158**; incluyen los 15 paquetes del modo sin conexión. **Firefox y Safari/WebKit siguen sin verificarse**: en este entorno solo pude obtener un Chromium (los navegadores de Playwright no se pueden descargar). Las pruebas están escritas y listadas para los tres (138 entre Firefox y WebKit) y el CI las ejecuta, pero hasta que aparezca el primer resultado en verde no se puede afirmar que pasen; es previsible que lo que más difiera sea `setOffline` con service worker y el comportamiento de los Workers de módulo. Los tiempos (primera ejecución 137–534 ms, segunda 17–32 ms; 2 s para liberar un Worker ocupado) son de este entorno, con pocos núcleos. La accesibilidad se verificó con axe-core, que **no sustituye** una revisión manual con lector de pantalla (orden de foco, anuncios dinámicos —p. ej. el resumen de «Aplicar» es `aria-live` pero no se ha escuchado—, gestión del foco al abrir y cerrar diálogos y el menú lateral). El tamaño de descarga de los paquetes es una **estimación** con Brotli nivel 9, no una medida de lo que sirve Cloudflare. No se ha probado la cuota de almacenamiento llena ni un navegador con la caché desalojada a mitad de una aplicación. El Certificate Inspector no se ha contrastado con certificados reales de CA públicas con SCT (los vectores son propios).

Las pruebas unitarias y de integración corren en Node (y jsdom); las de navegador real están en `e2e/` (Playwright, ver `e2e/README.md`) y corren en el CI.
