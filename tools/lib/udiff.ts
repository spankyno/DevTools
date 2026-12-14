// Analizador de diffs unificados (git diff, diff -u). Sin dependencias: se usa también en vistas previas síncronas.
export type UHunk = { header: string; oldStart: number; newStart: number; lines: string[] };
export type UFile = { oldName: string; newName: string; status: 'M' | 'A' | 'D' | 'R' | 'B'; hunks: UHunk[]; add: number; del: number };

const clean = (n: string) =>
  n
    .replace(/\t.*$/, '')
    .replace(/^"|"$/g, '')
    .replace(/^[ab]\//, '');

export function parseUnifiedDiff(text: string): UFile[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const files: UFile[] = [];
  let cur: UFile | null = null;
  const start = (o = '', n = ''): UFile => {
    const f: UFile = { oldName: o, newName: n, status: 'M', hunks: [], add: 0, del: 0 };
    files.push(f);
    return f;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m: RegExpExecArray | null;
    if ((m = /^diff --git a\/(.+?) b\/(.+)$/.exec(l))) {
      cur = start(m[1], m[2]);
      continue;
    }
    if (l.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
      if (!cur || cur.hunks.length) cur = start();
      const o = l.slice(4),
        n = lines[i + 1].slice(4);
      cur.oldName = o.startsWith('/dev/null') ? '/dev/null' : clean(o);
      cur.newName = n.startsWith('/dev/null') ? '/dev/null' : clean(n);
      i++;
      continue;
    }
    if (cur && /^new file mode/.test(l)) {
      cur.status = 'A';
      continue;
    }
    if (cur && /^deleted file mode/.test(l)) {
      cur.status = 'D';
      continue;
    }
    if (cur && (m = /^rename (from|to) (.+)$/.exec(l))) {
      cur.status = 'R';
      if (m[1] === 'from') cur.oldName = m[2];
      else cur.newName = m[2];
      continue;
    }
    if (cur && /^Binary files .* differ$|^GIT binary patch/.test(l)) {
      cur.status = 'B';
      continue;
    }
    if ((m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l))) {
      if (!cur) cur = start();
      const h: UHunk = { header: l, oldStart: +m[1], newStart: +m[3], lines: [] };
      let ro = m[2] === undefined ? 1 : +m[2],
        rn = m[4] === undefined ? 1 : +m[4];
      while ((ro > 0 || rn > 0) && i + 1 < lines.length) {
        const c = lines[i + 1];
        if (c.startsWith('\\')) {
          h.lines.push(c);
          i++;
          continue;
        }
        const t = c[0];
        if (t === '+') {
          rn--;
          cur.add++;
        } else if (t === '-') {
          ro--;
          cur.del++;
        } else if (t === ' ' || c === '') {
          ro--;
          rn--;
        } else break;
        h.lines.push(c === '' ? ' ' : c);
        i++;
      }
      while (lines[i + 1]?.startsWith('\\')) {
        h.lines.push(lines[i + 1]);
        i++;
      }
      cur.hunks.push(h);
    }
  }
  for (const f of files) {
    if (f.status === 'M' && f.oldName === '/dev/null') f.status = 'A';
    else if (f.status === 'M' && f.newName === '/dev/null') f.status = 'D';
    else if (f.status === 'M' && f.oldName && f.newName && f.oldName !== f.newName) f.status = 'R';
  }
  return files.filter((f) => f.hunks.length || f.status === 'B' || f.status === 'R' || f.status === 'A' || f.status === 'D');
}
