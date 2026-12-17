import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react';
import { Command, Search, Zap } from 'lucide-react';
import type { ToolListing } from '../tools/types';
import { norm, scoreTool, searchTools } from '../lib/search';
import Modal from './Modal';
import { tr } from '../i18n/core';

export type Cmd = { id: string; label: string; keys?: string; run: () => void };
type Item = { key: string; group: string; title: string; sub: string; kind: 'tool' | 'cmd'; keys?: string; run: () => void };
type Props = {
  open: boolean;
  onClose: () => void;
  tools: ToolListing[];
  recent: string[];
  favorites: string[];
  commands: Cmd[];
  onSelectTool: (id: string) => void;
};

export const MAX_RESULTS = 10;

export default function CommandPalette({ open, onClose, tools, recent, favorites, commands, onSelectTool }: Props) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const byId = useMemo(() => new Map(tools.map((t) => [t.id, t])), [tools]);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
    }
  }, [open]);
  useEffect(() => setActive(0), [q]);

  const items = useMemo<Item[]>(() => {
    const toolItem = (t: ToolListing, group: string): Item => ({
      key: `t:${t.id}`,
      group,
      title: t.name,
      sub: tr(t.category),
      kind: 'tool',
      run: () => onSelectTool(t.id),
    });
    const cmdItem = (c: Cmd): Item => ({
      key: `c:${c.id}`,
      group: tr('Acciones'),
      title: c.label,
      sub: '',
      kind: 'cmd',
      keys: c.keys,
      run: c.run,
    });
    const query = q.trim();
    if (!query) {
      const seen = new Set<string>();
      const take = (ids: string[], group: string, n: number) =>
        ids
          .map((id) => byId.get(id))
          .filter((t): t is ToolListing => !!t && !seen.has(t.id))
          .slice(0, n)
          .map((t) => {
            seen.add(t.id);
            return toolItem(t, group);
          });
      return [...take(recent, tr('Recientes'), 5), ...take(favorites, tr('Favoritas'), 5), ...commands.map(cmdItem)];
    }
    const boost = (id: string) =>
      Math.max(0, 25 - recent.indexOf(id) * 5) * (recent.includes(id) ? 1 : 0) + (favorites.includes(id) ? 15 : 0);
    const nq = norm(query).split(/\s+/);
    const cmds = commands.filter((c) => nq.every((w) => norm(c.label).includes(w))).slice(0, 4);
    const found = searchTools(query, tools, boost).slice(0, MAX_RESULTS);
    const toolItems = found.map((t) => toolItem(t, tr('Herramientas'))),
      cmdItems = cmds.map(cmdItem);
    // Si las herramientas solo coinciden de forma débil (aproximada o por la descripción), la acción pedida va primero.
    return cmdItems.length && (!found.length || scoreTool(query, found[0]) < 60)
      ? [...cmdItems, ...toolItems]
      : [...toolItems, ...cmdItems];
  }, [q, tools, recent, favorites, commands, byId, onSelectTool]);

  const choose = (it: Item) => {
    onClose();
    setTimeout(it.run, 0);
  }; // tras cerrar, para que el foco no se pierda si abre otro diálogo
  const onKeyDown = (e: RKeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (items.length ? (a + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (items.length ? (a - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(Math.max(0, items.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[active]) choose(items[active]);
    }
  };
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId]);

  let lastGroup = '';
  return (
    <Modal open={open} onClose={onClose} title={tr('Búsqueda rápida')} className="palette" hideHeader initialFocus={input}>
      <div className="palette-search">
        <Search size={18} />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={tr('Busca una herramienta o una acción…')}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
          aria-label={tr('Buscar herramientas y acciones')}
        />
      </div>
      <ul id={listId} role="listbox" className="palette-list" aria-label={tr('Resultados')}>
        {items.map((it, i) => {
          const header =
            it.group !== lastGroup ? (
              <li key={`h:${it.group}:${i}`} role="presentation" className="palette-group">
                {it.group}
              </li>
            ) : null;
          lastGroup = it.group;
          return [
            header,
            <li
              key={it.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={'palette-item' + (i === active ? ' active' : '')}
              onMouseMove={() => active !== i && setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(it)}
            >
              {it.kind === 'cmd' ? <Zap size={15} /> : <Command size={15} />}
              <span className="palette-title">{it.title}</span>
              {it.sub && <span className="palette-sub">{it.sub}</span>}
              {it.keys && <kbd>{it.keys}</kbd>}
            </li>,
          ];
        })}
      </ul>
      {!items.length && (
        <div className="palette-empty" role="status">
          {tr('Sin resultados para «')}
          {q.trim()}».
        </div>
      )}
      <div className="palette-foot">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> {tr('navegar')}
        </span>
        <span>
          <kbd>Enter</kbd> {tr('abrir')}
        </span>
        <span>
          <kbd>Esc</kbd> {tr('cerrar')}
        </span>
      </div>
    </Modal>
  );
}
