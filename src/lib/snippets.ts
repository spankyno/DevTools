import type { Opts } from '../tools/types';
import { newId } from './storage';
import { containsSecret } from './privacy';
import { tr } from '../i18n/core';

export type Snippet = {
  id: string;
  toolId: string;
  name: string;
  input: string;
  extra: string;
  opts: Opts;
  createdAt: number;
  updatedAt: number;
};
export type SnippetDraft = Pick<Snippet, 'toolId' | 'name' | 'input' | 'extra' | 'opts'>;

export const SNIPPET_LIMIT = 500;
export const SNIPPET_FIELD_MAX = 100_000;
export const NAME_MAX = 80;
export const FILE_FORMAT = 'devtools-toolbox-snippets';

export type SaveResult =
  { ok: true; list: Snippet[]; snippet: Snippet } | { ok: false; reason: 'sensitive-tool' | 'secret' | 'empty-name' | 'too-big' | 'limit' };

export function addSnippet(list: Snippet[], d: SnippetDraft, sensitiveTool: boolean, now = Date.now(), id = newId()): SaveResult {
  const name = d.name.trim().slice(0, NAME_MAX);
  if (sensitiveTool) return { ok: false, reason: 'sensitive-tool' };
  if (!name) return { ok: false, reason: 'empty-name' };
  if (d.input.length > SNIPPET_FIELD_MAX || d.extra.length > SNIPPET_FIELD_MAX) return { ok: false, reason: 'too-big' };
  if (containsSecret(d.input, d.extra, ...Object.values(d.opts).map(String))) return { ok: false, reason: 'secret' };
  if (list.length >= SNIPPET_LIMIT) return { ok: false, reason: 'limit' };
  const snippet: Snippet = { id, toolId: d.toolId, name, input: d.input, extra: d.extra, opts: d.opts, createdAt: now, updatedAt: now };
  return { ok: true, list: [snippet, ...list], snippet };
}
export const renameSnippet = (list: Snippet[], id: string, name: string, now = Date.now()) => {
  const n = name.trim().slice(0, NAME_MAX);
  return n ? list.map((s) => (s.id === id ? { ...s, name: n, updatedAt: now } : s)) : list;
};
export const removeSnippet = (list: Snippet[], id: string) => list.filter((s) => s.id !== id);

const clean = (r: unknown, known: (id: string) => boolean): Snippet | null => {
  if (!r || typeof r !== 'object') return null;
  const s = r as Record<string, unknown>;
  if (typeof s.toolId !== 'string' || !known(s.toolId) || typeof s.name !== 'string' || !s.name.trim()) return null;
  if (
    typeof s.input !== 'string' ||
    typeof s.extra !== 'string' ||
    s.input.length > SNIPPET_FIELD_MAX ||
    s.extra.length > SNIPPET_FIELD_MAX
  )
    return null;
  const opts =
    s.opts && typeof s.opts === 'object' && !Array.isArray(s.opts)
      ? Object.fromEntries(Object.entries(s.opts as object).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)))
      : {};
  const now = Date.now();
  return {
    id: typeof s.id === 'string' ? s.id : newId(),
    toolId: s.toolId,
    name: s.name.trim().slice(0, NAME_MAX),
    input: s.input,
    extra: s.extra,
    opts: opts as Opts,
    createdAt: typeof s.createdAt === 'number' ? s.createdAt : now,
    updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : now,
  };
};

export function validateSnippets(raw: unknown, known: (id: string) => boolean): Snippet[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .map((r) => clean(r, known))
    .filter((s): s is Snippet => !!s)
    .slice(0, SNIPPET_LIMIT);
}

export const serializeSnippets = (list: Snippet[], now = Date.now()) =>
  JSON.stringify({ format: FILE_FORMAT, version: 1, exportedAt: new Date(now).toISOString(), snippets: list }, null, 2);

export type ImportReport = {
  added: Snippet[];
  unknownTool: number;
  sensitive: number;
  secret: number;
  invalid: number;
  duplicates: number;
  overLimit: number;
};

/** Importa un archivo exportado: valida cada snippet, descarta duplicados y respeta el límite. Nunca lanza con JSON ajeno. */
export function parseSnippetsFile(
  text: string,
  existing: Snippet[],
  known: (id: string) => boolean,
  isSensitive: (id: string) => boolean,
): ImportReport | { error: string } {
  if (text.length > 10_000_000) return { error: tr('El archivo es demasiado grande (máx. 10 MB).') };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: tr('El archivo no es un JSON válido.') };
  }
  const file = data as { format?: unknown; snippets?: unknown } | null;
  if (!file || typeof file !== 'object' || file.format !== FILE_FORMAT || !Array.isArray(file.snippets))
    return { error: tr('No parece un archivo de snippets de DevTools Toolbox.') };
  const rep: ImportReport = { added: [], unknownTool: 0, sensitive: 0, secret: 0, invalid: 0, duplicates: 0, overLimit: 0 };
  const key = (s: Pick<Snippet, 'toolId' | 'name' | 'input' | 'extra'>) => JSON.stringify([s.toolId, s.name, s.input, s.extra]);
  const seen = new Set(existing.map(key));
  for (const r of file.snippets) {
    const toolId = (r as { toolId?: unknown } | null)?.toolId;
    if (typeof toolId === 'string' && !known(toolId)) {
      rep.unknownTool++;
      continue;
    }
    const s = clean(r, known);
    if (!s) {
      rep.invalid++;
      continue;
    }
    if (isSensitive(s.toolId)) {
      rep.sensitive++;
      continue;
    }
    if (containsSecret(s.input, s.extra, ...Object.values(s.opts).map(String))) {
      rep.secret++;
      continue;
    }
    if (seen.has(key(s))) {
      rep.duplicates++;
      continue;
    }
    if (existing.length + rep.added.length >= SNIPPET_LIMIT) {
      rep.overLimit++;
      continue;
    }
    seen.add(key(s));
    rep.added.push({ ...s, id: newId() });
  }
  return rep;
}
