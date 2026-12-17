import { tr } from '../i18n/core';
export type ReadResult = { ok: true; text: string } | { ok: false; reason: 'unsupported' | 'denied' | 'empty' | 'error' };

/** Lee el portapapeles SOLO cuando el usuario lo pide (el navegador además pide permiso). */
export async function readClipboardText(): Promise<ReadResult> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) return { ok: false, reason: 'unsupported' };
  try {
    const text = await navigator.clipboard.readText();
    return text ? { ok: true, text } : { ok: false, reason: 'empty' };
  } catch (e) {
    return {
      ok: false,
      reason:
        (e as { name?: string })?.name === 'NotAllowedError' || (e as { name?: string })?.name === 'SecurityError' ? 'denied' : 'error',
    };
  }
}

export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* se intenta el método antiguo */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export type CopyKind = 'result' | 'markdown' | 'jsonString' | 'input';
export const READ_MESSAGES: Record<Exclude<ReadResult, { ok: true }>['reason'], string> = {
  unsupported: tr('Tu navegador no permite leer el portapapeles desde aquí. Pega con Ctrl+V en el campo.'),
  denied: tr('No hay permiso para leer el portapapeles. Pega con Ctrl+V en el campo o permite el acceso al sitio.'),
  empty: tr('El portapapeles está vacío o no contiene texto.'),
  error: tr('No se pudo leer el portapapeles.'),
};

export function codeLang(toolId: string): string {
  if (/^(json|jsonpath|json-|csv|package-inspector)/.test(toolId) && toolId !== 'csv') return 'json';
  if (toolId === 'csv') return 'csv';
  if (/^yaml/.test(toolId)) return 'yaml';
  if (/^xml/.test(toolId)) return 'xml';
  if (/^(sql|insert-gen|create-table|sql-data-gen)/.test(toolId)) return 'sql';
  if (/^(html|preview|meta-tags|html-validator)/.test(toolId)) return 'html';
  if (/^(css|gradient|box-shadow|border-radius|flexbox|grid)/.test(toolId)) return 'css';
  if (/^(js-|code-format|js-playground)/.test(toolId)) return 'js';
  if (/^(svg)/.test(toolId)) return 'svg';
  if (/^(markdown|readme-gen|changelog-gen)/.test(toolId)) return 'md';
  if (/^(git-diff|text-diff)/.test(toolId)) return 'diff';
  if (/^(gitignore|git-)/.test(toolId)) return 'bash';
  return '';
}

export function formatCopy(kind: CopyKind, text: string, toolId: string): string {
  if (kind === 'jsonString') return JSON.stringify(text);
  if (kind === 'markdown') {
    const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    return `${fence}${codeLang(toolId)}\n${text.replace(/\n$/, '')}\n${fence}`;
  }
  return text;
}
