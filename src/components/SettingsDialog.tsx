import { useEffect, useMemo, useRef, useState } from 'react';
import { SHORTCUTS, formatKeys } from '../lib/hotkeys';
import type { Settings } from '../hooks/settings';
import type { PwaState } from '../hooks/usePwa';
import { formatBytes, pkgSize, pkgState, savedIds, selectionPlan } from '../lib/offlinepkgs';
import Modal from './Modal';
import { getLang, tr } from '../i18n/core';
import { LANGS } from '../i18n';

export type SettingsSection = 'privacy' | 'offline' | 'shortcuts';
type Props = {
  open: boolean;
  onClose: () => void;
  section?: SettingsSection;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  counts: { history: number; snippets: number; favorites: number };
  online: boolean;
  pwa: PwaState;
  onClearHistory: () => void;
  onClearSnippets: () => void;
  onClearFavorites: () => void;
  onClearAll: () => void;
  version: string;
};
const SCOPE: Record<string, string> = {
  global: tr('En cualquier sitio'),
  workspace: tr('En la herramienta'),
  idle: tr('Sin escribir en un campo'),
};

export default function SettingsDialog({
  open,
  onClose,
  section,
  settings,
  onSettings,
  counts,
  online,
  pwa,
  onClearHistory,
  onClearSnippets,
  onClearFavorites,
  onClearAll,
  version,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && section) setTimeout(() => ref.current?.querySelector(`#settings-${section}`)?.scrollIntoView?.({ block: 'start' }), 0);
  }, [open, section]);
  const p = pwa.precache;
  // Paquetes opcionales: se parte de los que ya están guardados (o fijados) y «Aplicar» deja guardados exactamente los marcados.
  const pk = useMemo(() => pwa.packages?.packages ?? [], [pwa.packages]);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const sel = useMemo(
    () => picked ?? new Set([...savedIds(pk), ...pwa.pins.filter((id) => pk.some((x) => x.id === id))]),
    [picked, pk, pwa.pins],
  );
  const plan = useMemo(() => selectionPlan(pk, sel), [pk, sel]);
  const pending = plan.download.files + plan.remove.files > 0;
  const pkgRunning = pwa.pkgOp.status === 'running';
  const allDownload = useMemo(() => selectionPlan(pk, new Set(pk.map((x) => x.id))).total.download, [pk]);
  const toggle = (id: string) =>
    setPicked((prev) => new Set(((s0) => (s0.has(id) ? [...s0].filter((x) => x !== id) : [...s0, id]))(prev ?? sel)));
  const apply = async () => {
    await pwa.applyPackages([...sel]);
    setPicked(null);
  };
  const [confirm, setConfirm] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setConfirm(null);
  }, [open]);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), 4000);
    return () => clearTimeout(t);
  }, [confirm]);
  const ask = (id: string, run: () => void) => () => (confirm === id ? (setConfirm(null), run()) : setConfirm(id));
  const label = (id: string, text: string) => (confirm === id ? tr('¿Seguro? Pulsa de nuevo') : text);
  return (
    <Modal open={open} onClose={onClose} title={tr('Ajustes y ayuda')} wide className="settings">
      <div ref={ref} className="settings-body">
        <section>
          <h3>{tr('Apariencia')}</h3>
          <div role="radiogroup" aria-label={tr('Tema')} className="radio-row">
            {(
              [
                ['system', tr('Según el sistema')],
                ['dark', tr('Oscuro')],
                ['light', tr('Claro')],
              ] as const
            ).map(([v, l]) => (
              <label key={v}>
                <input type="radio" name="theme" checked={settings.theme === v} onChange={() => onSettings({ theme: v })} /> {l}
              </label>
            ))}
          </div>
          <h3>{tr('Idioma')}</h3>
          <div role="radiogroup" aria-label="Idioma / Language" className="radio-row">
            {LANGS.map((l) => (
              <label key={l.id}>
                <input
                  type="radio"
                  name="lang"
                  checked={getLang() === l.id}
                  onChange={() => {
                    if (getLang() === l.id) return;
                    onSettings({ lang: l.id });
                    // El idioma se aplica al arrancar: se espera a que el ajuste quede guardado y se recarga la página.
                    setTimeout(() => window.location.reload(), 150);
                  }}
                />{' '}
                {l.label}
              </label>
            ))}
          </div>
          <p className="hint">{tr('Al cambiar de idioma se recarga la página.')}</p>
        </section>

        <section id="settings-privacy">
          <h3>{tr('Privacidad y datos')}</h3>
          <p className="lib-note">
            {tr(
              'Todo se procesa en tu navegador. Lo único que se guarda (en este dispositivo, sin cifrar) son tus favoritas, ajustes, historial y snippets. Las herramientas de seguridad (JWT, contraseñas, claves, hashes…) y el contenido que parezca contener credenciales no se guardan nunca.',
            )}
          </p>
          <p className="lib-note">
            {tr(
              'El sitio mide las visitas con una analítica propia y sin cookies (dirección IP, navegador, página y fecha), nunca el contenido que procesas.',
            )}{' '}
            <a href="/legal/#privacidad">{tr('Política de privacidad')}</a>
          </p>
          <label className="switch-row">
            <input type="checkbox" checked={settings.recordHistory} onChange={(e) => onSettings({ recordHistory: e.target.checked })} />{' '}
            <span>{tr('Guardar historial y herramientas recientes')}</span>
          </label>
          <div className="settings-actions">
            <button
              className={'subtle' + (confirm === 'history' ? ' danger' : '')}
              disabled={!counts.history}
              onClick={ask('history', onClearHistory)}
            >
              {label('history', tr('Borrar historial ({0})', counts.history))}
            </button>
            <button
              className={'subtle' + (confirm === 'snippets' ? ' danger' : '')}
              disabled={!counts.snippets}
              onClick={ask('snippets', onClearSnippets)}
            >
              {label('snippets', tr('Borrar snippets ({0})', counts.snippets))}
            </button>
            <button
              className={'subtle' + (confirm === 'favorites' ? ' danger' : '')}
              disabled={!counts.favorites}
              onClick={ask('favorites', onClearFavorites)}
            >
              {label('favorites', tr('Borrar favoritas ({0})', counts.favorites))}
            </button>
            <button className="subtle danger" onClick={ask('all', onClearAll)}>
              {label('all', tr('Borrar todos mis datos'))}
            </button>
          </div>
        </section>

        <section id="settings-offline">
          <h3>{tr('Uso sin conexión')}</h3>
          <p className={'offline-state' + (online ? '' : ' off')} role="status">
            {online ? tr('Con conexión.') : tr('Sin conexión: solo funcionan las herramientas ya descargadas.')}
          </p>
          {!pwa.supported ? (
            <p className="lib-note">{tr('Tu navegador, o este contexto (se necesita HTTPS), no permite el modo sin conexión.')}</p>
          ) : !pwa.controlled ? (
            <p className="lib-note">{tr('Aún no está activo. Recarga la página una vez con conexión para activarlo.')}</p>
          ) : (
            <>
              <p className="lib-note">
                {tr(
                  'Las herramientas ligeras ya funcionan sin conexión. Las que usan librerías grandes (Prettier, SVGO, Terser, SQLite…) se guardan solas la primera vez que las usas',
                )}
                {allDownload
                  ? tr('; también puedes dejarlas listas de antemano (todo son ≈ {0} de descarga)', formatBytes(allDownload))
                  : ''}
                .
              </p>
              {pwa.status && (
                <p className="lib-note">
                  {pwa.status.cached} {tr('de')} {pwa.status.total} {tr('archivos guardados · versión')} {pwa.status.version.slice(0, 8)}
                </p>
              )}
              {pk.length > 0 && (
                <fieldset className="pkg-box" disabled={pkgRunning}>
                  <legend>{tr('Paquetes opcionales')}</legend>
                  <p className="lib-note">
                    {tr(
                      'Marca los que quieras tener sin conexión y pulsa «Aplicar». Se descargan comprimidos y ocupan más en disco. Un paquete que quites se vuelve a guardar solo si usas su herramienta con conexión.',
                    )}
                  </p>
                  <ul className="pkg-list">
                    {pk.map((x) => {
                      const st = pkgState(x);
                      const sz = pkgSize(x);
                      return (
                        <li key={x.id}>
                          <input type="checkbox" id={`pkg-${x.id}`} checked={sel.has(x.id)} onChange={() => toggle(x.id)} />
                          <label htmlFor={`pkg-${x.id}`}>
                            <span className="pkg-name">{tr(x.label)}</span>
                            <span className="pkg-tools">{tr(x.tools)}</span>
                          </label>
                          <span className="pkg-size">
                            {formatBytes(sz.download)}{' '}
                            <small>
                              · {formatBytes(sz.disk)} {tr('en disco')}
                            </small>
                          </span>
                          <span className={`pkg-state ${st}`}>
                            {st === 'saved' ? tr('Guardado') : st === 'partial' ? tr('Parcial') : tr('No guardado')}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="lib-note" role="status" aria-live="polite">
                    {pending
                      ? [
                          plan.download.files
                            ? tr('Se descargarán {0} archivo(s) (≈ {1}).', plan.download.files, formatBytes(plan.download.download))
                            : '',
                          plan.remove.files
                            ? tr('Se quitarán {0} archivo(s) ({1} en disco).', plan.remove.files, formatBytes(plan.remove.disk))
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' ')
                      : tr(
                          'Sin cambios pendientes. Elegido: {0} de descarga, {1} en disco.',
                          formatBytes(plan.total.download),
                          formatBytes(plan.total.disk),
                        )}
                  </p>
                  <div className="settings-actions">
                    <button className="subtle" disabled={!pending || pkgRunning || (plan.download.files > 0 && !online)} onClick={apply}>
                      {pkgRunning ? tr('Aplicando…') : tr('Aplicar')}
                    </button>
                    <button className="subtle" disabled={pkgRunning} onClick={() => setPicked(new Set(pk.map((x) => x.id)))}>
                      {tr('Marcar todos')}
                    </button>
                    <button className="subtle" disabled={pkgRunning} onClick={() => setPicked(new Set())}>
                      {tr('Desmarcar todos')}
                    </button>
                  </div>
                  {pkgRunning && (
                    <progress value={pwa.pkgOp.done} max={Math.max(1, pwa.pkgOp.total)} aria-label={tr('Progreso de los paquetes')} />
                  )}
                  {pwa.pkgOp.status === 'done' && (
                    <p className="lib-msg" role="status">
                      {tr('Listo.')} {pwa.pkgOp.total ? tr('{0} archivo(s) descargados. ', pwa.pkgOp.total) : ''}
                      {pwa.pkgOp.removed ? tr('{0} archivo(s) quitados.', pwa.pkgOp.removed) : ''}
                    </p>
                  )}
                  {pwa.pkgOp.status === 'error' && (
                    <p className="lib-msg err" role="alert">
                      {pwa.pkgOp.message ?? tr('No se pudo completar.')}
                    </p>
                  )}
                </fieldset>
              )}
              <button className="subtle" disabled={p.status === 'running' || !online} onClick={pwa.prepareOffline}>
                {p.status === 'running' ? tr('Descargando…') : tr('Preparar todo para usar sin conexión')}
              </button>
              {p.status === 'running' && <progress value={p.done} max={Math.max(1, p.total)} aria-label={tr('Progreso de descarga')} />}
              {p.status === 'done' && (
                <p className="lib-msg" role="status">
                  {tr('Listo:')} {p.total} {tr('archivos disponibles sin conexión.')}
                </p>
              )}
              {p.status === 'error' && (
                <p className="lib-msg err" role="alert">
                  {p.message ?? tr('No se pudo completar la descarga.')}
                </p>
              )}
            </>
          )}
        </section>

        <section id="settings-shortcuts">
          <h3>{tr('Atajos de teclado')}</h3>
          <table className="shortcuts">
            <tbody>
              {SHORTCUTS.map((s) => (
                <tr key={s.command}>
                  <td>
                    <kbd>{formatKeys(s.keys)}</kbd>
                  </td>
                  <td>{s.label}</td>
                  <td className="muted">{SCOPE[s.scope]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <p className="version-line">DevTools Toolbox v{version}</p>
      </div>
    </Modal>
  );
}
