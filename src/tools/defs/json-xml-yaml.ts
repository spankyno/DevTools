import type { ToolDef } from '../types';
import { checkJson, describeJsonError, parseJson } from '../lib/json';
import { assertShallow } from '../lib/depth';
import { dflt } from '../lib/interop';
import { pl, tr } from '../../i18n/core';

// ───────────── json ─────────────
function diff(a: unknown, b: unknown, path: string, out: string[]) {
  const show = (v: unknown) => JSON.stringify(v);
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) {
      const p = path ? `${path}.${k}` : k;
      if (!(k in b)) out.push(`- ${p}: ${show(a[k])}`);
      else diff(a[k], b[k], p, out);
    }
    for (const k of Object.keys(b)) if (!(k in a)) out.push(`+ ${path ? `${path}.${k}` : k}: ${show(b[k])}`);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const p = `${path}[${i}]`;
      if (i >= a.length) out.push(`+ ${p}: ${show(b[i])}`);
      else if (i >= b.length) out.push(`- ${p}: ${show(a[i])}`);
      else diff(a[i], b[i], p, out);
    }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`~ ${path || tr('(raíz)')}: ${show(a)} → ${show(b)}`);
}

const tools0: ToolDef[] = [
  {
    id: 'json',
    name: 'JSON Formatter / Validator',
    desc: tr('Formatea, minifica y valida JSON con línea y columna.'),
    category: 'JSON, XML y YAML',
    icon: '{}',
    order: 0,
    sample: tr('{"nombre":"DevTools Toolbox","version":1,"activo":true,"etiquetas":["json","utilidades"]}'),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'format',
        choices: [
          { value: 'format', label: tr('Formatear') },
          { value: 'minify', label: tr('Minificar') },
          { value: 'validate', label: tr('Solo validar') },
        ],
      },
      {
        id: 'indent',
        label: tr('Indentación'),
        type: 'select',
        default: '2',
        choices: [
          { value: '2', label: tr('2 espacios') },
          { value: '4', label: tr('4 espacios') },
          { value: 'tab', label: tr('Tabulador') },
        ],
      },
      { id: 'sort', label: tr('Ordenar claves'), type: 'checkbox', default: false },
    ],
    run(input, _e, o) {
      if (o.mode === 'validate') {
        if (!input.trim()) return tr('Introduce un JSON.');
        const err = checkJson(input);
        if (err) return tr('✗ JSON no válido\n\n') + describeJsonError(input, err);
        const v = JSON.parse(input);
        const tipo = Array.isArray(v)
          ? tr('array de {0} elementos', v.length)
          : v && typeof v === 'object'
            ? tr('objeto con {0} claves', Object.keys(v).length)
            : typeof v;
        return tr('✓ JSON válido ({0})', tipo);
      }
      let v = parseJson(input);
      if (o.sort) {
        const sortDeep = (x: unknown): unknown =>
          Array.isArray(x)
            ? x.map(sortDeep)
            : x && typeof x === 'object'
              ? Object.fromEntries(
                  Object.entries(x as object)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([k, y]) => [k, sortDeep(y)]),
                )
              : x;
        v = sortDeep(v);
      }
      if (o.mode === 'minify') return JSON.stringify(v);
      return JSON.stringify(v, null, o.indent === 'tab' ? '\t' : Number(o.indent));
    },
  },
  {
    id: 'json-viewer',
    name: 'JSON Viewer',
    desc: tr('Explora un JSON como árbol expandible.'),
    category: 'JSON, XML y YAML',
    icon: '🌲',
    order: 1,
    view: 'tree',
    sample: tr('{"usuario":{"id":7,"nombre":"Ana","roles":["admin","dev"]},"activo":true,"saldo":null}'),
    run: (input) => JSON.stringify(parseJson(input)),
    tip: tr('Pulsa sobre una clave para expandir o contraer.'),
  },
  {
    id: 'json-diff',
    name: 'JSON Diff',
    desc: tr('Compara dos JSON y lista las diferencias por ruta.'),
    category: 'JSON, XML y YAML',
    icon: '⇄',
    sample: tr('{"nombre":"Aitor","version":1,"tags":["a","b"]}'),
    secondLabel: tr('Segundo JSON'),
    secondSample: tr('{"nombre":"Aitor","version":2,"tags":["a"],"nuevo":true}'),
    run(input, extra) {
      const out: string[] = [];
      diff(parseJson(input), parseJson(extra), '', out);
      return out.length
        ? tr('{0} diferencia(s)\n(- solo en el primero · + solo en el segundo · ~ cambia)\n\n{1}', out.length, out.join('\n'))
        : tr('✓ Los dos JSON son equivalentes.');
    },
  },
];

// ───────────── data-pro ─────────────
/* eslint-disable @typescript-eslint/no-explicit-any */

// ---------- YAML ----------
async function yamlDocs(input: string, sort = false, single = false) {
  assertShallow(input); // `yaml` puede cerrar el proceso con entradas absurdamente anidadas (ver tools/lib/depth.ts)
  const Y = await import('yaml');
  const raw = Y.parseAllDocuments(input, { merge: true });
  const docs = Array.isArray(raw) ? raw : [raw];
  for (const d of docs) {
    const e = d.errors[0];
    if (e) {
      const pos = e.linePos?.[0];
      throw new Error(
        `${pos ? tr('Línea {0}, columna {1}: ', pos.line, pos.col) : ''}${e.message.split('\n')[0].replace(/\s+at line \d+, column \d+:?$/, '')}`,
      );
    }
  }
  if (single) {
    for (const d of docs)
      Y.visit(d, {
        Scalar(_k: unknown, n: any) {
          if (n.type === 'QUOTE_DOUBLE' && typeof n.value === 'string' && !/[\\'\u0000-\u001f]/.test(n.value)) n.type = 'QUOTE_SINGLE';
        },
      });
  }
  if (sort) {
    const key = (p: any) => String(p.key?.value ?? p.key ?? '');
    for (const d of docs)
      Y.visit(d, {
        Map(_k: unknown, map: any) {
          map.items.sort((a: any, b: any) => key(a).localeCompare(key(b)));
        },
      });
  }
  return { Y, docs };
}

// ---------- JSON Schema ----------
function esMsg(e: any): string {
  const p = e.params ?? {};
  switch (e.keyword) {
    case 'type':
      return tr('debe ser de tipo {0}', p.type);
    case 'required':
      return tr('falta la propiedad «{0}»', p.missingProperty);
    case 'additionalProperties':
      return tr('propiedad no permitida «{0}»', p.additionalProperty);
    case 'minimum':
      return tr('debe ser ≥ {0}', p.limit);
    case 'maximum':
      return tr('debe ser ≤ {0}', p.limit);
    case 'exclusiveMinimum':
      return tr('debe ser > {0}', p.limit);
    case 'exclusiveMaximum':
      return tr('debe ser < {0}', p.limit);
    case 'multipleOf':
      return tr('debe ser múltiplo de {0}', p.multipleOf);
    case 'minLength':
      return tr('debe tener al menos {0} {1}', p.limit, p.limit === 1 ? tr('carácter') : tr('caracteres'));
    case 'maxLength':
      return tr('debe tener como máximo {0} {1}', p.limit, p.limit === 1 ? tr('carácter') : tr('caracteres'));
    case 'minItems':
      return tr('debe tener al menos {0} {1}', p.limit, p.limit === 1 ? tr('elemento') : tr('elementos'));
    case 'maxItems':
      return tr('debe tener como máximo {0} {1}', p.limit, p.limit === 1 ? tr('elemento') : tr('elementos'));
    case 'uniqueItems':
      return tr('las posiciones {0} y {1} están repetidas', Math.min(p.i, p.j), Math.max(p.i, p.j));
    case 'pattern':
      return tr('no cumple el patrón {0}', p.pattern);
    case 'format':
      return tr('no tiene el formato «{0}»', p.format);
    case 'enum':
      return tr('debe ser uno de: {0}', (p.allowedValues as unknown[]).map((v) => JSON.stringify(v)).join(', '));
    case 'const':
      return tr('debe ser igual a {0}', JSON.stringify(p.allowedValue));
    case 'anyOf':
      return tr('no cumple ninguna de las alternativas permitidas');
    case 'oneOf':
      return p.passingSchemas
        ? tr('cumple más de una alternativa (debe cumplir solo una)')
        : tr('no cumple ninguna de las alternativas permitidas');
    case 'not':
      return tr('no debe cumplir el esquema prohibido');
    case 'if':
      return tr('no cumple la rama «{0}» del condicional', p.failingKeyword);
    default:
      return String(e.message);
  }
}

// ---------- XML ----------
/** fast-xml-parser coloca los atributos después de los hijos: los ponemos primero por legibilidad. */
function attrsFirst(v: unknown, prefix: string): unknown {
  if (Array.isArray(v)) return v.map((x) => attrsFirst(x, prefix));
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as object);
    const ordered = [...keys.filter((k) => k.startsWith(prefix)), ...keys.filter((k) => !k.startsWith(prefix))];
    return Object.fromEntries(ordered.map((k) => [k, attrsFirst((v as Record<string, unknown>)[k], prefix)]));
  }
  return v;
}
async function xmlLib() {
  return await import('fast-xml-parser');
}
async function xmlCheck(input: string) {
  const lib = await xmlLib();
  const v = lib.XMLValidator.validate(input);
  if (v !== true) throw new Error(tr('Línea {0}, columna {1}: {2}', v.err.line, v.err.col, v.err.msg));
  return lib;
}

const tools1: ToolDef[] = [
  {
    id: 'yaml-format',
    name: 'YAML Formatter / Validator',
    desc: tr('Valida y formatea YAML (conserva comentarios, admite varios documentos).'),
    category: 'JSON, XML y YAML',
    icon: 'yml',
    sample: tr(
      '# configuración\nservidor:   {host: localhost, puerto: 8080}\nusuarios:\n- nombre: Ana\n  roles: [admin,dev]\n- nombre: Luis\n  roles: []\n',
    ),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'format',
        choices: [
          { value: 'format', label: tr('Formatear') },
          { value: 'validate', label: tr('Solo validar') },
        ],
      },
      {
        id: 'indent',
        label: tr('Indentación'),
        type: 'select',
        default: '2',
        choices: [
          { value: '2', label: tr('2 espacios') },
          { value: '4', label: tr('4 espacios') },
        ],
      },
      { id: 'sort', label: tr('Ordenar claves'), type: 'checkbox', default: false },
      { id: 'single', label: tr('Usar comillas simples'), type: 'checkbox', default: false },
    ],
    hint: tr('La primera vez se descarga el analizador YAML. Todo se procesa en tu navegador.'),
    async run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Introduce un YAML.'));
      let parsed;
      try {
        parsed = await yamlDocs(input, Boolean(o.sort), Boolean(o.single));
      } catch (e) {
        if (o.mode === 'validate') return tr('✗ YAML no válido\n\n') + (e as Error).message;
        throw e;
      }
      const { docs } = parsed;
      if (o.mode === 'validate') return tr('✓ YAML válido ({0} {1})', docs.length, pl(docs.length, 'documento', 'documentos'));
      // Los documentos posteriores al primero ya traen su «---» al serializarse.
      return (
        docs
          .map((d, i) => {
            const t = d.toString({ indent: Number(o.indent), singleQuote: o.single ? true : null });
            return i > 0 && !t.startsWith('---') ? '---\n' + t : t;
          })
          .join('')
          .trimEnd() + '\n'
      );
    },
  },
  {
    id: 'yaml-json',
    name: 'YAML ↔ JSON',
    desc: tr('Convierte YAML a JSON y JSON a YAML (resuelve anclas y alias).'),
    category: 'JSON, XML y YAML',
    icon: 'y↔j',
    sample: 'base: &base\n  timeout: 30\n  retries: 3\nprod:\n  <<: *base\n  host: example.com\n  tags: [a, b]\n',
    options: [
      {
        id: 'mode',
        label: tr('Dirección'),
        type: 'select',
        default: 'y2j',
        choices: [
          { value: 'y2j', label: 'YAML → JSON' },
          { value: 'j2y', label: 'JSON → YAML' },
        ],
      },
      {
        id: 'indent',
        label: tr('Indentación'),
        type: 'select',
        default: '2',
        choices: [
          { value: '2', label: tr('2 espacios') },
          { value: '4', label: tr('4 espacios') },
        ],
      },
    ],
    tip: tr(
      'Las anclas (&base), alias (*base) y claves de mezcla (<<) se resuelven al convertir a JSON. Varios documentos YAML (---) se devuelven como un array.',
    ),
    async run(input, _e, o) {
      if (o.mode === 'j2y') {
        const Y = await import('yaml');
        return Y.stringify(parseJson(input), { indent: Number(o.indent) });
      }
      if (!input.trim()) throw new Error(tr('Introduce un YAML.'));
      const { docs } = await yamlDocs(input);
      const values = docs.map((d) => d.toJS());
      return JSON.stringify(values.length === 1 ? values[0] : values, null, Number(o.indent));
    },
  },
  {
    id: 'jsonpath',
    name: 'JSONPath Tester',
    desc: tr('Consulta un JSON con expresiones JSONPath y filtros.'),
    category: 'JSON, XML y YAML',
    icon: '$.',
    sample: tr(
      '{"tienda":{"libros":[{"titulo":"A","precio":8.5,"autor":"Ana"},{"titulo":"B","precio":12,"autor":"Luis"},{"titulo":"C","precio":5,"autor":"Ana"}]}}',
    ),
    inputLabel: 'JSON',
    secondLabel: tr('Expresión JSONPath'),
    secondSample: tr('$.tienda.libros[?(@.precio < 10)].titulo'),
    options: [
      {
        id: 'out',
        label: tr('Mostrar'),
        type: 'select',
        default: 'values',
        choices: [
          { value: 'values', label: tr('Valores') },
          { value: 'paths', label: tr('Rutas') },
          { value: 'both', label: tr('Ruta = valor') },
        ],
      },
    ],
    tip: tr(
      'Ejemplos: $..autor · $.tienda.libros[0] · $.tienda.libros[-1:] · $..libros[?(@.autor=="Ana")]. Los filtros se evalúan en modo seguro (sin ejecutar JavaScript arbitrario).',
    ),
    async run(input, extra, o) {
      const path = extra.trim();
      if (!path) throw new Error(tr('Escribe una expresión JSONPath en el segundo campo.'));
      const json = parseJson(input) as object;
      const { JSONPath } = await import('jsonpath-plus');
      let res: { path: string; value: unknown; pointer: string }[];
      try {
        res = JSONPath({ path, json, resultType: 'all', eval: 'safe', wrap: true }) as typeof res;
      } catch (e) {
        throw new Error(tr('Expresión no válida o no permitida: ') + (e as Error).message.replace(/^jsonPath:\s*/i, ''));
      }
      if (!res?.length) return tr('Sin resultados.');
      const body =
        o.out === 'paths'
          ? res.map((r) => r.path).join('\n')
          : o.out === 'both'
            ? res.map((r) => `${r.path} = ${JSON.stringify(r.value)}`).join('\n')
            : JSON.stringify(
                res.map((r) => r.value),
                null,
                2,
              );
      return tr('{0} resultado(s)\n\n{1}', res.length, body);
    },
  },
  {
    id: 'json-schema',
    name: 'JSON Schema Validator',
    desc: tr('Valida un JSON contra un esquema (draft-07, 2019-09 y 2020-12).'),
    category: 'JSON, XML y YAML',
    icon: '{✓}',
    sample: tr('{"nombre":"","edad":-3,"email":"no-es-email","extra":1}'),
    inputLabel: tr('Datos (JSON)'),
    secondLabel: tr('Esquema (JSON Schema)'),
    secondSample: tr(
      '{\n  "$schema": "http://json-schema.org/draft-07/schema#",\n  "type": "object",\n  "required": ["nombre", "edad", "email"],\n  "properties": {\n    "nombre": {"type": "string", "minLength": 1},\n    "edad": {"type": "integer", "minimum": 0},\n    "email": {"type": "string", "format": "email"}\n  },\n  "additionalProperties": false\n}',
    ),
    options: [
      {
        id: 'draft',
        label: tr('Versión'),
        type: 'select',
        default: 'auto',
        choices: [
          { value: 'auto', label: tr('Automática (según $schema)') },
          { value: '07', label: 'draft-07' },
          { value: '2019', label: '2019-09' },
          { value: '2020', label: '2020-12' },
        ],
      },
      { id: 'formats', label: tr('Validar formatos (email, uri, date…)'), type: 'checkbox', default: true },
    ],
    hint: tr(
      'Ajv compila el esquema generando código con new Function, así que no funcionaría en un sitio con una política CSP sin «unsafe-eval». No se descargan esquemas remotos ($ref externos).',
    ),
    async run(input, extra, o) {
      const data = parseJson(input),
        schema = parseJson(extra) as Record<string, unknown>;
      const ref = String(schema?.$schema ?? '');
      const draft = o.draft !== 'auto' ? String(o.draft) : ref.includes('2020-12') ? '2020' : ref.includes('2019-09') ? '2019' : '07';
      const mod = dflt<any>(
        draft === '2020' ? await import('ajv/dist/2020.js') : draft === '2019' ? await import('ajv/dist/2019.js') : await import('ajv'),
      );
      const Ajv = typeof mod === 'function' ? mod : mod.default;
      const ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true });
      if (o.formats) {
        const af = dflt<any>(await import('ajv-formats'));
        (typeof af === 'function' ? af : af.default)(ajv);
      }
      let validate: any;
      try {
        validate = ajv.compile(schema);
      } catch (e) {
        throw new Error(tr('El esquema no es válido: ') + (e as Error).message);
      }
      if (validate(data))
        return tr('✓ Los datos cumplen el esquema ({0}).', draft === '07' ? 'draft-07' : draft === '2019' ? '2019-09' : '2020-12');
      const errs = validate.errors as any[];
      return [
        tr('✗ {0} {1} de validación', errs.length, pl(errs.length, 'error', 'errores')),
        '',
        ...errs.map((e) => `• ${e.instancePath || tr('(raíz)')}  ${esMsg(e)}`),
      ].join('\n');
    },
  },
  {
    id: 'xml',
    name: 'XML ↔ JSON Converter',
    desc: tr('Convierte XML a JSON y JSON a XML (atributos, arrays y validación con línea/columna).'),
    category: 'JSON, XML y YAML',
    icon: '<>',
    sample: tr(
      '<biblioteca>\n  <libro id="1" idioma="es"><titulo>Don Quijote</titulo><precio>12.5</precio></libro>\n  <libro id="2"><titulo>La Celestina</titulo><precio>9</precio></libro>\n</biblioteca>',
    ),
    options: [
      { id: 'prefix', label: tr('Prefijo de atributos'), type: 'text', default: '@_' },
      { id: 'types', label: tr('Convertir números y booleanos'), type: 'checkbox', default: false },
      { id: 'arrays', label: tr('Siempre arrays para elementos hijos'), type: 'checkbox', default: false },
      { id: 'decl', label: tr('Incluir declaración <?xml?> (JSON→XML)'), type: 'checkbox', default: true },
    ],
    tip: tr(
      'Detecta la dirección sola: si empieza por «<» convierte XML → JSON; si no, JSON → XML. Con «Convertir números» se pierden ceros a la izquierda (007 → 7).',
    ),
    async run(input, _e, o) {
      const t = input.trim();
      if (!t) throw new Error(tr('Introduce XML o JSON.'));
      const prefix = String(o.prefix) || '@_';
      if (t.startsWith('<')) {
        const lib = await xmlCheck(t);
        const popts: Record<string, unknown> = {
          ignoreAttributes: false,
          attributeNamePrefix: prefix,
          parseTagValue: Boolean(o.types),
          parseAttributeValue: Boolean(o.types),
          trimValues: true,
          htmlEntities: true,
        };
        if (o.arrays) popts.isArray = (_n: string, jpath: unknown) => String(jpath).includes('.');
        const parser = new lib.XMLParser(popts);
        const obj = parser.parse(t) as Record<string, unknown>;
        delete obj['?xml'];
        return JSON.stringify(attrsFirst(obj, prefix), null, 2);
      }
      const lib = await xmlLib();
      let v = parseJson(t) as unknown;
      const keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : [];
      if (!(keys.length === 1 && v && typeof (v as any)[keys[0]] !== 'undefined')) v = { root: Array.isArray(v) ? { item: v } : v };
      const xml = new lib.XMLBuilder({
        ignoreAttributes: false,
        attributeNamePrefix: prefix,
        format: true,
        indentBy: '  ',
        suppressEmptyNode: true,
      }).build(v) as string;
      return (o.decl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : '') + xml.trimEnd();
    },
  },
  {
    id: 'xml-format',
    name: 'XML Formatter / Validator',
    desc: tr('Valida, formatea y minifica XML conservando comentarios y el orden.'),
    category: 'JSON, XML y YAML',
    icon: '</>',
    sample: tr(
      '<?xml version="1.0"?><catalogo><!-- libros --><libro id="1"><titulo>Quijote</titulo><autor>Cervantes</autor></libro><libro id="2"/></catalogo>',
    ),
    options: [
      {
        id: 'mode',
        label: tr('Modo'),
        type: 'select',
        default: 'format',
        choices: [
          { value: 'format', label: tr('Formatear') },
          { value: 'minify', label: tr('Minificar') },
          { value: 'validate', label: tr('Solo validar') },
        ],
      },
      {
        id: 'indent',
        label: tr('Indentación'),
        type: 'select',
        default: '2',
        choices: [
          { value: '2', label: tr('2 espacios') },
          { value: '4', label: tr('4 espacios') },
          { value: 'tab', label: tr('Tabulador') },
        ],
      },
      { id: 'comments', label: tr('Conservar comentarios'), type: 'checkbox', default: true },
    ],
    tip: tr('Los DOCTYPE no se conservan al formatear. El contenido de texto se recorta (se eliminan espacios sobrantes alrededor).'),
    async run(input, _e, o) {
      if (!input.trim()) throw new Error(tr('Introduce un XML.'));
      let lib;
      try {
        lib = await xmlCheck(input);
      } catch (e) {
        if (o.mode === 'validate') return tr('✗ XML no válido\n\n') + (e as Error).message;
        throw e;
      }
      if (o.mode === 'validate') return tr('✓ XML bien formado');
      const parser = new lib.XMLParser({
        ignoreAttributes: false,
        preserveOrder: true,
        commentPropName: '#comment',
        cdataPropName: '#cdata',
        trimValues: true,
        parseTagValue: false,
        parseAttributeValue: false,
        htmlEntities: true,
      });
      const tree = parser.parse(input);
      const filter = (nodes: any[]): any[] =>
        nodes
          .filter((n) => o.comments || !('#comment' in n))
          .map((n) => {
            const k = Object.keys(n).find((x) => x !== ':@');
            return k && Array.isArray(n[k]) ? { ...n, [k]: filter(n[k]) } : n;
          });
      const b = new lib.XMLBuilder({
        ignoreAttributes: false,
        preserveOrder: true,
        commentPropName: '#comment',
        cdataPropName: '#cdata',
        suppressEmptyNode: true,
        format: o.mode !== 'minify',
        indentBy: o.indent === 'tab' ? '\t' : ' '.repeat(Number(o.indent)),
      });
      return (b.build(filter(tree)) as string).trim();
    },
  },
  {
    id: 'csv',
    name: 'CSV ↔ JSON Converter',
    desc: tr('Convierte CSV a JSON y JSON a CSV (detecta el separador, comillas y saltos de línea).'),
    category: 'JSON, XML y YAML',
    icon: '⇆',
    sample: tr('nombre,edad,ciudad\nAna,28,Madrid\nLuis,34,"Sevilla, Andalucía"'),
    options: [
      {
        id: 'delim',
        label: tr('Separador'),
        type: 'select',
        default: 'auto',
        choices: [
          { value: 'auto', label: tr('Detectar') },
          { value: ',', label: tr('Coma ( , )') },
          { value: ';', label: tr('Punto y coma ( ; )') },
          { value: '\t', label: tr('Tabulador') },
          { value: '|', label: tr('Barra ( | )') },
        ],
      },
      { id: 'header', label: tr('Primera fila = cabecera'), type: 'checkbox', default: true },
      { id: 'types', label: tr('Convertir números y booleanos'), type: 'checkbox', default: true },
      { id: 'crlf', label: tr('Saltos CRLF (JSON→CSV)'), type: 'checkbox', default: false },
      { id: 'quoteAll', label: tr('Entrecomillar todo (JSON→CSV)'), type: 'checkbox', default: false },
      { id: 'formula', label: tr('Proteger fórmulas de Excel (JSON→CSV)'), type: 'checkbox', default: false },
    ],
    tip: tr(
      'Detecta la dirección sola: si empieza por [ o { convierte JSON → CSV. Con «Convertir números» se pierden ceros a la izquierda (007 → 7). «Proteger fórmulas» antepone una comilla a valores que empiezan por = + - @ para evitar inyección de fórmulas.',
    ),
    async run(input, _e, o) {
      const t = input.replace(/^\uFEFF/, '');
      if (!t.trim()) throw new Error(tr('Introduce datos.'));
      const Papa = dflt<any>(await import('papaparse'));
      const delim = o.delim === 'auto' ? '' : String(o.delim);
      if (/^\s*[[{]/.test(t)) {
        const v = parseJson(t);
        const rows = (Array.isArray(v) ? v : [v]) as unknown[];
        const cell = (x: unknown) => (x === null || x === undefined ? '' : typeof x === 'object' ? JSON.stringify(x) : x);
        const opts = {
          delimiter: delim || ',',
          newline: o.crlf ? '\r\n' : '\n',
          quotes: Boolean(o.quoteAll),
          escapeFormulae: Boolean(o.formula),
        };
        if (rows.every((r) => Array.isArray(r)))
          return Papa.unparse(
            (rows as unknown[][]).map((r) => r.map(cell)),
            opts,
          );
        if (rows.some((r) => r === null || typeof r !== 'object' || Array.isArray(r)))
          throw new Error(tr('El JSON debe ser un objeto, un array de objetos o un array de arrays.'));
        const objs = rows as Record<string, unknown>[];
        const fields = [...new Set(objs.flatMap((r) => Object.keys(r)))];
        return Papa.unparse({ fields, data: objs.map((r) => fields.map((k) => cell(r[k]))) }, opts);
      }
      const res = Papa.parse(t, { header: Boolean(o.header), dynamicTyping: Boolean(o.types), skipEmptyLines: 'greedy', delimiter: delim });
      const q = (res.errors as any[]).find((e) => e.type === 'Quotes');
      if (q) throw new Error(tr('CSV no válido (fila {0}): comillas sin cerrar o mal escapadas.', (q.row ?? 0) + 1));
      return JSON.stringify(res.data, null, 2);
    },
  },
];

export default [...tools0, ...tools1] as ToolDef[];
