import { useEffect, useId, useRef, useState, type KeyboardEvent as RKeyboardEvent, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export type MenuItem = { label: string; onSelect: () => void; disabled?: boolean; hint?: string };
type Props = { label: ReactNode; items: MenuItem[]; disabled?: boolean; ariaLabel?: string; className?: string; align?: 'left' | 'right' };

/** Botón con menú desplegable accesible (flechas, Inicio/Fin, Esc, Enter/Espacio). */
export default function MenuButton({ label, items, disabled, ariaLabel, className = 'subtle', align = 'right' }: Props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const focusItem = (i: number) => {
    const enabled = refs.current.map((el, k) => ({ el, k })).filter((x) => x.el && !x.el.disabled);
    if (!enabled.length) return;
    enabled[((i % enabled.length) + enabled.length) % enabled.length].el!.focus();
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };
  const current = () => refs.current.findIndex((el) => el === document.activeElement);

  const onBtnKey = (e: RKeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setTimeout(() => focusItem(e.key === 'ArrowUp' ? -1 : 0), 0);
    }
  };
  const onMenuKey = (e: RKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') close(false);
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusItem(current() + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusItem(current() - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusItem(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusItem(-1);
    }
  };

  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        ref={btn}
        type="button"
        className={className}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onBtnKey}
      >
        {label} <ChevronDown size={13} />
      </button>
      {open && (
        <div id={id} role="menu" className={`menu ${align}`} onKeyDown={onMenuKey}>
          {items.map((it, i) => (
            <button
              key={it.label}
              ref={(el) => {
                refs.current[i] = el;
              }}
              role="menuitem"
              type="button"
              className="menu-item"
              disabled={it.disabled}
              title={it.hint}
              onClick={() => {
                close();
                it.onSelect();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
