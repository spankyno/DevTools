import { useEffect } from 'react';
import SiteFooter from '../components/SiteFooter';
import SiteHeader from '../components/SiteHeader';
import { tr } from '../i18n/core';
import { useSiteTheme } from '../site/useSiteTheme';
import privacyHtml from './PoliticaPrivacidad.md';
import license from '../../LICENSE?raw';
import './legal.css';

/**
 * Privacidad y Licencia. Los textos legales se publican tal cual están en el repositorio:
 * la política (español) en src/legal/PoliticaPrivacidad.md y la licencia (inglés) en el LICENSE de la raíz.
 */
export default function Legal() {
  const theme = useSiteTheme();
  useEffect(() => {
    document.title = tr('Privacidad y Licencia · DevTools Toolbox');
  }, []);
  return (
    <div className={`app site-page legal ${theme}`}>
      <SiteHeader />
      <main id="contenido" className="legal-main">
        <h1>{tr('Privacidad y Licencia')}</h1>
        <p className="legal-note">
          {tr(
            'Los textos legales se publican en el idioma en que están redactados: la política de privacidad en español y la licencia en inglés.',
          )}
        </p>
        <nav className="legal-toc" aria-label={tr('En esta página')}>
          <a href="#privacidad">{tr('Política de privacidad')}</a>
          <a href="#licencia">{tr('Licencia')}</a>
        </nav>
        <article id="privacidad" lang="es" className="legal-doc" dangerouslySetInnerHTML={{ __html: privacyHtml }} />
        <article id="licencia" lang="en" className="legal-doc">
          <h2>License</h2>
          <pre>{license}</pre>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
