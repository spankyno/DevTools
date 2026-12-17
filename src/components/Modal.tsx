import { useEffect, useId, useRef, type KeyboardEvent as RKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { tr } from '../i18n/core';

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

const visible = (el: HTMLElement) => {
  if (el.closest('[hidden]')) return false;
  const st = getComputedStyle(el);
  return st.display !== 'none' && st.visibility !== 'hidden';
};

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  className?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  hideHeader?: boolean;
};

/** Diálogo accesible: role=dialog, Esc para cerrar, foco atrapado y devuelto al cerrar. */
export default function Modal({ open, onClose, title, children, wide, className = '', initialFocus, hideHeader }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const downOnBackdrop = useRef(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (el) (initialFocus?.current ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    return () => {
      if (prev && document.contains(prev)) prev.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const onKeyDown = (e: RKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    const first = items[0],
      last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  // Se cierra con un clic completo sobre el fondo (pulsar y soltar), no al arrastrar desde dentro, y después de que el navegador mueva el foco.
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose();
        downOnBackdrop.current = false;
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`modal ${wide ? 'wide' : ''} ${className}`}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className={hideHeader ? 'modal-head sr-only' : 'modal-head'}>
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tr('Cerrar')}>
            <X size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
