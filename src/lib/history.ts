import type { Opts } from '../tools/types';
import { newId } from './storage';
import { containsSecret } from './privacy';
import { locale, tr } from '../i18n/core';

export type HistoryEntry = { id: string; toolId: string; at: number; input: string; extra: string; opts: Opts };

export const HISTORY_LIMIT = 100;
export const MAX_FIELD = 50_000; // caracteres por campo
export const MAX_TOTAL = 1_500_000; // caracteres entre todas las entradas (≈ 3 MB en localStorage)

const stable = (o: unknown): string => JSON.stringify(o, Object.keys((o ?? {}) as object).sort());
type Run = Pick<HistoryEntry, 'toolId' | 'input' | 'extra' | 'opts'>;
const sameRun = (a: Run, b: Run) =>
  a.toolId === b.toolId && a.input === b.input && a.extra === b.extra && stable(a.opts) === stable(b.opts);
const size = (e: HistoryEntry) => e.input.length + e.extra.length + 120;

/** ¿Se puede guardar esta ejecución? (herramienta no sensible, tamaño razonable y sin secretos evidentes) */
export function isRecordable(sensitive: boolean, input: string, extra: string): boolean {
  if (sensitive) return false;
  if (input.length > MAX_FIELD || extra.length > MAX_FIELD) return false;
  return !containsSecret(input, extra);
}

/** Añade una ejecución al principio. Si ya existía idéntica, solo sube y actualiza la fecha. */
export function addEntry(list: HistoryEntry[], e: Omit<HistoryEntry, 'id' | 'at'>, at = Date.now(), id = newId()): HistoryEntry[] {
  const next = [{ ...e, id, at }, ...list.filter((x) => !sameRun(x, e))].slice(0, HISTORY_LIMIT);
  let total = 0;
  const out: HistoryEntry[] = [];
  for (const x of next) {
    total += size(x);
    if (total > MAX_TOTAL && out.length) break;
    out.push(x);
  }
  return out;
}

export const removeEntry = (list: HistoryEntry[], id: string) => list.filter((x) => x.id !== id);

export function summarize(e: Pick<HistoryEntry, 'input' | 'extra' | 'opts'>, max = 80): string {
  const line = (e.input.split(/\r?\n/).find((l) => l.trim()) ?? e.extra.split(/\r?\n/).find((l) => l.trim()) ?? '').trim();
  const text =
    line ||
    Object.entries(e.opts)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(', ') ||
    tr('(sin entrada)');
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

export function groupByDay(list: HistoryEntry[], now = Date.now()): { label: string; entries: HistoryEntry[] }[] {
  const start = (t: number) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const today = start(now),
    DAY = 86_400_000;
  const groups = new Map<number, HistoryEntry[]>();
  for (const e of list) {
    const k = start(e.at);
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const thisYear = new Date(now).getFullYear();
  return [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([k, entries]) => ({
      label:
        k === today
          ? tr('Hoy')
          : k === today - DAY
            ? tr('Ayer')
            : new Intl.DateTimeFormat(locale(), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                ...(new Date(k).getFullYear() !== thisYear ? { year: 'numeric' as const } : {}),
              }).format(new Date(k)),
      entries,
    }));
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function filterEntries(list: HistoryEntry[], q: string, nameOf: (id: string) => string): HistoryEntry[] {
  const t = norm(q.trim());
  return t ? list.filter((e) => norm(`${nameOf(e.toolId)} ${e.input} ${e.extra}`).includes(t)) : list;
}

const cleanOpts = (o: unknown): Opts =>
  o && typeof o === 'object' && !Array.isArray(o)
    ? (Object.fromEntries(Object.entries(o as object).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))) as Opts)
    : {};

/** Sanea lo leído del almacenamiento: descarta entradas mal formadas o de herramientas desconocidas. */
export function validateEntries(raw: unknown, known: (id: string) => boolean): HistoryEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: HistoryEntry[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const e = r as Record<string, unknown>;
    if (typeof e.id !== 'string' || typeof e.toolId !== 'string' || !known(e.toolId) || typeof e.at !== 'number' || !Number.isFinite(e.at))
      continue;
    if (typeof e.input !== 'string' || typeof e.extra !== 'string' || e.input.length > MAX_FIELD || e.extra.length > MAX_FIELD) continue;
    out.push({ id: e.id, toolId: e.toolId, at: e.at, input: e.input, extra: e.extra, opts: cleanOpts(e.opts) });
  }
  return out.slice(0, HISTORY_LIMIT);
}
