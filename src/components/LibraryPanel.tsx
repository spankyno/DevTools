import { useEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react';
import { Download, Pencil, Search, Trash2, Upload } from 'lucide-react';
import { filterEntries, groupByDay, summarize, type HistoryEntry } from '../lib/history';
import { norm } from '../lib/search';
import type { Snippet } from '../lib/snippets';
import Modal from './Modal';
import { locale, tr } from '../i18n/core';

export type LibraryTab = 'history' | 'snippets';
type Props = {
  open: boolean;
  onClose: () => void;
  tab: LibraryTab;
  onTab: (t: LibraryTab) => void;
  history: HistoryEntry[];
  snippets: Snippet[];
  recordHistory: boolean;
  onToggleRecord: (v: boolean) => void;
  nameOf: (toolId: string) => string;
  onOpenHistory: (e: HistoryEntry) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
  onOpenSnippet: (s: Snippet) => void;
  onRenameSnippet: (id: string, name: string) => void;
  onDeleteSnippet: (id: string) => void;
  onClearSnippets: () => void;
  onExportSnippets: () => void;
  onImportSnippets: (file: File) => Promise<string>;
};
const time = (t: number) => new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(t));

export default function LibraryPanel(p: Props) {
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState<LibraryTab | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (p.open) {
      setQ('');
      setConfirm(null);
      setRenaming(null);
      setMsg('');
    }
  }, [p.open]);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), 4000);
    return () => clearTimeout(t);
  }, [confirm]);

  const groups = useMemo(() => groupByDay(filterEntries(p.history, q, p.nameOf)), [p.history, q, p.nameOf]);
  const snippets = useMemo(() => {
    const t = norm(q.trim());
    return [...p.snippets]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter((s) => !t || norm(`${s.name} ${p.nameOf(s.toolId)} ${s.input}`).includes(t));
  }, [p.snippets, q, p.nameOf]);

  const onTabKey = (e: RKeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      p.onTab(p.tab === 'history' ? 'snippets' : 'history');
    }
  };
  const ask = (which: LibraryTab, run: () => void) => (confirm === which ? (setConfirm(null), run()) : setConfirm(which));
  const doImport = async (f?: File) => {
    if (!f) return;
    setMsg(await p.onImportSnippets(f));
    if (fileRef.current) fileRef.current.value = '';
  };
  const commitRename = (id: string) => {
    p.onRenameSnippet(id, draft);
    setRenaming(null);
  };

  return (
    <Modal open={p.open} onClose={p.onClose} title={tr('Historial y snippets')} wide className="library">
      <div className="tabs" role="tablist" aria-label={tr('Biblioteca')} onKeyDown={onTabKey}>
        <button
          role="tab"
          id="tab-history"
          aria-selected={p.tab === 'history'}
          aria-controls="panel-history"
          tabIndex={p.tab === 'history' ? 0 : -1}
          className={p.tab === 'history' ? 'tab active' : 'tab'}
          onClick={() => p.onTab('history')}
        >
          {tr('Historial (')}
          {p.history.length})
        </button>
        <button
          role="tab"
          id="tab-snippets"
          aria-selected={p.tab === 'snippets'}
          aria-controls="panel-snippets"
          tabIndex={p.tab === 'snippets' ? 0 : -1}
          className={p.tab === 'snippets' ? 'tab active' : 'tab'}
          onClick={() => p.onTab('snippets')}
        >
          Snippets ({p.snippets.length})
        </button>
      </div>
      <div className="lib-search">
        <Search size={15} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tr('Filtrar…')}
          aria-label={tr('Filtrar')}
          spellCheck={false}
        />
      </div>

      {p.tab === 'history' ? (
        <div role="tabpanel" id="panel-history" aria-labelledby="tab-history" className="lib-panel">
          <label className="switch-row">
            <input type="checkbox" checked={p.recordHistory} onChange={(e) => p.onToggleRecord(e.target.checked)} />{' '}
            <span>{tr('Guardar el historial en este navegador')}</span>
          </label>
          <p className="lib-note">
            {tr(
              'Solo se guardan las entradas y opciones (no los resultados). Nunca se guardan las herramientas de seguridad ni contenido que parezca contener credenciales.',
            )}
          </p>
          {groups.length === 0 && (
            <p className="lib-empty" role="status">
              {p.history.length
                ? tr('Ninguna entrada coincide con el filtro.')
                : p.recordHistory
                  ? tr('Todavía no hay nada: el historial se llena al ejecutar herramientas.')
                  : tr('El historial está desactivado.')}
            </p>
          )}
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h3 className="lib-day">{g.label}</h3>
              <ul className="lib-list">
                {g.entries.map((e) => (
                  <li key={e.id} className="lib-row">
                    <button
                      className="lib-main"
                      onClick={() => p.onOpenHistory(e)}
                      aria-label={tr('Abrir {0}: {1}', p.nameOf(e.toolId), summarize(e))}
                    >
                      <b>{p.nameOf(e.toolId)}</b>
                      <span>{summarize(e)}</span>
                      <time>{time(e.at)}</time>
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => p.onDeleteHistory(e.id)}
                      aria-label={tr('Eliminar del historial: {0}', summarize(e, 30))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="lib-foot">
            <button
              className={'subtle' + (confirm === 'history' ? ' danger' : '')}
              disabled={!p.history.length}
              onClick={() => ask('history', p.onClearHistory)}
            >
              <Trash2 size={14} /> {confirm === 'history' ? tr('¿Seguro? Pulsa de nuevo') : tr('Borrar historial')}
            </button>
          </div>
        </div>
      ) : (
        <div role="tabpanel" id="panel-snippets" aria-labelledby="tab-snippets" className="lib-panel">
          <p className="lib-note">
            {tr(
              'Guarda entradas que uses a menudo con el botón «Guardar snippet» de cada herramienta. Se almacenan solo en este navegador; usa Exportar para hacer una copia o llevarlos a otro equipo.',
            )}
          </p>
          {snippets.length === 0 && (
            <p className="lib-empty" role="status">
              {p.snippets.length ? tr('Ningún snippet coincide con el filtro.') : tr('Aún no has guardado ningún snippet.')}
            </p>
          )}
          <ul className="lib-list">
            {snippets.map((s) => (
              <li key={s.id} className="lib-row">
                {renaming === s.id ? (
                  <input
                    className="rename-input"
                    autoFocus
                    value={draft}
                    maxLength={80}
                    aria-label={tr('Nuevo nombre')}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(s.id);
                      else if (e.key === 'Escape') {
                        e.stopPropagation();
                        setRenaming(null);
                      }
                    }}
                    onBlur={() => commitRename(s.id)}
                  />
                ) : (
                  <button className="lib-main" onClick={() => p.onOpenSnippet(s)} aria-label={tr('Abrir snippet {0}', s.name)}>
                    <b>{s.name}</b>
                    <span>
                      {p.nameOf(s.toolId)} · {summarize(s, 50)}
                    </span>
                  </button>
                )}
                <button
                  className="icon-btn"
                  onClick={() => {
                    setRenaming(s.id);
                    setDraft(s.name);
                  }}
                  aria-label={`Renombrar ${s.name}`}
                >
                  <Pencil size={15} />
                </button>
                <button className="icon-btn" onClick={() => p.onDeleteSnippet(s.id)} aria-label={tr('Eliminar {0}', s.name)}>
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
          {msg && (
            <p className="lib-msg" role="status">
              {msg}
            </p>
          )}
          <div className="lib-foot">
            <button className="subtle" disabled={!p.snippets.length} onClick={p.onExportSnippets}>
              <Download size={14} /> {tr('Exportar')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              aria-label={tr('Importar snippets')}
              onChange={(e) => doImport(e.target.files?.[0])}
            />
            <button className="subtle" onClick={() => fileRef.current?.click()}>
              <Upload size={14} /> {tr('Importar')}
            </button>
            <button
              className={'subtle' + (confirm === 'snippets' ? ' danger' : '')}
              disabled={!p.snippets.length}
              onClick={() => ask('snippets', p.onClearSnippets)}
            >
              <Trash2 size={14} /> {confirm === 'snippets' ? tr('¿Seguro? Pulsa de nuevo') : tr('Borrar todos')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
