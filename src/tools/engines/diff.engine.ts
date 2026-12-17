import { tr } from '../../i18n/core';
export type DiffJob = { a: string; b: string; mode: string; ws: boolean; context: number };

const norm = (s: string) => (s === '' || s.endsWith('\n') ? s : s + '\n');

export default async function run(j: DiffJob): Promise<string> {
  const D = await import('diff');
  const a = j.a.replace(/\r\n/g, '\n'),
    b = j.b.replace(/\r\n/g, '\n');
  const same = tr('✓ Sin diferencias.');
  if (j.mode === 'patch') {
    const ctx = Math.min(20, Math.max(0, Math.floor(Number(j.context)) || 0));
    const p = D.createTwoFilesPatch(tr('a/texto'), tr('b/texto'), norm(a), norm(b), '', '', { context: ctx, ignoreWhitespace: j.ws });
    return p.includes('@@') ? p.replace(/^=+\n/, '') : same;
  }
  if (j.mode === 'words' || j.mode === 'chars') {
    const parts = j.mode === 'words' ? (j.ws ? D.diffWords(a, b) : D.diffWordsWithSpace(a, b)) : D.diffChars(a, b);
    if (parts.every((p) => !p.added && !p.removed)) return same;
    return parts.map((p) => (p.added ? `{+${p.value}+}` : p.removed ? `[-${p.value}-]` : p.value)).join('');
  }
  const parts = D.diffLines(norm(a), norm(b), { ignoreWhitespace: j.ws });
  if (parts.every((p) => !p.added && !p.removed)) return same;
  return parts
    .flatMap((p) =>
      p.value
        .replace(/\n$/, '')
        .split('\n')
        .map((l) => (p.added ? '+ ' : p.removed ? '- ' : '  ') + l),
    )
    .join('\n');
}
