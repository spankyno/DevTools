import { tr } from '../../i18n/core';
/* eslint-disable @typescript-eslint/no-explicit-any */
export type PrettierJob = {
  input: string;
  lang: string;
  tab: string | number;
  width: number;
  semi: boolean;
  single: boolean;
  comma: string;
};

async function prettierPlugins(lang: string): Promise<{ parser: string; plugins: any[] }> {
  const babel = () => import('prettier/plugins/babel'),
    estree = () => import('prettier/plugins/estree'),
    postcss = () => import('prettier/plugins/postcss');
  switch (lang) {
    case 'typescript':
      return { parser: 'typescript', plugins: [await import('prettier/plugins/typescript'), await estree()] };
    case 'json':
      return { parser: 'json', plugins: [await babel(), await estree()] };
    case 'css':
    case 'scss':
    case 'less':
      return { parser: lang, plugins: [await postcss()] };
    case 'html':
      return { parser: 'html', plugins: [await import('prettier/plugins/html'), await babel(), await estree(), await postcss()] };
    case 'markdown':
      return { parser: 'markdown', plugins: [await import('prettier/plugins/markdown'), await babel(), await estree()] };
    case 'yaml':
      return { parser: 'yaml', plugins: [await import('prettier/plugins/yaml')] };
    default:
      return { parser: 'babel', plugins: [await babel(), await estree()] };
  }
}

export default async function run(j: PrettierJob): Promise<string> {
  const prettier = await import('prettier/standalone');
  const { parser, plugins } = await prettierPlugins(j.lang);
  try {
    return (
      (
        await prettier.format(j.input, {
          parser,
          plugins,
          tabWidth: j.tab === 'tab' ? 2 : Number(j.tab),
          useTabs: j.tab === 'tab',
          printWidth: Math.max(20, Number(j.width) || 80),
          semi: j.semi,
          singleQuote: j.single,
          trailingComma: j.comma as 'all',
        })
      ).trimEnd() + '\n'
    );
  } catch (e: any) {
    const loc = e.loc?.start;
    throw new Error(
      `${loc ? tr('Línea {0}, columna {1}: ', loc.line, loc.column) : ''}${String(e.message)
        .split('\n')[0]
        .replace(/\s*\(\d+:\d+\)$/, '')}`,
    );
  }
}
