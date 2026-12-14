import { useEffect, useMemo, useRef, useState } from 'react';
import { SHORTCUTS, formatKeys } from '../lib/hotkeys';
import type { Settings } from '../hooks/settings';
import type { PwaState } from '../hooks/usePwa';
import { formatBytes, pkgSize, pkgState, savedIds, selectionPlan } from '../lib/offlinepkgs';
import Modal from './Modal';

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
const SCOPE: Record<string, string> = { global: 'En cualquier sitio', workspace: 'En la herramienta', idle: 'Sin escribir en un campo' };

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
  const label = (id: string, text: string) => (confirm === id ? '¿Seguro? Pulsa de nuevo' : text);
  return (
    <Modal open={open} onClose={onClose} title="Ajustes y ayuda" wide className="settings">
      <div ref={ref} className="settings-body">
        <section>
          <h3>Apariencia</h3>
          <div role="radiogroup" aria-label="Tema" className="radio-row">
            {(
              [
                ['system', 'Según el sistema'],
                ['dark', 'Oscuro'],
                ['light', 'Claro'],
              ] as const
            ).map(([v, l]) => (
              <label key={v}>
                <input type="radio" name="theme" checked={settings.theme === v} onChange={() => onSettings({ theme: v })} /> {l}
              </label>
            ))}
          </div>
        </section>

        <section id="settings-privacy">
          <h3>Privacidad y datos</h3>
          <p className="lib-note">
            Todo se procesa en tu navegador. Lo único que se guarda (en este dispositivo, sin cifrar) son tus favoritas, ajustes, historial
            y snippets. Las herramientas de seguridad (JWT, contraseñas, claves, hashes…) y el contenido que parezca contener credenciales
            no se guardan nunca.
          </p>
          <label className="switch-row">
            <input type="checkbox" checked={settings.recordHistory} onChange={(e) => onSettings({ recordHistory: e.target.checked })} />{' '}
            <span>Guardar historial y herramientas recientes</span>
          </label>
          <div className="settings-actions">
            <button
              className={'subtle' + (confirm === 'history' ? ' danger' : '')}
              disabled={!counts.history}
              onClick={ask('history', onClearHistory)}
            >
              {label('history', `Borrar historial (${counts.history})`)}
            </button>
            <button
              className={'subtle' + (confirm === 'snippets' ? ' danger' : '')}
              disabled={!counts.snippets}
              onClick={ask('snippets', onClearSnippets)}
            >
              {label('snippets', `Borrar snippets (${counts.snippets})`)}
            </button>
            <button
              className={'subtle' + (confirm === 'favorites' ? ' danger' : '')}
              disabled={!counts.favorites}
              onClick={ask('favorites', onClearFavorites)}
            >
              {label('favorites', `Borrar favoritas (${counts.favorites})`)}
            </button>
            <button className="subtle danger" onClick={ask('all', onClearAll)}>
              {label('all', 'Borrar todos mis datos')}
            </button>
          </div>
        </section>

        <section id="settings-offline">
          <h3>Uso sin conexión</h3>
          <p className={'offline-state' + (online ? '' : ' off')} role="status">
            {online ? 'Con conexión.' : 'Sin conexión: solo funcionan las herramientas ya descargadas.'}
          </p>
          {!pwa.supported ? (
            <p className="lib-note">Tu navegador, o este contexto (se necesita HTTPS), no permite el modo sin conexión.</p>
          ) : !pwa.controlled ? (
            <p className="lib-note">Aún no está activo. Recarga la página una vez con conexión para activarlo.</p>
          ) : (
            <>
              <p className="lib-note">
                Las herramientas ligeras ya funcionan sin conexión. Las que usan librerías grandes (Prettier, SVGO, Terser, SQLite…) se
                guardan solas la primera vez que las usas
                {allDownload ? `; también puedes dejarlas listas de antemano (todo son ≈ ${formatBytes(allDownload)} de descarga)` : ''}.
              </p>
              {pwa.status && (
                <p className="lib-note">
                  {pwa.status.cached} de {pwa.status.total} archivos guardados · versión {pwa.status.version.slice(0, 8)}
                </p>
              )}
              {pk.length > 0 && (
                <fieldset className="pkg-box" disabled={pkgRunning}>
                  <legend>Paquetes opcionales</legend>
                  <p className="lib-note">
                    Marca los que quieras tener sin conexión y pulsa «Aplicar». Se descargan comprimidos y ocupan más en disco. Un paquete
                    que quites se vuelve a guardar solo si usas su herramienta con conexión.
                  </p>
                  <ul className="pkg-list">
                    {pk.map((x) => {
                      const st = pkgState(x);
                      const sz = pkgSize(x);
                      return (
                        <li key={x.id}>
                          <input type="checkbox" id={`pkg-${x.id}`} checked={sel.has(x.id)} onChange={() => toggle(x.id)} />
                          <label htmlFor={`pkg-${x.id}`}>
                            <span className="pkg-name">{x.label}</span>
                            <span className="pkg-tools">{x.tools}</span>
                          </label>
                          <span className="pkg-size">
                            {formatBytes(sz.download)} <small>· {formatBytes(sz.disk)} en disco</small>
                          </span>
                          <span className={`pkg-state ${st}`}>
                            {st === 'saved' ? 'Guardado' : st === 'partial' ? 'Parcial' : 'No guardado'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="lib-note" role="status" aria-live="polite">
                    {pending
                      ? [
                          plan.download.files
                            ? `Se descargarán ${plan.download.files} archivo(s) (≈ ${formatBytes(plan.download.download)}).`
                            : '',
                          plan.remove.files
                            ? `Se quitarán ${plan.remove.files} archivo(s) (${formatBytes(plan.remove.disk)} en disco).`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' ')
                      : `Sin cambios pendientes. Elegido: ${formatBytes(plan.total.download)} de descarga, ${formatBytes(plan.total.disk)} en disco.`}
                  </p>
                  <div className="settings-actions">
                    <button className="subtle" disabled={!pending || pkgRunning || (plan.download.files > 0 && !online)} onClick={apply}>
                      {pkgRunning ? 'Aplicando…' : 'Aplicar'}
                    </button>
                    <button className="subtle" disabled={pkgRunning} onClick={() => setPicked(new Set(pk.map((x) => x.id)))}>
                      Marcar todos
                    </button>
                    <button className="subtle" disabled={pkgRunning} onClick={() => setPicked(new Set())}>
                      Desmarcar todos
                    </button>
                  </div>
                  {pkgRunning && (
                    <progress value={pwa.pkgOp.done} max={Math.max(1, pwa.pkgOp.total)} aria-label="Progreso de los paquetes" />
                  )}
                  {pwa.pkgOp.status === 'done' && (
                    <p className="lib-msg" role="status">
                      Listo. {pwa.pkgOp.total ? `${pwa.pkgOp.total} archivo(s) descargados. ` : ''}
                      {pwa.pkgOp.removed ? `${pwa.pkgOp.removed} archivo(s) quitados.` : ''}
                    </p>
                  )}
                  {pwa.pkgOp.status === 'error' && (
                    <p className="lib-msg err" role="alert">
                      {pwa.pkgOp.message ?? 'No se pudo completar.'}
                    </p>
                  )}
                </fieldset>
              )}
              <button className="subtle" disabled={p.status === 'running' || !online} onClick={pwa.prepareOffline}>
                {p.status === 'running' ? 'Descargando…' : 'Preparar todo para usar sin conexión'}
              </button>
              {p.status === 'running' && <progress value={p.done} max={Math.max(1, p.total)} aria-label="Progreso de descarga" />}
              {p.status === 'done' && (
                <p className="lib-msg" role="status">
                  Listo: {p.total} archivos disponibles sin conexión.
                </p>
              )}
              {p.status === 'error' && (
                <p className="lib-msg err" role="alert">
                  {p.message ?? 'No se pudo completar la descarga.'}
                </p>
              )}
            </>
          )}
        </section>

        <section id="settings-shortcuts">
          <h3>Atajos de teclado</h3>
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
