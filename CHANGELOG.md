# Cambios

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
