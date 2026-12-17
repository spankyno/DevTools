import { tr } from '../../i18n/core';
export type Issue = { line: number; col: number; level: 'error' | 'warn' | 'info'; msg: string };

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const OPTIONAL_END = new Set([
  'p',
  'li',
  'dt',
  'dd',
  'tr',
  'td',
  'th',
  'thead',
  'tbody',
  'tfoot',
  'option',
  'optgroup',
  'colgroup',
  'rb',
  'rt',
  'rp',
  'rtc',
  'html',
  'head',
  'body',
]);
const DEPRECATED_EL = new Set([
  'center',
  'font',
  'marquee',
  'blink',
  'big',
  'strike',
  'tt',
  'frame',
  'frameset',
  'applet',
  'acronym',
  'basefont',
  'dir',
  'noframes',
  'isindex',
]);
const DEPRECATED_ATTR = new Set([
  'bgcolor',
  'background',
  'align',
  'valign',
  'cellpadding',
  'cellspacing',
  'hspace',
  'vspace',
  'bordercolor',
  'nowrap',
]);
const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'details',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'main',
  'menu',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
]);
const CLOSERS: Record<string, string[]> = {
  li: ['li'],
  dt: ['dt', 'dd'],
  dd: ['dt', 'dd'],
  tr: ['tr', 'td', 'th'],
  td: ['td', 'th'],
  th: ['td', 'th'],
  option: ['option'],
  optgroup: ['optgroup', 'option'],
  thead: ['tbody', 'tfoot', 'tr', 'td', 'th'],
  tbody: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
  tfoot: ['thead', 'tbody', 'tr', 'td', 'th'],
};
const PARENT: Record<string, string[]> = {
  li: ['ul', 'ol', 'menu'],
  tr: ['table', 'thead', 'tbody', 'tfoot'],
  td: ['tr'],
  th: ['tr'],
  option: ['select', 'datalist', 'optgroup'],
  thead: ['table'],
  tbody: ['table'],
  tfoot: ['table'],
  caption: ['table'],
  colgroup: ['table'],
  summary: ['details'],
  legend: ['fieldset'],
};
const NO_NEST = ['a', 'button', 'form', 'label'];

type El = { name: string; line: number; col: number };

export function checkHtml(src: string, opts: { fragment?: boolean; hints?: boolean } = {}): Issue[] {
  const issues: Issue[] = [];
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  const pos = (idx: number) => {
    let lo = 0,
      hi = starts.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (starts[m] <= idx) lo = m;
      else hi = m - 1;
    }
    return { line: lo + 1, col: idx - starts[lo] + 1 };
  };
  const add = (idx: number, level: Issue['level'], msg: string) => {
    if (level === 'info' && opts.hints === false) return;
    issues.push({ ...pos(idx), level, msg });
  };

  const stack: El[] = [];
  const ids = new Map<string, number>();
  let doctype = false,
    hasHtml = false,
    hasTitle = false,
    titleText = '',
    hasCharset = false,
    hasViewport = false,
    h1 = 0,
    lastHeading = 0;
  const seen = (n: string) => stack.some((e) => e.name === n);
  const inForeign = () => stack.some((e) => e.name === 'svg' || e.name === 'math');
  let i = 0;
  const n = src.length;

  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end < 0) {
        add(i, 'error', tr('Comentario sin cerrar (falta «-->»).'));
        break;
      }
      i = end + 3;
      continue;
    }
    if (/^<!doctype/i.test(src.slice(i, i + 9))) {
      const end = src.indexOf('>', i);
      const text = src.slice(i, end < 0 ? n : end + 1);
      doctype = true;
      if (!/^<!doctype\s+html\s*>$/i.test(text))
        add(i, 'warn', `El DOCTYPE no es el de HTML5 («${text.slice(0, 40)}»). Usa <!DOCTYPE html>.`);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (src.startsWith('<!', i) || src.startsWith('<?', i)) {
      const end = src.indexOf('>', i);
      i = end < 0 ? n : end + 1;
      continue;
    }

    const close = /^<\/([a-zA-Z][^\s>/]*)\s*>/.exec(src.slice(i, i + 200));
    if (close) {
      const name = close[1].toLowerCase();
      if (VOID.has(name)) add(i, 'error', tr('</{0}> no es válido: los elementos vacíos no llevan etiqueta de cierre.', name));
      else {
        const idx = stack.map((e) => e.name).lastIndexOf(name);
        if (idx < 0)
          add(
            i,
            'error',
            name === 'p'
              ? tr('</p> sin <p> abierto (¿un bloque como <div> dentro de <p> lo cerró antes?).')
              : tr('</{0}> sin etiqueta de apertura correspondiente.', name),
          );
        else {
          for (let k = stack.length - 1; k > idx; k--) {
            const e = stack[k];
            if (!OPTIONAL_END.has(e.name))
              issues.push({
                line: e.line,
                col: e.col,
                level: 'error',
                msg: tr('<{0}> sin cerrar (se cerró al llegar </{1}>).', e.name, name),
              });
          }
          stack.length = idx;
        }
      }
      i += close[0].length;
      continue;
    }

    const open = /^<([a-zA-Z][^\s>/]*)/.exec(src.slice(i, i + 100));
    if (!open) {
      add(i, 'warn', tr('Carácter «<» sin escapar: usa &lt; si es texto.'));
      i++;
      continue;
    }
    const name = open[1].toLowerCase();
    const tagStart = i;
    // atributos hasta el «>» respetando comillas
    let j = i + open[0].length,
      q = '',
      end = -1;
    for (; j < n; j++) {
      const c = src[j];
      if (q) {
        if (c === q) q = '';
      } else if (c === '"' || c === "'") q = c;
      else if (c === '>') {
        end = j;
        break;
      }
    }
    if (end < 0) {
      add(tagStart, 'error', tr('La etiqueta <{0}> no termina (falta «>»).', name));
      break;
    }
    const inner = src.slice(i + open[0].length, end);
    const selfClose = /\/\s*$/.test(inner);
    const attrs = new Map<string, string>();
    const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    for (let m = re.exec(inner); m; m = re.exec(inner)) {
      const an = m[1].toLowerCase();
      if (attrs.has(an)) add(tagStart, 'error', tr('Atributo «{0}» duplicado en <{1}>.', an, name));
      else attrs.set(an, m[2] ?? m[3] ?? m[4] ?? '');
      if (DEPRECATED_ATTR.has(an)) add(tagStart, 'warn', tr('El atributo «{0}» está obsoleto en <{1}>: usa CSS.', an, name));
      if (/^on[a-z]+$/.test(an))
        add(tagStart, 'info', tr('Manejador inline «{0}» en <{1}>: mejor addEventListener (compatible con CSP).', an, name));
    }
    i = end + 1;

    // cierres implícitos
    const closers = CLOSERS[name];
    while (closers && stack.length && closers.includes(stack[stack.length - 1].name)) stack.pop();
    if (BLOCK.has(name) && stack.length && stack[stack.length - 1].name === 'p') {
      if (name !== 'p')
        add(tagStart, 'warn', tr('<{0}> cierra implícitamente el <p> abierto: los bloques no pueden ir dentro de un párrafo.', name));
      stack.pop();
    }

    // reglas de contexto
    const parent = stack[stack.length - 1]?.name;
    if (PARENT[name] && parent && !PARENT[name].includes(parent) && !['template', 'svg'].includes(parent))
      add(
        tagStart,
        'error',
        tr('<{0}> debe estar dentro de {1}, no de <{2}>.', name, PARENT[name].map((x) => `<${x}>`).join(', '), parent),
      );
    if (NO_NEST.includes(name) && seen(name)) add(tagStart, 'error', tr('<{0}> no puede anidarse dentro de otro <{1}>.', name, name));
    if (DEPRECATED_EL.has(name)) add(tagStart, 'warn', tr('<{0}> está obsoleto: usa CSS o un elemento semántico.', name));

    const id = attrs.get('id');
    if (id !== undefined) {
      if (id === '' || /\s/.test(id)) add(tagStart, 'error', tr('El atributo id debe ser no vacío y sin espacios.'));
      else if (ids.has(id)) add(tagStart, 'error', tr('id «{0}» duplicado (ya usado en la línea {1}).', id, pos(ids.get(id)!).line));
      else ids.set(id, tagStart);
    }
    if (name === 'html') {
      hasHtml = true;
      if (!attrs.get('lang')) add(tagStart, 'warn', tr('Falta el atributo lang en <html> (accesibilidad y SEO).'));
    }
    if (name === 'img') {
      if (!attrs.has('alt')) add(tagStart, 'error', tr('<img> sin atributo alt (accesibilidad). Usa alt="" si es decorativa.'));
      if (!attrs.has('src') && !attrs.has('srcset')) add(tagStart, 'error', tr('<img> sin atributo src.'));
    }
    if (name === 'a') {
      if (!attrs.has('href')) add(tagStart, 'warn', tr('<a> sin href: no es un enlace (usa <button> si dispara una acción).'));
      if (attrs.get('target') === '_blank' && !/noopener|noreferrer/.test(attrs.get('rel') ?? ''))
        add(tagStart, 'info', tr('target="_blank" sin rel="noopener": añádelo por seguridad en navegadores antiguos.'));
    }
    if (name === 'meta') {
      if (attrs.has('charset')) hasCharset = true;
      if (attrs.get('name')?.toLowerCase() === 'viewport') hasViewport = true;
      if ((attrs.get('http-equiv') ?? '').toLowerCase() === 'content-type') hasCharset = true;
    }
    if (/^h[1-6]$/.test(name)) {
      const lv = +name[1];
      if (lv === 1 && ++h1 > 1) add(tagStart, 'warn', tr('Hay más de un <h1> en la página.'));
      if (lastHeading && lv > lastHeading + 1) add(tagStart, 'warn', tr('Salto de nivel de título: de <h{0}> a <{1}>.', lastHeading, name));
      lastHeading = lv;
    }
    if (name === 'title') hasTitle = true;

    const foreign = inForeign() || name === 'svg' || name === 'math';
    if (VOID.has(name) && !foreign) continue;
    if (selfClose && foreign) continue;
    if (selfClose && !VOID.has(name))
      add(tagStart, 'warn', tr('<{0}/>: en HTML la barra no cierra el elemento; se trata como apertura.', name));

    if (RAW.has(name) && !foreign) {
      const re2 = new RegExp(`</${name}\\s*>`, 'i');
      const m2 = re2.exec(src.slice(i));
      if (!m2) {
        add(tagStart, 'error', tr('<{0}> sin cerrar (falta </{1}>).', name, name));
        i = n;
        break;
      }
      if (name === 'title') titleText = src.slice(i, i + m2.index).trim();
      i += m2.index + m2[0].length;
      continue;
    }
    stack.push({ name, line: pos(tagStart).line, col: pos(tagStart).col });
  }

  for (const e of stack)
    if (!OPTIONAL_END.has(e.name)) issues.push({ line: e.line, col: e.col, level: 'error', msg: tr('<{0}> sin cerrar.', e.name) });

  if (!opts.fragment && src.trim()) {
    if (!doctype) issues.push({ line: 1, col: 1, level: 'error', msg: tr('Falta <!DOCTYPE html>: el navegador usará el modo quirks.') });
    if (!hasHtml) issues.push({ line: 1, col: 1, level: 'warn', msg: tr('Falta el elemento <html lang="…">.') });
    if (!hasTitle) issues.push({ line: 1, col: 1, level: 'error', msg: tr('Falta el elemento <title>.') });
    else if (!titleText) issues.push({ line: 1, col: 1, level: 'warn', msg: tr('El <title> está vacío.') });
    if (!hasCharset) issues.push({ line: 1, col: 1, level: 'warn', msg: tr('Falta <meta charset="utf-8">.') });
    if (!hasViewport && opts.hints !== false)
      issues.push({ line: 1, col: 1, level: 'info', msg: tr('Falta <meta name="viewport"> (la página no será adaptable a móviles).') });
  }
  return issues.sort((a, b) => a.line - b.line || a.col - b.col);
}
