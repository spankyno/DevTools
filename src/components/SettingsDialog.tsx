import { useEffect, useRef, useState } from 'react';
import { SHORTCUTS, formatKeys } from '../lib/hotkeys';
import type { Settings } from '../hooks/settings';
import type { PwaState } from '../hooks/usePwa';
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
                Las herramientas ligeras ya funcionan sin conexión. Las que usan librerías grandes (Prettier, SVGO, Terser…) se guardan la
                primera vez que las usas, o todas a la vez con este botón (puede descargar varios MB).
              </p>
              {pwa.status && (
                <p className="lib-note">
                  {pwa.status.cached} de {pwa.status.total} archivos guardados · versión {pwa.status.version.slice(0, 8)}
                </p>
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
