export type RegexJob = { pattern: string; flags: string; text: string };

/** Máximo de coincidencias que se detallan (el recuento sí es completo): evita resultados de millones de líneas. */
export const MAX_SHOWN = 5000;

export default function run({ pattern, flags, text }: RegexJob): string {
  if (!pattern) throw new Error('Escribe una expresión regular en el primer campo.');
  const f = flags.includes('g') ? flags : flags + 'g';
  const shown: string[] = [];
  let total = 0;
  for (const m of text.matchAll(new RegExp(pattern, f))) {
    total++;
    if (total > MAX_SHOWN) continue; // se sigue contando, pero ya no se detalla
    const groups = m.slice(1).map((g, k) => `    grupo ${k + 1}: ${g ?? '(sin captura)'}`);
    const named = m.groups ? Object.entries(m.groups).map(([k, v]) => `    «${k}»: ${v ?? '(sin captura)'}`) : [];
    shown.push([`#${total}  «${m[0]}»  @ ${m.index}`, ...groups, ...named].join('\n'));
  }
  if (!total) return 'Sin coincidencias.';
  return `${total} coincidencia(s)\n\n${shown.join('\n')}${total > MAX_SHOWN ? `\n\n… y ${total - MAX_SHOWN} más (solo se detallan las primeras ${MAX_SHOWN}).` : ''}`;
}
