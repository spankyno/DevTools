import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initI18n } from './i18n';
import './fonts.css';
import './styles.css';

// El service worker se registra desde el hook usePwa (con aviso de actualización controlado).
// El idioma se fija ANTES de cargar la aplicación: muchos textos se evalúan al importar los módulos.
void initI18n().then(async () => {
  const { default: App } = await import('./App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
