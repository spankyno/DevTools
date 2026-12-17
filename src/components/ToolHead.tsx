import { Lock, Star } from 'lucide-react';
import type { ToolListing } from '../tools/types';
import { tr } from '../i18n/core';

type Props = { tool: ToolListing; sensitive: boolean; favorite: boolean; onToggleFavorite: () => void };

/** Cabecera de la herramienta. Solo necesita datos del índice ligero, así que se pinta igual mientras carga y una vez cargada. */
export default function ToolHead({ tool, sensitive, favorite, onToggleFavorite }: Props) {
  return (
    <div className="workspace-head">
      <div>
        <div className="tool-kicker">
          {tr(tool.category).toUpperCase()} <span>•</span> {tr('UTILIDAD')}
          {sensitive && (
            <span className="private-pill" title={tr('Esta herramienta maneja secretos: nunca se guarda en el historial ni en snippets.')}>
              <Lock size={11} /> {tr('Privada')}
            </span>
          )}
        </div>
        <h2>{tool.name}</h2>
        <p>{tool.desc}</p>
      </div>
      <button
        className={'favorite ' + (favorite ? 'selected' : '')}
        onClick={onToggleFavorite}
        aria-label={favorite ? tr('Quitar de favoritos') : tr('Añadir a favoritos')}
        aria-pressed={favorite}
      >
        <Star size={17} fill={favorite ? 'currentColor' : 'none'} />
      </button>
    </div>
  );
}
