import type { ToolDef } from '../types';
import { GIT_CMDS } from '../lib/refdata';
import { escapeHtml } from '../lib/entities';
import { page } from '../lib/preview';
import { parseUnifiedDiff } from '../lib/udiff';
import { pl, tr } from '../../i18n/core';

const lines = (s: string) => s.split(/\r?\n/);
const q = (s: string) => `"${s.replace(/(["\\$`])/g, '\\$1')}"`;
const today = () => new Date().toISOString().slice(0, 10);

// ---------- SemVer ----------
const SEMVER =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
type SV = { major: number; minor: number; patch: number; pre: string[]; build: string };
function parseSv(s: string): SV {
  const m = SEMVER.exec(s.trim());
  if (!m) throw new Error(tr('«{0}» no es una versión SemVer válida (MAYOR.MENOR.PARCHE[-pre][+build]).', s.trim()));
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [], build: m[5] ?? '' };
}
const fmtSv = (v: SV) => `${v.major}.${v.minor}.${v.patch}${v.pre.length ? '-' + v.pre.join('.') : ''}`;
function cmpSv(a: SV, b: SV): number {
  for (const k of ['major', 'minor', 'patch'] as const) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i],
      y = b.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const nx = /^\d+$/.test(x),
      ny = /^\d+$/.test(y);
    if (nx && ny) return Number(x) < Number(y) ? -1 : 1;
    if (nx !== ny) return nx ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}
function bump(v: SV, kind: string, id: string): SV {
  const n: SV = { ...v, pre: [], build: '' };
  const pre = (base: SV) => ({ ...base, pre: [id, '0'] });
  switch (kind) {
    case 'major':
      return v.pre.length && !v.minor && !v.patch ? n : { ...n, major: v.major + 1, minor: 0, patch: 0 };
    case 'minor':
      return v.pre.length && !v.patch ? n : { ...n, minor: v.minor + 1, patch: 0 };
    case 'patch':
      return v.pre.length ? n : { ...n, patch: v.patch + 1 };
    case 'premajor':
      return pre({ ...n, major: v.major + 1, minor: 0, patch: 0 });
    case 'preminor':
      return pre({ ...n, minor: v.minor + 1, patch: 0 });
    case 'prepatch':
      return pre({ ...n, patch: v.patch + 1 });
    default: {
      // prerelease
      if (!v.pre.length) return pre({ ...n, patch: v.patch + 1 });
      const p = [...v.pre],
        last = p.length - 1;
      if (/^\d+$/.test(p[last])) p[last] = String(Number(p[last]) + 1);
      else p.push('0');
      return { ...n, pre: p };
    }
  }
}

// ---------- Licencias ----------
const LICENSES: Record<string, { name: string; kind: string; goal: string; summary: string; patents: string; cond: string }> = {
  MIT: {
    name: 'MIT',
    kind: tr('Permisiva'),
    goal: 'permisiva',
    summary: tr('Muy corta y simple. Permite casi todo con tal de conservar el aviso.'),
    patents: tr('No explícita'),
    cond: tr('Incluir aviso de copyright y licencia'),
  },
  'Apache-2.0': {
    name: 'Apache 2.0',
    kind: tr('Permisiva'),
    goal: 'patentes',
    summary: tr('Permisiva con concesión expresa de patentes y cláusula de marca.'),
    patents: tr('Sí, explícita'),
    cond: tr('Aviso de licencia y copyright, indicar cambios'),
  },
  'BSD-3-Clause': {
    name: 'BSD 3-Clause',
    kind: tr('Permisiva'),
    goal: 'permisiva',
    summary: tr('Como MIT, y prohíbe usar el nombre del autor para promocionar derivados.'),
    patents: tr('No explícita'),
    cond: tr('Aviso de licencia; sin endosos con el nombre del autor'),
  },
  ISC: {
    name: 'ISC',
    kind: tr('Permisiva'),
    goal: 'permisiva',
    summary: tr('Funcionalmente equivalente a MIT, con redacción más corta.'),
    patents: tr('No explícita'),
    cond: tr('Incluir aviso de copyright y licencia'),
  },
  'MPL-2.0': {
    name: 'MPL 2.0',
    kind: tr('Copyleft débil (por archivo)'),
    goal: tr('copyleft débil'),
    summary: tr('Los archivos modificados deben seguir siendo MPL, pero se pueden combinar con código propietario.'),
    patents: tr('Sí, explícita'),
    cond: tr('Publicar el código fuente de los archivos MPL modificados'),
  },
  'LGPL-3.0': {
    name: 'LGPL 3.0',
    kind: tr('Copyleft débil (bibliotecas)'),
    goal: tr('copyleft débil'),
    summary: tr(
      'Pensada para bibliotecas: se puede enlazar desde software no libre, pero las modificaciones de la biblioteca deben publicarse.',
    ),
    patents: tr('Sí, explícita'),
    cond: tr('Publicar modificaciones de la biblioteca; permitir sustituirla'),
  },
  'GPL-3.0': {
    name: 'GPL 3.0',
    kind: tr('Copyleft fuerte'),
    goal: 'copyleft',
    summary: tr('Cualquier obra derivada distribuida debe publicarse con la misma licencia.'),
    patents: tr('Sí, explícita'),
    cond: tr('Publicar el código fuente, misma licencia, indicar cambios'),
  },
  'AGPL-3.0': {
    name: 'AGPL 3.0',
    kind: tr('Copyleft fuerte + red'),
    goal: 'red',
    summary: tr('Como la GPL, pero ofrecer el software por red también obliga a publicar el código.'),
    patents: tr('Sí, explícita'),
    cond: tr('Publicar el código, incluso si solo se usa como servicio en red'),
  },
  Unlicense: {
    name: 'The Unlicense',
    kind: tr('Dominio público'),
    goal: tr('dominio público'),
    summary: tr('Dedica la obra al dominio público sin condiciones.'),
    patents: tr('No explícita'),
    cond: tr('Ninguna'),
  },
  'CC0-1.0': {
    name: 'CC0 1.0',
    kind: tr('Dominio público'),
    goal: tr('dominio público'),
    summary: tr(
      'Renuncia a los derechos de autor en la mayor medida legal. Excluye expresamente las patentes, por lo que no es la mejor opción para código.',
    ),
    patents: tr('Excluidas expresamente'),
    cond: tr('Ninguna'),
  },
};
const MIT_TEXT = (year: string, holder: string) =>
  tr(
    'MIT License\n\nCopyright (c) {0} {1}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n',
    year,
    holder,
  );

// ---------- Git builder ----------
type GitOut = { cmd: string; why: string; warn?: string };
const need = (v: string, what: string) => {
  if (!v.trim()) throw new Error(tr('Falta {0} (primer campo).', what));
  return v.trim();
};
const GIT: Record<string, (a: string, b: string, v: string) => GitOut> = {
  commit: (a, _b, v) =>
    v === 'amend'
      ? {
          cmd: a.trim() ? `git commit --amend -m ${q(a.trim())}` : tr('git commit --amend --no-edit'),
          why: tr('Modifica el último commit.'),
          warn: tr('Reescribe el historial: no lo hagas si el commit ya está publicado.'),
        }
      : { cmd: `git commit -m ${q(need(a, tr('el mensaje')))}`, why: tr('Crea un commit con lo que hay en el área de preparación.') },
  'branch-new': (a, b) => ({
    cmd: `git switch -c ${need(a, tr('el nombre de la rama'))}${b.trim() ? ' ' + b.trim() : ''}`,
    why: tr('Crea la rama y cambia a ella{0}.', b.trim() ? tr(' a partir de {0}', b.trim()) : ''),
  }),
  switch: (a) => ({ cmd: `git switch ${need(a, tr('la rama'))}`, why: tr('Cambia de rama.') }),
  'branch-delete': (a, _b, v) =>
    v === 'force'
      ? {
          cmd: `git branch -D ${need(a, tr('la rama'))}`,
          why: tr('Borra la rama aunque no esté fusionada.'),
          warn: tr('Puedes perder commits que no estén en otra rama (recuperables con git reflog un tiempo).'),
        }
      : { cmd: `git branch -d ${need(a, tr('la rama'))}`, why: tr('Borra la rama solo si ya está fusionada.') },
  merge: (a, _b, v) => ({
    cmd: `git merge ${v === 'no-ff' ? tr('--no-ff ') : ''}${need(a, tr('la rama'))}`,
    why: tr('Fusiona la rama indicada en la actual') + (v === 'no-ff' ? tr(', creando siempre un commit de fusión.') : '.'),
  }),
  rebase: (a) => ({
    cmd: `git rebase ${need(a, tr('la rama base'))}`,
    why: tr('Reaplica tus commits sobre la rama indicada.'),
    warn: tr('No hagas rebase de ramas que otras personas ya han descargado.'),
  }),
  stash: (a) => ({
    cmd: `git stash push${a.trim() ? ' -m ' + q(a.trim()) : ''}`,
    why: tr('Guarda temporalmente los cambios sin preparar.'),
  }),
  reset: (a, _b, v) => {
    const mode = v === 'soft' || v === 'hard' ? v : 'mixed';
    return {
      cmd: `git reset --${mode} ${a.trim() || 'HEAD~1'}`,
      why:
        mode === 'soft'
          ? tr('Mueve la rama conservando los cambios preparados.')
          : mode === 'mixed'
            ? tr('Mueve la rama y deja los cambios sin preparar.')
            : tr('Mueve la rama y descarta los cambios del árbol de trabajo.'),
      warn: mode === 'hard' ? tr('DESTRUCTIVO: se pierden los cambios sin commitear.') : undefined,
    };
  },
  revert: (a) => ({
    cmd: `git revert ${need(a, tr('el commit'))}`,
    why: tr('Crea un commit nuevo que deshace otro. Es seguro en ramas compartidas.'),
  }),
  restore: (a) => ({
    cmd: `git restore ${need(a, tr('el archivo'))}`,
    why: tr('Descarta los cambios locales de un archivo.'),
    warn: tr('Los cambios sin commitear de ese archivo se pierden.'),
  }),
  'cherry-pick': (a) => ({
    cmd: `git cherry-pick ${need(a, tr('el commit'))}`,
    why: tr('Aplica un commit concreto sobre la rama actual.'),
  }),
  log: (a) => ({
    cmd: `git log --oneline --graph --decorate${/^\d+$/.test(a.trim()) ? ' -n ' + a.trim() : ''}`,
    why: tr('Historial compacto con ramas.'),
  }),
  tag: (a, b) => ({
    cmd: `git tag -a ${need(a, tr('el nombre de la etiqueta'))} -m ${q(b.trim() || a.trim())}`,
    why: tr('Crea una etiqueta anotada. Publícala con git push origin ') + a.trim() + '.',
  }),
  push: (a, b, v) => {
    const remote = b.trim() || 'origin',
      br = need(a, tr('la rama'));
    if (v === 'force')
      return {
        cmd: `git push --force ${remote} ${br}`,
        why: tr('Publica sobreescribiendo el remoto.'),
        warn: tr('PELIGROSO: puede borrar el trabajo de otras personas. Prefiere --force-with-lease.'),
      };
    if (v === 'force-with-lease')
      return {
        cmd: `git push --force-with-lease ${remote} ${br}`,
        why: tr('Publica sobreescribiendo solo si nadie más ha subido cambios desde tu última descarga.'),
      };
    return { cmd: `git push -u ${remote} ${br}`, why: tr('Publica la rama y la enlaza con el remoto.') };
  },
  pull: (a, b, v) => ({
    cmd: `git pull ${v === 'rebase' ? '--rebase ' : ''}${b.trim() || 'origin'} ${need(a, tr('la rama'))}`,
    why: tr('Descarga cambios y los integra') + (v === 'rebase' ? tr(' reaplicando tus commits encima.') : tr(' con una fusión.')),
  }),
  clone: (a, b) => ({
    cmd: `git clone ${need(a, tr('la URL'))}${b.trim() ? ' ' + b.trim() : ''}`,
    why: tr('Clona un repositorio remoto.'),
  }),
  'remote-add': (a, b) => ({
    cmd: `git remote add ${b.trim() || 'origin'} ${need(a, tr('la URL'))}`,
    why: tr('Añade un repositorio remoto.'),
  }),
};

// ---------- Commits ----------
const TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'];

// ───────────── diff-tools ─────────────
const CSS = tr(
  '<style>body{margin:0;font:12px/1.5 ui-monospace,Menlo,monospace;color:#1d2332}.r{white-space:pre-wrap;padding:0 8px;min-height:1.5em}.a{background:#e6ffec}.d{background:#ffebe9}.h{background:#ddf4ff;color:#0550ae}.f{background:#f0f1f5;font-weight:600;padding:4px 8px;border-top:1px solid #d0d4de}.n{display:inline-block;width:34px;color:#8a90a2;text-align:right;margin-right:8px;user-select:none}ins{background:#abf2bc;text-decoration:none}del{background:#ffc1bb}.m{color:#8a90a2}</style>',
);

const tools: ToolDef[] = [
  {
    id: 'git-cheatsheet',
    name: 'Git Cheat Sheet',
    desc: tr('Chuleta de comandos Git con buscador.'),
    category: 'Git y desarrollo',
    icon: 'git',
    sample: 'stash',
    tip: tr('Filtra por comando o descripción (stash, rama, deshacer…). Vacío = todos.'),
    run(input) {
      const f = input.trim().toLowerCase();
      const list = f ? GIT_CMDS.filter(([g, c, d]) => `${g} ${c} ${d}`.toLowerCase().includes(f)) : GIT_CMDS;
      if (!list.length) return tr('Sin resultados.');
      const out: string[] = [];
      let last = '';
      for (const [g, c, d] of list) {
        if (g !== last) {
          out.push('', `── ${g} ──`);
          last = g;
        }
        out.push(c, `    ${d}`);
      }
      return out.join('\n').trim();
    },
  },
  {
    id: 'git-builder',
    name: 'Git Command Builder',
    desc: tr('Construye comandos Git y explica qué hacen (con avisos de seguridad).'),
    category: 'Git y desarrollo',
    icon: '$_',
    sample: 'feature/login',
    inputLabel: tr('Argumento principal (rama, mensaje, commit, URL…)'),
    secondLabel: tr('Segundo argumento (opcional: remoto, base, carpeta…)'),
    secondSample: '',
    options: [
      {
        id: 'action',
        label: tr('Acción'),
        type: 'select',
        default: 'branch-new',
        choices: Object.keys(GIT).map((k) => ({ value: k, label: k })),
      },
      {
        id: 'variant',
        label: tr('Variante'),
        type: 'select',
        default: 'default',
        choices: [
          { value: 'default', label: 'Normal' },
          { value: 'amend', label: 'commit: amend' },
          { value: 'soft', label: 'reset: soft' },
          { value: 'mixed', label: 'reset: mixed' },
          { value: 'hard', label: 'reset: hard' },
          { value: 'force-with-lease', label: 'push: force-with-lease' },
          { value: 'force', label: 'push / branch-delete: force' },
          { value: 'no-ff', label: tr('merge: --no-ff') },
          { value: 'rebase', label: 'pull: --rebase' },
        ],
      },
    ],
    run(input, extra, o) {
      const r = GIT[String(o.action)](input, extra, String(o.variant));
      return [r.cmd, '', r.why, ...(r.warn ? ['', '⚠ ' + r.warn] : [])].join('\n');
    },
  },
  {
    id: 'commit-builder',
    name: 'Commit Message Builder',
    desc: tr('Mensajes de commit con Conventional Commits y comprobaciones.'),
    category: 'Git y desarrollo',
    icon: 'feat',
    sample: tr('añadir inicio de sesión con Google'),
    inputLabel: tr('Descripción (corta, en minúscula y sin punto final)'),
    secondLabel: tr('Cuerpo (opcional)'),
    secondSample: tr('Usa OAuth 2.0 con PKCE.\nSe guarda el token solo en memoria.'),
    options: [
      { id: 'type', label: tr('Tipo'), type: 'select', default: 'feat', choices: TYPES.map((t) => ({ value: t, label: t })) },
      { id: 'scope', label: tr('Ámbito'), type: 'text', default: 'auth' },
      { id: 'breaking', label: tr('Cambio incompatible (!)'), type: 'checkbox', default: false },
      { id: 'refs', label: tr('Referencias'), type: 'text', default: 'Closes #12' },
    ],
    run(input, extra, o) {
      const desc = input.trim();
      if (!desc) throw new Error(tr('Escribe la descripción.'));
      const scope = String(o.scope)
        .trim()
        .replace(/[()\s]/g, '');
      const header = `${o.type}${scope ? `(${scope})` : ''}${o.breaking ? '!' : ''}: ${desc}`;
      const parts = [
        header,
        ...(extra.trim() ? [extra.trim()] : []),
        ...(o.breaking ? [`BREAKING CHANGE: ${desc}`] : []),
        ...(String(o.refs).trim() ? [String(o.refs).trim()] : []),
      ];
      const warn: string[] = [];
      if (header.length > 72) warn.push(tr('La primera línea mide {0} caracteres (recomendado ≤ 72).', header.length));
      if (/^[A-ZÁÉÍÓÚÑ]/.test(desc)) warn.push(tr('La descripción debería empezar en minúscula.'));
      if (/[.!]$/.test(desc)) warn.push(tr('La descripción no debería terminar en punto.'));
      return parts.join('\n\n') + (warn.length ? tr('\n\n──── avisos (no copiar) ────\n') + warn.map((w) => '⚠ ' + w).join('\n') : '');
    },
  },
  {
    id: 'semver',
    name: 'Semantic Versioning',
    desc: tr('Valida, incrementa y compara versiones SemVer.'),
    category: 'Git y desarrollo',
    icon: '1.2.3',
    sample: '1.4.2',
    inputLabel: tr('Versión'),
    secondLabel: tr('Comparar con (opcional)'),
    secondSample: '1.10.0',
    options: [
      {
        id: 'bump',
        label: tr('Incrementar'),
        type: 'select',
        default: 'minor',
        choices: ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease'].map((v) => ({ value: v, label: v })),
      },
      { id: 'preid', label: tr('Prefijo pre-lanzamiento'), type: 'text', default: 'rc' },
    ],
    run(input, extra, o) {
      const v = parseSv(input),
        id = String(o.preid).trim() || 'rc';
      const out = [
        tr('✓ Versión válida: {0}{1}', fmtSv(v), v.build ? '+' + v.build : ''),
        tr(
          '  mayor {0} · menor {1} · parche {2}{3}{4}',
          v.major,
          v.minor,
          v.patch,
          v.pre.length ? tr(' · pre-lanzamiento «{0}»', v.pre.join('.')) : '',
          v.build ? ` · build «${v.build}»` : '',
        ),
        '',
        `${String(o.bump)} → ${fmtSv(bump(v, String(o.bump), id))}`,
      ];
      if (extra.trim()) {
        const w = parseSv(extra),
          c = cmpSv(v, w);
        out.push(
          '',
          `${fmtSv(v)} ${c < 0 ? '<' : c > 0 ? '>' : '='} ${fmtSv(w)}  (${c < 0 ? tr('la primera es anterior') : c > 0 ? tr('la primera es posterior') : tr('misma precedencia')})`,
        );
      }
      return out.join('\n');
    },
  },
  {
    id: 'license',
    name: 'License Selector',
    desc: tr('Compara licencias de código abierto y genera el texto de la MIT.'),
    category: 'Git y desarrollo',
    icon: '©',
    sample: tr('Tu nombre'),
    inputLabel: tr('Titular del copyright (para generar el texto MIT)'),
    options: [
      {
        id: 'goal',
        label: tr('Busco'),
        type: 'select',
        default: 'all',
        choices: [
          { value: 'all', label: tr('Ver comparativa completa') },
          { value: 'permisiva', label: tr('Máxima libertad de uso') },
          { value: 'patentes', label: tr('Permisiva con patentes') },
          { value: 'copyleft', label: tr('Que los derivados sigan siendo libres') },
          { value: 'copyleft débil', label: tr('Biblioteca usable desde software propietario') },
          { value: 'red', label: tr('Cubrir también servicios en red (SaaS)') },
          { value: 'dominio público', label: tr('Dominio público') },
          { value: 'mit-text', label: tr('Generar el texto de la licencia MIT') },
        ],
      },
      { id: 'year', label: tr('Año'), type: 'text', default: String(new Date().getFullYear()) },
    ],
    tip: tr('Información orientativa, no asesoramiento legal. Consulta el texto oficial (choosealicense.com, spdx.org) antes de decidir.'),
    run(input, _e, o) {
      if (o.goal === 'mit-text')
        return MIT_TEXT(String(o.year).trim() || String(new Date().getFullYear()), input.trim() || tr('Nombre del titular'));
      const list = Object.entries(LICENSES).filter(([, l]) => o.goal === 'all' || l.goal === o.goal);
      return list
        .map(([id, l]) =>
          tr(
            '{0}  ({1})\n  Tipo:         {2}\n  Patentes:     {3}\n  Condiciones:  {4}\n  {5}',
            l.name,
            id,
            l.kind,
            l.patents,
            l.cond,
            l.summary,
          ),
        )
        .join('\n\n');
    },
  },
  {
    id: 'readme-gen',
    name: 'README Generator',
    desc: tr('Genera un README.md a partir de datos básicos.'),
    category: 'Git y desarrollo',
    icon: 'MD',
    sample: tr(
      'nombre: Mi Proyecto\ndescripcion: Una herramienta para hacer cosas útiles.\ncaracteristicas:\n- Rápida y ligera\n- Funciona sin conexión\ninstalacion: npm install\nuso: npm start\nlicencia: MIT\nautor: Tu nombre',
    ),
    inputLabel: tr('Campos (clave: valor). Claves: nombre, descripcion, caracteristicas, instalacion, uso, licencia, autor'),
    run(input) {
      const f: Record<string, string> = {};
      let key = '';
      for (const l of lines(input)) {
        const m =
          /^(nombre|descripcion|descripción|caracteristicas|características|instalacion|instalación|uso|licencia|autor|name|description|features|installation|usage|license|author)\s*:\s*(.*)$/i.exec(
            l,
          );
        if (m) {
          key = m[1].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
          key =
            (
              {
                name: 'nombre',
                description: 'descripcion',
                features: 'caracteristicas',
                installation: 'instalacion',
                usage: 'uso',
                license: 'licencia',
                author: 'autor',
              } as Record<string, string>
            )[key] ?? key;
          f[key] = m[2];
        } else if (key) f[key] += '\n' + l;
      }
      if (!f.nombre?.trim()) throw new Error(tr('Falta «nombre: …».'));
      const feats = (f.caracteristicas ?? '')
        .split('\n')
        .map((x) => x.replace(/^[-*]\s*/, '').trim())
        .filter(Boolean);
      const sec = (title: string, body?: string) => (body?.trim() ? `\n## ${title}\n\n${body.trim()}\n` : '');
      const code = (c?: string) => (c?.trim() ? '```bash\n' + c.trim() + '\n```' : '');
      return (
        [
          `# ${f.nombre.trim()}\n`,
          f.descripcion?.trim() ? `${f.descripcion.trim()}\n` : '',
          sec(tr('Características'), feats.map((x) => `- ${x}`).join('\n')),
          sec(tr('Instalación'), code(f.instalacion)),
          sec(tr('Uso'), code(f.uso)),
          sec(tr('Licencia'), f.licencia ? tr('Distribuido bajo licencia {0}.', f.licencia.trim()) : ''),
          sec(tr('Autoría'), f.autor),
        ]
          .filter(Boolean)
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim() + '\n'
      );
    },
  },
  {
    id: 'changelog-gen',
    name: 'Changelog Generator',
    desc: tr('Convierte commits convencionales en un CHANGELOG (Keep a Changelog).'),
    category: 'Git y desarrollo',
    icon: 'Δ',
    sample: tr(
      'feat(auth): añadir inicio de sesión con Google\nfix(api): corregir el límite de paginación\nperf: acelerar la carga inicial\nfeat!: eliminar el soporte de Node 16\ndocs: actualizar el README\nfix(security): validar el token JWT',
    ),
    inputLabel: tr('Commits (uno por línea)'),
    options: [
      { id: 'version', label: tr('Versión'), type: 'text', default: '1.2.0' },
      { id: 'date', label: tr('Fecha (vacío = hoy)'), type: 'text', default: '' },
      { id: 'other', label: tr('Incluir docs/chore/test/ci'), type: 'checkbox', default: false },
    ],
    run(input, _e, o) {
      const sec: Record<string, string[]> = { Added: [], Changed: [], Deprecated: [], Removed: [], Fixed: [], Security: [], Otros: [] },
        breaking: string[] = [];
      for (const raw of lines(input)
        .map((l) => l.trim())
        .filter(Boolean)) {
        const m = /^(\w+)(?:\(([^)]*)\))?(!)?:\s*(.+)$/.exec(raw);
        const [type, scope, bang, desc] = m ? [m[1].toLowerCase(), m[2], m[3], m[4]] : ['', '', '', raw];
        const text = (scope ? `**${scope}:** ` : '') + desc;
        if (bang || /BREAKING CHANGE/i.test(raw)) breaking.push(text);
        const target = /security|cve-\d/i.test(raw)
          ? 'Security'
          : /deprecat/i.test(raw)
            ? 'Deprecated'
            : type === 'feat'
              ? 'Added'
              : type === 'fix'
                ? 'Fixed'
                : ['perf', 'refactor', 'revert'].includes(type)
                  ? 'Changed'
                  : type === ''
                    ? 'Changed'
                    : ['docs', 'chore', 'test', 'ci', 'build', 'style'].includes(type)
                      ? o.other
                        ? tr('Otros')
                        : ''
                      : 'Changed';
        if (target) sec[target].push(text);
      }
      const out = [`## [${String(o.version).trim() || tr('Sin publicar')}] - ${String(o.date).trim() || today()}`];
      if (breaking.length) out.push('', tr('### ⚠ Cambios incompatibles'), ...breaking.map((x) => `- ${x}`));
      for (const [k, v] of Object.entries(sec)) if (v.length) out.push('', `### ${k}`, ...v.map((x) => `- ${x}`));
      return out.length === 1 ? out[0] + tr('\n\n(No hay cambios que mostrar con estos filtros.)') : out.join('\n');
    },
  },
  {
    id: 'package-inspector',
    name: 'package.json Inspector',
    desc: tr('Analiza un package.json: scripts, dependencias y problemas habituales.'),
    category: 'Git y desarrollo',
    icon: '{ }',
    sample: tr(
      '{\n  "name": "mi-app",\n  "version": "1.0.0",\n  "type": "module",\n  "scripts": { "dev": "vite", "build": "tsc -b && vite build" },\n  "dependencies": { "react": "latest", "vite": "^8.3.8", "left-pad": "*" },\n  "devDependencies": { "vite": "^8.3.8", "vitest": "^5.1.2", "mi-lib": "git+https://github.com/yo/mi-lib.git" },\n  "engines": { "node": ">=20" }\n}',
    ),
    run(input) {
      let p: Record<string, any>;
      try {
        p = JSON.parse(input);
      } catch {
        throw new Error(tr('JSON no válido.'));
      }
      if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error(tr('Se esperaba un objeto package.json.'));
      const dep = (k: string) => (p[k] && typeof p[k] === 'object' ? (p[k] as Record<string, string>) : {});
      const groups = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;
      const warn: string[] = [];
      for (const g of groups)
        for (const [n, v] of Object.entries(dep(g))) {
          if (/^(latest|\*|x)?$/i.test(String(v)))
            warn.push(
              tr('{0}.{1} usa «{2}»: una versión mayor nueva puede romper tu build. Fija un rango (^x.y.z).', g, n, v || tr('(vacío)')),
            );
          else if (/^(git|github|https?:)/.test(String(v)))
            warn.push(tr('{0}.{1} apunta a una URL ({2}): menos reproducible; mejor una versión publicada.', g, n, v));
        }
      for (const n of Object.keys(dep('dependencies')))
        if (n in dep('devDependencies')) warn.push(tr('«{0}» está en dependencies y en devDependencies.', n));
      if (!p.license) warn.push(tr('Falta el campo license.'));
      if (!p.engines?.node) warn.push(tr('Falta engines.node (indica la versión mínima de Node).'));
      if (p.private !== true && !p.repository) warn.push(tr('Falta repository (si piensas publicarlo).'));
      const out = [
        `${p.name ?? tr('(sin nombre)')} @ ${p.version ?? tr('(sin versión)')}`,
        p.description ? `  ${p.description}` : '',
        tr(
          '  Tipo de módulo: {0}{1}{2}',
          p.type ?? tr('commonjs (por defecto)'),
          p.private ? tr(' · privado') : '',
          p.license ? tr(' · licencia {0}', p.license) : '',
        ),
      ];
      const entry = ['main', 'module', 'types', 'exports', 'bin'].filter((k) => p[k]);
      if (entry.length) out.push(tr('  Puntos de entrada: {0}', entry.join(', ')));
      const sc = Object.entries(p.scripts ?? {});
      out.push('', `Scripts (${sc.length})`, ...(sc.length ? sc.map(([k, v]) => `  npm run ${k}  →  ${v}`) : [tr('  (ninguno)')]));
      out.push(
        '',
        tr('Dependencias'),
        ...groups.map(
          (g) =>
            `  ${g}: ${Object.keys(dep(g)).length}${
              Object.keys(dep(g)).length
                ? ' → ' +
                  Object.entries(dep(g))
                    .map(([n, v]) => `${n}@${v}`)
                    .join(', ')
                : ''
            }`,
        ),
      );
      out.push('', warn.length ? tr('AVISOS ({0})', warn.length) : tr('✓ Sin avisos'), ...warn.map((w) => '  ⚠ ' + w));
      return out.filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
    },
  },
  {
    id: 'git-diff',
    name: 'Git Diff Viewer',
    desc: tr('Visualiza un diff unificado (git diff, diff -u) con colores y estadísticas por archivo.'),
    category: 'Git y desarrollo',
    icon: '±',
    sample: tr(
      'diff --git a/src/app.js b/src/app.js\nindex 83db48f..bf2a1c3 100644\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1,5 +1,6 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n+const c = 4;\n console.log(a, b);\n \ndiff --git a/README.md b/README.md\nnew file mode 100644\n--- /dev/null\n+++ b/README.md\n@@ -0,0 +1,2 @@\n+# Proyecto\n+Descripción\n',
    ),
    inputLabel: tr('Pega aquí la salida de «git diff»'),
    tip: tr('La vista de colores aparece bajo el resultado. El análisis es local: el diff no se envía a ningún sitio.'),
    preview(_o, input) {
      const files = parseUnifiedDiff(input);
      return page(
        CSS +
          files
            .map((f) => {
              const name = f.status === 'R' ? `${f.oldName} → ${f.newName}` : f.status === 'D' ? f.oldName : f.newName || f.oldName;
              let body = f.status === 'B' ? tr('<div class="r m">Archivo binario</div>') : '';
              for (const h of f.hunks) {
                let o = h.oldStart,
                  n = h.newStart;
                body += `<div class="r h">${escapeHtml(h.header)}</div>`;
                for (const l of h.lines) {
                  const t = l[0],
                    txt = escapeHtml(l.slice(1)) || ' ';
                  if (t === '+') body += `<div class="r a"><span class="n"></span><span class="n">${n++}</span>+ ${txt}</div>`;
                  else if (t === '-') body += `<div class="r d"><span class="n">${o++}</span><span class="n"></span>- ${txt}</div>`;
                  else if (t === '\\') body += `<div class="r m">${escapeHtml(l)}</div>`;
                  else body += `<div class="r"><span class="n">${o++}</span><span class="n">${n++}</span>  ${txt}</div>`;
                }
              }
              return `<div class="f">${escapeHtml(name)}  <span style="color:#1a7f37">+${f.add}</span> <span style="color:#cf222e">−${f.del}</span></div>${body}`;
            })
            .join(''),
      );
    },
    run(input) {
      if (!input.trim()) throw new Error(tr('Pega un diff unificado.'));
      const files = parseUnifiedDiff(input);
      if (!files.length) throw new Error(tr('No se reconoció un diff unificado (busca líneas «@@ -1,3 +1,4 @@»).'));
      const add = files.reduce((s, f) => s + f.add, 0),
        del = files.reduce((s, f) => s + f.del, 0);
      const label = { M: tr('modificado'), A: tr('nuevo'), D: tr('eliminado'), R: tr('renombrado'), B: tr('binario') } as const;
      return [
        tr(
          '{0} {1} {2}, +{3} −{4}',
          files.length,
          pl(files.length, 'archivo', 'archivos'),
          pl(files.length, 'cambiado', 'cambiados'),
          add,
          del,
        ),
        '',
        ...files.map(
          (f) =>
            `${f.status}  ${(f.status === 'R' ? `${f.oldName} → ${f.newName}` : f.status === 'D' ? f.oldName : f.newName || f.oldName).padEnd(36)} +${f.add} −${f.del}  (${label[f.status]}, ${f.hunks.length} ${pl(f.hunks.length, 'bloque', 'bloques')})`,
        ),
      ].join('\n');
    },
  },
  {
    id: 'gitignore',
    name: '.gitignore Generator',
    desc: tr('Genera reglas .gitignore por tecnología.'),
    category: 'Git y desarrollo',
    icon: 'git',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'tech',
        label: tr('Tecnología'),
        type: 'select',
        default: 'Node',
        choices: ['Node', 'React', 'Python', 'Java', 'Visual Studio Code'].map((v) => ({ value: v, label: v })),
      },
    ],
    run: (_i, _e, o) =>
      (
        ({
          Node: 'node_modules/\ndist/\n.env\n*.log',
          React: 'node_modules/\ndist/\n.env\n.vite/',
          Python: '__pycache__/\n*.py[cod]\n.venv/\n.env',
          Java: '*.class\ntarget/\n.idea/',
          'Visual Studio Code': '.vscode/\n!.vscode/extensions.json',
        }) as Record<string, string>
      )[String(o.tech)] ?? 'node_modules/\ndist/\n.env\n.DS_Store\n*.log',
  },
];
export default tools;
