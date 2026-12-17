import type { Column, ForeignKey, SchemaResult, TableInfo } from './sqlcore';
import { tr } from '../../i18n/core';

const pkCols = (t: TableInfo) => t.columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk);
const find = (r: SchemaResult, name: string) => r.tables.find((t) => t.name.toLowerCase() === name.toLowerCase());

/** Columnas de destino de una clave foránea (si no se indicaron, son la clave primaria de la tabla referenciada). */
const targets = (r: SchemaResult, fk: ForeignKey): string[] => {
  if (fk.to.every((x) => x !== null)) return fk.to as string[];
  const t = find(r, fk.table);
  const pk = t ? pkCols(t).map((c) => c.name) : [];
  return fk.from.map((_, i) => fk.to[i] ?? pk[i] ?? '?');
};

const action = (a: string) => (a && a !== 'NO ACTION' ? ` ON ${a}` : '');

function flags(c: Column, t: TableInfo): string[] {
  const out: string[] = [];
  const pks = pkCols(t);
  if (c.pk > 0) out.push(pks.length > 1 ? `PK ${c.pk}/${pks.length}` : 'PK');
  if (c.notNull && c.pk === 0) out.push('NOT NULL');
  if (c.dflt !== null) out.push(`DEFAULT ${c.dflt}`);
  if (c.hidden) out.push(tr('GENERADA'));
  return out;
}

export function schemaText(r: SchemaResult): string {
  const tables = r.tables.filter((t) => t.kind === 'table');
  const views = r.tables.filter((t) => t.kind === 'view');
  const plural = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
  const head = [
    plural(tables.length, tr('tabla'), tr('tablas')),
    views.length ? plural(views.length, tr('vista'), tr('vistas')) : '',
    r.triggers.length ? plural(r.triggers.length, tr('disparador'), tr('disparadores')) : '',
  ]
    .filter(Boolean)
    .join(', ');
  const empty = !r.tables.length && !r.triggers.length;
  const out: string[] = [`SQLite ${r.version} · ${empty ? tr('sin objetos') : head}`];
  if (r.error)
    out.push(
      tr(
        '⚠ El script se detuvo{0}: {1}\n  Se muestra el esquema creado hasta ese punto.',
        r.failedSql ? tr(' en «{0}»', r.failedSql.replace(/\s+/g, ' ').slice(0, 70)) : '',
        r.error,
      ),
    );

  const referencedBy = new Map<string, string[]>();
  for (const t of r.tables)
    for (const fk of t.foreignKeys) {
      const list = referencedBy.get(fk.table.toLowerCase()) ?? [];
      list.push(`${t.name}(${fk.from.join(', ')})`);
      referencedBy.set(fk.table.toLowerCase(), list);
    }

  for (const t of r.tables) {
    const nameW = Math.max(...t.columns.map((c) => c.name.length), 4);
    const typeW = Math.max(...t.columns.map((c) => (c.type || '—').length), 4);
    const lines = [
      `▸ ${t.name} (${t.kind === 'view' ? tr('vista') : tr('tabla')}${t.withoutRowid ? ', WITHOUT ROWID' : ''}${t.strict ? ', STRICT' : ''})`,
    ];
    for (const c of t.columns)
      lines.push(`    ${c.name.padEnd(nameW)}  ${(c.type || '—').padEnd(typeW)}  ${flags(c, t).join(' · ')}`.trimEnd());
    if (t.foreignKeys.length) {
      lines.push(tr('  Claves foráneas:'));
      for (const fk of t.foreignKeys)
        lines.push(
          `    (${fk.from.join(', ')}) → ${fk.table}(${targets(r, fk).join(', ')})${action(fk.onDelete) ? action(fk.onDelete).replace('ON', 'ON DELETE') : ''}${action(fk.onUpdate).replace('ON', 'ON UPDATE')}`,
        );
    }
    if (t.indexes.length) {
      lines.push(tr('  Índices:'));
      for (const i of t.indexes.filter((x) => x.origin !== 'pk')) {
        const auto = i.name.startsWith('sqlite_autoindex_');
        lines.push(
          `    ${auto ? tr('restricción UNIQUE') : i.name} (${i.columns.join(', ')})${i.unique && !auto ? ' · UNIQUE' : ''}${i.partial ? tr(' · parcial') : ''}`,
        );
      }
    }
    const refs = referencedBy.get(t.name.toLowerCase());
    if (refs) lines.push(tr('  Referenciada por: {0}', refs.join('; ')));
    out.push(lines.join('\n'));
  }
  if (r.triggers.length) out.push(tr('Disparadores: ') + r.triggers.join(', '));

  const rel = tables.flatMap((t) =>
    t.foreignKeys.map((fk) => `  ${t.name}(${fk.from.join(', ')}) → ${fk.table}(${targets(r, fk).join(', ')})`),
  );
  if (rel.length) out.push(tr('Relaciones:\n') + rel.join('\n'));
  return out.join('\n\n');
}

// ───────────── Mermaid (erDiagram) ─────────────
const ident = (s: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : '"' + s.replace(/"/g, "'") + '"');
const attr = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || '_';
const typeName = (s: string) => s.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'ANY';

export function schemaMermaid(r: SchemaResult): string {
  const tables = r.tables.filter((t) => t.kind === 'table');
  if (!tables.length) throw new Error(tr('No hay tablas que dibujar.'));
  const out = ['erDiagram'];
  for (const t of tables) {
    const fkCols = new Set(t.foreignKeys.flatMap((f) => f.from.map((x) => x.toLowerCase())));
    const uniq = new Set(t.indexes.filter((i) => i.unique && i.columns.length === 1).map((i) => i.columns[0].toLowerCase()));
    out.push(`  ${ident(t.name)} {`);
    for (const c of t.columns) {
      const keys = [c.pk > 0 ? 'PK' : '', fkCols.has(c.name.toLowerCase()) ? 'FK' : '', uniq.has(c.name.toLowerCase()) ? 'UK' : '']
        .filter(Boolean)
        .join(', ');
      out.push(`    ${typeName(c.type)} ${attr(c.name)}${keys ? ' ' + keys : ''}`);
    }
    out.push('  }');
  }
  for (const t of tables)
    for (const fk of t.foreignKeys) {
      const cols = fk.from.map((f) => t.columns.find((c) => c.name.toLowerCase() === f.toLowerCase()));
      const childOne =
        cols.every((c) => c && c.pk > 0 && pkCols(t).length === fk.from.length) ||
        (fk.from.length === 1 &&
          t.indexes.some((i) => i.unique && i.columns.length === 1 && i.columns[0].toLowerCase() === fk.from[0].toLowerCase()));
      const parentRequired = cols.every((c) => c?.notNull || (c && c.pk > 0));
      out.push(
        `  ${ident(t.name)} ${childOne ? '|o' : '}o'}--${parentRequired ? '||' : 'o|'} ${ident(fk.table)} : ${JSON.stringify(fk.from.join(', '))}`,
      );
    }
  return out.join('\n');
}
