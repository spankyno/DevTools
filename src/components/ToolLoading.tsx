import { RefreshCw } from 'lucide-react';
import { forwardRef } from 'react';
import type { ToolListing } from '../tools/types';
import ToolHead from './ToolHead';
import { tr } from '../i18n/core';

type Props = {
  meta: ToolListing;
  sensitive: boolean;
  favorite: boolean;
  onToggleFavorite: () => void;
  error: string | null;
  onRetry: () => void;
};

/** Marcador mientras se carga la definición de la herramienta: la cabecera (nombre, descripción, favorito…) sale del índice y ya es la definitiva. */
const ToolLoading = forwardRef<HTMLElement, Props>(function ToolLoading(
  { meta, sensitive, favorite, onToggleFavorite, error, onRetry },
  ref,
) {
  return (
    <section className="workspace" ref={ref} aria-label={meta.name} aria-busy={!error}>
      <ToolHead tool={meta} sensitive={sensitive} favorite={favorite} onToggleFavorite={onToggleFavorite} />
      {error ? (
        <div className="hint" role="alert">
          {error}{' '}
          <button className="btn" onClick={onRetry}>
            <RefreshCw size={14} /> {tr('Reintentar')}
          </button>
        </div>
      ) : (
        <div className="hint" role="status">
          {tr('Cargando herramienta…')}
        </div>
      )}
    </section>
  );
});

export default ToolLoading;
