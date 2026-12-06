import { useCallback, useRef, useState } from 'react';

export type Toast = {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  action?: { label: string; run: () => void };
  sticky?: boolean;
};
export type PushOptions = { kind?: Toast['kind']; action?: Toast['action']; sticky?: boolean; ttl?: number };

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (message: string, o: PushOptions = {}) => {
      const id = ++idRef.current;
      const kind = o.kind ?? 'info';
      setToasts((t) => [...t.slice(-3), { id, kind, message, action: o.action, sticky: o.sticky }]);
      if (!o.sticky) setTimeout(() => dismiss(id), o.ttl ?? (kind === 'error' ? 7000 : 3500));
      return id;
    },
    [dismiss],
  );
  return { toasts, push, dismiss };
}
export type Notify = ReturnType<typeof useToasts>['push'];
