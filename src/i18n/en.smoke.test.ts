import { describe, expect, it, vi } from 'vitest';
import type { FileResult, Opts, ToolDef } from '../tools/types';

type Outcome = { ok: boolean; text: string };

/** Ejecuta la muestra de cada herramienta con un idioma fijado ANTES de cargar el registro (muchos textos se evalúan al importar). */
async function runAll(lang: 'es' | 'en'): Promise<{ results: Map<string, Outcome>; tools: ToolDef[]; missing: Set<string> }> {
  vi.resetModules();
  const i18n = await import('./index');
  await i18n.setLanguage(lang);
  const reg = await import('../tools/registry');
  const results = new Map<string, Outcome>();
  for (const t of reg.tools) {
    if (t.browserOnly) continue;
    const opts: Opts = Object.fromEntries((t.options ?? []).map((o) => [o.id, o.default]));
    try {
      const r = (await Promise.race([
        Promise.resolve(t.run(t.sample, t.secondSample ?? '', opts)),
        new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), 8000)),
      ])) as string | FileResult;
      results.set(t.id, { ok: true, text: typeof r === 'string' ? r : r.text });
    } catch (e) {
      results.set(t.id, { ok: false, text: (e as Error).message });
    }
  }
  return { results, tools: reg.tools, missing: i18n.missing };
}

// Palabras inequívocamente españolas (no valen «y», «o», «es», «mi», «error»… que también aparecen en inglés, en código o en datos).
const ES_WORDS =
  /(?<![\p{L}\p{N}_])(el|la|los|las|del|que|para|con|una|por|sin|más|hay|solo|puede|debe|este|esta|pero|cuando|desde|hasta|cada|todo|todos|sobre|son|tus|también|donde|según|muy|nuevo|nueva|vacío|vacía|texto|archivo|archivos|línea|líneas|datos|resultado|valor|columna)(?![\p{L}\p{N}_])|[\p{L}]*[áéíóúñ¿¡][\p{L}]*/giu;
const SKIP_KEYS = new Set([
  'id',
  'icon',
  'category',
  'file',
  'sample',
  'secondSample',
  'value',
  'type',
  'accept',
  'default',
  'min',
  'max',
  'order',
]);
function strings(o: unknown, out: string[] = [], key = ''): string[] {
  if (typeof o === 'string') {
    if (!SKIP_KEYS.has(key)) out.push(o);
  } else if (Array.isArray(o)) for (const x of o) strings(x, out, key);
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (typeof v !== 'function') strings(v, out, k);
  return out;
}
const leaks = (text: string, input: string): string[] => {
  const seen = new Set(input.toLowerCase().match(/[\p{L}]+/gu) ?? []);
  const found = new Set<string>();
  for (const m of text.matchAll(ES_WORDS)) if (!seen.has(m[0].toLowerCase())) found.add(m[0].toLowerCase());
  return [...found];
};

describe('barrido de todas las herramientas en inglés', () => {
  it('cada herramienta se comporta igual que en español: mismo estado, mismas líneas, nada sin traducir y fichas sin español', async () => {
    const es = await runAll('es');
    const en = await runAll('en');
    const problems: string[] = [];
    for (const [id, a] of es.results) {
      const b = en.results.get(id)!;
      if (a.ok !== b.ok) problems.push(`${id}: estado es=${a.ok} en=${b.ok} → ${b.text.slice(0, 100)}`);
      else if (a.text.split('\n').length !== b.text.split('\n').length) problems.push(`${id}: distinto número de líneas`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
    expect([...en.missing], 'Cadenas sin traducir en ejecución').toEqual([]);

    const metaLeaks: string[] = [];
    for (const t of en.tools) {
      const input = t.sample + ' ' + (t.secondSample ?? '');
      const l = leaks(strings(t).join(' \n '), input);
      if (l.length) metaLeaks.push(`${t.id}: ${l.join(', ')}`);
    }
    expect(metaLeaks, 'Textos de ficha (etiquetas, ayudas…) que siguen en español').toEqual([]);
  }, 120000);
});
