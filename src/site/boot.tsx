import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { initI18n } from '../i18n';
import '../fonts.css';
import '../styles.css';

/**
 * Arranque común de las páginas estáticas del sitio («Acerca de», «Privacidad y Licencia»).
 * Igual que la aplicación: el idioma se fija ANTES de cargar la página, porque muchos textos se evalúan al importar los módulos.
 */
export function bootPage(load: () => Promise<{ default: ComponentType }>): void {
  void initI18n().then(async () => {
    const { default: Page } = await load();
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <Page />
      </StrictMode>,
    );
  });
}
