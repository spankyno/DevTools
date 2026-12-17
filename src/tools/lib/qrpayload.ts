import { tr } from '../../i18n/core';
const wifiEsc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
export type QrOpts = { type: string; wifiSec?: string; hidden?: boolean };

/** Construye el texto que se codifica en el QR según el tipo (formatos estándar de lectores móviles). */
export function qrPayload(input: string, extra: string, o: QrOpts): string {
  const t = input.trim();
  if (!t) throw new Error(tr('Escribe el contenido del código QR.'));
  switch (o.type) {
    case 'wifi': {
      const sec = o.wifiSec ?? 'WPA';
      return `WIFI:T:${sec};S:${wifiEsc(t)};${sec === 'nopass' ? '' : `P:${wifiEsc(extra)};`}${o.hidden ? 'H:true;' : ''};`;
    }
    case 'email':
      return `mailto:${t}`;
    case 'tel':
      return `tel:${t.replace(/[\s()-]/g, '')}`;
    case 'sms':
      return `SMSTO:${t.replace(/[\s()-]/g, '')}:${extra}`;
    default:
      return input;
  }
}
