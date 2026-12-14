// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const open = (hash: string, name: string) => {
  window.location.hash = hash;
  render(<App pwaEnabled={false} />);
  // la herramienta se carga bajo demanda: hay que esperar a que el marcador (aria-busy) deje paso al workspace
  return waitFor(() => {
    const r = screen.getByRole('region', { name });
    expect(r.getAttribute('aria-busy')).not.toBe('true');
    return r;
  });
};
const runButton = (region: HTMLElement) => within(region).getByRole('button', { name: /Ejecutar|Ejecutar código/ });

describe('iframe del JavaScript Playground', () => {
  it('carga la página del sandbox (sin srcdoc ni atributo sandbox) y le envía el documento por postMessage', async () => {
    const user = userEvent.setup();
    const region = await open('#js-playground', 'JavaScript Playground');
    await user.click(runButton(region));
    const frame = await waitFor(() => {
      const f = region.querySelector('iframe[title="Ejecución aislada"]');
      expect(f).not.toBeNull();
      return f as HTMLIFrameElement;
    });

    expect(frame.getAttribute('src')).toMatch(/sandbox\/run\.htm$/);
    // Un srcdoc heredaría la CSP de la página (y no podría ejecutar código); el atributo sandbox impediría cargar sin conexión.
    expect(frame.hasAttribute('srcdoc')).toBe(false);
    expect(frame.hasAttribute('sandbox')).toBe(false);

    const post = vi.fn();
    Object.defineProperty(frame, 'contentWindow', { value: { postMessage: post }, configurable: true });
    fireEvent.load(frame);
    expect(post).toHaveBeenCalledTimes(1);
    const [msg, target] = post.mock.calls[0];
    expect(target).toBe('*'); // el origen de un iframe aislado es opaco
    expect(msg.type).toBe('dt-sandbox');
    expect(msg.html).toContain('Content-Security-Policy');
    expect(msg.html).toContain("default-src 'none'"); // sin red por defecto
    expect(msg.html).toContain('Cuadrados:'); // el código de la muestra
  });

  it('con «Permitir red» usa la variante con red', async () => {
    const user = userEvent.setup();
    const region = await open('#js-playground', 'JavaScript Playground');
    await user.click(within(region).getByLabelText(/Permitir red/));
    await user.click(runButton(region));
    const frame = await waitFor(() => {
      const f = region.querySelector('iframe[title="Ejecución aislada"]');
      expect(f).not.toBeNull();
      return f as HTMLIFrameElement;
    });
    expect(frame.getAttribute('src')).toMatch(/sandbox\/run-net\.htm$/);
  });

  it('cada ejecución nueva remonta el iframe (el runner solo acepta un mensaje)', async () => {
    const user = userEvent.setup();
    const region = await open('#js-playground', 'JavaScript Playground');
    await user.click(runButton(region));
    const first = await waitFor(() => {
      const f = region.querySelector('iframe[title="Ejecución aislada"]');
      expect(f).not.toBeNull();
      return f;
    });
    fireEvent.change(within(region).getByLabelText(/JavaScript/), { target: { value: 'console.log(2)' } });
    await user.click(runButton(region));
    await waitFor(() => expect(region.querySelector('iframe[title="Ejecución aislada"]')).not.toBe(first));
  });
});

describe('vista previa de HTML', () => {
  it('va en un iframe con sandbox vacío: sin scripts, sin formularios, sin mismo origen', async () => {
    const user = userEvent.setup();
    const region = await open('#preview', 'HTML Live Preview');
    fireEvent.change(within(region).getByLabelText('Entrada'), { target: { value: '<h1>Hola</h1><script>alert(1)</script>' } });
    await user.click(runButton(region));
    const frame = await waitFor(() => {
      const f = region.querySelector('iframe[title="Vista previa"]');
      expect(f).not.toBeNull();
      return f as HTMLIFrameElement;
    });
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain('<h1>Hola</h1>');
  });
});
