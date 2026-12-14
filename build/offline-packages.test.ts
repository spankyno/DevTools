import { describe, expect, it } from 'vitest';
import { assignPackages, baseName, fileInfo, PACKAGES, type PackageDef } from './offline-packages';

describe('baseName / fileInfo', () => {
  it('quita la carpeta y el hash de 8 caracteres de Vite, también en nombres con guiones', () => {
    expect(baseName('assets/pkg-prettier-babel-BV1sXicv.js')).toBe('pkg-prettier-babel.js');
    expect(baseName('assets/sql-wasm-browser-Bu87Kycj.wasm')).toBe('sql-wasm-browser.wasm');
    expect(baseName('assets/svgo.engine-B7_5YCUE.js')).toBe('svgo.engine.js');
    expect(baseName('assets/pkg-engine-shared-C0hIm3ZC.js')).toBe('pkg-engine-shared.js');
    expect(baseName('assets/sin-hash.js')).toBe('sin-hash.js'); // «hash» de 4 caracteres: no se toca
  });
  it('lee paquetes de node_modules (también con ruta de Windows y con ámbito @) y módulos de src/tools/lib', () => {
    const i = fileInfo('assets/x-AAAAAAAA.js', [
      '/p/node_modules/.pnpm/yaml@2/node_modules/yaml/dist/index.js',
      'C:\\p\\node_modules\\@nodable\\entities\\index.js',
      '/p/src/tools/lib/sqlcore.ts',
      '/p/src/tools/defs/text.ts',
    ]);
    expect(i.npm.sort()).toEqual(['@nodable/entities', 'yaml']);
    expect(i.libs).toEqual(['sqlcore']);
  });
});

describe('assignPackages', () => {
  const defs: PackageDef[] = [
    { id: 'a', label: 'A', desc: '', tools: '', match: (f) => ['std', 'a'].includes(f.base.replace('.js', '')) },
    { id: 'b', label: 'B', desc: '', tools: '', match: (f) => ['std', 'b'].includes(f.base.replace('.js', '')) },
    { id: 'vacio', label: 'V', desc: '', tools: '', match: () => false },
  ];
  it('un archivo puede estar en varios paquetes; los paquetes vacíos se omiten; se informa de lo no reclamado', () => {
    const r = assignPackages(
      ['assets/std-AAAAAAAA.js', 'assets/a-BBBBBBBB.js', 'assets/b-CCCCCCCC.js', 'assets/zzz-DDDDDDDD.js'],
      () => [],
      defs,
    );
    expect(r.packages.map((p) => [p.id, p.files])).toEqual([
      ['a', ['assets/a-BBBBBBBB.js', 'assets/std-AAAAAAAA.js']],
      ['b', ['assets/b-CCCCCCCC.js', 'assets/std-AAAAAAAA.js']],
    ]);
    expect(r.unclaimed).toEqual(['assets/zzz-DDDDDDDD.js']);
  });
});

describe('paquetes reales: dependencias entre archivos (como en prettier.engine.ts)', () => {
  const H = 'AAAAAAAA';
  const files = ['standalone', 'estree', 'babel', 'typescript', 'postcss', 'html', 'markdown', 'yaml'].map(
    (p) => `assets/pkg-prettier-${p === 'standalone' ? 'standalone' : p}-${H}.js`,
  );
  const all = [
    ...files,
    `assets/prettier.engine-${H}.js`,
    `assets/pkg-terser-${H}.js`,
    `assets/terser.engine-${H}.js`,
    `assets/svgo.engine-${H}.js`,
    `assets/pkg-svgo-${H}.js`,
    `assets/pkg-engine-shared-${H}.js`,
  ];
  const pkg = (id: string) =>
    assignPackages(all, () => [])
      .packages.find((p) => p.id === id)!
      .files.map(baseName)
      .sort();

  it('cada lenguaje de Prettier trae exactamente los plugins que importa su motor', () => {
    const core = ['pkg-prettier-standalone.js', 'prettier.engine.js'];
    expect(pkg('prettier-js')).toEqual([...core, 'pkg-prettier-babel.js', 'pkg-prettier-estree.js'].sort());
    expect(pkg('prettier-ts')).toEqual([...core, 'pkg-prettier-typescript.js', 'pkg-prettier-estree.js'].sort());
    expect(pkg('prettier-css')).toEqual([...core, 'pkg-prettier-postcss.js'].sort());
    expect(pkg('prettier-html')).toEqual(
      [...core, 'pkg-prettier-html.js', 'pkg-prettier-babel.js', 'pkg-prettier-estree.js', 'pkg-prettier-postcss.js'].sort(),
    );
    expect(pkg('prettier-md')).toEqual([...core, 'pkg-prettier-markdown.js', 'pkg-prettier-babel.js', 'pkg-prettier-estree.js'].sort());
    expect(pkg('prettier-yaml')).toEqual([...core, 'pkg-prettier-yaml.js'].sort());
  });
  it('Terser y SVGO llevan el módulo común de sus motores', () => {
    expect(pkg('terser')).toEqual(['pkg-engine-shared.js', 'pkg-terser.js', 'terser.engine.js']);
    expect(pkg('svgo')).toEqual(['pkg-engine-shared.js', 'pkg-svgo.js', 'svgo.engine.js']);
  });
  it('un plugin nuevo de Prettier sin clasificar NO se cuela en silencio: queda como no reclamado', () => {
    const r = assignPackages([...all, `assets/pkg-prettier-vue-${H}.js`], () => []);
    expect(r.unclaimed).toEqual([`assets/pkg-prettier-vue-${H}.js`]);
  });
});

describe('definiciones', () => {
  it('ids únicos, con etiqueta, descripción y herramientas', () => {
    const ids = PACKAGES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PACKAGES) {
      expect(p.label, p.id).toMatch(/\S/);
      expect(p.desc, p.id).toMatch(/\S/);
      expect(p.tools, p.id).toMatch(/\S/);
      expect(p.id, p.id).toMatch(/^[a-z][a-z0-9-]*$/);
    }
  });
});
