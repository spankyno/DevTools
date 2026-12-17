// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function mount() {
  vi.resetModules();
  const i18n = await import('../i18n');
  await i18n.initI18n();
  const { default: Legal } = await import('./Legal');
  return render(<Legal />);
}

describe('página «Privacidad y Licencia»', () => {
  it('publica la política de privacidad (Markdown convertido en el build) y la licencia del repositorio tal cual', async () => {
    await mount();
    expect(document.title).toBe('Privacidad y Licencia · DevTools Toolbox');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Privacidad y Licencia');
    const privacy = document.getElementById('privacidad')!;
    expect(privacy.getAttribute('lang')).toBe('es');
    expect(privacy.querySelector('h2')!.textContent).toBe('Política de Privacidad');
    expect(privacy.querySelectorAll('h3').length).toBe(11); // los 11 apartados de la política
    expect(privacy.textContent).toContain('Aitor Sánchez Gutiérrez');
    // los enlaces externos se abren en pestaña nueva sin dar acceso a la ventana de origen
    for (const a of privacy.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')) expect(a.rel).toContain('noopener');
    const license = document.querySelector('#licencia pre')!;
    expect(license.textContent).toBe(readFileSync(join(process.cwd(), 'LICENSE'), 'utf8'));
    expect(license.textContent).toContain('Non-Commercial Software License');
  });

  it('la jerarquía de encabezados no se salta niveles (h1 → h2 → h3)', async () => {
    await mount();
    const levels = [...document.querySelectorAll('h1,h2,h3')].map((h) => Number(h.tagName[1]));
    levels.forEach((l, i) => i > 0 && expect(l - levels[i - 1]).toBeLessThanOrEqual(1));
  });
});
