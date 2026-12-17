import { useRef } from 'react';
import { tr } from '../i18n/core';

/**
 * Ejecuta un documento HTML con scripts (JavaScript Playground) en un iframe aislado.
 *
 * No se usa `srcdoc`: un iframe `srcdoc` hereda la CSP de la página, y la CSP estricta de la app (sin scripts inline)
 * impediría ejecutar el código. En su lugar se carga una página estática propia (`public/sandbox/run*.htm`) con su
 * propia cabecera CSP (ver `public/_headers`) y se le envía el documento por `postMessage`.
 *
 * El aislamiento (origen opaco: sin acceso a la app ni a su almacenamiento) lo da la directiva `sandbox` de esa cabecera y
 * NO el atributo `sandbox` del iframe: Chromium no pasa por el service worker las navegaciones de un iframe con ese atributo,
 * y sin conexión la página no cargaría. La propia página comprueba que está aislada y, si no, se niega a ejecutar el código.
 */
const NETWORK_CSP = /http-equiv="Content-Security-Policy" content="default-src \*/;

// Hash sencillo (FNV-1a) para remontar el iframe cuando cambia el documento: el runner solo acepta un mensaje.
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};

export default function SandboxFrame({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  // La variante con red se elige según lo que declara el propio documento (su <meta> CSP), no según las opciones actuales.
  const page = NETWORK_CSP.test(html) ? 'run-net' : 'run';
  return (
    <iframe
      key={html.length + ':' + hash(html)}
      ref={ref}
      title={tr('Ejecución aislada')}
      src={`${import.meta.env.BASE_URL}sandbox/${page}.htm`}
      // '*' es necesario: el origen de un iframe aislado es opaco («null»). El contenido es el propio código del usuario.
      onLoad={() => ref.current?.contentWindow?.postMessage({ type: 'dt-sandbox', html }, '*')}
    />
  );
}
