// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOOL_INDEX } from '../tools/index.generated';

const ES = /(?<![\p{L}\p{N}_])(herramientas?|ajustes|privacidad|acerca|contacto|cookies|sistema|libre|archivos?)(?![\p{L}\p{N}_])/iu;

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** El idioma se fija ANTES de importar la página, igual que hace bootPage. */
async function mount(lang: 'es' | 'en') {
  localStorage.setItem('dt:settings', JSON.stringify({ theme: 'dark', recordHistory: true, lang }));
  vi.resetModules();
  const i18n = await import('../i18n');
  await i18n.initI18n();
  const { default: About } = await import('./About');
  return render(<About />);
}

describe('página «Acerca de»', () => {
  it('muestra las secciones de la historia con el número real de herramientas', async () => {
    await mount('es');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('respetan tus datos');
    for (const id of ['que-es', 'caracteristicas', 'privacidad', 'tecnologia', 'autor'])
      expect(document.getElementById(id), id).not.toBeNull();
    expect(document.body.textContent).toContain(`reúne ${TOOL_INDEX.length} utilidades`);
    expect(document.title).toBe('Acerca de · DevTools Toolbox');
  });

  it('la imagen Open Graph se adapta al tamaño: dimensiones intrínsecas, srcset y texto alternativo', async () => {
    await mount('es');
    const img = screen.getByRole('img', { name: /DevTools Toolbox/ });
    expect(img.getAttribute('src')).toBe('/og-image.png');
    expect(img.getAttribute('width')).toBe('1200');
    expect(img.getAttribute('height')).toBe('630'); // reserva el espacio: sin saltos de diseño (CLS)
    const source = img.parentElement!.querySelector('source')!;
    expect(source.getAttribute('srcset')).toMatch(/480w.*768w.*1200w/);
    expect(source.getAttribute('sizes')).toBeTruthy();
  });

  it('el hilo vertical lista el stack tecnológico en orden y los enlaces del autor apuntan a sus sitios', async () => {
    await mount('es');
    const items = document.querySelectorAll('.timeline > .tl-item');
    expect(items.length).toBeGreaterThanOrEqual(6);
    expect(items[0].textContent).toContain('React 19');
    const authorLinks = Object.fromEntries(
      [...document.querySelectorAll('.author-links a')].map((a) => [a.textContent!.replace(/\(.*$/, '').trim(), a.getAttribute('href')]),
    );
    expect(authorLinks).toEqual({
      Blog: 'https://aitorsanchez.pages.dev/',
      'Aitor Hub': 'https://aitorhub.vercel.app/',
      Contacto: 'https://aitorsanchez.pages.dev/contacto/',
    });
  });

  it('el pie de página trae los enlaces pedidos y el texto de copyright', async () => {
    await mount('es');
    const nav = screen.getByRole('navigation', { name: 'Enlaces del sitio' });
    const hrefs = Object.fromEntries(
      [...nav.querySelectorAll('a')].map((a) => [a.textContent!.replace(/\(se abre.*$/, '').trim(), a.getAttribute('href')]),
    );
    expect(hrefs).toEqual({
      'Acerca de': '/about/',
      Blog: 'https://aitorsanchez.pages.dev/',
      'Aitor Hub': 'https://aitorhub.vercel.app/',
      Contacto: 'https://aitorsanchez.pages.dev/contacto/',
      'Privacidad y Licencia': '/legal/',
    });
    for (const a of nav.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) expect(a.rel).toContain('noopener');
    const footer = nav.closest('footer')!;
    expect(within(footer).getByText('Autor: Aitor Sánchez Gutiérrez. © 2026 - Todos los derechos reservados.')).toBeTruthy();
  });

  it('sin soporte de animation-timeline activa el respaldo con IntersectionObserver y lo limpia al desmontar', async () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe = observe;
        disconnect = disconnect;
      },
    );
    vi.spyOn(CSS, 'supports').mockReturnValue(false); // navegador sin animation-timeline
    const { container, unmount } = await mount('es');
    expect(container.querySelector('.about')!.classList.contains('no-sdt')).toBe(true);
    expect(observe).toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('con «reducir movimiento» no se esconde nada', async () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(CSS, 'supports').mockReturnValue(false);
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }),
    });
    const { container } = await mount('es');
    expect(container.querySelector('.about')!.classList.contains('no-sdt')).toBe(false);
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('en inglés se traduce entera (sin textos en español) y usa el idioma del documento', async () => {
    await mount('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('About · DevTools Toolbox');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('respect your data');
    const txt = (document.body.textContent ?? '').replace(/Aitor Sánchez Gutiérrez/g, '');
    const m = ES.exec(txt);
    expect(m, 'Texto en español: ' + (m ? txt.slice(Math.max(0, m.index - 40), m.index + 60) : '')).toBeNull();
    expect(screen.getByText('Author: Aitor Sánchez Gutiérrez. © 2026 - All rights reserved.')).toBeTruthy();
  });
});
