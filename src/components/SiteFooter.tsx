import { tr } from '../i18n/core';

/** Enlaces propios del autor: se les envía solo el origen como referente (la cabecera general es no-referrer) para que sus estadísticas sepan de dónde llega la visita. */
const OWN = { rel: 'noopener', referrerPolicy: 'origin' as const, target: '_blank' };

/**
 * Pie de página común (aplicación, «Acerca de» y «Privacidad y Licencia»).
 * Las rutas son absolutas porque el sitio se publica en la raíz del dominio.
 */
export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <nav aria-label={tr('Enlaces del sitio')}>
        <ul>
          <li>
            <a href="/about/">{tr('Acerca de')}</a>
          </li>
          <li>
            <a href="https://aitorsanchez.pages.dev/" {...OWN}>
              Blog<span className="sr-only"> {tr('(se abre en una pestaña nueva)')}</span>
            </a>
          </li>
          <li>
            <a href="https://aitorhub.vercel.app/" {...OWN}>
              Aitor Hub<span className="sr-only"> {tr('(se abre en una pestaña nueva)')}</span>
            </a>
          </li>
          <li>
            <a href="https://aitorsanchez.pages.dev/contacto/" {...OWN}>
              {tr('Contacto')}
              <span className="sr-only"> {tr('(se abre en una pestaña nueva)')}</span>
            </a>
          </li>
          <li>
            <a href="/legal/">{tr('Privacidad y Licencia')}</a>
          </li>
        </ul>
      </nav>
      <p>{tr('Autor: Aitor Sánchez Gutiérrez. © 2026 - Todos los derechos reservados.')}</p>
    </footer>
  );
}
