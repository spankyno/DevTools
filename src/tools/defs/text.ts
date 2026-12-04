import type { ToolDef } from '../types';
import { CASES } from '../lib/words';

const tools: ToolDef[] = [
  {
    id: 'regex',
    name: 'Regex Tester',
    desc: 'Prueba expresiones regulares y muestra coincidencias y grupos.',
    category: 'Texto',
    icon: '.*',
    sample: '\\b\\w+@\\w+\\.\\w+\\b',
    secondLabel: 'Texto donde buscar',
    secondSample: 'Escribe a ana@correo.es o a luis@ejemplo.com para más info.',
    options: [{ id: 'flags', label: 'Flags', type: 'text', default: 'g' }],
    hint: 'Una expresión con retroceso excesivo puede bloquear la pestaña. Evita patrones como (a+)+.',
    run(input, extra, o) {
      if (!input) throw new Error('Escribe una expresión regular en el primer campo.');
      const flags = String(o.flags).includes('g') ? String(o.flags) : String(o.flags) + 'g';
      const ms = [...extra.matchAll(new RegExp(input, flags))];
      if (!ms.length) return 'Sin coincidencias.';
      return `${ms.length} coincidencia(s)\n\n` + ms.map((m, i) => {
        const groups = m.slice(1).map((g, k) => `    grupo ${k + 1}: ${g ?? '(sin captura)'}`);
        const named = m.groups ? Object.entries(m.groups).map(([k, v]) => `    «${k}»: ${v ?? '(sin captura)'}`) : [];
        return [`#${i + 1}  «${m[0]}»  @ ${m.index}`, ...groups, ...named].join('\n');
      }).join('\n');
    },
  },
  {
    id: 'case',
    name: 'Case Converter',
    desc: 'camelCase, PascalCase, snake_case, kebab-case, MAYÚSCULAS y más.',
    category: 'Texto',
    icon: 'Aa',
    sample: 'DevTools toolbox: herramientas para desarrolladores',
    options: [{ id: 'mode', label: 'Formato', type: 'select', default: 'all', choices: [{ value: 'all', label: 'Todos' }, ...CASES.map((c) => ({ value: c.id, label: c.label }))] }],
    tip: 'Reconoce palabras en camelCase, PascalCase, snake_case y kebab-case de la entrada.',
    run(input, _e, o) {
      const lines = input.split(/\r?\n/);
      const conv = (fn: (l: string) => string) => lines.map(fn).join('\n');
      if (o.mode !== 'all') return conv(CASES.find((c) => c.id === o.mode)!.fn);
      return lines.length === 1
        ? CASES.map((c) => `${c.label.padEnd(14)} ${c.fn(lines[0])}`).join('\n')
        : CASES.map((c) => `── ${c.label} ──\n${conv(c.fn)}`).join('\n\n');
    },
  },
];
export default tools;
