import { ArrowRight, Search, Star } from 'lucide-react';
import type { ToolListing } from '../tools/types';
import { preloadTool } from '../tools/catalog';
import { tr } from '../i18n/core';

type Props = {
  query: string;
  onQuery: (q: string) => void;
  title: string;
  visible: ToolListing[];
  active: string;
  favorites: string[];
  emptyMessage: string;
  onSelect: (id: string) => void;
};

export default function Explorer({ query, onQuery, title, visible, active, favorites, emptyMessage, onSelect }: Props) {
  return (
    <>
      <div className="search-row">
        <div className="searchbox">
          <Search size={19} />
          <input
            id="explorer-search"
            placeholder={tr('Buscar una herramienta…  (pulsa / )')}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            aria-label={tr('Buscar herramientas')}
          />
        </div>
        <div className="result-count">
          {visible.length} {tr('herramientas')}
        </div>
      </div>
      <section className="catalog">
        <div className="catalog-title">
          <div>
            <div className="tool-kicker">{tr('EXPLORA')}</div>
            <h2>{title}</h2>
          </div>
          <span>
            {visible.length} {tr('disponibles')}
          </span>
        </div>
        <div className="tool-grid">
          {visible.map((t) => (
            <button
              key={t.id}
              className={'tool-card ' + (active === t.id ? 'chosen' : '')}
              onClick={() => onSelect(t.id)}
              onPointerEnter={() => preloadTool(t.id)}
              onFocus={() => preloadTool(t.id)}
            >
              <div className="card-top">
                <div className="tool-icon">{t.icon}</div>
                <span className="card-arrow">
                  <ArrowRight size={16} />
                </span>
              </div>
              <b>{t.name}</b>
              <p>{t.desc}</p>
              <div className="card-meta">
                <span>{tr(t.category)}</span>
                {favorites.includes(t.id) && <Star size={13} fill="currentColor" />}
              </div>
            </button>
          ))}
        </div>
        {!visible.length && <div className="no-results">{emptyMessage}</div>}
      </section>
    </>
  );
}
