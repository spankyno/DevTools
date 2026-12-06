# DevTools Toolbox – Hoja de ruta (revisión 2, tras la fase 0 · v1.4.1)

Producción: https://devtools-dgh.pages.dev/

La **fase 0 (saneamiento) está hecha** y verificada: instalación limpia con `npm ci`, formato, tipos, 312 pruebas y build, más un recorrido en Chromium real (CSP, fuentes, Playground, modo sin conexión). Lo que queda son las fases A, B y C, ajustadas con lo aprendido al ejecutarla. El detalle de cambios está en `CHANGELOG.md`.

## 1. Punto de partida (medido, no supuesto)

| Indicador | Valor |
|---|---|
| Versión / herramientas | 1.4.1 · 117 herramientas en 12 categorías (10 marcadas como sensibles) |
| Pruebas | **312** pasan (12 archivos, ≈35 s). Antes: 261 |
| CI | GitHub Actions (formato, tipos, pruebas, build) + Dependabot |
| Typecheck / build | Sin errores · build en ≈2 s |
| Auditoría npm (producción) | 0 vulnerabilidades |
| Trozo de entrada | 522 kB (181 kB gzip); presupuesto bajado de 620 a 540 kB |
| Código de herramientas | 12 archivos por tema en `src/tools/defs/` (antes 25), formateados con Prettier |
| Peticiones a terceros | Ninguna al arrancar ni al usar las herramientas (salvo el API Tester, por diseño) |
## 2. Hallazgos de la revisión 1 y su estado

| Hallazgo | Estado |
|---|---|
| Text Extractor cuadrático (300 KB ≈ 46 s) | ✅ Corregido (≈ 1 ms) con prueba de regresión que falla con el código antiguo |
| Sin Web Workers (las herramientas bloquean la pestaña) | ⏳ Fase B |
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

Sin cambios: SQL Playground real y derivados, Certificate/SSH Key Inspector, Gzip/Brotli Inspector, Scientific Calculator, Cron Builder visual, Regex Generator, Multi-tool, Batch Processing, Workspace, Webhook Inspector.
## 3. Resumen de fases

| Fase | Objetivo | Esfuerzo | Versión |
|---|---|---|---|
| 0 | Saneamiento | ✅ hecho | 1.4.1 |
| A | Cerrar el catálogo (SQL real, certificados, gzip, calculadora) | 2–3 semanas | 1.5 |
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
## 5. Fase A – Cerrar el catálogo (v1.5)

| Herramienta | Enfoque | Esfuerzo |
|---|---|---|
| **SQL Playground real** | `sql.js` (SQLite en WASM, ≈1 MB, carga diferida) ejecutado en un Worker. Hay que añadir el `.wasm` a la lista del service worker y `'wasm-unsafe-eval'` a `script-src` en `public/_headers` (y actualizar `build/headers.test.ts`, que hoy fija la política). Con Worker, `worker-src 'self' blob:` ya está permitido. Desbloquea SQL→JSON, SQL→CSV y Schema Viewer | L |
| SQL → JSON / CSV / Schema Viewer | Reutilizan el motor anterior | S–M |
| SSH Key Inspector | Análisis manual del formato de clave pública (sin librería); huella SHA-256 con Web Crypto | S |
| Certificate Inspector (X.509) | Solo certificados públicos en PEM; analizador DER propio o `pkijs`/`asn1js` diferido. Rechazar claves privadas aprovechando `privacy.ts` | M–L |
| Gzip/Brotli Inspector | `DecompressionStream` para gzip/deflate y lectura manual de la cabecera gzip (nombre, fecha, SO). Brotli: verificar el soporte real de los navegadores antes de prometerlo | M |
| Scientific Calculator | Analizador de expresiones propio (nunca `eval`) con funciones, constantes y precisión configurable | M |
| Cron Builder visual | Convertir Cron Helper en bidireccional: campos → expresión y expresión → explicación | S–M |
| Regex Generator | **Recomendación: descartar tal como está en el catálogo** (generar patrones desde ejemplos da resultados poco fiables). Sustituir por una biblioteca de patrones comunes dentro del Regex Tester | S |

Orden sugerido: SSH Key → gzip → Cron Builder → SQL real y derivados → Certificate Inspector → calculadora.

## 6. Fase B – Robustez y rendimiento (v1.6)

| Tarea | Detalle | Esfuerzo |
|---|---|---|
| **Ejecución en Workers** | Además de no congelar la pestaña, contiene los fallos duros (como el cierre del proceso que provocaba `yaml`): muere el Worker, no la página. Un envoltorio `runInWorker` con tiempo máximo (≈10 s) y botón «Cancelar» para las herramientas pesadas: minificadores, formateadores, extractor, diff, SQL, esquema. JS Playground ya tiene iframe aislado; añadir un tiempo límite | M–L |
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
| 1–2 | Fase A: SSH Key, gzip, Cron Builder y comienzo del SQL real |
| 3–4 | Fase A: SQL real y derivados, Certificate Inspector |
| 5–6 | Fase B: Workers y pruebas en navegador (Playwright) |
| 7 | Fase B: definiciones diferidas y accesibilidad automática |
| 8–10 | Fase C: encadenado, workspace, lotes, enlaces |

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
- **Peso del modo offline:** TypeScript (893 kB) y SVGO (560 kB) ya suman más de 1,4 MB; `sql.js` añadirá ≈1 MB. Medir y dejar elegir paquetes.
- **Versiones muy nuevas** (TypeScript 7, Vite 8, Vitest 5, marked 18): el CI y Dependabot agrupado mitigan, pero conviene revisar los PR de actualizaciones mayores.
- **Hilo principal:** hasta la fase B, un documento enorme o un bucle infinito en el Playground siguen congelando la pestaña (el presupuesto de 6 s de las pruebas es una red de seguridad, no una garantía de fluidez: minificar 300 KB tarda ≈ 1 s).
- **Privacidad del historial:** se guarda en claro en `localStorage` y el detector de secretos es heurístico (puede tener falsos negativos). Considerar «historial desactivado por defecto» o un aviso en el primer uso (hoy `recordHistory` es `true`).
- **Alcance:** el catálogo está casi cerrado; el mayor riesgo pasa a ser el mantenimiento. Priorizar la B sobre más herramientas.

## 12. Limitaciones de este análisis

Las pruebas unitarias y de integración corren en Node (y jsdom). El recorrido en Chromium real (18 comprobaciones) se hizo a mano contra el build servido con un servidor que imita `_headers`; no forma parte del repositorio todavía (es el primer entregable de la fase B). Los tiempos de regex y de herramientas se midieron en Node. No se probó en Firefox ni Safari (en particular, el comportamiento del service worker con iframes y la directiva `sandbox` de la CSP). La cobertura del catálogo se calculó por coincidencia de nombres y revisión manual.
