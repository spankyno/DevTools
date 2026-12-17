// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { PwaApi } from './lib/pwa';

type User = ReturnType<typeof userEvent.setup>;
const downloads: { name: string; href: string }[] = [];
const blobs = new Map<string, Blob>();
const readBlob = (b: Blob) =>
  new Promise<string>((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.readAsText(b);
  });
let clip: { writeText: ReturnType<typeof vi.fn>; readText: ReturnType<typeof vi.fn> };

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
  downloads.length = 0;
  blobs.clear();
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn((b: Blob) => {
    const u = `blob:t${blobs.size}`;
    blobs.set(u, b);
    return u;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, href: this.href });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(props: { pwaApi?: PwaApi; pwaEnabled?: boolean } = {}) {
  const user = userEvent.setup();
  clip = { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') };
  Object.defineProperty(navigator, 'clipboard', { value: clip, configurable: true });
  render(<App pwaEnabled={false} {...props} />);
  return user;
}
// La herramienta se carga bajo demanda: mientras tanto hay un marcador con el mismo nombre accesible y aria-busy.
// Este helper falla (y waitFor reintenta) hasta que está cargada de verdad.
const tool = (name: string) => {
  const r = screen.getByRole('region', { name });
  if (r.getAttribute('aria-busy') === 'true') throw new Error(`«${name}» aún se está cargando`);
  return r;
};
const JSON_TOOL = 'JSON Formatter / Validator';
const setInput = (name: string, value: string, label = 'Entrada') =>
  fireEvent.change(within(tool(name)).getByLabelText(label), { target: { value } });
const run = async (user: User, name = JSON_TOOL) => {
  const button = await waitFor(() => within(tool(name)).getByRole('button', { name: /Ejecutar|Generar|Enviar|Ejecutar código/ }));
  await user.click(button);
};
const key = (user: User, k: string) => user.keyboard(k);
const ctrlK = (user: User) => key(user, '{Control>}k{/Control}');
const dlg = (name: string | RegExp) => screen.getByRole('dialog', { name });
const queryDlg = (name: string | RegExp) => screen.queryByRole('dialog', { name });
const stored = (k: string) => {
  const v = localStorage.getItem(`dt:${k}`);
  return v === null ? null : JSON.parse(v);
};

function fakePwa(over: Partial<PwaApi> = {}) {
  const ref: { cb?: Parameters<PwaApi['register']>[0] } = {};
  const api: PwaApi = {
    supported: () => true,
    register: async (cb) => {
      ref.cb = cb;
      return true;
    },
    precacheAll: vi.fn(async (on) => {
      on({ done: 1, total: 3, failed: 0 });
      on({ done: 3, total: 3, failed: 0 });
      return { done: 3, total: 3, failed: 0 };
    }),
    cacheStatus: vi.fn(async () => ({ version: 'abcdef1234567890', cached: 2, total: 3 })),
    packagesStatus: vi.fn(async () => ({ version: 'abcdef1234567890', packages: [] })),
    setPackages: vi.fn(async () => ({ done: 0, total: 0, failed: 0, removed: 0, unknown: [] })),
    ...over,
  };
  return { api, ref };
}

describe('inicio', () => {
  it('muestra el explorador antes que la herramienta y pone el título', async () => {
    setup();
    const explorer = document.querySelector('.catalog')!,
      ws = await waitFor(() => tool(JSON_TOOL));
    expect(explorer.compareDocumentPosition(ws) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.title).toBe(`${JSON_TOOL} · DevTools Toolbox`);
  });
  it('migra los favoritos de la versión anterior', async () => {
    localStorage.setItem('dt-favs', '["json","nope"]');
    setup();
    expect(localStorage.getItem('dt-favs')).toBeNull();
    expect(stored('favorites')).toContain('json');
    // la cabecera (con el favorito) sale del índice: está desde el primer pintado, incluso mientras carga la herramienta
    expect(screen.getByRole('button', { name: 'Quitar de favoritos' })).toBeTruthy();
    await waitFor(() => within(tool(JSON_TOOL)).getByRole('button', { name: 'Quitar de favoritos' }));
  });
  it('ignora datos corruptos del almacenamiento', () => {
    localStorage.setItem('dt:history', '{no json');
    localStorage.setItem('dt:snippets', '5');
    localStorage.setItem('dt:settings', '[]');
    localStorage.setItem('dt:favorites', '"x"');
    expect(() => setup()).not.toThrow();
    expect(document.querySelector('.app.dark, .app.light')).toBeTruthy();
  });
});

describe('búsqueda rápida (Ctrl+K)', () => {
  it('se abre, filtra, navega con flechas y abre la herramienta con Enter', async () => {
    const user = setup();
    await ctrlK(user);
    const d = dlg('Búsqueda rápida');
    const box = within(d).getByRole('combobox');
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute('aria-expanded')).toBe('true');
    await user.type(box, 'uuid');
    const opts = within(d).getAllByRole('option');
    expect(opts[0].textContent).toContain('UUID Generator');
    expect(opts[0].getAttribute('aria-selected')).toBe('true');
    expect(box.getAttribute('aria-activedescendant')).toBe(opts[0].id);
    await key(user, '{ArrowDown}');
    expect(within(d).getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
    expect(box.getAttribute('aria-activedescendant')).toBe(within(d).getAllByRole('option')[1].id);
    await key(user, '{ArrowUp}');
    expect(box.getAttribute('aria-activedescendant')).toBe(opts[0].id);
    await key(user, '{Enter}');
    await waitFor(() => expect(queryDlg('Búsqueda rápida')).toBeNull());
    await waitFor(() => expect(tool('UUID Generator')).toBeTruthy());
    expect(window.location.hash).toBe('#uuid');
  });
  it('Esc cierra sin cambiar y devuelve el foco; Ctrl+K alterna', async () => {
    const user = setup();
    const trigger = screen.getByRole('button', { name: /^Buscar herramientas/ });
    trigger.focus();
    await ctrlK(user);
    expect(dlg('Búsqueda rápida')).toBeTruthy();
    await key(user, '{Escape}');
    expect(queryDlg('Búsqueda rápida')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(tool(JSON_TOOL)).toBeTruthy();
    await ctrlK(user);
    await ctrlK(user);
    expect(queryDlg('Búsqueda rápida')).toBeNull();
  });
  it('sinónimos, acciones y sin resultados', async () => {
    const user = setup();
    await ctrlK(user);
    const box = within(dlg('Búsqueda rápida')).getByRole('combobox');
    expect(within(dlg('Búsqueda rápida')).getByText('Acciones')).toBeTruthy();
    await user.type(box, 'guid');
    expect(within(dlg('Búsqueda rápida')).getAllByRole('option')[0].textContent).toContain('UUID');
    await user.clear(box);
    await user.type(box, 'zzzxq');
    expect(within(dlg('Búsqueda rápida')).queryAllByRole('option')).toHaveLength(0);
    expect(within(dlg('Búsqueda rápida')).getByRole('status').textContent).toContain('Sin resultados para «zzzxq»');
    await user.clear(box);
    await user.type(box, 'cambiar de tema');
    const app = document.querySelector('.app')!;
    const before = app.className;
    await key(user, '{Enter}');
    await waitFor(() => expect(document.querySelector('.app')!.className).not.toBe(before));
  });
  it('con el ratón: pasar resalta y pulsar abre', async () => {
    const user = setup();
    await ctrlK(user);
    const d = dlg('Búsqueda rápida');
    await user.type(within(d).getByRole('combobox'), 'base64');
    await user.click(within(d).getAllByRole('option')[0]);
    await waitFor(() => expect(tool('Base64 Encoder / Decoder')).toBeTruthy());
  });
  it('muestra recientes y favoritas con la consulta vacía, sin repetir', async () => {
    const user = setup();
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Añadir a favoritos' }));
    await user.click(within(document.querySelector('.catalog') as HTMLElement).getByRole('button', { name: /Base64 Encoder/ }));
    await ctrlK(user);
    const d = dlg('Búsqueda rápida');
    const rows = within(d)
      .getAllByRole('option')
      .map((o) => o.textContent ?? '');
    const groups = [...d.querySelectorAll('.palette-group')].map((g) => g.textContent);
    expect(groups).toEqual(['Recientes', 'Favoritas', 'Acciones']);
    expect(rows[0]).toContain('Base64 Encoder / Decoder');
    expect(rows[1]).toContain('JSON Formatter / Validator');
    expect(rows.filter((r) => r.includes('Base64 Encoder')).length).toBe(1);
  });
  it('si pides una acción, va antes que las herramientas que solo coinciden de forma aproximada', async () => {
    const user = setup();
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'pegar');
    const first = within(dlg('Búsqueda rápida')).getAllByRole('option')[0];
    expect(first.textContent).toContain('Pegar del portapapeles y sugerir herramienta');
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect([...dlg('Búsqueda rápida').querySelectorAll('.palette-group')].map((g) => g.textContent)).toEqual(['Acciones', 'Herramientas']);
  });
  it('si pides una herramienta, va antes que las acciones', async () => {
    const user = setup();
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'historial');
    expect(within(dlg('Búsqueda rápida')).getAllByRole('option')[0].textContent).toContain('Abrir el historial');
    await user.clear(within(dlg('Búsqueda rápida')).getByRole('combobox'));
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'json');
    expect([...dlg('Búsqueda rápida').querySelectorAll('.palette-group')][0].textContent).toBe('Herramientas');
    expect(within(dlg('Búsqueda rápida')).getAllByRole('option')[0].textContent).toContain('JSON Formatter');
  });
});

describe('atajos de teclado', () => {
  it('? abre la ayuda con los atajos y Esc la cierra', async () => {
    const user = setup();
    await key(user, '?');
    const d = dlg('Ajustes y ayuda');
    expect(within(d).getByText('Atajos de teclado')).toBeTruthy();
    expect(within(d).getByText('Ctrl+K')).toBeTruthy();
    await key(user, '{Escape}');
    expect(queryDlg('Ajustes y ayuda')).toBeNull();
  });
  it('las teclas sueltas no actúan al escribir en un campo', async () => {
    const user = setup();
    const ta = within(tool(JSON_TOOL)).getByLabelText('Entrada') as HTMLTextAreaElement;
    ta.focus();
    await user.keyboard('hfst?');
    expect(queryDlg('Historial y snippets')).toBeNull();
    expect(ta.value).toContain('hfst?');
    expect(within(tool(JSON_TOOL)).getByRole('button', { name: 'Añadir a favoritos' })).toBeTruthy();
    ta.blur();
    await key(user, 'f');
    expect(within(tool(JSON_TOOL)).getByRole('button', { name: 'Quitar de favoritos' }).getAttribute('aria-pressed')).toBe('true');
    await key(user, 'f');
    expect(within(tool(JSON_TOOL)).getByRole('button', { name: 'Añadir a favoritos' }).getAttribute('aria-pressed')).toBe('false');
  });
  it('h, s y , abren el panel correspondiente; con un diálogo abierto no se activan otros', async () => {
    const user = setup();
    await key(user, 'h');
    expect(within(dlg('Historial y snippets')).getByRole('tab', { selected: true }).textContent).toContain('Historial');
    await key(user, 's');
    expect(within(dlg('Historial y snippets')).getByRole('tab', { selected: true }).textContent).toContain('Historial');
    expect(queryDlg('Ajustes y ayuda')).toBeNull();
    await key(user, '{Escape}');
    await key(user, 's');
    expect(within(dlg('Historial y snippets')).getByRole('tab', { selected: true }).textContent).toContain('Snippets');
    await key(user, '{Escape}');
    await key(user, ',');
    expect(dlg('Ajustes y ayuda')).toBeTruthy();
  });
  it('t cambia el tema y / enfoca el buscador', async () => {
    const user = setup();
    const before = document.querySelector('.app')!.classList.contains('dark');
    await key(user, 't');
    expect(document.querySelector('.app')!.classList.contains('dark')).toBe(!before);
    expect(stored('settings').theme).toBe(before ? 'light' : 'dark');
    await key(user, '/');
    expect(document.activeElement).toBe(document.getElementById('explorer-search'));
  });
  it('Ctrl+Enter ejecuta desde el campo sin insertar un salto de línea', async () => {
    const user = setup();
    const ta = within(tool(JSON_TOOL)).getByLabelText('Entrada') as HTMLTextAreaElement;
    setInput(JSON_TOOL, '{"a":1}');
    ta.focus();
    await key(user, '{Control>}{Enter}{/Control}');
    await waitFor(() => expect(within(tool(JSON_TOOL)).getByText(/"a": 1/)).toBeTruthy());
    expect(ta.value).toBe('{"a":1}');
  });
  it('c copia y e exporta el resultado', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"a":1}');
    await run(user);
    await waitFor(() => expect(within(tool(JSON_TOOL)).getByText(/"a": 1/)).toBeTruthy());
    await key(user, 'c');
    await waitFor(() => expect(clip.writeText).toHaveBeenCalledWith('{\n  "a": 1\n}'));
    await key(user, 'e');
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].name).toMatch(/^json-\d{8}-\d{6}\.txt$/);
  });
});

describe('historial', () => {
  const openHistory = async (user: User) => {
    await user.click(screen.getByRole('button', { name: 'Historial y snippets' }));
    return dlg('Historial y snippets');
  };
  it('guarda las ejecuciones, deduplica y ordena la más reciente primero', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"a":1}');
    await run(user);
    setInput(JSON_TOOL, '{"b":2}');
    await run(user);
    setInput(JSON_TOOL, '{"a":1}');
    await run(user);
    await waitFor(() => expect(stored('history')).toHaveLength(2));
    const h = stored('history');
    expect(h.map((e: { input: string }) => e.input)).toEqual(['{"a":1}', '{"b":2}']);
    expect(h[0]).not.toHaveProperty('output');
    const d = await openHistory(user);
    expect(within(d).getByText('Hoy')).toBeTruthy();
    const rows = within(d).getAllByRole('button', { name: /^Abrir JSON Formatter/ });
    expect(rows[0].textContent).toContain('{"a":1}');
    expect(rows[1].textContent).toContain('{"b":2}');
  });
  it('no guarda las herramientas de seguridad ni contenido con credenciales', async () => {
    const user = setup();
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'jwt');
    await key(user, '{Enter}');
    await waitFor(() => tool('JWT Decoder / Inspector'));
    expect(within(tool('JWT Decoder / Inspector')).getByText(/Privada/)).toBeTruthy();
    await run(user, 'JWT Decoder / Inspector');
    await waitFor(() => expect(within(tool('JWT Decoder / Inspector')).getByText(/CABECERA/)).toBeTruthy());
    expect(stored('history')).toBeNull();
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'base64');
    await key(user, '{Enter}');
    await waitFor(() => tool('Base64 Encoder / Decoder'));
    setInput('Base64 Encoder / Decoder', 'password=hunter22secret');
    await run(user, 'Base64 Encoder / Decoder');
    await waitFor(() =>
      expect(within(tool('Base64 Encoder / Decoder')).getByText(btoa('password=hunter22secret'), { selector: 'pre' })).toBeTruthy(),
    );
    expect(stored('history')).toBeNull();
    expect(stored('recent')).toEqual(['base64']);
  });
  it('se puede desactivar el historial', async () => {
    const user = setup();
    const d = await openHistory(user);
    const sw = within(d).getByRole('checkbox', { name: /Guardar el historial/ });
    expect((sw as HTMLInputElement).checked).toBe(true);
    await user.click(sw);
    expect(stored('settings').recordHistory).toBe(false);
    await key(user, '{Escape}');
    setInput(JSON_TOOL, '{"x":1}');
    await run(user);
    await waitFor(() => expect(within(tool(JSON_TOOL)).getByText(/"x": 1/)).toBeTruthy());
    expect(stored('history')).toBeNull();
    expect(within(await openHistory(user)).getByText('El historial está desactivado.')).toBeTruthy();
  });
  it('restaura entrada y opciones, sin ejecutar', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"a":[1,2]}');
    await user.selectOptions(within(tool(JSON_TOOL)).getByLabelText(/Indentación/), '4');
    await user.click(within(tool(JSON_TOOL)).getByRole('checkbox', { name: /Ordenar claves/ }));
    await run(user);
    await waitFor(() => expect(stored('history')).toHaveLength(1));
    setInput(JSON_TOOL, 'otra cosa');
    await user.selectOptions(within(tool(JSON_TOOL)).getByLabelText(/Indentación/), '2');
    const d = await openHistory(user);
    await user.click(within(d).getByRole('button', { name: /^Abrir JSON Formatter/ }));
    await waitFor(() => expect(queryDlg('Historial y snippets')).toBeNull());
    const ws = tool(JSON_TOOL);
    expect((within(ws).getByLabelText('Entrada') as HTMLTextAreaElement).value).toBe('{"a":[1,2]}');
    expect((within(ws).getByLabelText(/Indentación/) as HTMLSelectElement).value).toBe('4');
    expect((within(ws).getByRole('checkbox', { name: /Ordenar claves/ }) as HTMLInputElement).checked).toBe(true);
    expect(within(ws).getByText('El resultado aparecerá aquí cuando ejecutes la herramienta.')).toBeTruthy();
    expect(screen.getByText(/Restaurado desde el historial/)).toBeTruthy();
  });
  it('restaurar abre la herramienta correcta aunque estés en otra', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"k":1}');
    await run(user);
    await waitFor(() => expect(stored('history')).toHaveLength(1));
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'uuid');
    await key(user, '{Enter}');
    await waitFor(() => tool('UUID Generator'));
    await user.click(await openHistory(user).then((d) => within(d).getByRole('button', { name: /^Abrir JSON Formatter/ })));
    await waitFor(() => expect((within(tool(JSON_TOOL)).getByLabelText('Entrada') as HTMLTextAreaElement).value).toBe('{"k":1}'));
    expect(window.location.hash).toBe('#json');
  });
  it('filtra, elimina una entrada y borra todo con confirmación', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"alfa":1}');
    await run(user);
    setInput(JSON_TOOL, '{"beta":2}');
    await run(user);
    await waitFor(() => expect(stored('history')).toHaveLength(2));
    const d = await openHistory(user);
    await user.type(within(d).getByLabelText('Filtrar'), 'alfa');
    expect(within(d).getAllByRole('button', { name: /^Abrir/ })).toHaveLength(1);
    await user.clear(within(d).getByLabelText('Filtrar'));
    await user.type(within(d).getByLabelText('Filtrar'), 'zzz');
    expect(within(d).getByText('Ninguna entrada coincide con el filtro.')).toBeTruthy();
    await user.clear(within(d).getByLabelText('Filtrar'));
    await user.click(within(d).getByRole('button', { name: /^Eliminar del historial: \{"alfa"/ }));
    await waitFor(() => expect(stored('history')).toHaveLength(1));
    const clear = within(d).getByRole('button', { name: /Borrar historial/ });
    await user.click(clear);
    expect(clear.textContent).toContain('¿Seguro?');
    expect(stored('history')).toHaveLength(1);
    await user.click(clear);
    await waitFor(() => expect(stored('history')).toEqual([]));
    expect(within(d).getByText(/Todavía no hay nada/)).toBeTruthy();
  });
  it('persiste entre sesiones y se sincroniza entre pestañas', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"p":1}');
    await run(user);
    await waitFor(() => expect(stored('history')).toHaveLength(1));
    cleanup();
    setup();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Historial y snippets' }));
    expect(within(dlg('Historial y snippets')).getAllByRole('button', { name: /^Abrir/ })).toHaveLength(1);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'dt:history', newValue: '[]' }));
    });
    await waitFor(() => expect(within(dlg('Historial y snippets')).queryAllByRole('button', { name: /^Abrir/ })).toHaveLength(0));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'dt:history', newValue: 'basura{' }));
    });
    expect(within(dlg('Historial y snippets')).queryAllByRole('button', { name: /^Abrir/ })).toHaveLength(0);
  });
});

describe('snippets', () => {
  const saveSnippet = async (user: User, name: string, toolName = JSON_TOOL) => {
    await user.click(within(tool(toolName)).getByRole('button', { name: /Guardar snippet/ }));
    const f = within(tool(toolName)).getByRole('textbox', { name: /Nombre del snippet/ });
    await user.clear(f);
    if (name) await user.type(f, name);
    await user.click(within(tool(toolName)).getByRole('button', { name: 'Guardar' }));
  };
  const openSnippets = async (user: User) => {
    await key(user, 's');
    return dlg('Historial y snippets');
  };
  it('guarda, lista, abre, renombra y elimina', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"s":1}');
    await saveSnippet(user, 'Mi JSON');
    await waitFor(() => expect(stored('snippets')).toHaveLength(1));
    expect(stored('snippets')[0]).toMatchObject({ toolId: 'json', name: 'Mi JSON', input: '{"s":1}' });
    expect(screen.getByText('Snippet guardado')).toBeTruthy();
    setInput(JSON_TOOL, 'cambiado');
    const d = await openSnippets(user);
    await user.click(within(d).getByRole('button', { name: 'Abrir snippet Mi JSON' }));
    await waitFor(() => expect((within(tool(JSON_TOOL)).getByLabelText('Entrada') as HTMLTextAreaElement).value).toBe('{"s":1}'));
    const d2 = await openSnippets(user);
    await user.click(within(d2).getByRole('button', { name: 'Renombrar Mi JSON' }));
    const input = within(d2).getByLabelText('Nuevo nombre');
    await user.clear(input);
    await user.type(input, 'Otro nombre{Enter}');
    await waitFor(() => expect(stored('snippets')[0].name).toBe('Otro nombre'));
    await user.click(within(d2).getByRole('button', { name: 'Eliminar Otro nombre' }));
    await waitFor(() => expect(stored('snippets')).toEqual([]));
    expect(within(d2).getByText('Aún no has guardado ningún snippet.')).toBeTruthy();
  });
  it('rechaza nombre vacío, credenciales y herramientas de seguridad', async () => {
    const user = setup();
    await saveSnippet(user, '');
    expect((await within(tool(JSON_TOOL)).findByRole('alert')).textContent).toContain('Escribe un nombre');
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Cancelar' }));
    setInput(JSON_TOOL, '{"password": "hunter22secret"}');
    await saveSnippet(user, 'con secreto');
    expect((await within(tool(JSON_TOOL)).findByRole('alert')).textContent).toContain('credenciales');
    expect(stored('snippets')).toBeNull();
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Cancelar' }));
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'hmac');
    await key(user, '{Enter}');
    await waitFor(() => tool('HMAC Generator'));
    expect((within(tool('HMAC Generator')).getByRole('button', { name: /Guardar snippet/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('exporta e importa con informe de lo omitido', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"e":1}');
    await saveSnippet(user, 'Exportable');
    await waitFor(() => expect(stored('snippets')).toHaveLength(1));
    const d = await openSnippets(user);
    await user.click(within(d).getByRole('button', { name: /Exportar/ }));
    expect(downloads[0].name).toMatch(/^devtools-snippets-\d{8}\.json$/);
    const file = JSON.parse(await readBlob(blobs.get(downloads[0].href)!));
    expect(file).toMatchObject({ format: 'devtools-toolbox-snippets', version: 1 });
    expect(file.snippets).toHaveLength(1);
    const payload = JSON.stringify({
      format: 'devtools-toolbox-snippets',
      snippets: [
        ...file.snippets,
        { toolId: 'regex', name: 'Nuevo', input: 'a+', extra: 'aaa' },
        { toolId: 'nope', name: 'x', input: '', extra: '' },
        { toolId: 'jwt', name: 'j', input: 'x', extra: '' },
        { toolId: 'regex', name: 'sec', input: 'api_key=abcdef123456', extra: '' },
        { toolId: 'regex', name: '', input: '', extra: '' },
      ],
    });
    await user.upload(within(d).getByLabelText('Importar snippets'), new File([payload], 'snippets.json', { type: 'application/json' }));
    expect((await within(d).findByText(/^Importados/)).textContent).toBe(
      'Importados 1 snippet (omitidos: 1 repetidos, 1 de herramientas desconocidas, 1 de herramientas de seguridad, 1 con posibles credenciales, 1 no válidos).',
    );
    await waitFor(() => expect(stored('snippets')).toHaveLength(2));
    await user.upload(within(d).getByLabelText('Importar snippets'), new File(['esto no es json'], 'x.json', { type: 'application/json' }));
    expect(await within(d).findByText('El archivo no es un JSON válido.')).toBeTruthy();
    await user.upload(
      within(d).getByLabelText('Importar snippets'),
      new File(['{"format":"otro","snippets":[]}'], 'y.json', { type: 'application/json' }),
    );
    expect(await within(d).findByText(/No parece un archivo de snippets/)).toBeTruthy();
  });
  it('borrar todos pide confirmación', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"z":1}');
    await saveSnippet(user, 'Z');
    await waitFor(() => expect(stored('snippets')).toHaveLength(1));
    const d = await openSnippets(user);
    const b = within(d).getByRole('button', { name: /Borrar todos/ });
    await user.click(b);
    expect(stored('snippets')).toHaveLength(1);
    await user.click(b);
    await waitFor(() => expect(stored('snippets')).toEqual([]));
  });
});

describe('exportar y copiar', () => {
  const output = async (user: User, input: string) => {
    setInput(JSON_TOOL, input);
    await run(user);
    await waitFor(() => expect(within(tool(JSON_TOOL)).getByText(/\[|\{/, { selector: 'pre' })).toBeTruthy());
  };
  it('exportar está desactivado hasta que hay resultado y ofrece formatos según el contenido', async () => {
    const user = setup();
    expect((within(tool(JSON_TOOL)).getByRole('button', { name: 'Exportar resultado' }) as HTMLButtonElement).disabled).toBe(true);
    await output(user, '[{"a":1},{"a":2}]');
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Exportar resultado' }));
    const items = within(screen.getByRole('menu'))
      .getAllByRole('menuitem')
      .map((m) => m.textContent);
    expect(items).toEqual(['Texto (.txt)', 'JSON formateado (.json)', 'CSV (.csv)', 'Sesión completa (.json)']);
  });
  it('exporta CSV con el nombre y contenido correctos', async () => {
    const user = setup();
    await output(user, '[{"a":1},{"a":"=2+3"}]');
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Exportar resultado' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'CSV (.csv)' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].name).toMatch(/^json-\d{8}-\d{6}\.csv$/);
    expect(await readBlob(blobs.get(downloads[0].href)!)).toBe('a\n1\n"\'=2+3"');
    expect(screen.getByText(/^Exportado: json-/)).toBeTruthy();
  });
  it('la sesión completa incluye entrada y opciones', async () => {
    const user = setup();
    await output(user, '{"q":1}');
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Exportar resultado' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Sesión completa (.json)' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    const s = JSON.parse(await readBlob(blobs.get(downloads[0].href)!));
    expect(s).toMatchObject({
      format: 'devtools-toolbox-session',
      tool: { id: 'json' },
      input: '{"q":1}',
      options: { mode: 'format', indent: '2' },
    });
  });
  it('en herramientas de seguridad no se ofrece la sesión completa', async () => {
    const user = setup();
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'jwt');
    await key(user, '{Enter}');
    await waitFor(() => tool('JWT Decoder / Inspector'));
    await run(user, 'JWT Decoder / Inspector');
    await waitFor(() => expect(within(tool('JWT Decoder / Inspector')).getByText(/CABECERA/)).toBeTruthy());
    await user.click(within(tool('JWT Decoder / Inspector')).getByRole('button', { name: 'Exportar resultado' }));
    expect(within(screen.getByRole('menu')).queryByRole('menuitem', { name: /Sesión completa/ })).toBeNull();
  });
  it('copiar como: bloque Markdown, cadena JSON y entrada', async () => {
    const user = setup();
    await output(user, '{"m":1}');
    const open = () => user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Copiar como…' }));
    await open();
    await user.click(screen.getByRole('menuitem', { name: 'Bloque de código Markdown' }));
    await waitFor(() => expect(clip.writeText).toHaveBeenLastCalledWith('```json\n{\n  "m": 1\n}\n```'));
    await open();
    await user.click(screen.getByRole('menuitem', { name: 'Cadena JSON (con escapes)' }));
    await waitFor(() => expect(clip.writeText).toHaveBeenLastCalledWith(JSON.stringify('{\n  "m": 1\n}')));
    await open();
    await user.click(screen.getByRole('menuitem', { name: 'La entrada' }));
    await waitFor(() => expect(clip.writeText).toHaveBeenLastCalledWith('{"m":1}'));
  });
  it('si el portapapeles falla, avisa', async () => {
    const user = setup();
    await output(user, '{"m":1}');
    clip.writeText.mockRejectedValue(new Error('denegado'));
    document.execCommand = vi.fn(() => false);
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: /^Copiar$/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudo copiar');
  });
  it('el menú funciona con teclado: flechas, Esc y devolución del foco', async () => {
    const user = setup();
    await output(user, '[{"a":1}]');
    const btn = within(tool(JSON_TOOL)).getByRole('button', { name: 'Exportar resultado' });
    btn.focus();
    await key(user, '{ArrowDown}');
    const items = await screen.findAllByRole('menuitem');
    await waitFor(() => expect(document.activeElement).toBe(items[0]));
    await key(user, '{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    await key(user, '{End}');
    expect(document.activeElement).toBe(items[items.length - 1]);
    await key(user, '{Home}');
    expect(document.activeElement).toBe(items[0]);
    await key(user, '{ArrowUp}');
    expect(document.activeElement).toBe(items[items.length - 1]);
    await key(user, '{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('portapapeles', () => {
  it('pega en la entrada y en el segundo campo', async () => {
    const user = setup();
    clip.readText.mockResolvedValue('{"pegado":true}');
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Pegar del portapapeles en la entrada' }));
    await waitFor(() => expect((within(tool(JSON_TOOL)).getByLabelText('Entrada') as HTMLTextAreaElement).value).toBe('{"pegado":true}'));
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'jsonpath');
    await key(user, '{Enter}');
    await waitFor(() => tool('JSONPath Tester'));
    clip.readText.mockResolvedValue('$.a');
    await user.click(within(tool('JSONPath Tester')).getByRole('button', { name: 'Pegar del portapapeles en el segundo campo' }));
    await waitFor(() =>
      expect((within(tool('JSONPath Tester')).getByLabelText('Expresión JSONPath') as HTMLTextAreaElement).value).toBe('$.a'),
    );
  });
  it('explica por qué no se pudo leer', async () => {
    const user = setup();
    const paste = () => user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Pegar del portapapeles en la entrada' }));
    clip.readText.mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await paste();
    expect((await screen.findByRole('alert')).textContent).toContain('No hay permiso para leer el portapapeles');
    clip.readText.mockResolvedValue('');
    await paste();
    expect(await screen.findByText('El portapapeles está vacío o no contiene texto.')).toBeTruthy();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await paste();
    expect(await screen.findByText(/no permite leer el portapapeles/)).toBeTruthy();
  });
  it('v lee el portapapeles y sugiere herramientas según el contenido', async () => {
    const user = setup();
    clip.readText.mockResolvedValue('{"name":"x","scripts":{"a":"b"}}');
    await key(user, 'v');
    const d = await screen.findByRole('dialog', { name: 'Contenido del portapapeles' });
    expect(within(d).getByLabelText('Vista previa').textContent).toContain('"name"');
    const names = [...d.querySelectorAll('.suggest-list button')].map((b) => b.textContent);
    expect(names[0]).toContain('package.json Inspector');
    expect(names.some((n) => n?.includes('JSON Formatter'))).toBe(true);
    await user.click(within(d).getByRole('button', { name: /JSON Formatter/ }));
    await waitFor(() =>
      expect((within(tool(JSON_TOOL)).getByLabelText('Entrada') as HTMLTextAreaElement).value).toBe('{"name":"x","scripts":{"a":"b"}}'),
    );
    expect(queryDlg('Contenido del portapapeles')).toBeNull();
  });
  it('oculta el contenido que parece una credencial', async () => {
    const user = setup();
    clip.readText.mockResolvedValue('Authorization: Bearer abcdefgh12345678');
    await key(user, 'v');
    const d = await screen.findByRole('dialog', { name: 'Contenido del portapapeles' });
    expect(within(d).getByLabelText('Vista previa').textContent).toContain('(oculto: parece contener credenciales)');
    expect(within(d).getByLabelText('Vista previa').textContent).not.toContain('abcdefgh');
  });
  it('desde la paleta también se puede pegar y sugerir; un JWT abre su herramienta', async () => {
    const user = setup();
    clip.readText.mockResolvedValue('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma');
    await ctrlK(user);
    await user.type(within(dlg('Búsqueda rápida')).getByRole('combobox'), 'pegar');
    await key(user, '{Enter}');
    const d = await screen.findByRole('dialog', { name: 'Contenido del portapapeles' });
    const picks = [...d.querySelectorAll<HTMLElement>('.suggest-list button')];
    expect(picks[0].textContent).toContain('JWT Decoder');
    await user.click(picks[0]);
    await waitFor(() => expect(tool('JWT Decoder / Inspector')).toBeTruthy());
  });
});

describe('ajustes y privacidad', () => {
  it('el tema se aplica y se conserva', async () => {
    const user = setup();
    await key(user, ',');
    const d = dlg('Ajustes y ayuda');
    await user.click(within(d).getByRole('radio', { name: 'Claro' }));
    expect(document.querySelector('.app')!.classList.contains('light')).toBe(true);
    await user.click(within(d).getByRole('radio', { name: 'Oscuro' }));
    expect(document.querySelector('.app')!.classList.contains('dark')).toBe(true);
    expect(stored('settings')).toEqual({ theme: 'dark', recordHistory: true, lang: 'es' });
    cleanup();
    setup();
    expect(document.querySelector('.app')!.classList.contains('dark')).toBe(true);
  });
  it('«Borrar todos mis datos» exige confirmación y deja el almacenamiento vacío', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"d":1}');
    await run(user);
    await user.click(within(tool(JSON_TOOL)).getByRole('button', { name: 'Añadir a favoritos' }));
    await waitFor(() => expect(stored('history')).toHaveLength(1));
    await key(user, ',');
    const d = dlg('Ajustes y ayuda');
    await user.click(within(d).getByRole('radio', { name: 'Claro' }));
    const all = within(d).getByRole('button', { name: 'Borrar todos mis datos' });
    await user.click(all);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('dt:')).length).toBeGreaterThan(0);
    await user.click(within(d).getByRole('button', { name: '¿Seguro? Pulsa de nuevo' }));
    await waitFor(() => expect(screen.getByText('Se han borrado todos tus datos locales.')).toBeTruthy());
    expect(Object.keys(localStorage).filter((k) => k.startsWith('dt:') || k === 'dt-favs')).toEqual([]);
    expect(within(d).getByRole('button', { name: 'Borrar historial (0)' }).hasAttribute('disabled')).toBe(true);
    expect(
      within(d).getByRole('radio', { name: 'Según el sistema' }).hasAttribute('checked') ||
        (within(d).getByRole('radio', { name: 'Según el sistema' }) as HTMLInputElement).checked,
    ).toBe(true);
    setInput(JSON_TOOL, '{"d":2}');
    await key(user, '{Escape}');
    await run(user);
    await waitFor(() => expect(stored('history')).toHaveLength(1)); // tras borrar, vuelve a funcionar con normalidad
  });
  it('los botones de borrado parcial piden confirmación', async () => {
    const user = setup();
    setInput(JSON_TOOL, '{"d":1}');
    await run(user);
    await waitFor(() => expect(stored('history')).toHaveLength(1));
    await key(user, ',');
    const d = dlg('Ajustes y ayuda');
    const b = within(d).getByRole('button', { name: 'Borrar historial (1)' });
    await user.click(b);
    expect(stored('history')).toHaveLength(1);
    await user.click(within(d).getByRole('button', { name: '¿Seguro? Pulsa de nuevo' }));
    await waitFor(() => expect(stored('history')).toEqual([]));
  });
});

describe('sin conexión y actualizaciones', () => {
  it('muestra el estado de conexión', () => {
    setup();
    expect(screen.queryByText('Sin conexión')).toBeNull();
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText('Sin conexión')).toBeTruthy();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText('Sin conexión')).toBeNull();
  });
  it('ofrece actualizar cuando hay una versión nueva', async () => {
    const { api, ref } = fakePwa();
    const user = setup({ pwaApi: api, pwaEnabled: true });
    await waitFor(() => expect(ref.cb).toBeTruthy());
    const activate = vi.fn();
    act(() => ref.cb!.onWaiting(activate));
    expect(await screen.findByText('Hay una versión nueva de DevTools Toolbox.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(activate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText('Hay una versión nueva de DevTools Toolbox.')).toBeNull());
  });
  it('prepara el uso sin conexión con progreso', async () => {
    const { api, ref } = fakePwa();
    const user = setup({ pwaApi: api, pwaEnabled: true });
    await waitFor(() => expect(ref.cb).toBeTruthy());
    act(() => ref.cb!.onControlled());
    await key(user, ',');
    const d = dlg('Ajustes y ayuda');
    expect(await within(d).findByText(/2 de 3 archivos guardados · versión abcdef12/)).toBeTruthy();
    await user.click(within(d).getByRole('button', { name: 'Preparar todo para usar sin conexión' }));
    expect(await within(d).findByText('Listo: 3 archivos disponibles sin conexión.')).toBeTruthy();
    expect(api.precacheAll).toHaveBeenCalledTimes(1);
  });
  it('informa de los fallos de la descarga', async () => {
    const { api, ref } = fakePwa({ precacheAll: vi.fn(async () => ({ done: 3, total: 3, failed: 2 })) });
    const user = setup({ pwaApi: api, pwaEnabled: true });
    await waitFor(() => expect(ref.cb).toBeTruthy());
    act(() => ref.cb!.onControlled());
    await key(user, ',');
    await user.click(within(dlg('Ajustes y ayuda')).getByRole('button', { name: 'Preparar todo para usar sin conexión' }));
    expect((await within(dlg('Ajustes y ayuda')).findByRole('alert')).textContent).toContain('2 archivo(s) no se pudieron descargar.');
    const { api: api2, ref: ref2 } = fakePwa({
      precacheAll: vi.fn(async () => {
        throw new Error('El modo sin conexión aún no está activo');
      }),
    });
    cleanup();
    const user2 = setup({ pwaApi: api2, pwaEnabled: true });
    await waitFor(() => expect(ref2.cb).toBeTruthy());
    act(() => ref2.cb!.onControlled());
    await key(user2, ',');
    await user2.click(within(dlg('Ajustes y ayuda')).getByRole('button', { name: 'Preparar todo para usar sin conexión' }));
    expect((await within(dlg('Ajustes y ayuda')).findByRole('alert')).textContent).toContain('aún no está activo');
  });
  describe('paquetes opcionales del modo sin conexión', () => {
    const F = (f: string, raw: number, br: number, cached = false) => ({ f, raw, br, cached });
    // «std» lo comparten TS y CSS (como el núcleo de Prettier). Estado inicial: TS parcial, CSS guardado, SVGO sin guardar.
    const status = () => ({
      version: 'abcdef1234567890',
      packages: [
        {
          id: 'prettier-ts',
          label: 'Prettier: TypeScript',
          desc: '',
          tools: 'Code Formatter (TypeScript)',
          files: [F('std', 100_000, 30_000, true), F('ts', 900_000, 270_000)],
        },
        {
          id: 'prettier-css',
          label: 'Prettier: CSS, SCSS y Less',
          desc: '',
          tools: 'Code Formatter (CSS)',
          files: [F('std', 100_000, 30_000, true), F('css', 160_000, 40_000, true)],
        },
        { id: 'svgo', label: 'SVGO: optimizar SVG', desc: '', tools: 'SVG Optimizer', files: [F('svgo', 565_000, 118_000)] },
      ],
    });
    const open = async (over: Partial<PwaApi> = {}) => {
      const { api, ref } = fakePwa({ packagesStatus: vi.fn(async () => status()), ...over });
      const user = setup({ pwaApi: api, pwaEnabled: true });
      await waitFor(() => expect(ref.cb).toBeTruthy());
      act(() => ref.cb!.onControlled());
      await key(user, ',');
      const d = dlg('Ajustes y ayuda');
      await within(d).findByText('Paquetes opcionales');
      return { api, user, d };
    };
    const box = (d: HTMLElement, name: string | RegExp) => within(d).getByRole('checkbox', { name }) as HTMLInputElement;

    it('lista los paquetes con su tamaño de descarga y de disco, y su estado en texto', async () => {
      const { d } = await open();
      const row = (n: string) =>
        within(d)
          .getByRole('checkbox', { name: new RegExp(n) })
          .closest('li')!;
      expect(row('Prettier: TypeScript').textContent).toMatch(/300 kB.*1,0 MB en disco.*Parcial/);
      expect(row('Prettier: CSS').textContent).toMatch(/70 kB.*260 kB en disco.*Guardado/);
      expect(row('SVGO').textContent).toMatch(/118 kB.*565 kB en disco.*No guardado/);
      expect(row('SVGO').textContent).toContain('SVG Optimizer');
    });

    it('de inicio marca lo ya guardado y no hay nada que aplicar', async () => {
      const { d } = await open();
      expect(box(d, /CSS/).checked).toBe(true);
      expect(box(d, /TypeScript/).checked).toBe(false);
      expect(box(d, /SVGO/).checked).toBe(false);
      expect(within(d).getByText(/Sin cambios pendientes. Elegido: 70 kB de descarga, 260 kB en disco./)).toBeTruthy();
      expect((within(d).getByRole('button', { name: 'Aplicar' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('al marcar y desmarcar resume qué se descargará y qué se quitará (sin quitar lo compartido)', async () => {
      const { d, user } = await open();
      await user.click(box(d, /SVGO/));
      expect(within(d).getByText('Se descargarán 1 archivo(s) (≈ 118 kB).')).toBeTruthy();
      await user.click(box(d, /SVGO/)); // vuelve al estado inicial
      await user.click(box(d, /TypeScript/));
      await user.click(box(d, /CSS/));
      // «std» se queda (lo usa TS); solo se quita «css»
      expect(within(d).getByText('Se descargarán 1 archivo(s) (≈ 270 kB). Se quitarán 1 archivo(s) (160 kB en disco).')).toBeTruthy();
      await user.click(box(d, /TypeScript/)); // ya nadie usa «std»: se quitan los dos
      expect(within(d).getByText('Se quitarán 2 archivo(s) (260 kB en disco).')).toBeTruthy();
    });

    it('«Aplicar» manda exactamente lo marcado, muestra el resultado y se vuelve a derivar del estado real', async () => {
      const setPackages = vi.fn(async (_ids: string[], on: (p: { done: number; total: number; failed: number }) => void) => {
        on({ done: 1, total: 1, failed: 0 });
        return { done: 1, total: 1, failed: 0, removed: 0, unknown: [] as string[] };
      });
      const { d, user, api } = await open({ setPackages });
      await user.click(box(d, /SVGO/));
      await user.click(within(d).getByRole('button', { name: 'Aplicar' }));
      expect(await within(d).findByText(/Listo\. 1 archivo\(s\) descargados\./)).toBeTruthy();
      expect(setPackages).toHaveBeenCalledTimes(1);
      expect([...setPackages.mock.calls[0][0]].sort()).toEqual(['prettier-css', 'svgo']);
      expect(stored('offline-pins')).toEqual(['prettier-css', 'svgo']);
      expect(api.packagesStatus).toHaveBeenCalledTimes(2); // al activarse y tras aplicar
    });

    it('«Marcar todos» y «Desmarcar todos»', async () => {
      const { d, user } = await open();
      await user.click(within(d).getByRole('button', { name: 'Marcar todos' }));
      expect([/TypeScript/, /CSS/, /SVGO/].every((n) => box(d, n).checked)).toBe(true);
      await user.click(within(d).getByRole('button', { name: 'Desmarcar todos' }));
      expect([/TypeScript/, /CSS/, /SVGO/].some((n) => box(d, n).checked)).toBe(false);
      expect(within(d).getByText(/Se quitarán 2 archivo\(s\)/)).toBeTruthy();
    });

    it('sin conexión no se puede aplicar una descarga, pero sí quitar paquetes', async () => {
      const { d, user } = await open();
      act(() => {
        window.dispatchEvent(new Event('offline'));
      });
      await user.click(box(d, /SVGO/));
      expect((within(d).getByRole('button', { name: 'Aplicar' }) as HTMLButtonElement).disabled).toBe(true);
      await user.click(box(d, /SVGO/));
      await user.click(box(d, /CSS/)); // quitar CSS: solo borra, no necesita red
      expect((within(d).getByRole('button', { name: 'Aplicar' }) as HTMLButtonElement).disabled).toBe(false);
      act(() => {
        window.dispatchEvent(new Event('online'));
      });
    });

    it('informa de los archivos que no se pudieron descargar', async () => {
      const { d, user } = await open({ setPackages: vi.fn(async () => ({ done: 1, total: 1, failed: 1, removed: 0, unknown: [] })) });
      await user.click(box(d, /SVGO/));
      await user.click(within(d).getByRole('button', { name: 'Aplicar' }));
      expect((await within(d).findByRole('alert')).textContent).toContain('1 archivo(s) no se pudieron descargar.');
    });

    it('mientras se aplica, las casillas y los botones se bloquean y hay progreso', async () => {
      let finish!: () => void;
      const setPackages = vi.fn(
        (_ids: string[], on: (p: { done: number; total: number; failed: number }) => void) =>
          new Promise<{ done: number; total: number; failed: number; removed: number; unknown: string[] }>((resolve) => {
            on({ done: 0, total: 1, failed: 0 });
            finish = () => resolve({ done: 1, total: 1, failed: 0, removed: 0, unknown: [] });
          }),
      );
      const { d, user } = await open({ setPackages });
      await user.click(box(d, /SVGO/));
      await user.click(within(d).getByRole('button', { name: 'Aplicar' }));
      expect(await within(d).findByRole('progressbar', { name: 'Progreso de los paquetes' })).toBeTruthy();
      expect(box(d, /SVGO/).matches(':disabled')).toBe(true); // bloqueada por el fieldset
      expect(within(d).getByRole('button', { name: 'Aplicando…' })).toBeTruthy();
      await act(async () => finish());
      await within(d).findByText(/Listo\./);
      expect(box(d, /SVGO/).matches(':disabled')).toBe(false);
    });

    it('«Borrar todos mis datos» también olvida los paquetes fijados', async () => {
      const { d, user } = await open();
      await user.click(box(d, /SVGO/));
      await user.click(within(d).getByRole('button', { name: 'Aplicar' }));
      await waitFor(() => expect(stored('offline-pins')).toEqual(['prettier-css', 'svgo']));
      await user.click(within(d).getByRole('button', { name: 'Borrar todos mis datos' }));
      await user.click(within(d).getByRole('button', { name: '¿Seguro? Pulsa de nuevo' }));
      await waitFor(() => expect(stored('offline-pins')).toBeNull());
    });

    it('sin paquetes (build antiguo) no muestra la sección y el botón de preparar todo sigue ahí', async () => {
      const { api, ref } = fakePwa();
      const user = setup({ pwaApi: api, pwaEnabled: true });
      await waitFor(() => expect(ref.cb).toBeTruthy());
      act(() => ref.cb!.onControlled());
      await key(user, ',');
      const d = dlg('Ajustes y ayuda');
      await within(d).findByRole('button', { name: 'Preparar todo para usar sin conexión' });
      expect(within(d).queryByText('Paquetes opcionales')).toBeNull();
    });
  });

  it('explica cuando el navegador no lo permite o aún no está activo', async () => {
    const user = setup({ pwaApi: fakePwa({ supported: () => false }).api, pwaEnabled: true });
    await key(user, ',');
    expect(within(dlg('Ajustes y ayuda')).getByText(/no permite el modo sin conexión/)).toBeTruthy();
    cleanup();
    const user2 = setup({ pwaApi: fakePwa().api, pwaEnabled: true });
    await key(user2, ',');
    expect(within(dlg('Ajustes y ayuda')).getByText(/Aún no está activo/)).toBeTruthy();
  });
});

describe('navegación por URL y accesibilidad', () => {
  it('abre la herramienta indicada en el hash y reacciona a cambios', async () => {
    window.location.hash = '#base64';
    setup();
    expect(tool('Base64 Encoder / Decoder')).toBeTruthy();
    act(() => {
      window.location.hash = '#jwt';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await waitFor(() => expect(tool('JWT Decoder / Inspector')).toBeTruthy());
    act(() => {
      window.location.hash = '#no-existe';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(tool('JWT Decoder / Inspector')).toBeTruthy();
  });
  it('seleccionar una tarjeta actualiza el hash', async () => {
    const user = setup();
    await user.click(within(document.querySelector('.catalog') as HTMLElement).getByRole('button', { name: /UUID Generator/ }));
    expect(window.location.hash).toBe('#uuid');
    expect(tool('UUID Generator')).toBeTruthy();
  });
  it('los diálogos tienen nombre, aria-modal y atrapan el foco', async () => {
    const user = setup();
    await key(user, ',');
    const d = dlg('Ajustes y ayuda');
    expect(d.getAttribute('aria-modal')).toBe('true');
    const focusables = [...d.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled])')];
    focusables[focusables.length - 1].focus();
    await key(user, '{Tab}');
    expect(document.activeElement).toBe(focusables[0]);
    await key(user, '{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(focusables[focusables.length - 1]);
    expect(within(d).getByRole('button', { name: 'Cerrar' })).toBeTruthy();
  });
  it('el clic en el fondo cierra el diálogo y el foco vuelve al origen', async () => {
    const user = setup();
    const opener = screen.getByRole('button', { name: 'Ajustes y ayuda' });
    await user.click(opener);
    expect(dlg('Ajustes y ayuda')).toBeTruthy();
    await user.pointer({ keys: '[MouseLeft]', target: document.querySelector('.modal-backdrop')! });
    await waitFor(() => expect(queryDlg('Ajustes y ayuda')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
  it('los botones principales tienen nombre accesible', () => {
    setup();
    for (const n of ['Historial y snippets', 'Ajustes y ayuda', 'Cambiar tema', 'Abrir menú'])
      expect(screen.getByRole('button', { name: n })).toBeTruthy();
    // el buscador: su nombre contiene el texto visible (WCAG 2.5.3) y sigue teniendo nombre cuando el texto se oculta en móvil
    const search = screen.getByRole('button', { name: /^Buscar herramientas… / });
    expect(search.textContent).toContain('Buscar herramientas…');
    expect(search.getAttribute('aria-label')).toContain('Buscar herramientas…');
    expect(screen.getByRole('region', { name: 'Avisos' })).toBeTruthy();
  });

  it('la zona de resultado se puede enfocar con el teclado y tiene nombre (WCAG 2.1.1)', async () => {
    setup();
    const ws = await waitFor(() => tool(JSON_TOOL));
    const pre = within(ws).getByRole('region', { name: 'Resultado' });
    expect(pre.tagName).toBe('PRE');
    expect(pre.getAttribute('tabindex')).toBe('0');
  });

  it('el menú lateral (móvil) se cierra con Escape y no hace nada si está cerrado', async () => {
    const user = userEvent.setup();
    setup();
    const side = () => document.querySelector('aside.sidebar')!;
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(side().className).not.toMatch(/\bshow\b/);
    await user.click(screen.getByRole('button', { name: 'Abrir menú' }));
    expect(side().className).toMatch(/\bshow\b/);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(side().className).not.toMatch(/\bshow\b/));
  });
});
