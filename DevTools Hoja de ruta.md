# DevTools Toolbox – Hoja de ruta (revisión 4, fase A casi cerrada · v1.6.0)

Producción: https://devtools-dgh.pages.dev/

La **fase 0 (saneamiento) está hecha** y la **fase A está casi cerrada** (8 de las 9 herramientas pendientes, v1.6.0; solo falta el Certificate Inspector). La fase 0 se verificó así: instalación limpia con `npm ci`, formato, tipos, pruebas y build, más recorridos en Chromium real (CSP, fuentes, Playground, Worker SQL, modo sin conexión). El detalle de cambios está en `CHANGELOG.md`.

## 1. Punto de partida (medido, no supuesto)

| Indicador | Valor |
|---|---|
| Versión / herramientas | 1.6.0 · 125 herramientas en 12 categorías |
| Pruebas | **550** pasan (14 archivos, ≈50 s). Antes de la fase 0: 261 |
| CI | GitHub Actions (formato, tipos, pruebas, build) + Dependabot |
| Typecheck / build | Sin errores · build en ≈2 s |
| Auditoría npm (producción) | 0 vulnerabilidades |
| Trozo de entrada | 539 kB (187 kB gzip); presupuesto de 550 kB (ya subido una vez): **quedan 11 kB**. Es lo más urgente de la fase B (definiciones diferidas) |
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

### Pendiente tras el despliegue (5 minutos)

Ejecutar los `curl` del README (sección «Publicar en Cloudflare Pages»): que `/sandbox/run.htm` devuelva **una sola** CSP que empiece por `sandbox allow-scripts`, sin redirección. Se probó con un servidor local que imita la semántica documentada de `_headers`, no con Cloudflare real.

### Brechas frente al catálogo (`AppFull.md`)

Pendientes: **Certificate Inspector (X.509)**, Multi-tool, Batch Processing, Workspace, Webhook Inspector. Hechos desde la revisión 1: SQL real y derivados, SSH Key Inspector, Gzip/Brotli Inspector, Scientific Calculator, Cron Builder visual; el «Regex Generator» se sustituyó por la Regex Library.
## 3. Resumen de fases

| Fase | Objetivo | Esfuerzo | Versión |
|---|---|---|---|
| 0 | Saneamiento | ✅ hecho | 1.4.1 |
| A | Cerrar el catálogo (SQL real, certificados, gzip, calculadora) | 🟡 8 de 9 hechas; falta el Certificate Inspector (≈ 3–5 días) | 1.5–1.6 |
| B | Robustez y rendimiento (Workers, entrada ligera, pruebas en navegador) | 2–3 semanas | 1.6 |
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
## 5. Fase A – Cerrar el catálogo (v1.5–1.6) 🟡

| Herramienta | Estado | Notas |
|---|---|---|
| SSH Key Inspector | ✅ v1.5.0 | Huellas verificadas con 10 claves reales (RSA, Ed25519, ECDSA, DSA) generadas con Python; rechaza claves privadas |
| Gzip/Deflate Inspector | ✅ v1.5.0 | gzip, zlib, deflate crudo y Brotli si el navegador lo soporta; tope de 8 MB; modo comprimir. Verificado con compresores independientes |
| Cron Expression Builder | ✅ v1.5.0 | Con variantes Quartz y AWS; verificado contra una simulación minuto a minuto |
| Scientific Calculator | ✅ v1.5.0 | Analizador propio sin `eval`; 72 expresiones contrastadas con `math` de Python |
| Regex Library (sustituye a «Regex Generator») | ✅ v1.5.0 | 22 patrones con ejemplos y prueba anti-retroceso catastrófico |
| SQL Playground real + SQL→JSON + SQL→CSV + Schema Viewer | ✅ v1.6.0 | SQLite 3.54 (sql.js, WASM) en un Worker nuevo por ejecución con tiempo máximo. Verificado contra el SQLite de Python (26 consultas idénticas), esquema contra los mismos PRAGMA en Python, Mermaid con el parser real de Mermaid y JSON/CSV con los parsers de Python. Límites: 64 MB, bloqueo de `ATTACH`/`VACUUM INTO`/`PRAGMA` de límites |
| **Certificate Inspector (X.509)** | ⏳ | Solo certificados públicos en PEM; analizador DER propio o `pkijs`/`asn1js` diferido. Rechazar claves privadas aprovechando `privacy.ts` y reutilizando la lógica de rechazo de SSH Key. Para verificar: certificados generados con `openssl` y `cryptography`. Esfuerzo M–L |

**Lecciones de este bloque (aplicables al resto)**

- Los vectores de prueba deben venir de herramientas **independientes** del código (Python `cryptography`, `zlib`, `math`, `re`; `gzip` y `openssl` del sistema). Así aparecieron dos fallos reales que una prueba escrita «contra uno mismo» no habría visto: en la API de streams web `'deflate'` es zlib (el crudo es `'deflate-raw'`), y el descompresor nativo descarta los datos cuando falla el CRC.
- El patrón «espacios al final de línea» más habitual en internet (`[ \t]+$`) es **cuadrático**; la misma técnica del extractor (lookbehind inicial) lo arregla. La prueba de la biblioteca lo vigila para cualquier patrón nuevo.
- **El presupuesto de bundle funcionó:** cinco herramientas llevaron la entrada de 522 a 565 kB y el test lo frenó. Se resolvió cargando cada módulo bajo demanda (`await import(...)` dentro de `run`), con un coste final de +10 kB. **Regla para el resto de la fase A: toda herramienta nueva carga su lógica bajo demanda.** El margen restante (8 kB) se acaba pronto: la fase B de «definiciones diferidas» pasa a ser más urgente.
- **El Worker de SQL demostró un riesgo real:** sin filtrar los `PRAGMA`, un script subía `max_page_count`, ponía `hard_heap_limit = 0` e insertaba 30 millones de filas. Cualquier herramienta futura que ejecute código o consultas ajenas debe tener una prueba «de ataque» de este tipo **antes** de darla por buena.
- Los errores de SQLite al *preparar* una sentencia (tabla o columna inexistente, sintaxis) no traen la sentencia: hubo que reconstruirla desde la posición en el script. Los errores sin contexto son los más comunes y los que más molestan.
- Chromium no pasa por el service worker las navegaciones de iframes con `sandbox`, pero sí los Workers y el `fetch` del WASM: tras usar el motor una vez, funciona sin conexión.
- Las herramientas `live` (calculadora, biblioteca de regex) no tienen botón «Ejecutar»; las de entrada nula (Cron Builder) usan «Generar». Útil para el guion de Playwright de la fase B.

### Sin cambios

- **Brotli (comprimir):** no existe `CompressionStream('brotli')` en navegadores; el inspector solo lo descomprime si el navegador lo soporta, y lo dice si no.

## 6. Fase B – Robustez y rendimiento (v1.6)

| Tarea | Detalle | Esfuerzo |
|---|---|---|
| **Ejecución en Workers** | **Ya hay un patrón probado** (`sql.worker.ts` + `sqlclient.ts`: Worker nuevo por ejecución, tiempo máximo con `terminate()`, fallback en proceso para las pruebas en Node); falta extraerlo como envoltorio genérico para minificadores, formateadores, extractor y diff. Además de no congelar la pestaña, contiene los fallos duros (como el cierre del proceso que provocaba `yaml`): muere el Worker, no la página. Un envoltorio `runInWorker` con tiempo máximo (≈10 s) y botón «Cancelar» para las herramientas pesadas: minificadores, formateadores, extractor, diff, SQL, esquema. JS Playground ya tiene iframe aislado; añadir un tiempo límite | M–L |
| **Definiciones diferidas** | Índice ligero (id, nombre, descripción, categoría, palabras clave) en la entrada y `run` cargado bajo demanda con `import.meta.glob` no ansioso. Medir antes con un visualizador de bundle; no se promete una cifra, pero la entrada hoy incluye el código de las 117 herramientas | M |
| **Pruebas en navegador real** | Playwright contra `vite preview` (el plugin de `build/headers.ts` ya le da las cabeceras del sandbox). Guion natural: las 18 comprobaciones hechas a mano en la fase 0 (arranque sin errores de CSP, cero peticiones externas, fuentes locales, JSON Schema bajo CSP, Playground con y sin red, aislamiento, segunda ejecución, sin conexión, fallo cerrado del runner) más viewport móvil | M |
| **Prueba de «cero peticiones externas»** | Ya se comprobó a mano en la fase 0 (solo el origen propio) y el test del build impide referencias a CDNs; falta dejarla automatizada en Playwright. Es el argumento de privacidad del proyecto convertido en prueba | S |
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
| 1 | Fase A: Certificate Inspector (y cerrar la fase) |
| 2 | Fase B: definiciones diferidas (urgente) y envoltorio genérico de Workers |
| 3–4 | Fase B: pruebas en navegador (Playwright: los 17 + 18 + 8 recorridos ya hechos a mano) y accesibilidad |
| 5 | Fase B: tamaño por paquete en modo offline |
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
- **Peso del modo offline:** `dist/` ya pesa 5,6 MB: TypeScript/Prettier (893 kB), SVGO (560 kB) y el WASM de SQLite (688 kB). «Descargar todo» baja todo; conviene mostrar el tamaño por paquete y dejar elegir (fase B).
- **Presupuesto del trozo de entrada casi agotado** (539 de 550 kB, ya subido una vez): sin cargar las definiciones bajo demanda, la siguiente herramienta lo rompe. Es la tarea más urgente de la fase B.
- **Versiones muy nuevas** (TypeScript 7, Vite 8, Vitest 5, marked 18): el CI y Dependabot agrupado mitigan, pero conviene revisar los PR de actualizaciones mayores.
- **Hilo principal:** hasta la fase B, un documento enorme o un bucle infinito en el Playground siguen congelando la pestaña (el presupuesto de 6 s de las pruebas es una red de seguridad, no una garantía de fluidez: minificar 300 KB tarda ≈ 1 s).
- **Privacidad del historial:** se guarda en claro en `localStorage` y el detector de secretos es heurístico (puede tener falsos negativos). Considerar «historial desactivado por defecto» o un aviso en el primer uso (hoy `recordHistory` es `true`).
- **Alcance:** el catálogo está casi cerrado; el mayor riesgo pasa a ser el mantenimiento. Priorizar la B sobre más herramientas.

## 12. Limitaciones de este análisis

Las pruebas unitarias y de integración corren en Node (y jsdom). El recorrido en Chromium real (18 comprobaciones) se hizo a mano contra el build servido con un servidor que imita `_headers`; no forma parte del repositorio todavía (es el primer entregable de la fase B). Los tiempos de regex y de herramientas se midieron en Node. No se probó en Firefox ni Safari (en particular, el comportamiento del service worker con iframes y la directiva `sandbox` de la CSP). La cobertura del catálogo se calculó por coincidencia de nombres y revisión manual.
