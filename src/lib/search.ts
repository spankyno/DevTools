import type { ToolListing } from '../tools/types';
import { KEYWORDS } from './keywords';

export const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const wordStart = (hay: string, tok: string) => hay.split(/[\s\-_/·,.:()]+/).some((w) => w.startsWith(tok));
const subsequence = (hay: string, tok: string) => {
  let i = 0;
  for (const c of hay) if (c === tok[i] && ++i === tok.length) return true;
  return false;
};

type Fields = { name: string; id: string; cat: string; desc: string; kw: string };
const fieldsOf = (t: ToolListing): Fields => ({
  name: norm(t.name),
  id: norm(t.id),
  cat: norm(t.category),
  desc: norm(t.desc),
  kw: norm(KEYWORDS[t.id] ?? ''),
});

function tokenScore(tok: string, f: Fields): number {
  if (f.name === tok) return 120;
  if (f.name.startsWith(tok)) return 100;
  if (wordStart(f.name, tok)) return 80;
  if (f.name.includes(tok)) return 60;
  if (f.id === tok) return 90;
  if (wordStart(f.kw, tok)) return 55;
  if (f.id.includes(tok)) return 50;
  if (f.kw.includes(tok)) return 40;
  if (f.cat.includes(tok)) return 30;
  if (f.desc.includes(tok)) return 20;
  if (tok.length >= 3 && subsequence(f.name, tok)) return 10;
  return 0;
}

/** Puntuación de una herramienta para una consulta (todas las palabras deben coincidir). 0 = no coincide. */
export function scoreTool(query: string, t: ToolListing): number {
  const toks = norm(query).split(/\s+/).filter(Boolean);
  if (!toks.length) return 0;
  const f = fieldsOf(t);
  let total = 0;
  for (const tok of toks) {
    const s = tokenScore(tok, f);
    if (!s) return 0;
    total += s;
  }
  return total;
}

export function searchTools<T extends ToolListing>(query: string, tools: T[], boost: (id: string) => number = () => 0): T[] {
  // En empate manda el orden del registro (p. ej. «json» → JSON Formatter antes que JSON Diff).
  return tools
    .map((t, i) => ({ t, i, s: scoreTool(query, t) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s + boost(b.t.id) - (a.s + boost(a.t.id)) || a.i - b.i)
    .map((x) => x.t);
}
