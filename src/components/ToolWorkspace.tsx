import { forwardRef, useEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Check, ClipboardPaste, Copy, Download, Play, RotateCcw, Sparkles, Square, Upload } from 'lucide-react';
import type { FileResult, OptionValue, Opts, RunCtx, ToolDef } from '../tools/types';
import { buildExport, exportItems, type ExportId } from '../lib/export';
import { formatCopy, READ_MESSAGES, readClipboardText, writeClipboardText, type CopyKind } from '../lib/clipboard';
import { friendlyError } from '../lib/errors';
import type { Notify } from '../hooks/useToasts';
import OptionsBar from './OptionsBar';
import ToolHead from './ToolHead';
import JsonTree from './JsonTree';
import SandboxFrame from './SandboxFrame';
import MenuButton from './Menu';
import { tr } from '../i18n/core';

export type Initial = { input: string; extra: string; opts?: Opts };
export type SaveReason = 'ok' | 'sensitive-tool' | 'secret' | 'empty-name' | 'too-big' | 'limit';
type Props = {
  tool: ToolDef;
  favorite: boolean;
  onToggleFavorite: () => void;
  initial?: Initial;
  sensitive: boolean;
  notify: Notify;
  onRan: (rec: { input: string; extra: string; opts: Opts }) => void;
  onSaveSnippet: (d: { name: string; input: string; extra: string; opts: Opts }) => SaveReason;
};

const defaultsOf = (t: ToolDef): Opts => Object.fromEntries((t.options ?? []).map((o) => [o.id, o.default]));
const SAVE_MESSAGES: Record<Exclude<SaveReason, 'ok'>, string> = {
  'sensitive-tool': tr('Las herramientas de seguridad no permiten guardar snippets: manejan credenciales.'),
  secret: tr('El contenido parece incluir credenciales o claves, así que no se ha guardado. Quítalas e inténtalo de nuevo.'),
  'empty-name': tr('Escribe un nombre para el snippet.'),
  'too-big': tr('El contenido es demasiado grande para guardarlo como snippet.'),
  limit: tr('Has alcanzado el máximo de snippets. Borra alguno para guardar más.'),
};
// Se monta con key={tool.id:nonce}: al cambiar de herramienta o restaurar algo, el estado se reinicia solo.
const ToolWorkspace = forwardRef<HTMLElement, Props>(function ToolWorkspace(
  { tool, favorite, onToggleFavorite, initial, sensitive, notify, onRan, onSaveSnippet },
  ref,
) {
  const [input, setInput] = useState(initial?.input ?? tool.sample);
  const [extra, setExtra] = useState(initial?.extra ?? tool.secondSample ?? '');
  const [opts, setOpts] = useState<Opts>(() => ({ ...defaultsOf(tool), ...(initial?.opts ?? {}) }));
  const [output, setOutput] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [files, setFiles] = useState<{ name: string; blob: Blob }[]>([]);
  const [saving, setSaving] = useState(false);
  const [snipName, setSnipName] = useState('');
  const [snipError, setSnipError] = useState('');
  const runId = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const latest = useRef<Record<string, () => void>>({});

  async function exec(job: (ctx: RunCtx) => string | FileResult | Promise<string | FileResult>): Promise<boolean> {
    const id = ++runId.current;
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    try {
      // «Cancelar» libera la interfaz al instante aunque la herramienta no atienda la señal (su resultado tardío se ignora por runId).
      const aborted = new Promise<never>((_, reject) => {
        const cancelled = Object.assign(new Error(tr('Ejecución cancelada.')), { name: 'CancelledError' });
        if (ac.signal.aborted) reject(cancelled);
        else ac.signal.addEventListener('abort', () => reject(cancelled), { once: true });
      });
      aborted.catch(() => undefined); // si nadie llega a esperarla, no es un rechazo sin atender
      const res = await Promise.race([Promise.resolve().then(() => job({ signal: ac.signal })), aborted]);
      const out = typeof res === 'string' ? res : res.text;
      if (id === runId.current) {
        setOutput(out);
        setError(false);
        setFiles(typeof res === 'string' ? [] : (res.files ?? []));
      }
      return true;
    } catch (e) {
      if (id === runId.current) {
        // «Cancelar» no es un error: se cierra el Worker y se avisa con un texto neutro.
        const cancelled = (e as Error)?.name === 'CancelledError';
        setOutput(cancelled ? tr('Ejecución cancelada.') : 'Error: ' + friendlyError(e));
        setError(!cancelled);
        setFiles([]);
      }
      return false;
    } finally {
      if (id === runId.current) {
        setBusy(false);
        abortRef.current = null;
      }
    }
  }

  const cancel = () => abortRef.current?.abort();
  // Al cambiar de herramienta o cerrar la página, lo que siga en marcha en un Worker se cancela.
  useEffect(
    () => () => {
      runId.current++; // el resultado de lo que se cancele al desmontar ya no se pinta
      abortRef.current?.abort();
    },
    [],
  );

  // Herramientas «en vivo» (p. ej. Unix Time Now): se actualizan solas mientras están abiertas.
  useEffect(() => {
    if (!tool.live) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await tool.run(input, extra, opts);
        if (alive) {
          setOutput(typeof r === 'string' ? r : r.text);
          setError(false);
        }
      } catch {
        /* se ignora en bucle */
      }
    };
    tick();
    const id = setInterval(tick, tool.live);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tool, input, extra, opts]);

  const run = async () => {
    if (busy) return;
    const rec = { input, extra, opts };
    if (await exec((ctx) => tool.run(input, extra, opts, ctx))) onRan(rec);
  };
  const onFile = (f?: File) => {
    if (f && tool.runFile) exec(() => tool.runFile!(f, opts));
    if (fileRef.current) fileRef.current.value = '';
  };
  const reset = () => {
    setInput(tool.sample);
    setExtra(tool.secondSample ?? '');
    setOpts(defaultsOf(tool));
    setOutput('');
    setError(false);
    setFiles([]);
  };

  function save(blob: Blob, name: string) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copyAs(kind: CopyKind) {
    const text = kind === 'input' ? input : output;
    if (!text) {
      notify(tr('No hay nada que copiar todavía.'));
      return;
    }
    if (await writeClipboardText(formatCopy(kind, text, tool.id))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
      notify(kind === 'result' ? tr('Resultado copiado') : tr('Copiado'), { kind: 'success', ttl: 1800 });
    } else notify(tr('No se pudo copiar al portapapeles.'), { kind: 'error' });
  }
  async function exportAs(id: ExportId) {
    if (!output || error) {
      notify(tr('No hay un resultado que exportar.'));
      return;
    }
    try {
      const r = await buildExport(id, { tool, output, input, extra, opts });
      save(new Blob([r.text], { type: r.mime }), r.name);
      notify(tr('Exportado: {0}', r.name), { kind: 'success' });
    } catch (e) {
      notify((e as Error).message, { kind: 'error' });
    }
  }
  async function paste(target: 'input' | 'extra') {
    const r = await readClipboardText();
    if (!r.ok) {
      notify(READ_MESSAGES[r.reason], { kind: r.reason === 'empty' ? 'info' : 'error' });
      return;
    }
    (target === 'input' ? setInput : setExtra)(r.text);
    notify(tr('Pegado desde el portapapeles'), { ttl: 1800 });
  }
  function submitSnippet() {
    const r = onSaveSnippet({ name: snipName, input, extra, opts });
    if (r === 'ok') {
      setSaving(false);
      setSnipName('');
      setSnipError('');
    } else setSnipError(SAVE_MESSAGES[r]);
  }

  latest.current = { run, copy: () => copyAs('result'), export: () => exportAs('native') };
  useEffect(() => {
    const h = (e: Event) => latest.current[(e as CustomEvent<string>).detail]?.();
    window.addEventListener('dt:command', h);
    return () => window.removeEventListener('dt:command', h);
  }, []);

  const showResult = output && !error;
  const items = exportItems(tool, output, sensitive);
  const hasOutput = !!output && !error;
  return (
    <section className="workspace" ref={ref} aria-label={tool.name}>
      <ToolHead tool={tool} sensitive={sensitive} favorite={favorite} onToggleFavorite={onToggleFavorite} />

      <div className="editor-grid">
        <div className="panel">
          <div className="panel-head">
            <div>
              <i className="panel-dot purple" /> {tool.noInput ? tr('OPCIONES') : tr('ENTRADA')}
            </div>
            <div className="head-actions">
              {!tool.noInput && (
                <button className="subtle" onClick={() => paste('input')} aria-label={tr('Pegar del portapapeles en la entrada')}>
                  <ClipboardPaste size={14} /> {tr('Pegar')}
                </button>
              )}
              <button className="subtle" onClick={reset}>
                <RotateCcw size={14} /> {tr('Restablecer')}
              </button>
            </div>
          </div>
          {tool.options && (
            <OptionsBar
              options={tool.options}
              values={opts}
              onChange={(id: string, v: OptionValue) => setOpts((p) => ({ ...p, [id]: v }))}
            />
          )}
          {!tool.noInput && tool.inputLabel && <div className="second-label">{tool.inputLabel}</div>}
          {!tool.noInput && (
            <textarea
              spellCheck={false}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={tr('Escribe o pega aquí...')}
              aria-label={tool.inputLabel ?? tr('Entrada')}
            />
          )}
          {tool.secondLabel && (
            <>
              <div className="second-label">
                <span>{tool.secondLabel}</span>
                <button className="paste-link" onClick={() => paste('extra')} aria-label={tr('Pegar del portapapeles en el segundo campo')}>
                  <ClipboardPaste size={12} /> {tr('Pegar')}
                </button>
              </div>
              <textarea
                className="second-area"
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                spellCheck={false}
                aria-label={tool.secondLabel}
              />
            </>
          )}
          {tool.hint && <div className="hint">{tool.hint}</div>}
          {saving && (
            <form
              className="snippet-form"
              onSubmit={(e) => {
                e.preventDefault();
                submitSnippet();
              }}
            >
              <label>
                {tr('Nombre del snippet')}{' '}
                <input
                  autoFocus
                  value={snipName}
                  maxLength={80}
                  onChange={(e) => setSnipName(e.target.value)}
                  placeholder={`${tool.name} – ${(input.split('\n').find((l) => l.trim()) ?? tool.name).slice(0, 30)}`}
                />
              </label>
              <button type="submit" className="subtle">
                {tr('Guardar')}
              </button>
              <button
                type="button"
                className="subtle"
                onClick={() => {
                  setSaving(false);
                  setSnipError('');
                }}
              >
                {tr('Cancelar')}
              </button>
              {snipError && (
                <p className="snippet-err" role="alert">
                  {snipError}
                </p>
              )}
            </form>
          )}
          <div className="panel-foot">
            <span>{tool.noInput ? '' : tr('{0} caracteres', input.length)}</span>
            <div className="foot-actions">
              {tool.fileInput && (
                <>
                  <input ref={fileRef} type="file" hidden accept={tool.fileInput.accept} onChange={(e) => onFile(e.target.files?.[0])} />
                  <button className="subtle" onClick={() => fileRef.current?.click()}>
                    <Upload size={14} /> {tool.fileInput.label}
                  </button>
                </>
              )}
              <button
                className="subtle"
                disabled={sensitive}
                title={
                  sensitive
                    ? tr('Las herramientas de seguridad no permiten guardar snippets')
                    : tr('Guardar esta entrada y sus opciones como snippet')
                }
                onClick={() => {
                  setSaving((s) => !s);
                  setSnipError('');
                }}
              >
                <Bookmark size={14} /> {tr('Guardar snippet')}
              </button>
              {busy && tool.cancelable && (
                <button className="btn" onClick={cancel} title={tr('Detiene la ejecución en segundo plano')}>
                  <Square size={13} fill="currentColor" /> {tr('Cancelar')}
                </button>
              )}
              <button className="run-btn" onClick={run} disabled={busy} aria-keyshortcuts="Control+Enter Meta+Enter">
                <Play size={14} fill="currentColor" />{' '}
                {busy ? tr('Procesando…') : (tool.runLabel ?? (tool.noInput ? tr('Generar') : tr('Ejecutar herramienta')))}{' '}
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>

        <div className="panel output-panel">
          <div className="panel-head">
            <div>
              <i className="panel-dot green" /> {tr('RESULTADO')}
            </div>
            <div className="output-actions">
              <button className="subtle" disabled={!output} onClick={() => copyAs('result')}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? tr('Copiado') : tr('Copiar')}
              </button>
              <MenuButton
                label={tr('Copiar como')}
                ariaLabel={tr('Copiar como…')}
                disabled={!output && !input}
                items={[
                  { label: tr('Bloque de código Markdown'), onSelect: () => copyAs('markdown'), disabled: !hasOutput },
                  { label: tr('Cadena JSON (con escapes)'), onSelect: () => copyAs('jsonString'), disabled: !output },
                  { label: tr('La entrada'), onSelect: () => copyAs('input'), disabled: !input },
                ]}
              />
              <MenuButton
                label={
                  <>
                    <Download size={14} /> {tr('Exportar')}
                  </>
                }
                ariaLabel={tr('Exportar resultado')}
                disabled={!hasOutput}
                items={items.map((i) => ({ label: i.label, onSelect: () => exportAs(i.id) }))}
              />
            </div>
          </div>
          {files.length > 0 && (
            <div className="downloads">
              {files.map((f) => (
                <button key={f.name} className="subtle" onClick={() => save(f.blob, f.name)}>
                  <Download size={14} /> {tr('Descargar')} {f.name}
                </button>
              ))}
            </div>
          )}
          {showResult && tool.view === 'html' ? (
            <iframe title={tr('Vista previa')} sandbox="" srcDoc={output} />
          ) : showResult && tool.view === 'sandbox' ? (
            <SandboxFrame html={output} />
          ) : showResult && tool.view === 'tree' ? (
            <JsonTree text={output} />
          ) : (
            <pre
              className={output ? (error ? 'result error' : 'result') : 'empty-result'}
              // zona con scroll: debe poder enfocarse con el teclado para desplazarla (WCAG 2.1.1)
              tabIndex={0}
              role="region"
              aria-label={tr('Resultado')}
            >
              {output || tr('El resultado aparecerá aquí cuando ejecutes la herramienta.')}
            </pre>
          )}
          {showResult && tool.preview && (
            <iframe className="preview-frame" title={tr('Vista previa')} sandbox="" srcDoc={tool.preview(output, input, extra, opts)} />
          )}
          <div className="panel-foot">
            <span>
              {output.length} {tr('caracteres')}
            </span>
            <span className={'ready' + (error ? ' bad' : '')}>
              <i /> {error ? tr('ERROR') : tr('LISTO')}
            </span>
          </div>
        </div>
      </div>

      <div className="tip">
        <Sparkles size={16} />
        <span>
          <b>Consejo:</b> {tool.tip ?? tr('Tus datos se procesan en el navegador siempre que la función lo permita.')}
        </span>
      </div>
    </section>
  );
});
export default ToolWorkspace;
