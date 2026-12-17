/* eslint-disable @typescript-eslint/no-explicit-any */
import { stats } from './_shared';
import { tr } from '../../i18n/core';

export type TerserJob = { input: string; compress: boolean; mangle: boolean; toplevel: boolean; comments: string };

export default async function run(j: TerserJob): Promise<string> {
  const { minify } = await import('terser');
  try {
    const isModule = /^\s*(import|export)\s/m.test(j.input);
    const r = await minify(j.input, {
      compress: j.compress,
      mangle: j.mangle,
      toplevel: j.toplevel,
      module: isModule,
      format: { comments: j.comments === 'all' ? 'all' : j.comments === 'some' ? 'some' : false },
    });
    if (r.code === undefined) throw new Error(tr('Terser no devolvió código.'));
    return `${r.code}\n/* ${stats(j.input.length, r.code.length)} */`;
  } catch (e: any) {
    if (e && e.line) throw new Error(tr('Línea {0}, columna {1}: {2}', e.line, e.col, e.message));
    throw e;
  }
}
