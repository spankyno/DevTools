import type { Opts, ToolDef } from '../tools/types';
import { dflt } from '../tools/lib/interop';
import { tr } from '../i18n/core';

export type ExportId = 'native' | 'json' | 'csv' | 'session';
export type ExportItem = { id: ExportId; label: string; ext: string; mime: string };
export const MAX_CSV_ROWS = 200_000;

const LABELS: Record<string, string> = {
  txt: tr('Texto (.txt)'),
  html: 'HTML (.html)',
  json: 'JSON (.json)',
  svg: 'SVG (.svg)',
  css: 'CSS (.css)',
  md: 'Markdown (.md)',
};

export function nativeFormat(tool: ToolDef): ExportItem {
  const ext = tool.export?.ext ?? (tool.view === 'html' || tool.view === 'sandbox' ? 'html' : tool.view === 'tree' ? 'json' : 'txt');
  const mime = tool.export?.mime ?? (ext === 'html' ? 'text/html' : ext === 'json' ? 'application/json' : 'text/plain');
  return { id: 'native', label: LABELS[ext] ?? tr('Archivo .{0}', ext), ext, mime };
}

export function parsedJson(output: string): object | undefined {
  const t = output.trim();
  if (!/^[[{]/.test(t)) return undefined;
  try {
    const v = JSON.parse(t);
    return v && typeof v === 'object' ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Si el resultado es un array JSON tabulable, devuelve cabecera y filas. */
export function jsonRows(output: string): { fields: string[] | null; rows: unknown[][] } | null {
  const v = parsedJson(output);
  if (!Array.isArray(v) || !v.length || v.length > MAX_CSV_ROWS) return null;
  const cell = (x: unknown) => (x === null || x === undefined ? '' : typeof x === 'object' ? JSON.stringify(x) : x);
  if (v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
    const fields = [...new Set(v.flatMap((x) => Object.keys(x as object)))];
    return { fields, rows: v.map((x) => fields.map((f) => cell((x as Record<string, unknown>)[f]))) };
  }
  if (v.every((x) => Array.isArray(x))) return { fields: null, rows: (v as unknown[][]).map((r) => r.map(cell)) };
  if (v.every((x) => x === null || typeof x !== 'object')) return { fields: [tr('valor')], rows: v.map((x) => [cell(x)]) };
  return null;
}

export function exportItems(tool: ToolDef, output: string, sensitive: boolean): ExportItem[] {
  const native = nativeFormat(tool);
  const items: ExportItem[] = [native];
  if (parsedJson(output) !== undefined && native.ext !== 'json')
    items.push({ id: 'json', label: tr('JSON formateado (.json)'), ext: 'json', mime: 'application/json' });
  if (jsonRows(output)) items.push({ id: 'csv', label: 'CSV (.csv)', ext: 'csv', mime: 'text/csv' });
  if (!sensitive) items.push({ id: 'session', label: tr('Sesión completa (.json)'), ext: 'json', mime: 'application/json' });
  return items;
}

export async function toCsv(output: string): Promise<string> {
  const t = jsonRows(output);
  if (!t) throw new Error(tr('El resultado no es una tabla que se pueda exportar a CSV.'));
  const Papa = dflt<{ unparse: (d: unknown, o: unknown) => string }>(await import('papaparse'));
  // escapeFormulae: evita la inyección de fórmulas al abrir el CSV en Excel/Calc.
  return Papa.unparse(t.fields ? { fields: t.fields, data: t.rows } : t.rows, { newline: '\n', escapeFormulae: true });
}

export const stamp = (now: number) => {
  const d = new Date(now),
    p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
export const fileName = (tool: ToolDef, ext: string, now: number) => `${tool.id}-${stamp(now)}.${ext}`;

export type ExportCtx = { tool: ToolDef; output: string; input: string; extra: string; opts: Opts; now?: number };
export async function buildExport(id: ExportId, c: ExportCtx): Promise<{ name: string; mime: string; text: string }> {
  const now = c.now ?? Date.now();
  const item = exportItems(c.tool, c.output, false).find((i) => i.id === id);
  if (!item) throw new Error(tr('Formato de exportación no disponible para este resultado.'));
  const name = fileName(c.tool, item.ext, now);
  switch (id) {
    case 'native':
      return { name, mime: item.mime, text: c.output };
    case 'json':
      return { name, mime: item.mime, text: JSON.stringify(parsedJson(c.output), null, 2) };
    case 'csv':
      return { name, mime: item.mime, text: await toCsv(c.output) };
    default:
      return {
        name,
        mime: item.mime,
        text: JSON.stringify(
          {
            format: 'devtools-toolbox-session',
            version: 1,
            tool: { id: c.tool.id, name: c.tool.name },
            exportedAt: new Date(now).toISOString(),
            input: c.input,
            extra: c.extra,
            options: c.opts,
            output: c.output,
          },
          null,
          2,
        ),
      };
  }
}
