// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Palabras inequívocamente españolas: si aparecen en la interfaz en inglés, hay un texto sin traducir. */
const ES =
  /(?<![\p{L}\p{N}_])(herramientas?|buscar|ajustes|ayuda|favoritos?|recientes|cerrar|abrir|ejecutar|resultado|entrada|opciones|copiar|descargar|todas|historial|tema|claro|oscuro|idioma)(?![\p{L}\p{N}_])/iu;

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** El idioma se fija ANTES de importar la aplicación, igual que hace main.tsx. */
async function mountEnglish() {
  localStorage.setItem('dt:settings', JSON.stringify({ theme: 'system', recordHistory: true, lang: 'en' }));
  vi.resetModules();
  const i18n = await import('./i18n');
  expect(await i18n.initI18n()).toBe('en');
  const { default: App } = await import('./App');
  render(<App pwaEnabled={false} />);
  return i18n;
}

describe('interfaz en inglés', () => {
  it('arranca en inglés, sin textos en español en las pantallas principales, y cambia <html lang>', async () => {
    await mountEnglish();
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getAllByText(/All tools/).length).toBeGreaterThan(0);
    expect(screen.getByText('Favorites')).toBeTruthy();
    expect(screen.getByText('Recent')).toBeTruthy();
    const txt = document.body.textContent ?? '';
    const m = ES.exec(txt);
    expect(m, 'Texto en español en la pantalla principal: ' + (m ? txt.slice(Math.max(0, m.index - 40), m.index + 60) : '')).toBeNull();
  });

  it('el filtro por categoría sigue funcionando en inglés (los ids internos no se traducen)', async () => {
    const user = userEvent.setup();
    await mountEnglish();
    await user.click(screen.getAllByText('Favorites')[0]);
    await waitFor(() => expect(screen.getByText(/You have no favorites yet/)).toBeTruthy());
    await user.click(screen.getAllByText(/All tools/)[0]);
    await waitFor(() => expect(screen.queryByText(/You have no favorites yet/)).toBeNull());
    expect(screen.getAllByText('Security').length).toBeGreaterThan(0);
  });

  it('abre una herramienta, la ejecuta y muestra el resultado en inglés', async () => {
    const user = userEvent.setup();
    await mountEnglish();
    await user.click(screen.getAllByText('Base64 Encoder / Decoder')[0]);
    await waitFor(() => expect(screen.getByText('INPUT')).toBeTruthy());
    expect(screen.getByText('Mode')).toBeTruthy();
    const area = screen.getAllByRole('textbox').find((e) => e.tagName === 'TEXTAREA')!;
    await user.clear(area);
    await user.type(area, 'hello');
    await user.click(screen.getByRole('button', { name: /Run tool/ }));
    await waitFor(() => expect(screen.getByText('aGVsbG8=')).toBeTruthy());
    expect(screen.getByText('READY')).toBeTruthy();
  });

  it('el diálogo de ajustes muestra el selector de idioma con «English» marcado', async () => {
    const user = userEvent.setup();
    await mountEnglish();
    await user.click(screen.getByRole('button', { name: 'Settings and help' }));
    const d = await screen.findByRole('dialog', { name: 'Settings and help' });
    expect(within(d).getByText('Language')).toBeTruthy();
    const en = within(d).getByLabelText('English') as HTMLInputElement;
    expect(en.checked).toBe(true);
    expect((within(d).getByLabelText('Español') as HTMLInputElement).checked).toBe(false);
    expect(ES.exec(d.textContent ?? '')).toBeNull();
  });
});
