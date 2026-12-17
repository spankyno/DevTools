import { CATEGORY_ORDER, type ToolDef, type ToolMeta } from './types';
import { tr } from '../i18n/core';
import { TOOL_INDEX } from './index.generated';

// Catálogo LIGERO: es lo único de las herramientas que va en el trozo de entrada (nombre, descripción, categoría, icono…).
// La definición completa (muestra, opciones, `run`…) se carga al abrir la herramienta con `loadTool`.
// `registry.ts` es la versión ansiosa con todo cargado: solo la usan las pruebas y el generador del índice.
// Nombre y descripción del índice (generado, en español) se traducen aquí, al arrancar (el idioma ya está fijado).
export const tools: ToolMeta[] = TOOL_INDEX.map((m) => ({ ...m, name: tr(m.name), desc: tr(m.desc) }));
export const toolById = new Map(tools.map((t) => [t.id, t]));
export const categories: string[] = ['Todas', ...CATEGORY_ORDER.filter((c) => tools.some((t) => t.category === c))];

/** ¿La herramienta maneja secretos? (contraseñas, JWT, claves, cadenas de conexión, cabeceras con cookies…) */
export const isSensitive = (t: Pick<ToolMeta, 'sensitive' | 'category'>) => t.sensitive ?? t.category === 'Seguridad';

// Un módulo por archivo de ./defs (agrupa las herramientas de un tema): se pide una vez y sirve a todas las de ese archivo.
const modules = import.meta.glob('./defs/*.ts', { import: 'default' }) as Record<string, () => Promise<ToolDef | ToolDef[]>>;
const files = new Map<string, Promise<ToolDef[]>>();
const loaded = new Map<string, ToolDef>();

function loadFile(file: string): Promise<ToolDef[]> {
  let p = files.get(file);
  if (!p) {
    const load = modules[`./defs/${file}.ts`];
    if (!load) return Promise.reject(new Error(tr('No se encuentra el módulo de herramientas «{0}».', file)));
    p = load().then((m) => {
      const list = [m].flat();
      for (const t of list) loaded.set(t.id, t);
      return list;
    });
    // Si falla (p. ej. sin conexión y sin el trozo en caché), el siguiente intento vuelve a pedirlo en vez de repetir el error.
    p.catch(() => files.delete(file));
    files.set(file, p);
  }
  return p;
}

/** Definición ya cargada, si la hay (permite pintar al instante una herramienta que ya se abrió). */
export const peekTool = (id: string): ToolDef | undefined => loaded.get(id);

/** Carga la definición completa de una herramienta. */
export async function loadTool(id: string): Promise<ToolDef> {
  const meta = toolById.get(id);
  if (!meta) throw new Error(tr('Herramienta desconocida: «{0}».', id));
  const hit = loaded.get(id);
  if (hit) return hit;
  const list = await loadFile(meta.file);
  const t = list.find((x) => x.id === id);
  if (!t) throw new Error(tr('La herramienta «{0}» no está en {1}.ts: el índice está desactualizado (npm run gen:index).', id, meta.file));
  return t;
}

/** Pide la definición en segundo plano (al pasar el ratón por una tarjeta) sin propagar errores. */
export const preloadTool = (id: string) => {
  if (!loaded.has(id)) void loadTool(id).catch(() => undefined);
};
