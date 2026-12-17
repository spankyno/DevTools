import { containsSecret } from '../lib/privacy';
import type { Suggestion } from '../lib/detect';
import Modal from './Modal';
import { tr } from '../i18n/core';

type Props = {
  open: boolean;
  onClose: () => void;
  text: string;
  suggestions: Suggestion[];
  nameOf: (id: string) => string;
  onPick: (toolId: string) => void;
};

export default function SuggestDialog({ open, onClose, text, suggestions, nameOf, onPick }: Props) {
  const secret = containsSecret(text);
  const one = text.replace(/\s+/g, ' ').trim();
  const preview = secret ? tr('(oculto: parece contener credenciales)') : one.length > 120 ? one.slice(0, 119) + '…' : one;
  return (
    <Modal open={open} onClose={onClose} title={tr('Contenido del portapapeles')}>
      <p className="lib-note">{tr('Leído del portapapeles solo porque lo has pedido. No se guarda ni se envía a ningún sitio.')}</p>
      <blockquote className="clip-preview" aria-label={tr('Vista previa')}>
        {preview}{' '}
        <small>
          ({text.length} {tr('caracteres)')}
        </small>
      </blockquote>
      <h3 className="lib-day">{tr('Abrir con…')}</h3>
      <ul className="lib-list suggest-list">
        {suggestions.map((s) => (
          <li key={s.toolId} className="lib-row">
            <button className="lib-main" onClick={() => onPick(s.toolId)}>
              <b>{nameOf(s.toolId)}</b>
              <span>{s.reason}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
