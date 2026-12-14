/* eslint-disable @typescript-eslint/no-explicit-any */
import { stats } from './_shared';

export type SvgoJob = {
  input: string;
  keepIds: boolean;
  scripts: boolean;
  dims: boolean;
  multipass: boolean;
  precision: number;
  pretty: boolean;
};

export default async function run(j: SvgoJob): Promise<string> {
  const { optimize } = await import('svgo/browser');
  const plugins: any[] = [{ name: 'preset-default', ...(j.keepIds ? { params: { overrides: { cleanupIds: false } } } : {}) }];
  if (j.scripts) plugins.push('removeScripts');
  if (j.dims) plugins.push('removeDimensions');
  try {
    const out = optimize(j.input, {
      multipass: j.multipass,
      floatPrecision: Math.min(8, Math.max(0, Math.floor(Number(j.precision)) || 0)),
      plugins,
      js2svg: { pretty: j.pretty, indent: 2 },
    }).data;
    return `${out}\n<!-- ${stats(j.input.length, out.length)} -->`;
  } catch (e: any) {
    if (e?.name === 'SvgoParserError') throw new Error(`Línea ${e.line}, columna ${e.column}: ${e.reason ?? e.message}`);
    throw e;
  }
}
