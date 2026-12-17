import { tr } from '../i18n/core';
export type Command =
  'palette' | 'run' | 'help' | 'search' | 'favorite' | 'library' | 'snippets' | 'theme' | 'copy' | 'export' | 'paste' | 'settings';
export type Shortcut = { command: Command; keys: string; label: string; scope: 'global' | 'idle' | 'workspace' };

/** Única fuente de verdad: se usa para detectar las teclas y para mostrar la ayuda. */
export const SHORTCUTS: Shortcut[] = [
  { command: 'palette', keys: 'Mod+K', label: tr('Búsqueda rápida de herramientas'), scope: 'global' },
  { command: 'run', keys: 'Mod+Enter', label: tr('Ejecutar la herramienta actual'), scope: 'workspace' },
  { command: 'help', keys: '?', label: tr('Ayuda y atajos'), scope: 'idle' },
  { command: 'search', keys: '/', label: tr('Ir al buscador del explorador'), scope: 'idle' },
  { command: 'favorite', keys: 'F', label: tr('Marcar o quitar favorita'), scope: 'idle' },
  { command: 'library', keys: 'H', label: tr('Abrir el historial'), scope: 'idle' },
  { command: 'snippets', keys: 'S', label: tr('Abrir los snippets'), scope: 'idle' },
  { command: 'copy', keys: 'C', label: tr('Copiar el resultado'), scope: 'idle' },
  { command: 'export', keys: 'E', label: tr('Exportar el resultado'), scope: 'idle' },
  { command: 'paste', keys: 'V', label: tr('Pegar del portapapeles y sugerir herramienta'), scope: 'idle' },
  { command: 'theme', keys: 'T', label: tr('Cambiar de tema'), scope: 'idle' },
  { command: 'settings', keys: ',', label: tr('Ajustes y privacidad'), scope: 'idle' },
];

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'range', 'image']);
export function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has(((el as HTMLInputElement).type || 'text').toLowerCase());
}

export type KeyInfo = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target: EventTarget | null;
  repeat?: boolean;
  isComposing?: boolean;
};

/** Traduce un evento de teclado a un comando. Las teclas sueltas solo funcionan si no se está escribiendo. */
export function matchShortcut(e: KeyInfo): Command | null {
  if (e.isComposing) return null;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (mod && !e.altKey && !e.shiftKey && k.toLowerCase() === 'k') return 'palette';
  if (mod && !e.altKey && k === 'Enter') return 'run';
  if (mod || e.altKey || e.repeat) return null;
  if (isEditable(e.target)) return null;
  if (k === '?') return 'help';
  if (e.shiftKey) return null;
  switch (k) {
    case '/':
      return 'search';
    case ',':
      return 'settings';
    case 'f':
    case 'F':
      return 'favorite';
    case 'h':
    case 'H':
      return 'library';
    case 's':
    case 'S':
      return 'snippets';
    case 'c':
    case 'C':
      return 'copy';
    case 'e':
    case 'E':
      return 'export';
    case 'v':
    case 'V':
      return 'paste';
    case 't':
    case 'T':
      return 'theme';
    default:
      return null;
  }
}

export const isMacPlatform = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
export const formatKeys = (keys: string, mac = isMacPlatform()): string =>
  keys.replace('Mod', mac ? '⌘' : 'Ctrl').replace('+', mac ? '' : '+');
