import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tools as full, toolById as fullById } from '../registry';
import { categories, isSensitive, loadTool, peekTool, toolById, tools } from '../catalog';

// El índice ligero (index.generated.ts) debe reflejar EXACTAMENTE las definiciones. Si falla: npm run gen:index
describe('catálogo ligero (índice generado)', () => {
  it('mismas herramientas, mismo orden y mismos datos que las definiciones completas', () => {
    expect(tools.map((t) => t.id)).toEqual(full.map((t) => t.id));
    for (const [i, m] of tools.entries()) {
      const d = full[i];
      expect({ id: m.id, name: m.name, desc: m.desc, category: m.category, icon: m.icon, order: m.order, sensitive: m.sensitive }).toEqual({
        id: d.id,
        name: d.name,
        desc: d.desc,
        category: d.category,
        icon: d.icon,
        order: d.order,
        sensitive: d.sensitive,
      });
      expect(isSensitive(m), m.id).toBe(isSensitive(d));
    }
    expect(categories[0]).toBe('Todas');
    expect(categories.length).toBeGreaterThan(10);
  });

  it('cada herramienta apunta al archivo de defs que realmente la contiene', async () => {
    const dir = fileURLToPath(new URL('../defs/', import.meta.url));
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(new Set(tools.map((t) => t.file))).toEqual(new Set(files.map((f) => f.replace(/\.ts$/, ''))));
    for (const t of tools) expect(readFileSync(join(dir, `${t.file}.ts`), 'utf8'), t.id).toContain(`id: '${t.id}'`);
  });

  it('el índice no lleva nada pesado: sin muestras, opciones ni funciones', () => {
    for (const t of tools)
      expect(
        Object.keys(t).every((k) => ['id', 'name', 'desc', 'category', 'icon', 'order', 'sensitive', 'file'].includes(k)),
        t.id,
      ).toBe(true);
  });
});

describe('loadTool (carga bajo demanda)', () => {
  it('carga la definición completa de las 126 herramientas, coherente con el índice', async () => {
    expect(tools.length).toBe(126);
    for (const m of tools) {
      const t = await loadTool(m.id);
      expect(t.id).toBe(m.id);
      expect(t.name).toBe(m.name);
      expect(typeof t.run).toBe('function');
      expect(t.sample, m.id).toBeDefined();
      expect(t).toBe(fullById.get(m.id)); // mismo objeto: el módulo se evalúa una sola vez
    }
  });

  it('cachea: la segunda carga devuelve el mismo objeto y peekTool lo ve al instante', async () => {
    const a = await loadTool('x509');
    expect(peekTool('x509')).toBe(a);
    expect(await loadTool('x509')).toBe(a);
    expect(peekTool('no-existe')).toBeUndefined();
  });

  it('una herramienta desconocida da un error claro', async () => {
    await expect(loadTool('no-existe')).rejects.toThrow(/Herramienta desconocida/);
    expect(toolById.has('no-existe')).toBe(false);
  });
});

// Si la interfaz importara el registro ansioso, las 126 definiciones volverían al trozo de entrada (ver el presupuesto en build/).
describe('la aplicación no importa el registro ansioso', () => {
  it('ningún archivo de src/ (salvo pruebas y el propio registro) importa tools/registry', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) {
          if (n !== '__tests__' && n !== 'assets') walk(p);
        } else if (
          /\.(ts|tsx)$/.test(n) &&
          !/\.test\.(ts|tsx)$/.test(n) &&
          n !== 'registry.ts' &&
          /from\s+['"][^'"]*\/registry['"]/.test(readFileSync(p, 'utf8'))
        )
          offenders.push(p.slice(root.length));
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});

// La unidad de carga es el archivo de src/tools/defs/: un archivo por categoría, para que abrir una herramienta
// solo descargue herramientas de su propia categoría (y para que el inglés se traduzca archivo a archivo).
describe('definiciones agrupadas por categoría', () => {
  it('cada archivo de defs/ contiene una sola categoría y cada categoría vive en un solo archivo', () => {
    const porArchivo = new Map<string, Set<string>>();
    const porCategoria = new Map<string, Set<string>>();
    for (const t of tools) {
      porArchivo.set(t.file, (porArchivo.get(t.file) ?? new Set()).add(t.category));
      porCategoria.set(t.category, (porCategoria.get(t.category) ?? new Set()).add(t.file));
    }
    for (const [file, cats] of porArchivo) expect([...cats], `${file}.ts mezcla categorías`).toHaveLength(1);
    for (const [cat, files] of porCategoria) expect([...files], `«${cat}» está repartida en varios archivos`).toHaveLength(1);
  });
});
