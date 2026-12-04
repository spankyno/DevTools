import type { ToolDef } from '../types';
import { checkHtml } from '../lib/htmlcheck';
import { page } from '../lib/preview';

/* eslint-disable @typescript-eslint/no-explicit-any */
const kb = (n: number) => `${n} bytes`;
const stats = (a: number, b: number) => `${kb(a)} → ${kb(b)} (${b <= a ? '−' : '+'}${Math.abs(Math.round((1 - b / a) * 100))} %)`;

async function prettierPlugins(lang: string): Promise<{ parser: string; plugins: any[] }> {
  const babel = () => import('prettier/plugins/babel'), estree = () => import('prettier/plugins/estree'), postcss = () => import('prettier/plugins/postcss');
  switch (lang) {
    case 'typescript': return { parser: 'typescript', plugins: [await import('prettier/plugins/typescript'), await estree()] };
    case 'json': return { parser: 'json', plugins: [await babel(), await estree()] };
    case 'css': case 'scss': case 'less': return { parser: lang, plugins: [await postcss()] };
    case 'html': return { parser: 'html', plugins: [await import('prettier/plugins/html'), await babel(), await estree(), await postcss()] };
    case 'markdown': return { parser: 'markdown', plugins: [await import('prettier/plugins/markdown'), await babel(), await estree()] };
    case 'yaml': return { parser: 'yaml', plugins: [await import('prettier/plugins/yaml')] };
    default: return { parser: 'babel', plugins: [await babel(), await estree()] };
  }
}

const CONSOLE_JS = `(function(){var out=document.getElementById('out');function fmt(v){if(typeof v==='string')return v;if(v instanceof Error)return v.stack||v.message;try{return JSON.stringify(v,null,2)}catch(e){return String(v)}}
function log(l,a){var d=document.createElement('div');d.className=l;d.textContent=a.map(fmt).join(' ');out.appendChild(d)}
['log','info','warn','error','debug'].forEach(function(l){var o=console[l];console[l]=function(){log(l,[].slice.call(arguments));o.apply(console,arguments)}});
window.addEventListener('error',function(e){log('error',[e.message+(e.lineno?' (línea '+e.lineno+')':'')])});
window.addEventListener('unhandledrejection',function(e){log('error',['Promesa rechazada: '+(e.reason&&e.reason.message||e.reason)])});})();`;

const tools: ToolDef[] = [
  {
    id: 'code-format', name: 'Code Formatter (Prettier)', desc: 'Formatea JavaScript, TypeScript, JSON, CSS/SCSS/Less, HTML, Markdown y YAML con Prettier.', category: 'HTML, CSS y JS', icon: '{ ;}',
    sample: 'const saludo=(nombre)=>{if(!nombre){return "Hola"}\nreturn `Hola, ${nombre}!`}\nfunction suma(a,b){return a+b}\nconsole.log(saludo("Ana"),suma(1,2))',
    options: [
      { id: 'lang', label: 'Lenguaje', type: 'select', default: 'javascript', choices: [{ value: 'javascript', label: 'JavaScript / JSX' }, { value: 'typescript', label: 'TypeScript' }, { value: 'json', label: 'JSON' }, { value: 'css', label: 'CSS' }, { value: 'scss', label: 'SCSS' }, { value: 'less', label: 'Less' }, { value: 'html', label: 'HTML' }, { value: 'markdown', label: 'Markdown' }, { value: 'yaml', label: 'YAML' }] },
      { id: 'tab', label: 'Indentación', type: 'select', default: '2', choices: [{ value: '2', label: '2 espacios' }, { value: '4', label: '4 espacios' }, { value: 'tab', label: 'Tabulador' }] },
      { id: 'width', label: 'Ancho máx.', type: 'number', default: 80, min: 20, max: 200 },
      { id: 'semi', label: 'Punto y coma', type: 'checkbox', default: true }, { id: 'single', label: 'Comillas simples', type: 'checkbox', default: false },
      { id: 'comma', label: 'Comas finales', type: 'select', default: 'all', choices: [{ value: 'all', label: 'Todas' }, { value: 'es5', label: 'ES5' }, { value: 'none', label: 'Ninguna' }] },
    ],
    hint: 'La primera vez se descarga Prettier (y el plugin del lenguaje elegido; TypeScript pesa varios MB). El código no se ejecuta ni se envía a ningún sitio.',
    async run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce código.');
      const prettier = await import('prettier/standalone');
      const { parser, plugins } = await prettierPlugins(String(o.lang));
      try {
        return (await prettier.format(input, { parser, plugins, tabWidth: o.tab === 'tab' ? 2 : Number(o.tab), useTabs: o.tab === 'tab', printWidth: Math.max(20, Number(o.width) || 80), semi: Boolean(o.semi), singleQuote: Boolean(o.single), trailingComma: o.comma as 'all' })).trimEnd() + '\n';
      } catch (e: any) {
        const loc = e.loc?.start;
        throw new Error(`${loc ? `Línea ${loc.line}, columna ${loc.column}: ` : ''}${String(e.message).split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '')}`);
      }
    },
  },
  {
    id: 'js-minify', name: 'JavaScript Minifier (Terser)', desc: 'Minifica JavaScript: comprime y acorta nombres con Terser.', category: 'HTML, CSS y JS', icon: 'min',
    sample: 'function calcularTotal(precios, descuento) {\n  // suma todos los precios\n  let total = 0;\n  for (const precio of precios) {\n    total += precio;\n  }\n  return total - total * descuento;\n}\nconsole.log(calcularTotal([10, 20, 30], 0.1));',
    options: [
      { id: 'mangle', label: 'Acortar nombres', type: 'checkbox', default: true }, { id: 'compress', label: 'Comprimir', type: 'checkbox', default: true },
      { id: 'toplevel', label: 'Acortar también nombres globales', type: 'checkbox', default: false },
      { id: 'comments', label: 'Comentarios', type: 'select', default: 'some', choices: [{ value: 'some', label: 'Solo licencias (/*! … */)' }, { value: 'none', label: 'Ninguno' }, { value: 'all', label: 'Todos' }] },
    ],
    hint: 'La primera vez se descarga Terser. «Acortar nombres globales» puede romper código que otras partes de la página llaman por su nombre.',
    async run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce código JavaScript.');
      const { minify } = await import('terser');
      try {
        const isModule = /^\s*(import|export)\s/m.test(input);
        const r = await minify(input, { compress: Boolean(o.compress), mangle: Boolean(o.mangle), toplevel: Boolean(o.toplevel), module: isModule, format: { comments: o.comments === 'all' ? 'all' : o.comments === 'some' ? 'some' : false } });
        if (r.code === undefined) throw new Error('Terser no devolvió código.');
        return `${r.code}\n/* ${stats(input.length, r.code.length)} */`;
      } catch (e: any) {
        if (e && e.line) throw new Error(`Línea ${e.line}, columna ${e.col}: ${e.message}`);
        throw e;
      }
    },
  },
  {
    id: 'html-validator', name: 'HTML Validator', desc: 'Busca errores de HTML: etiquetas sin cerrar, ids duplicados, imágenes sin alt, anidación incorrecta…', category: 'HTML, CSS y JS', icon: '</✓>',
    sample: '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n</head>\n<body>\n  <h1>Título</h1>\n  <h3>Salto de nivel</h3>\n  <p>Un párrafo <div>con un bloque dentro</div></p>\n  <img src="foto.png">\n  <a>sin enlace</a>\n  <ul><li>Uno<li>Dos</ul>\n  <div id="a"><span>sin cerrar</div>\n  <div id="a"></div>\n  <center>obsoleto</center>\n</body>\n</html>',
    options: [
      { id: 'mode', label: 'Entrada', type: 'select', default: 'document', choices: [{ value: 'document', label: 'Documento completo' }, { value: 'fragment', label: 'Fragmento' }] },
      { id: 'hints', label: 'Mostrar sugerencias', type: 'checkbox', default: true },
    ],
    tip: 'No es un validador oficial del W3C: revisa los errores más habituales de estructura, accesibilidad y buenas prácticas. Todo se analiza en tu navegador.',
    run(input, _e, o) {
      if (!input.trim()) throw new Error('Introduce HTML.');
      const issues = checkHtml(input, { fragment: o.mode === 'fragment', hints: Boolean(o.hints) });
      if (!issues.length) return '✓ No se encontraron problemas.';
      const c = (l: string) => issues.filter((i) => i.level === l).length;
      const sym = { error: 'ERROR ', warn: 'AVISO ', info: 'SUGER.' } as const;
      return [`${c('error') ? '✗' : '⚠'} ${c('error')} error${c('error') === 1 ? '' : 'es'}, ${c('warn')} aviso${c('warn') === 1 ? '' : 's'}, ${c('info')} sugerencia${c('info') === 1 ? '' : 's'}`, '', ...issues.map((i) => `${`${i.line}:${i.col}`.padEnd(7)} ${sym[i.level]}  ${i.msg}`)].join('\n');
    },
  },
  {
    id: 'js-playground', name: 'JavaScript Playground', desc: 'Ejecuta JavaScript en un iframe aislado y ve la salida de la consola.', category: 'HTML, CSS y JS', icon: '▶', view: 'sandbox', runLabel: 'Ejecutar código',
    sample: 'const numeros = [1, 2, 3, 4, 5];\nconst cuadrados = numeros.map((n) => n ** 2);\nconsole.log("Cuadrados:", cuadrados);\nconsole.warn("Esto es un aviso");\n\nconst datos = await Promise.resolve({ ok: true });\nconsole.log(datos);\ndocument.getElementById("app").textContent = "Suma: " + numeros.reduce((a, b) => a + b);',
    inputLabel: 'JavaScript (módulo: admite await y import de URLs si activas la red)', secondLabel: 'HTML (opcional, se muestra encima de la consola)', secondSample: '<div id="app" style="font:16px system-ui"></div>',
    options: [{ id: 'network', label: 'Permitir red (fetch, import de URLs, imágenes remotas)', type: 'checkbox', default: false }],
    hint: 'El código se ejecuta en un iframe aislado (sandbox): sin acceso a esta página, a tus cookies ni a tu almacenamiento, y con la red bloqueada salvo que la actives. Un bucle infinito puede congelar la pestaña: ciérrala si ocurre. «Exportar» descarga una página HTML autónoma.',
    run(input, extra, o) {
      if (!input.trim() && !extra.trim()) throw new Error('Escribe código o HTML.');
      const csp = o.network ? "default-src * data: blob: 'unsafe-inline'" : "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:";
      // «</script» cerraría la etiqueta y «<!--» altera el análisis del HTML: se neutralizan (en cadenas y regex valen igual).
      const code = input.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
      return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
<style>body{margin:0;font:13px system-ui,sans-serif}#stage{padding:10px}#c{border-top:1px solid #ccd;background:#f6f7fb;font:12px ui-monospace,Menlo,monospace}#c b{display:block;padding:3px 10px;background:#e8eaf3;color:#555}#out div{white-space:pre-wrap;padding:2px 10px;border-bottom:1px solid #e3e5ee}.warn{background:#fff8e1}.error{background:#ffebee;color:#b71c1c}</style>
<div id="stage">${extra}</div><div id="c"><b>Consola</b><div id="out"></div></div>
<script>${CONSOLE_JS}</script>
<script type="module">${code}</script>`;
    },
  },
  {
    id: 'svg-optimize', name: 'SVG Optimizer (SVGO)', desc: 'Reduce el tamaño de un SVG: limpia metadatos, simplifica trazados y redondea números.', category: 'HTML, CSS y JS', icon: 'svg↓',
    sample: '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generado por un editor -->\n<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">\n  <metadata>datos del editor</metadata>\n  <g id="capa-1">\n    <circle cx="24.000" cy="24.000" r="20.000" fill="#FF0000" stroke="none"/>\n    <path d="M 14.00000 24.00000 L 22.00000 32.00000 L 34.00000 16.00000" fill="none" stroke="#FFFFFF" stroke-width="4.0"/>\n  </g>\n</svg>',
    options: [
      { id: 'precision', label: 'Decimales', type: 'number', default: 3, min: 0, max: 8 }, { id: 'multipass', label: 'Varias pasadas', type: 'checkbox', default: true },
      { id: 'scripts', label: 'Eliminar <script>', type: 'checkbox', default: true }, { id: 'keepIds', label: 'Conservar ids', type: 'checkbox', default: false },
      { id: 'dims', label: 'Quitar width/height (usa viewBox)', type: 'checkbox', default: false }, { id: 'pretty', label: 'Legible (con sangría)', type: 'checkbox', default: false },
    ],
    export: { ext: 'svg', mime: 'image/svg+xml' }, preview: (out) => page(`<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa">${out.replace(/^<svg /, '<svg style="max-width:80%;max-height:80%" ')}</div>`),
    hint: 'La primera vez se descarga SVGO. El SVG se procesa en tu navegador; los scripts de un SVG ajeno no se ejecutan en la vista previa (aislada).',
    async run(input, _e, o) {
      if (!/<svg[\s>]/i.test(input)) throw new Error('La entrada debe contener un elemento <svg>.');
      const { optimize } = await import('svgo/browser');
      const plugins: any[] = [{ name: 'preset-default', ...(o.keepIds ? { params: { overrides: { cleanupIds: false } } } : {}) }];
      if (o.scripts) plugins.push('removeScripts');
      if (o.dims) plugins.push('removeDimensions');
      try {
        const out = optimize(input, { multipass: Boolean(o.multipass), floatPrecision: Math.min(8, Math.max(0, Math.floor(Number(o.precision)) || 0)), plugins, js2svg: { pretty: Boolean(o.pretty), indent: 2 } }).data;
        return `${out}\n<!-- ${stats(input.length, out.length)} -->`;
      } catch (e: any) {
        if (e?.name === 'SvgoParserError') throw new Error(`Línea ${e.line}, columna ${e.column}: ${e.reason ?? e.message}`);
        throw e;
      }
    },
  },
];
export default tools;
