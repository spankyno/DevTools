import { Code2 } from 'lucide-react';
import { tr } from '../i18n/core';

/** Cabecera de las páginas estáticas: marca (vuelve a la aplicación) y acceso directo a las herramientas. */
export default function SiteHeader() {
  return (
    <header className="site-top">
      <a className="site-brand" href="/" aria-label={tr('DevTools Toolbox: ir a las herramientas')}>
        <span className="brand-mark">
          <Code2 size={20} />
        </span>
        <span>
          <b>DevTools</b> <small>TOOLBOX</small>
        </span>
      </a>
      <a className="site-cta" href="/">
        {tr('Abrir las herramientas')} <span aria-hidden="true">→</span>
      </a>
    </header>
  );
}
