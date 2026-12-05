DevTools Toolbox – Hoja de ruta
Basada en el catálogo de AppFull.md (unas 170 utilidades) y en el estado actual del proyecto (las 30 herramientas de la v1.0.0 ya están en la app).
1. Punto de partida
Ya implementado (v1.0.0): las 30 herramientas prioritarias de AppFull.md, favoritos, recientes, tema claro/oscuro y PWA básica.
Limitaciones detectadas en el código actual:
• Varias herramientas son versiones mínimas: Hash solo hace SHA-256, UUID solo v4, SQL Playground no ejecuta SQL, CSV y XML son conversores básicos, Cron Helper no explica en lenguaje natural.
• El atajo ⌘ K aparece en el buscador, pero no tiene lógica asociada.
• App.tsx y tools.ts están escritos en líneas muy largas y con todo en un solo archivo. Cada herramienta nueva obliga a tocar 3 o 4 sitios, y esto no escala a 100+ herramientas.
• El bundle ya pesa unos 505 kB (aviso de Vite). Añadir librerías sin dividir el código lo empeorará.
2. Criterios de viabilidad
Prioricé cada herramienta con estas preguntas:
1.  ¿Funciona 100 % en el navegador, sin backend? (Sí = más viable.)
2.  ¿Necesita librería externa? Ninguna, una ligera, o una pesada (WASM).
3.  ¿Esfuerzo? S (menos de 2 h), M (medio día), L (1–3 días).
4.  ¿Valor para el usuario? Herramientas de uso diario primero.
5.  ¿Privacidad? Nada de guardar contraseñas, claves privadas ni tokens. MD5 y SHA-1 se muestran marcados como no recomendados para seguridad.
3. Resumen de fases
Fase
Objetivo
Herramientas
Esfuerzo estimado
0
Base técnica y refactor
–
2–3 días
1
Completar las 30 herramientas actuales
~10 mejoras
1 semana
2
Herramientas simples sin dependencias
~60
2–3 semanas
3
Herramientas con librería ligera (carga diferida)
~25
2–3 semanas
4
Funciones transversales (Ctrl+K, historial, workspace…)
12 funciones
1–2 semanas
5
Herramientas que requieren backend
~5
Opcional
Las fases 2 y 4 pueden avanzar en paralelo una vez terminada la fase 0.
4. Fase 0 – Base técnica (hacer primero)
Sin esto, cada herramienta nueva sale más cara que la anterior.
• Registro de herramientas modular: una carpeta src/tools/<id>.tsx por herramienta, que exporte { id, name, desc, category, icon, sample, run }. Un registry.ts las recoge todas. Añadir una herramienta pasa a ser añadir un archivo.
• Carga diferida: React.lazy por herramienta para bajar el bundle inicial por debajo de 500 kB y que las librerías de la fase 3 no pesen en la carga.
• Separar App.tsx en componentes (Sidebar, Explorer, ToolWorkspace) y formatear el código para poder mantenerlo.
• Plantillas de interfaz: un componente genérico "entrada → salida" para el 80 % de herramientas y paneles personalizados para las visuales (generadores CSS, paleta de colores…).
• Pruebas: Vitest para la lógica pura de cada herramienta (entrada de ejemplo → salida esperada).
• Categorías definitivas: alinearlas con la estructura propuesta en AppFull.md (JSON & XML, HTML/CSS/JS, Security, Network & HTTP, Date & Time, Database, Git & Dev, Design).
• Revisar public/sw.js para confirmar que el modo offline cachea los archivos con hash de Vite.
Resultado: una app que crece añadiendo archivos, no editando uno gigante.
5. Fase 1 – Completar las herramientas existentes
Mejoras de alto valor y bajo coste, casi todas con la Web Crypto API nativa (sin librerías).
Herramienta
Mejora
Esfuerzo
JSON Formatter
Indentación configurable, validación con línea y columna, minificar
S
JSON Viewer
Vista en árbol expandible
M
Hash Generator
SHA-1, SHA-384, SHA-512 (Web Crypto); MD5 con aviso de "no recomendado"
S
Hash Checker + HMAC
Comprobar un hash y generar HMAC SHA-256/512
S
UUID Generator
UUID v7 y generación en lote
S
Base64
Separar codificar/decodificar y admitir archivos
S
Cron Helper
Explicar expresiones en lenguaje natural y mostrar próximas ejecuciones
M
Timestamp Converter
Segundos/milisegundos, zonas horarias
S
Case Converter
Añadir camelCase, PascalCase, snake_case, kebab-case
S
JWT Decoder
Mostrar fechas de exp/iat/nbf y estado de caducidad (JWT Inspector)
S
6. Fase 2 – Herramientas simples, sin dependencias
Lógica pura en JavaScript. Son las más viables: rápidas de hacer, rápidas de probar y no añaden peso.
Texto (14): Text Counter, Text Sorter, Duplicate Remover, Line Break Converter (LF/CRLF), Whitespace Cleaner, Text Reverser, Slug Generator, String Escape, Text Extractor (correos, URLs, teléfonos), Lorem Ipsum, Random Number, HTML Entities, Unicode Converter, Password Strength.
Conversiones y cálculo (14): Hex/Binary/Number Base Converter, Byte Converter, Percentage Calculator, Unit Converter, CSS Units Converter, Aspect Ratio, Resolution y DPI/PPI, Data Transfer Calculator, Color Temperature, Punycode (con URL nativa).
Fechas (9): Date Calculator, Date Difference, Timezone Converter (con Intl), ISO 8601, Epoch Converter, Unix Time Now, Working Days, Leap Year, Cron Parser.
Redes y referencia (9): Query String Builder, IPv4/IPv6 Converter, IP Address Info (local), User-Agent Parser, HTTP Headers Analyzer, MIME Type Lookup, Port Reference, DNS Record Reference, ampliar HTTP Status Codes al catálogo completo.
Diseño y CSS (13): Color Picker, Color Palette, Box Shadow, Border Radius, Flexbox Generator, Grid Generator, CSS Filter, CSS Specificity Calculator, CSS Selector Tester, CSS Minifier, SVG Placeholder, SVG to Data URI, Image Base64 / Data URI / Image Dimensions (con FileReader y Image).
Git y desarrollo (9): Git Cheat Sheet, Git Command Builder, Commit Message Builder, Semantic Versioning, License Selector, README Generator, Changelog Generator, Package.json Inspector, Meta Tags Generator.
Bases de datos (5): SQL Minifier, INSERT Generator, CREATE TABLE Generator, SQL Data Generator, Connection String Builder.
Orden sugerido dentro de la fase: primero las de uso diario (texto, fechas, conversiones), después las de referencia (puertos, MIME, DNS) y al final los generadores visuales, que son los que más trabajo de interfaz llevan.
7. Fase 3 – Herramientas con librería ligera
Todas con carga diferida (React.lazy + import()), de modo que solo se descargan al abrir la herramienta.
Herramienta
Librería sugerida
Esfuerzo
Notas
YAML Formatter / YAML ↔ JSON
yaml
S
Muy demandada
JSONPath Tester
jsonpath-plus
S

JSON Schema Validator
ajv
M

XML Formatter / XML ↔ JSON real
fast-xml-parser
S
Sustituye el conversor básico
CSV ↔ JSON real
papaparse
S
Soporta comillas y delimitadores
Markdown ↔ HTML
marked, turndown
S

Text Diff / Git Diff Viewer
diff
M
Vista lado a lado
QR Code Generator
qrcode
S

Barcode Generator
jsbarcode
S

JS / CSS Formatter y Minifier
prettier/standalone o terser
M
Prettier pesa: solo con carga diferida
HTML Validator
analizador propio o html-validate
M

JavaScript Playground
iframe aislado con sandbox o Web Worker
M
Sin librería, pero requiere cuidado de seguridad
SVG Optimizer
svgo (build de navegador)
M

Favicon Generator
canvas nativo
M
Varios tamaños en un ZIP (fflate)
RSA Key Generator, AES Encrypt/Decrypt
Web Crypto (sin librería)
M
Todo local; no guardar claves
Certificate Inspector (X.509), SSH Key Inspector
pkijs / asn1js
L
Solo certificados que suba el usuario
SQL Playground real
sql.js (SQLite en WASM)
L
~1 MB, imprescindible la carga diferida. Habilita SQL to JSON/CSV y SQL Schema Viewer




Primero: YAML, CSV, XML, JSONPath, QR y Markdown (valor alto, esfuerzo bajo). Después: SQL Playground real, que es la herramienta más visible que hoy es solo demostrativa.
8. Fase 4 – Funciones transversales
De la sección 13 de AppFull.md, ordenadas por viabilidad.
Función
Estado
Esfuerzo
Quick Search / Ctrl+K
El atajo es solo visual
M
Keyboard Shortcuts (ejecutar, copiar, cambiar herramienta)
Pendiente
S
Export (TXT, JSON, CSV)
Solo TXT
S
History (últimas operaciones con su entrada/salida)
Solo se guardan las herramientas recientes
M
Favorites
Hecho
–
Dark/Light Mode
Hecho
–
Offline Mode (PWA)
Básico; revisar caché
S
Code Snippets
Pendiente
M
Workspace (configuración y proyectos en IndexedDB)
Pendiente
L
Multi-tool (varias conversiones a la vez)
Pendiente
L
Clipboard Tools (con permiso explícito)
Pendiente
M
Batch Processing (varios archivos)
Pendiente
L
Regla de privacidad: el historial y los snippets no deben guardar contenido de herramientas de seguridad (contraseñas, JWT, claves). Deben poder desactivarse y borrarse con un botón.
9. Fase 5 – Requieren backend (opcionales)
Todas pueden resolverse con Cloudflare Pages Functions / Workers, que encajan con el despliegue actual y tienen plan gratuito.
Herramienta
Motivo
Alternativa sin backend
Webhook Inspector
Necesita un endpoint público que reciba peticiones (Worker + KV o Durable Object)
Ninguna
API Request Tester completo
CORS bloquea muchas APIs
Proxy en un Worker, con límites de uso y sin guardar peticiones
IP Address Info (geolocalización, IP propia)
Datos externos
Solo análisis local de IPv4/IPv6
Consultas DNS reales
CORS
DNS sobre HTTPS de un proveedor que lo permita (a verificar antes de implementar)
Gzip/Brotli Inspector
Brotli no tiene soporte nativo estable en el navegador
Gzip y Deflate con DecompressionStream (viable en fase 3)
Recomendación: dejar esta fase para el final, o no hacerla. Un proxy abierto tiene riesgos de abuso y de privacidad.
10. Calendario orientativo
Semana
Contenido
1
Fase 0 (refactor, registro modular, carga diferida, pruebas)
2
Fase 1 (mejoras de las 30 actuales)
3–5
Fase 2 (texto, conversiones, fechas) y Ctrl+K
6–8
Fase 2 (CSS, referencia, Git) y Fase 3 (YAML, CSV, XML, QR, Markdown)
9–10
Fase 3 (SQL Playground real, criptografía, JS/CSS formatters)
11–12
Fase 4 (historial, snippets, workspace) y pulido
Las estimaciones son para una persona trabajando a tiempo parcial. Cada herramienta debería publicarse en cuanto esté lista, sin esperar al final de la fase.
11. Definición de "herramienta terminada"
• Funciona sin conexión y sin enviar datos fuera del navegador (salvo las de la fase 5).
• Tiene muestra inicial, botón de copiar y exportar, y mensajes de error claros.
• Tiene al menos una prueba con entrada de ejemplo y salida esperada.
• Aparece en el buscador, con la categoría correcta.
• Se ve bien en móvil.
• Si maneja datos sensibles, no los guarda ni en historial ni en localStorage.
12. Riesgos
• Tamaño del bundle: mitigado con carga diferida desde la fase 0.
• Alcance: son ~140 herramientas pendientes. Publicar por lotes pequeños y descartar las de poco uso (por ejemplo Color Temperature, Resolution Calculator) si el tiempo aprieta.
• Dependencias con latest: fijar versiones antes de añadir librerías, para que una actualización mayor no rompa el build como ya ocurrió.
• Seguridad: JavaScript Playground y HTML Live Preview deben usar siempre iframes con sandbox.