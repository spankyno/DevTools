// Genera src/tools/index.generated.ts: el índice ligero de herramientas (ver ToolMeta en src/tools/types.ts).
// Carga las definiciones con el propio Vite (ssrLoadModule), así que usa exactamente el mismo código que el navegador.
//   npm run gen:index           → escribe el archivo
//   npm run gen:index -- --check → falla si el archivo guardado no está al día (lo usa CI)
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createServer } from 'vite';
import { format } from 'prettier';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'src/tools/index.generated.ts');
const check = process.argv.includes('--check');

const server = await createServer({
  root,
  configFile: false,
  logLevel: 'silent',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const registry = await server.ssrLoadModule('/src/tools/registry.ts');
  const fileOf = new Map();
  for (const f of readdirSync(join(root, 'src/tools/defs')).filter((n) => n.endsWith('.ts'))) {
    const mod = await server.ssrLoadModule(`/src/tools/defs/${f}`);
    for (const t of [mod.default].flat()) {
      if (fileOf.has(t.id)) throw new Error(`Id de herramienta duplicado: «${t.id}» (${fileOf.get(t.id)} y ${f}).`);
      fileOf.set(t.id, f.replace(/\.ts$/, ''));
    }
  }
  const meta = registry.tools.map((t) => {
    const m = { id: t.id, name: t.name, desc: t.desc, category: t.category, icon: t.icon };
    if (t.order !== undefined) m.order = t.order;
    if (t.sensitive !== undefined) m.sensitive = t.sensitive;
    m.file = fileOf.get(t.id);
    return m;
  });
  const src = `// GENERADO por scripts/gen-index.mjs — no editar a mano. Regenerar con: npm run gen:index
import type { ToolMeta } from './types';

export const TOOL_INDEX: ToolMeta[] = ${JSON.stringify(meta, null, 2)};
`;
  const text = await format(src, { parser: 'typescript', printWidth: 140, singleQuote: true, trailingComma: 'all' });
  const old = existsSync(out) ? readFileSync(out, 'utf8') : '';
  if (check) {
    if (old !== text) {
      console.error('src/tools/index.generated.ts no está al día. Ejecuta: npm run gen:index');
      process.exitCode = 1;
    } else console.log(`Índice al día (${meta.length} herramientas).`);
  } else {
    if (old !== text) writeFileSync(out, text);
    console.log(`${old === text ? 'Sin cambios' : 'Escrito'}: ${meta.length} herramientas → src/tools/index.generated.ts`);
  }
} finally {
  await server.close();
}
