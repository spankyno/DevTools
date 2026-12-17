/**
 * Paquetes opcionales del modo sin conexión.
 *
 * El «núcleo» (app, definiciones de herramientas, Worker y motor de regex) se guarda siempre. Lo demás son librerías grandes que solo hacen
 * falta para algunas herramientas (Prettier, SVGO, Terser, SQLite…): se agrupan aquí en paquetes con nombre, tamaño y herramientas, para que
 * Ajustes deje elegir cuáles guardar. Un archivo puede pertenecer a VARIOS paquetes (p. ej. el núcleo de Prettier lo comparten sus seis
 * paquetes de lenguaje): guardar un paquete baja la unión de sus archivos y quitarlo conserva los que aún necesita otro paquete guardado.
 *
 * Cómo se reconoce cada archivo: los trozos de la app por los módulos que contienen (`moduleIds`: node_modules/<paquete> o src/tools/lib/<x>),
 * y los archivos del Worker (que Vite emite como assets, sin módulos) por su nombre sin hash: ver `worker.rollupOptions` en vite.config.ts,
 * que les da nombres explícitos (`pkg-prettier-babel-HASH.js`…) para que una actualización de una librería no los cambie en silencio.
 * Un archivo que no encaja en ningún paquete hace fallar build/offline-packages.test.ts: hay que clasificarlo aquí.
 */
export type PackageDef = {
  id: string;
  label: string;
  desc: string;
  /** Herramientas que lo necesitan (texto para mostrar). */
  tools: string;
  match: (f: FileInfo) => boolean;
};
export type FileInfo = {
  /** Ruta relativa a la raíz del sitio, p. ej. `assets/pkg-svgo-AbCd1234.js`. */
  file: string;
  /** Nombre sin carpeta ni hash: `pkg-svgo.js`, `sql-wasm-browser.wasm`. */
  base: string;
  /** Paquetes de node_modules incluidos en el trozo (vacío para los assets del Worker). */
  npm: string[];
  /** Módulos de src/tools/lib incluidos en el trozo, sin extensión. */
  libs: string[];
};

/** `assets/pkg-prettier-babel-BV1sXicv.js` → `pkg-prettier-babel.js` (el hash de Vite son 8 caracteres). */
export const baseName = (file: string) => file.replace(/^.*\//, '').replace(/-[A-Za-z0-9_-]{8}(\.[a-z0-9]+)$/, '$1');

export function fileInfo(file: string, moduleIds: string[] = []): FileInfo {
  const npm = new Set<string>();
  const libs = new Set<string>();
  for (const raw of moduleIds) {
    const m = raw.replace(/\\/g, '/');
    const nm = m.split('node_modules/');
    if (nm.length > 1) {
      const rest = nm[nm.length - 1].split('/');
      npm.add(rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]);
    }
    const lib = /\/src\/tools\/lib\/([^/]+)\.[tj]sx?$/.exec(m);
    if (lib) libs.add(lib[1]);
  }
  return { file, base: baseName(file), npm: [...npm], libs: [...libs] };
}

const named =
  (...names: string[]) =>
  (f: FileInfo) =>
    names.includes(f.base.replace(/\.[a-z0-9]+$/, ''));
const uses =
  (...pkgs: string[]) =>
  (f: FileInfo) =>
    f.npm.some((p) => pkgs.includes(p));
const lib =
  (...l: string[]) =>
  (f: FileInfo) =>
    f.libs.some((x) => l.includes(x));
const any =
  (...ms: ((f: FileInfo) => boolean)[]) =>
  (f: FileInfo) =>
    ms.some((m) => m(f));

// Núcleo de Prettier: lo necesitan todos los lenguajes.
const PRETTIER = named('pkg-prettier-standalone', 'prettier.engine');
const plugins = (...p: string[]) => named(...p.map((x) => `pkg-prettier-${x}`));

export const PACKAGES: PackageDef[] = [
  {
    id: 'lang-en',
    label: 'Interfaz en inglés',
    desc: 'Traducciones al inglés de la aplicación, las herramientas y sus resultados (para usarla en inglés sin conexión).',
    tools: 'Todas las herramientas (idioma English)',
    match: named('en'),
  },
  {
    id: 'prettier-js',
    label: 'Prettier: JavaScript y JSON',
    desc: 'Formatear JavaScript, JSX y JSON con Prettier.',
    tools: 'Code Formatter (Prettier): JavaScript, JSON',
    match: any(PRETTIER, plugins('babel', 'estree')),
  },
  {
    id: 'prettier-ts',
    label: 'Prettier: TypeScript',
    desc: 'Formatear TypeScript y TSX (el plugin de TypeScript es el archivo más grande de la app).',
    tools: 'Code Formatter (Prettier): TypeScript',
    match: any(PRETTIER, plugins('typescript', 'estree')),
  },
  {
    id: 'prettier-css',
    label: 'Prettier: CSS, SCSS y Less',
    desc: 'Formatear hojas de estilo con Prettier.',
    tools: 'Code Formatter (Prettier): CSS, SCSS, Less',
    match: any(PRETTIER, plugins('postcss')),
  },
  {
    id: 'prettier-html',
    label: 'Prettier: HTML',
    desc: 'Formatear HTML con Prettier (incluye los plugins de JavaScript y CSS que usa por dentro).',
    tools: 'Code Formatter (Prettier): HTML',
    match: any(PRETTIER, plugins('html', 'babel', 'estree', 'postcss')),
  },
  {
    id: 'prettier-md',
    label: 'Prettier: Markdown',
    desc: 'Formatear Markdown con Prettier.',
    tools: 'Code Formatter (Prettier): Markdown',
    match: any(PRETTIER, plugins('markdown', 'babel', 'estree')),
  },
  {
    id: 'prettier-yaml',
    label: 'Prettier: YAML',
    desc: 'Formatear YAML con Prettier.',
    tools: 'Code Formatter (Prettier): YAML',
    match: any(PRETTIER, plugins('yaml')),
  },
  {
    id: 'terser',
    label: 'Terser: minificar JavaScript',
    desc: 'Comprimir y ofuscar JavaScript.',
    tools: 'JavaScript Minifier (Terser)',
    match: named('pkg-terser', 'terser.engine', 'pkg-engine-shared'),
  },
  {
    id: 'svgo',
    label: 'SVGO: optimizar SVG',
    desc: 'Reducir el tamaño de archivos SVG.',
    tools: 'SVG Optimizer (SVGO)',
    match: named('pkg-svgo', 'svgo.engine', 'pkg-engine-shared'),
  },
  {
    id: 'sqlite',
    label: 'SQLite: SQL Playground',
    desc: 'Motor SQL real (SQLite compilado a WebAssembly) para ejecutar consultas en el navegador.',
    tools: 'SQL Playground, SQL to JSON, SQL to CSV, SQL Schema Viewer',
    match: any(named('sql.worker', 'sql-wasm-browser'), lib('sqlcore', 'sqlclient', 'sqlformat', 'sqlschema')),
  },
  {
    id: 'sql-format',
    label: 'Formateo SQL',
    desc: 'Formatear SQL de varios dialectos (sql-formatter).',
    tools: 'SQL Formatter, SQL Minifier',
    match: uses('sql-formatter', 'nearley'),
  },
  {
    id: 'json-schema',
    label: 'JSON Schema (Ajv)',
    desc: 'Validar JSON contra un esquema (Ajv y sus formatos).',
    tools: 'JSON Schema Validator',
    match: uses('ajv', 'ajv-formats', 'fast-deep-equal', 'json-schema-traverse', 'fast-uri'),
  },
  {
    id: 'data-formats',
    label: 'YAML, XML, CSV y JSONPath',
    desc: 'Analizadores de YAML, XML, CSV y JSONPath.',
    tools: 'YAML ↔ JSON, YAML Formatter, XML ↔ JSON, XML Formatter, CSV ↔ JSON, JSONPath Tester',
    match: uses('yaml', 'fast-xml-parser', '@nodable/entities', 'xml-naming', 'anynum', 'strnum', 'papaparse', 'jsonpath-plus'),
  },
  {
    id: 'markdown-html',
    label: 'Markdown ↔ HTML',
    desc: 'Vista previa de Markdown (marked) y conversión de HTML a Markdown (turndown).',
    tools: 'Markdown Preview, HTML → Markdown',
    match: uses('marked', 'turndown'),
  },
  {
    id: 'codes',
    label: 'QR y códigos de barras',
    desc: 'Generar códigos QR y de barras.',
    tools: 'QR Code Generator, Barcode Generator',
    match: uses('qrcode', 'dijkstrajs', 'jsbarcode'),
  },
  {
    id: 'misc',
    label: 'Utilidades pequeñas',
    desc: 'Comparar textos, certificados X.509, claves SSH, gzip, calculadora, biblioteca de regex y datos de referencia.',
    tools:
      'Text Diff, Certificate Inspector, SSH Key Inspector, Gzip / Deflate Inspector, Scientific Calculator, Regex Library, Cron Expression Builder',
    match: any(named('pkg-diff', 'diff.engine'), uses('fflate'), lib('x509', 'ssh', 'gzip', 'calc', 'regexlib', 'refdata', 'cronbuild')),
  },
];

export type AssignedPackage = { id: string; label: string; desc: string; tools: string; files: string[] };

/** Reparte los archivos opcionales (los que NO son núcleo) en paquetes. `unclaimed` = archivos que ningún paquete reclama. */
export function assignPackages(
  optional: string[],
  moduleIdsOf: (file: string) => string[] = () => [],
  defs: PackageDef[] = PACKAGES,
): { packages: AssignedPackage[]; unclaimed: string[] } {
  const infos = optional.map((f) => fileInfo(f, moduleIdsOf(f)));
  const claimed = new Set<string>();
  const packages = defs
    .map((d) => {
      const files = infos.filter((i) => d.match(i)).map((i) => i.file);
      files.forEach((f) => claimed.add(f));
      return { id: d.id, label: d.label, desc: d.desc, tools: d.tools, files: files.sort() };
    })
    .filter((p) => p.files.length > 0);
  return { packages, unclaimed: optional.filter((f) => !claimed.has(f)).sort() };
}
