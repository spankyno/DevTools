import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History, Menu, Moon, Search, Settings as SettingsIcon, Sun, WifiOff } from 'lucide-react';
import { categories, isSensitive, toolById, tools } from './tools/catalog';
import { useTool } from './hooks/useTool';
import type { Opts } from './tools/types';
import { detectTools, type Suggestion } from './lib/detect';
import { SHORTCUTS, formatKeys, matchShortcut, type Command } from './lib/hotkeys';
import { addEntry, isRecordable, removeEntry, validateEntries, type HistoryEntry } from './lib/history';
import {
  addSnippet,
  parseSnippetsFile,
  removeSnippet,
  renameSnippet,
  serializeSnippets,
  validateSnippets,
  type Snippet,
} from './lib/snippets';
import { READ_MESSAGES, readClipboardText } from './lib/clipboard';
import { stamp } from './lib/export';
import { clearAll, KEYS, migrateLegacy } from './lib/storage';
import type { PwaApi } from './lib/pwa';
import { DEFAULT_SETTINGS, validateSettings } from './hooks/settings';
import { usePersisted } from './hooks/usePersisted';
import { usePrefersDark } from './hooks/usePrefersDark';
import { useOnline } from './hooks/useOnline';
import { usePwa } from './hooks/usePwa';
import { useToasts } from './hooks/useToasts';
import Sidebar from './components/Sidebar';
import Explorer from './components/Explorer';
import ToolLoading from './components/ToolLoading';
import ToolWorkspace, { type Initial, type SaveReason } from './components/ToolWorkspace';
import CommandPalette, { type Cmd } from './components/CommandPalette';
import LibraryPanel, { type LibraryTab } from './components/LibraryPanel';
import SettingsDialog, { type SettingsSection } from './components/SettingsDialog';
import SuggestDialog from './components/SuggestDialog';
import SiteFooter from './components/SiteFooter';
import Toasts from './components/Toasts';
import { pl, tr } from './i18n/core';

const NO_IDS: string[] = [];
const NO_HISTORY: HistoryEntry[] = [];
const NO_SNIPPETS: Snippet[] = [];
const validIds = (v: unknown) => (Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string' && toolById.has(id)) : null);
const known = (id: string) => toolById.has(id);
const hashTool = () => {
  try {
    const h = decodeURIComponent(window.location.hash.slice(1));
    return toolById.has(h) ? h : null;
  } catch {
    return null;
  }
};
const nameOf = (id: string) => toolById.get(id)?.name ?? id;
const sensitiveId = (id: string) => {
  const t = toolById.get(id);
  return !!t && isSensitive(t);
};

type AppProps = { pwaApi?: PwaApi; pwaEnabled?: boolean };

export default function App({ pwaApi, pwaEnabled }: AppProps = {}) {
  useState(() => {
    migrateLegacy();
    return true;
  }); // una sola vez, antes de leer los favoritos
  const [settings, setSettings, resetSettings] = usePersisted(KEYS.settings, DEFAULT_SETTINGS, validateSettings);
  const [favorites, setFavorites, resetFavorites] = usePersisted(KEYS.favorites, NO_IDS, validIds);
  const [recent, setRecent, resetRecent] = usePersisted(KEYS.recent, NO_IDS, validIds);
  const [history, setHistory, resetHistory] = usePersisted(KEYS.history, NO_HISTORY, (v) => validateEntries(v, known));
  const [snippets, setSnippets, resetSnippets] = usePersisted(KEYS.snippets, NO_SNIPPETS, (v) => validateSnippets(v, known));

  const [active, setActive] = useState(() => hashTool() ?? 'json');
  const [category, setCategory] = useState('Todas');
  const [query, setQuery] = useState('');
  const [sidebar, setSidebar] = useState(false);
  const [restore, setRestore] = useState<{ nonce: number; initial?: Initial }>({ nonce: 0 });
  const [palette, setPalette] = useState(false);
  const [library, setLibrary] = useState<{ open: boolean; tab: LibraryTab }>({ open: false, tab: 'history' });
  const [settingsDlg, setSettingsDlg] = useState<{ open: boolean; section?: SettingsSection }>({ open: false });
  const [suggest, setSuggest] = useState<{ open: boolean; text: string; suggestions: Suggestion[] }>({
    open: false,
    text: '',
    suggestions: [],
  });

  const toasts = useToasts();
  const notify = toasts.push;
  const online = useOnline();
  const pwa = usePwa(notify, pwaApi, pwaEnabled);
  const prefersDark = usePrefersDark();
  const theme = settings.theme === 'system' ? (prefersDark ? 'dark' : 'light') : settings.theme;
  const workspaceRef = useRef<HTMLElement>(null);

  const meta = toolById.get(active) ?? tools[0];
  const { tool, error: loadError, retry: retryLoad } = useTool(meta.id);
  const sensitive = isSensitive(meta);
  const counts = useMemo(() => Object.fromEntries(categories.slice(1).map((c) => [c, tools.filter((t) => t.category === c).length])), []);

  const visible = useMemo(() => {
    const base =
      category === 'Favoritos'
        ? tools.filter((t) => favorites.includes(t.id))
        : category === 'Recientes'
          ? recent.map((id) => toolById.get(id)!).filter(Boolean)
          : tools.filter((t) => category === 'Todas' || t.category === category);
    const q = query.trim().toLowerCase();
    return q ? base.filter((t) => `${t.name} ${t.desc} ${t.category}`.toLowerCase().includes(q)) : base;
  }, [category, query, favorites, recent]);

  const select = useCallback(
    (id: string, initial?: Initial) => {
      if (!toolById.has(id)) return;
      setActive(id);
      setRestore((r) => (initial ? { nonce: r.nonce + 1, initial } : { nonce: r.nonce }));
      if (settings.recordHistory && !sensitiveId(id)) setRecent((r) => [id, ...r.filter((x) => x !== id)].slice(0, 5));
      setSidebar(false);
      if (window.location.hash !== `#${id}`) window.location.hash = id;
      setTimeout(() => workspaceRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 50);
    },
    [settings.recordHistory, setRecent],
  );

  useEffect(() => {
    const onHash = () => {
      const h = hashTool();
      if (h) setActive(h);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    document.title = `${meta.name} · DevTools Toolbox`;
  }, [meta.name]);
  // El menú lateral (móvil) se cierra con Escape, como cualquier panel superpuesto.
  useEffect(() => {
    if (!sidebar) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setSidebar(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebar]);

  const toggleFavorite = useCallback(
    () => setFavorites((f) => (f.includes(active) ? f.filter((x) => x !== active) : [...f, active])),
    [active, setFavorites],
  );
  const toggleTheme = useCallback(() => setSettings((s) => ({ ...s, theme: theme === 'dark' ? 'light' : 'dark' })), [theme, setSettings]);

  const onRan = useCallback(
    (rec: { input: string; extra: string; opts: Opts }) => {
      if (settings.recordHistory && isRecordable(sensitive, rec.input, rec.extra))
        setHistory((h) => addEntry(h, { toolId: meta.id, ...rec }));
    },
    [settings.recordHistory, sensitive, meta.id, setHistory],
  );

  const onSaveSnippet = useCallback(
    (d: { name: string; input: string; extra: string; opts: Opts }): SaveReason => {
      const res = addSnippet(snippets, { toolId: meta.id, ...d }, sensitive);
      if (!res.ok) return res.reason;
      setSnippets(res.list);
      notify(tr('Snippet guardado'), { kind: 'success' });
      return 'ok';
    },
    [snippets, meta.id, sensitive, setSnippets, notify],
  );

  const pasteAndSuggest = useCallback(async () => {
    const r = await readClipboardText();
    if (!r.ok) {
      notify(READ_MESSAGES[r.reason], { kind: r.reason === 'empty' ? 'info' : 'error' });
      return;
    }
    setSuggest({ open: true, text: r.text, suggestions: detectTools(r.text) });
  }, [notify]);

  const download = (text: string, name: string, mime: string) => {
    const a = document.createElement('a'),
      url = URL.createObjectURL(new Blob([text], { type: mime }));
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importSnippets = async (file: File): Promise<string> => {
    const rep = parseSnippetsFile(await file.text(), snippets, known, sensitiveId);
    if ('error' in rep) return rep.error;
    if (rep.added.length) setSnippets((s) => [...rep.added, ...s]);
    const skipped = [
      rep.duplicates && tr('{0} repetidos', rep.duplicates),
      rep.unknownTool && tr('{0} de herramientas desconocidas', rep.unknownTool),
      rep.sensitive && tr('{0} de herramientas de seguridad', rep.sensitive),
      rep.secret && tr('{0} con posibles credenciales', rep.secret),
      rep.invalid && tr('{0} no válidos', rep.invalid),
      rep.overLimit && tr('{0} por superar el límite', rep.overLimit),
    ].filter(Boolean);
    return tr(
      'Importados {0} {1}{2}.',
      rep.added.length,
      pl(rep.added.length, 'snippet', 'snippets'),
      skipped.length ? tr(' (omitidos: {0})', skipped.join(', ')) : '',
    );
  };
  const clearEverything = () => {
    resetSettings();
    resetFavorites();
    resetRecent();
    resetHistory();
    resetSnippets();
    pwa.resetPins();
    clearAll();
    notify(tr('Se han borrado todos tus datos locales.'), { kind: 'success' });
  };

  const openFrom = (initial: Initial & { toolId: string }, msg: string) => {
    setLibrary((l) => ({ ...l, open: false }));
    select(initial.toolId, { input: initial.input, extra: initial.extra, opts: initial.opts });
    notify(msg);
  };

  // ---- atajos de teclado ----
  const modalOpen = palette || library.open || settingsDlg.open || suggest.open;
  const dispatch = (cmd: Command) => {
    switch (cmd) {
      case 'palette':
        setPalette((p) => !p);
        break;
      case 'search':
        document.getElementById('explorer-search')?.focus();
        break;
      case 'favorite':
        toggleFavorite();
        break;
      case 'library':
        setLibrary({ open: true, tab: 'history' });
        break;
      case 'snippets':
        setLibrary({ open: true, tab: 'snippets' });
        break;
      case 'settings':
        setSettingsDlg({ open: true });
        break;
      case 'help':
        setSettingsDlg({ open: true, section: 'shortcuts' });
        break;
      case 'theme':
        toggleTheme();
        break;
      case 'paste':
        void pasteAndSuggest();
        break;
      default:
        window.dispatchEvent(new CustomEvent('dt:command', { detail: cmd })); // run, copy, export
    }
  };
  const live = useRef({ dispatch, modalOpen, palette });
  live.current = { dispatch, modalOpen, palette };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cmd = matchShortcut(e);
      if (!cmd) return;
      const { modalOpen: m, palette: p } = live.current;
      if (m && !(cmd === 'palette' && p)) return;
      e.preventDefault();
      live.current.dispatch(cmd);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const keysOf = (c: Command) => {
    const s = SHORTCUTS.find((x) => x.command === c);
    return s ? formatKeys(s.keys) : undefined;
  };
  const commands = useMemo<Cmd[]>(
    () => [
      { id: 'paste', label: tr('Pegar del portapapeles y sugerir herramienta'), keys: keysOf('paste'), run: () => void pasteAndSuggest() },
      { id: 'history', label: tr('Abrir el historial'), keys: keysOf('library'), run: () => setLibrary({ open: true, tab: 'history' }) },
      { id: 'snippets', label: tr('Abrir los snippets'), keys: keysOf('snippets'), run: () => setLibrary({ open: true, tab: 'snippets' }) },
      { id: 'favorite', label: tr('Marcar o quitar la herramienta actual de favoritas'), keys: keysOf('favorite'), run: toggleFavorite },
      {
        id: 'run',
        label: tr('Ejecutar la herramienta actual'),
        keys: keysOf('run'),
        run: () => window.dispatchEvent(new CustomEvent('dt:command', { detail: 'run' })),
      },
      {
        id: 'copy',
        label: tr('Copiar el resultado'),
        keys: keysOf('copy'),
        run: () => window.dispatchEvent(new CustomEvent('dt:command', { detail: 'copy' })),
      },
      {
        id: 'export',
        label: tr('Exportar el resultado'),
        keys: keysOf('export'),
        run: () => window.dispatchEvent(new CustomEvent('dt:command', { detail: 'export' })),
      },
      { id: 'theme', label: tr('Cambiar de tema (claro u oscuro)'), keys: keysOf('theme'), run: toggleTheme },
      { id: 'offline', label: tr('Preparar el uso sin conexión'), run: () => setSettingsDlg({ open: true, section: 'offline' }) },
      {
        id: 'settings',
        label: tr('Ajustes y privacidad'),
        keys: keysOf('settings'),
        run: () => setSettingsDlg({ open: true, section: 'privacy' }),
      },
      {
        id: 'help',
        label: tr('Ayuda y atajos de teclado'),
        keys: keysOf('help'),
        run: () => setSettingsDlg({ open: true, section: 'shortcuts' }),
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
    ],
    [toggleFavorite, toggleTheme, pasteAndSuggest],
  );

  const title =
    category === 'Todas'
      ? tr('Todas las herramientas')
      : category === 'Favoritos'
        ? tr('Tus favoritas')
        : category === 'Recientes'
          ? tr('Usadas recientemente')
          : tr(category);
  const emptyMessage = query
    ? tr('No hay herramientas que coincidan con tu búsqueda.')
    : category === 'Favoritos'
      ? tr('Todavía no tienes favoritos. Marca la estrella de una herramienta.')
      : category === 'Recientes'
        ? tr('Aún no has usado ninguna herramienta (o el historial está desactivado).')
        : tr('No hay herramientas en esta categoría.');

  return (
    <div className={`app ${theme}`}>
      <Sidebar
        open={sidebar}
        onClose={() => setSidebar(false)}
        category={category}
        onCategory={(c) => {
          setCategory(c);
          setSidebar(false);
        }}
        categories={categories}
        counts={counts}
        total={tools.length}
        favoritesCount={favorites.length}
      />
      {sidebar && <div className="scrim" onClick={() => setSidebar(false)} />}
      <main className="main">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setSidebar(true)} aria-label={tr('Abrir menú')}>
            <Menu />
          </button>
          <div className="breadcrumbs">
            Workspace <span>/</span> <b>{title}</b>
          </div>
          <button
            className="search-trigger"
            onClick={() => setPalette(true)}
            // el texto visible se oculta en pantallas estrechas: el nombre accesible lo lleva siempre y contiene el texto visible (WCAG 2.5.3)
            aria-label={tr('Buscar herramientas… {0}', formatKeys('Mod+K'))}
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Search size={15} /> <span>{tr('Buscar herramientas…')}</span> <kbd>{formatKeys('Mod+K')}</kbd>
          </button>
          <div className="top-actions">
            {!online && (
              <span className="offline-pill" role="status">
                <WifiOff size={13} /> {tr('Sin conexión')}
              </span>
            )}
            <span className="local-pill">
              <i /> LOCAL*
            </span>
            <button className="icon-btn" onClick={() => setLibrary({ open: true, tab: 'history' })} aria-label={tr('Historial y snippets')}>
              <History size={18} />
            </button>
            <button className="icon-btn" onClick={() => setSettingsDlg({ open: true })} aria-label={tr('Ajustes y ayuda')}>
              <SettingsIcon size={18} />
            </button>
            <button className="icon-btn" onClick={toggleTheme} aria-label={tr('Cambiar tema')}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>
        <div className="content">
          <Explorer
            query={query}
            onQuery={setQuery}
            title={title}
            visible={visible}
            active={active}
            favorites={favorites}
            emptyMessage={emptyMessage}
            onSelect={(id) => select(id)}
          />
          {tool ? (
            <ToolWorkspace
              key={`${tool.id}:${restore.nonce}`}
              ref={workspaceRef}
              tool={tool}
              favorite={favorites.includes(tool.id)}
              onToggleFavorite={toggleFavorite}
              initial={restore.initial}
              sensitive={sensitive}
              notify={notify}
              onRan={onRan}
              onSaveSnippet={onSaveSnippet}
            />
          ) : (
            <ToolLoading
              ref={workspaceRef}
              meta={meta}
              sensitive={sensitive}
              favorite={favorites.includes(meta.id)}
              onToggleFavorite={toggleFavorite}
              error={loadError}
              onRetry={retryLoad}
            />
          )}
          <SiteFooter />
        </div>
      </main>

      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        tools={tools}
        recent={recent}
        favorites={favorites}
        commands={commands}
        onSelectTool={(id) => select(id)}
      />
      <LibraryPanel
        open={library.open}
        onClose={() => setLibrary((l) => ({ ...l, open: false }))}
        tab={library.tab}
        onTab={(tab) => setLibrary((l) => ({ ...l, tab }))}
        history={history}
        snippets={snippets}
        recordHistory={settings.recordHistory}
        onToggleRecord={(v) => setSettings((s) => ({ ...s, recordHistory: v }))}
        nameOf={nameOf}
        onOpenHistory={(e) =>
          openFrom(
            { toolId: e.toolId, input: e.input, extra: e.extra, opts: e.opts },
            tr('Restaurado desde el historial. Pulsa Ejecutar (Ctrl+Enter) para ver el resultado.'),
          )
        }
        onDeleteHistory={(id) => setHistory((h) => removeEntry(h, id))}
        onClearHistory={() => {
          setHistory(NO_HISTORY);
          notify(tr('Historial borrado'), { kind: 'success' });
        }}
        onOpenSnippet={(s) =>
          openFrom(
            { toolId: s.toolId, input: s.input, extra: s.extra, opts: s.opts },
            tr('Snippet «{0}» cargado. Pulsa Ejecutar (Ctrl+Enter).', s.name),
          )
        }
        onRenameSnippet={(id, name) => setSnippets((s) => renameSnippet(s, id, name))}
        onDeleteSnippet={(id) => setSnippets((s) => removeSnippet(s, id))}
        onClearSnippets={() => {
          setSnippets(NO_SNIPPETS);
          notify(tr('Snippets borrados'), { kind: 'success' });
        }}
        onExportSnippets={() => {
          download(serializeSnippets(snippets), `devtools-snippets-${stamp(Date.now()).slice(0, 8)}.json`, 'application/json');
          notify(tr('Snippets exportados'), { kind: 'success' });
        }}
        onImportSnippets={importSnippets}
      />
      <SettingsDialog
        open={settingsDlg.open}
        onClose={() => setSettingsDlg((s) => ({ ...s, open: false }))}
        section={settingsDlg.section}
        settings={settings}
        onSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
        counts={{ history: history.length, snippets: snippets.length, favorites: favorites.length }}
        online={online}
        pwa={pwa}
        onClearHistory={() => {
          setHistory(NO_HISTORY);
          setRecent(NO_IDS);
          notify(tr('Historial borrado'), { kind: 'success' });
        }}
        onClearSnippets={() => {
          setSnippets(NO_SNIPPETS);
          notify(tr('Snippets borrados'), { kind: 'success' });
        }}
        onClearFavorites={() => {
          setFavorites(NO_IDS);
          notify(tr('Favoritas borradas'), { kind: 'success' });
        }}
        onClearAll={clearEverything}
        version={__APP_VERSION__}
      />
      <SuggestDialog
        open={suggest.open}
        onClose={() => setSuggest((s) => ({ ...s, open: false }))}
        text={suggest.text}
        suggestions={suggest.suggestions}
        nameOf={nameOf}
        onPick={(id) => {
          setSuggest((s) => ({ ...s, open: false }));
          select(id, { input: suggest.text, extra: '' });
        }}
      />
      <Toasts toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
