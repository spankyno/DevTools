import type { ToolDef } from '../types';
import { escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { parseUnifiedDiff } from '../lib/udiff';

const CSS = '<style>body{margin:0;font:12px/1.5 ui-monospace,Menlo,monospace;color:#1d2332}.r{white-space:pre-wrap;padding:0 8px;min-height:1.5em}.a{background:#e6ffec}.d{background:#ffebe9}.h{background:#ddf4ff;color:#0550ae}.f{background:#f0f1f5;font-weight:600;padding:4px 8px;border-top:1px solid #d0d4de}.n{display:inline-block;width:34px;color:#8a90a2;text-align:right;margin-right:8px;user-select:none}ins{background:#abf2bc;text-decoration:none}del{background:#ffc1bb}.m{color:#8a90a2}</style>';
const norm = (s: string) => (s === '' || s.endsWith('\n') ? s : s + '\n');

function previewText(mode: string, out: string): string {
  if (out.startsWith('✓')) return page(`<p style="padding:12px">${escapeHtml(out)}</p>`);
  if (mode === 'words' || mode === 'chars')
    return page(CSS + `<div class="r">${escapeHtml(out).replace(/\[-([\s\S]*?)-\]/g, '<del>$1</del>').replace(/\{\+([\s\S]*?)\+\}/g, '<ins>$1</ins>')}</div>`);
  return page(CSS + out.split('\n').map((l) => {
    const cls = mode === 'patch' ? (l.startsWith('@@') ? 'h' : l.startsWith('+') && !l.startsWith('+++') ? 'a' : l.startsWith('-') && !l.startsWith('---') ? 'd' : '') : l.startsWith('+ ') ? 'a' : l.startsWith('- ') ? 'd' : '';
    return `<div class="r ${cls}">${escapeHtml(l) || ' '}</div>`;
  }).join(''));
}

const tools: ToolDef[] = [
  {
    id: 'text-diff', name: 'Text Diff', desc: 'Compara dos textos por líneas, palabras o caracteres, o genera un parche unificado.', category: 'Texto', icon: '⇄',
    sample: 'Primera línea\nLínea que cambia\nFin', secondLabel: 'Segundo texto', secondSample: 'Primera línea\nLínea cambiada\nFin\nLínea nueva', inputLabel: 'Texto original',
    options: [
      { id: 'mode', label: 'Modo', type: 'select', default: 'lines', choices: [{ value: 'lines', label: 'Por líneas' }, { value: 'words', label: 'Por palabras' }, { value: 'chars', label: 'Por caracteres' }, { value: 'patch', label: 'Parche unificado (git apply)' }] },
      { id: 'ws', label: 'Ignorar espacios en blanco', type: 'checkbox', default: false },
      { id: 'context', label: 'Contexto (parche)', type: 'number', default: 3, min: 0, max: 20 },
    ],
    tip: 'En palabras y caracteres lo borrado se marca [-así-] y lo añadido {+así+}.',
    preview: (out, _i, _e, o) => previewText(String(o.mode), out),
    async run(input, extra, o) {
      const D = await import('diff');
      const a = input.replace(/\r\n/g, '\n'), b = extra.replace(/\r\n/g, '\n');
      const same = '✓ Sin diferencias.';
      if (o.mode === 'patch') {
        const ctx = Math.min(20, Math.max(0, Math.floor(Number(o.context)) || 0));
        const p = D.createTwoFilesPatch('a/texto', 'b/texto', norm(a), norm(b), '', '', { context: ctx, ignoreWhitespace: Boolean(o.ws) });
        return p.includes('@@') ? p.replace(/^=+\n/, '') : same;
      }
      if (o.mode === 'words' || o.mode === 'chars') {
        const parts = o.mode === 'words' ? (o.ws ? D.diffWords(a, b) : D.diffWordsWithSpace(a, b)) : D.diffChars(a, b);
        if (parts.every((p) => !p.added && !p.removed)) return same;
        return parts.map((p) => (p.added ? `{+${p.value}+}` : p.removed ? `[-${p.value}-]` : p.value)).join('');
      }
      const parts = D.diffLines(norm(a), norm(b), { ignoreWhitespace: Boolean(o.ws) });
      if (parts.every((p) => !p.added && !p.removed)) return same;
      return parts.flatMap((p) => p.value.replace(/\n$/, '').split('\n').map((l) => (p.added ? '+ ' : p.removed ? '- ' : '  ') + l)).join('\n');
    },
  },
  {
    id: 'git-diff', name: 'Git Diff Viewer', desc: 'Visualiza un diff unificado (git diff, diff -u) con colores y estadísticas por archivo.', category: 'Git y desarrollo', icon: '±',
    sample: 'diff --git a/src/app.js b/src/app.js\nindex 83db48f..bf2a1c3 100644\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1,5 +1,6 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n+const c = 4;\n console.log(a, b);\n \ndiff --git a/README.md b/README.md\nnew file mode 100644\n--- /dev/null\n+++ b/README.md\n@@ -0,0 +1,2 @@\n+# Proyecto\n+Descripción\n',
    inputLabel: 'Pega aquí la salida de «git diff»',
    tip: 'La vista de colores aparece bajo el resultado. El análisis es local: el diff no se envía a ningún sitio.',
    preview(_o, input) {
      const files = parseUnifiedDiff(input);
      return page(CSS + files.map((f) => {
        const name = f.status === 'R' ? `${f.oldName} → ${f.newName}` : f.status === 'D' ? f.oldName : f.newName || f.oldName;
        let body = f.status === 'B' ? '<div class="r m">Archivo binario</div>' : '';
        for (const h of f.hunks) {
          let o = h.oldStart, n = h.newStart;
          body += `<div class="r h">${escapeHtml(h.header)}</div>`;
          for (const l of h.lines) {
            const t = l[0], txt = escapeHtml(l.slice(1)) || ' ';
            if (t === '+') body += `<div class="r a"><span class="n"></span><span class="n">${n++}</span>+ ${txt}</div>`;
            else if (t === '-') body += `<div class="r d"><span class="n">${o++}</span><span class="n"></span>- ${txt}</div>`;
            else if (t === '\\') body += `<div class="r m">${escapeHtml(l)}</div>`;
            else body += `<div class="r"><span class="n">${o++}</span><span class="n">${n++}</span>  ${txt}</div>`;
          }
        }
        return `<div class="f">${escapeHtml(name)}  <span style="color:#1a7f37">+${f.add}</span> <span style="color:#cf222e">−${f.del}</span></div>${body}`;
      }).join(''));
    },
    run(input) {
      if (!input.trim()) throw new Error('Pega un diff unificado.');
      const files = parseUnifiedDiff(input);
      if (!files.length) throw new Error('No se reconoció un diff unificado (busca líneas «@@ -1,3 +1,4 @@»).');
      const add = files.reduce((s, f) => s + f.add, 0), del = files.reduce((s, f) => s + f.del, 0);
      const label = { M: 'modificado', A: 'nuevo', D: 'eliminado', R: 'renombrado', B: 'binario' } as const;
      return [`${files.length} archivo${files.length === 1 ? '' : 's'} cambiado${files.length === 1 ? '' : 's'}, +${add} −${del}`, '',
        ...files.map((f) => `${f.status}  ${(f.status === 'R' ? `${f.oldName} → ${f.newName}` : f.status === 'D' ? f.oldName : f.newName || f.oldName).padEnd(36)} +${f.add} −${f.del}  (${label[f.status]}, ${f.hunks.length} bloque${f.hunks.length === 1 ? '' : 's'})`)].join('\n');
    },
  },
];
export default tools;
