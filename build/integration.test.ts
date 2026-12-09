import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
// Presupuesto del trozo de entrada (bytes sin comprimir). Súbelo solo a propósito: es lo que se descarga siempre.
// Hoy ≈ 539 kB (v1.6.0). Se subió de 540 kB a 550 kB al añadir las cuatro herramientas SQL: el crecimiento viene de que TODAS las definiciones
// (textos, muestras y consejos incluidos) viven en el trozo de entrada. La solución de fondo es cargarlas bajo demanda (fase B de la hoja de ruta);
// no subir este límite otra vez sin hacerla.
const ENTRY_BUDGET = 550_000;

type Out = { fileName: string; type: 'chunk' | 'asset'; isEntry?: boolean; code?: string; source?: string | Uint8Array };

async function realBuild() {
  // vitest fuerza NODE_ENV=test, lo que metería React en modo desarrollo y falsearía el tamaño.
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const res = (await build({
      root,
      mode: 'production',
      logLevel: 'silent',
      build: { write: false, outDir: join(root, 'dist-test') },
    })) as unknown as { output: Out[] } | { output: Out[] }[];
    return summarize((Array.isArray(res) ? res[0] : res).output);
  } finally {
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;
  }
}
function summarize(out: Out[]) {
  const get = (n: string) => out.find((o) => o.fileName === n);
  return { out, sw: String(get('sw.js')?.source ?? ''), get };
}
const list = (src: string, name: 'CORE' | 'ALL'): string[] => JSON.parse(new RegExp(`const ${name} = (\\[.*?\\]);`).exec(src)![1]);

describe('build real de Vite', () => {
  it('genera un sw.js coherente con los archivos reales', async () => {
    const { out, sw, get } = await realBuild();
    expect(sw).not.toBe('');
    expect(sw).not.toMatch(/__BUILD_ID__|__CORE__|__ALL__/);
    const core = list(sw, 'CORE'),
      all = list(sw, 'ALL');
    const names = new Set(out.map((o) => o.fileName));

    // el HTML debe estar en el núcleo (el plugin corre después del plugin HTML de Vite)
    expect(core).toContain('index.html');
    expect(core).toContain('manifest.webmanifest');
    for (const icon of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) expect(core).toContain(icon);
    const entry = out.find((o) => o.type === 'chunk' && o.isEntry)!;
    expect(core).toContain(entry.fileName);
    expect(core.some((f) => f.endsWith('.css'))).toBe(true);
    // las fuentes son locales y forman parte del núcleo (la app se ve igual sin conexión)
    expect(core.filter((f) => f.endsWith('.woff2')).length).toBeGreaterThanOrEqual(4);
    // las páginas del sandbox del Playground se precachean (el iframe debe cargar sin conexión)
    for (const f of ['sandbox/run.htm', 'sandbox/run-net.htm']) expect(core).toContain(f);

    // privacidad: ninguna referencia a servidores de fuentes ni a otros orígenes de recursos en el HTML, el CSS o los trozos
    const external = out.flatMap((o) => {
      const text = o.type === 'chunk' ? String(o.code ?? '') : String(o.source);
      return /fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs\./.test(text) ? [o.fileName] : [];
    });
    expect(external, 'archivos que referencian CDNs o servidores de fuentes').toEqual([]);

    // todo lo listado existe (en el bundle o en /public) y no se lista nada dos veces
    for (const f of [...core, ...all]) expect(names.has(f) || existsSync(join(root, 'public', f)), f).toBe(true);
    expect(new Set([...core, ...all]).size).toBe(core.length + all.length);
    expect(core.filter((f) => all.includes(f))).toEqual([]);

    // los trozos de librerías pesadas son diferidos, no núcleo
    for (const heavy of ['prettier', 'svgo', 'terser', 'typescript', 'yaml'])
      expect(all.some((f) => f.includes(heavy)) || out.every((o) => !o.fileName.includes(heavy)), heavy).toBe(true);
    expect(core.every((f) => !/prettier|svgo|typescript/.test(f))).toBe(true);
    expect(all.length).toBeGreaterThan(15);

    // el HTML enlaza lo que se precachea
    const html = String(get('index.html')!.source);
    expect(html).toContain(entry.fileName);
    expect(html).toContain('manifest.webmanifest');
    expect(html).toContain('icon-192.png');

    // el id de versión es estable entre builds idénticos
    const again = await realBuild();
    expect(/const VERSION = '([0-9a-f]{12})'/.exec(again.sw)![1]).toBe(/const VERSION = '([0-9a-f]{12})'/.exec(sw)![1]);
  }, 120_000);

  it('el trozo de entrada respeta el presupuesto de tamaño', async () => {
    const { out } = await realBuild();
    const entry = out.find((o) => o.type === 'chunk' && o.isEntry)!;
    expect(Buffer.byteLength(entry.code!)).toBeLessThan(ENTRY_BUDGET);
    // ninguna librería pesada debe colarse en la entrada (marcadores internos de cada librería, no nombres de nuestras herramientas)
    const markers: Record<string, string> = {
      terser: 'reduce_vars',
      prettier: 'printDocToString',
      svgo: 'convertPathData',
      yaml: 'YAMLParseError',
      'sql-formatter': 'logicalOperatorNewline',
    };
    // el marcador debe existir en algún trozo diferido; si no, la comprobación sería vacía (los minificadores renombran identificadores)
    const unseen = Object.entries(markers)
      .filter(([, m]) => !out.some((o) => o !== entry && o.code?.includes(m)))
      .map(([lib]) => lib);
    expect(unseen, `marcadores que ya no existen en ningún trozo diferido: ${unseen.join(', ')}`).toEqual([]);
    const leaked = Object.entries(markers)
      .filter(([, m]) => entry.code!.includes(m))
      .map(([lib]) => lib);
    expect(leaked, `librerías pesadas dentro del trozo de entrada: ${leaked.join(', ')}`).toEqual([]);
  }, 120_000);
});
