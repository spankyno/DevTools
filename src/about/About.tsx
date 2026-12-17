import { useEffect, useRef } from 'react';
import { Cpu, Globe, Keyboard, Languages, Moon, Package, Search, Sparkles, WifiOff } from 'lucide-react';
import SiteFooter from '../components/SiteFooter';
import SiteHeader from '../components/SiteHeader';
import { tr } from '../i18n/core';
import { useSiteTheme } from '../site/useSiteTheme';
import { TOOL_INDEX } from '../tools/index.generated';
import { CATEGORY_ORDER } from '../tools/types';
import './about.css';

const OWN = { rel: 'noopener', referrerPolicy: 'origin' as const, target: '_blank' };

/** Navegadores sin `animation-timeline` (animaciones ligadas al scroll): se emulan con un observador de intersección. */
const supportsScrollTimeline = (): boolean =>
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline: scroll()');

/** Progreso (0–1) de la lectura de la página y del hilo vertical, solo cuando no hay animaciones nativas ligadas al scroll. */
function useScrollFallback(root: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el || supportsScrollTimeline() || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.add('no-sdt');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) (e.target as HTMLElement).classList.add('in');
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
    );
    el.querySelectorAll('.reveal, .story-card, .tl-item').forEach((n) => io.observe(n));
    const timeline = el.querySelector<HTMLElement>('.timeline');
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      el.style.setProperty('--p', String(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0));
      if (timeline) {
        const r = timeline.getBoundingClientRect();
        timeline.style.setProperty('--tp', String(Math.min(1, Math.max(0, (window.innerHeight * 0.55 - r.top) / r.height))));
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      el.classList.remove('no-sdt');
    };
  }, [root]);
}

export default function About() {
  const theme = useSiteTheme();
  const root = useRef<HTMLDivElement>(null);
  useScrollFallback(root);
  useEffect(() => {
    document.title = tr('Acerca de · DevTools Toolbox');
  }, []);

  const total = TOOL_INDEX.length;
  const categories = CATEGORY_ORDER.map((c) => ({ name: c, n: TOOL_INDEX.filter((t) => t.category === c).length })).filter((c) => c.n > 0);

  const what = [
    {
      title: tr('Todo en un mismo sitio'),
      text: tr(
        'Formatea JSON, decodifica un JWT, prueba una expresión regular, genera un hash o convierte colores sin saltar entre pestañas ni páginas llenas de anuncios.',
      ),
    },
    {
      title: tr('Se ejecuta en tu navegador'),
      text: tr(
        'El contenido que procesas se queda en tu dispositivo. Las herramientas pesadas (Prettier, Terser, SVGO o SQLite) trabajan en segundo plano, en Web Workers, para que la interfaz no se bloquee.',
      ),
    },
    {
      title: tr('Ligera desde la primera carga'),
      text: tr(
        'Cada herramienta se descarga solo cuando la abres, así que el catálogo puede crecer sin que la aplicación se vuelva pesada.',
      ),
    },
  ];

  const features = [
    {
      icon: <Search size={20} />,
      title: tr('Paleta de comandos'),
      text: tr('Pulsa Ctrl/⌘ + K y llega a cualquier herramienta o acción sin quitar las manos del teclado.'),
    },
    {
      icon: <Sparkles size={20} />,
      title: tr('Pegar y sugerir'),
      text: tr('Pega un texto y la aplicación detecta qué herramienta encaja: JSON, JWT, Base64, URL…'),
    },
    {
      icon: <Package size={20} />,
      title: tr('Favoritas, historial y snippets'),
      text: tr('Guarda lo que más usas y vuelve a una ejecución anterior. Las herramientas de seguridad nunca se guardan.'),
    },
    {
      icon: <WifiOff size={20} />,
      title: tr('Modo sin conexión'),
      text: tr('Instálala como aplicación web (PWA) y elige qué paquetes descargar para trabajar sin red.'),
    },
    {
      icon: <Moon size={20} />,
      title: tr('Tema claro y oscuro'),
      text: tr('Sigue el tema de tu sistema o elige el que prefieras en Ajustes.'),
    },
    {
      icon: <Languages size={20} />,
      title: tr('Español e inglés'),
      text: tr('Cambia de idioma en Ajustes; la aplicación entera se traduce.'),
    },
    {
      icon: <Keyboard size={20} />,
      title: tr('Pensada para el teclado'),
      text: tr('Atajos para ejecutar, copiar y exportar, y pruebas automáticas de accesibilidad en cada cambio.'),
    },
    {
      icon: <Cpu size={20} />,
      title: tr('Sin servidor propio'),
      text: tr('Es un sitio estático: no hay cuentas, ni base de datos de usuarios, ni nada que mantener por tu parte.'),
    },
  ];

  const stack = [
    {
      tag: tr('Interfaz'),
      title: 'React 19 + TypeScript',
      text: tr('Componentes tipados, iconos de lucide-react y tipografías autoalojadas (DM Sans, Manrope y DM Mono).'),
    },
    {
      tag: tr('Compilación'),
      title: 'Vite',
      text: tr('Una entrada ligera y un trozo de código diferido por cada familia de herramientas y por cada librería pesada.'),
    },
    {
      tag: tr('Segundo plano'),
      title: 'Web Workers + WebAssembly',
      text: tr(
        'Prettier, Terser, SVGO y diff en un Worker; SQLite (sql.js) compilado a WebAssembly, con la base de datos siempre en memoria.',
      ),
    },
    {
      tag: tr('Datos y formatos'),
      title: tr('Librerías especializadas'),
      text: tr(
        'Ajv, yaml, fast-xml-parser, marked, Papa Parse, fflate, qrcode, JsBarcode, sql-formatter y jsonpath-plus, cargadas solo cuando hacen falta.',
      ),
    },
    {
      tag: tr('Sin conexión'),
      title: 'Service Worker + PWA',
      text: tr('Caché propia por versión, actualización controlada por la persona usuaria y paquetes opcionales con su tamaño a la vista.'),
    },
    {
      tag: tr('Calidad'),
      title: 'Vitest, Testing Library, Playwright y axe-core',
      text: tr(
        'Cientos de pruebas unitarias, de interfaz, de cabeceras y de build, más pruebas en navegador real que vigilan la privacidad y la accesibilidad.',
      ),
    },
    {
      tag: tr('Despliegue'),
      title: 'Cloudflare Pages',
      text: tr(
        'Cabeceras de seguridad propias y una política de contenido estricta: ningún script en línea y solo los orígenes imprescindibles.',
      ),
    },
  ];

  return (
    <div ref={root} className={`app site-page about ${theme}`}>
      <div className="about-progress" aria-hidden="true">
        <i />
      </div>
      <SiteHeader />
      <main id="contenido">
        {/* ---------- Portada ---------- */}
        <section className="hero-s" aria-labelledby="about-title">
          <div className="glow glow-a" aria-hidden="true" />
          <div className="hero-s-inner">
            <div className="hero-copy">
              <p className="eyebrow">
                <i /> {tr('ACERCA DE')}
              </p>
              <h1 id="about-title">
                {tr('Herramientas para desarrolladores que')} <em>{tr('respetan tus datos')}</em>
              </h1>
              <p className="lead">
                {tr(
                  'DevTools Toolbox reúne {0} utilidades (JSON, JWT, Base64, regex, hashes, SQL, CSS y mucho más) en una sola aplicación que se ejecuta en tu navegador. Lo que pegas en ellas no se envía a ningún servidor.',
                  total,
                )}
              </p>
              <p className="fine">{tr('La única excepción es el API Tester, que llama solo a la dirección que tú escribes.')}</p>
              <a className="btn-primary" href="/">
                {tr('Abrir las herramientas')} <span aria-hidden="true">→</span>
              </a>
            </div>
            <figure className="hero-figure">
              <picture>
                <source
                  type="image/webp"
                  srcSet="/og-image-480.webp 480w, /og-image-768.webp 768w, /og-image-1200.webp 1200w"
                  sizes="(max-width: 900px) calc(100vw - 40px), 560px"
                />
                <img
                  src="/og-image.png"
                  width={1200}
                  height={630}
                  alt={tr('DevTools Toolbox: más de 120 herramientas para desarrolladores que respetan tu privacidad')}
                  fetchPriority="high"
                  decoding="async"
                />
              </picture>
            </figure>
          </div>
          <a className="scroll-hint" href="#que-es" aria-label={tr('Ir a la siguiente sección')}>
            <span aria-hidden="true" />
          </a>
        </section>

        {/* ---------- Qué es (columna fija + tarjetas) ---------- */}
        <section className="chapter" id="que-es" aria-labelledby="what-title">
          <div className="glow glow-b" aria-hidden="true" />
          <div className="chapter-grid">
            <div className="sticky-col">
              <p className="kicker">01 · {tr('QUÉ ES')}</p>
              <h2 id="what-title">{tr('Una caja de herramientas, no una colección de pestañas')}</h2>
              <p className="big-number" aria-label={tr('{0} herramientas', total)}>
                {total}
                <small>{tr('herramientas')}</small>
              </p>
              <ul className="chips" aria-label={tr('Categorías')}>
                {categories.map((c) => (
                  <li key={c.name}>
                    {tr(c.name)} <b>{c.n}</b>
                  </li>
                ))}
              </ul>
            </div>
            <div className="scroll-col">
              {what.map((w) => (
                <article key={w.title} className="story-card focus">
                  <h3>{w.title}</h3>
                  <p>{w.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ---------- Características ---------- */}
        <section className="chapter" id="caracteristicas" aria-labelledby="feat-title">
          <div className="glow glow-c" aria-hidden="true" />
          <div className="section-head reveal">
            <p className="kicker">02 · {tr('CARACTERÍSTICAS')}</p>
            <h2 id="feat-title">{tr('Pequeños detalles que ahorran tiempo')}</h2>
          </div>
          <ul className="feature-grid">
            {features.map((f) => (
              <li key={f.title} className="feature reveal">
                <span className="feature-icon" aria-hidden="true">
                  {f.icon}
                </span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ---------- Privacidad ---------- */}
        <section className="chapter" id="privacidad" aria-labelledby="priv-title">
          <div className="chapter-grid">
            <div className="sticky-col">
              <p className="kicker">03 · {tr('PRIVACIDAD')}</p>
              <h2 id="priv-title">{tr('Privacidad, sin letra pequeña')}</h2>
              <p className="lead">
                {tr('Está dicho en una frase y detallado en la política: lo que procesas es tuyo; lo único que se mide es la visita.')}
              </p>
              <a className="btn-ghost" href="/legal/">
                {tr('Leer Privacidad y Licencia')} <span aria-hidden="true">→</span>
              </a>
            </div>
            <div className="scroll-col">
              <article className="story-card focus">
                <h3>{tr('Lo que procesas se queda contigo')}</h3>
                <p>
                  {tr(
                    'El contenido que escribes o pegas en las herramientas se procesa en tu navegador. Favoritas, historial y snippets se guardan solo en este dispositivo y puedes borrarlos cuando quieras en Ajustes.',
                  )}
                </p>
              </article>
              <article className="story-card focus">
                <h3>{tr('Lo único que se mide')}</h3>
                <p>
                  {tr(
                    'El sitio cuenta visitas con una analítica propia y sin cookies: dirección IP, navegador y sistema operativo, página visitada y fecha. No se usa para publicidad ni se vende a nadie.',
                  )}
                </p>
              </article>
              <article className="story-card focus">
                <h3>{tr('Tus derechos, a un correo de distancia')}</h3>
                <p>
                  {tr(
                    'Puedes pedir el acceso, la rectificación o la supresión de tus datos. La política explica cómo y cuánto tiempo se conservan.',
                  )}
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* ---------- Stack: hilo vertical progresivo ---------- */}
        <section className="chapter" id="tecnologia" aria-labelledby="stack-title">
          <div className="glow glow-b" aria-hidden="true" />
          <div className="section-head reveal">
            <p className="kicker">04 · {tr('STACK TECNOLÓGICO')}</p>
            <h2 id="stack-title">{tr('Por dentro')}</h2>
            <p className="lead">{tr('Un sitio estático y moderno, con pocas piezas y bien probadas.')}</p>
          </div>
          <ol className="timeline">
            <li className="tl-fill" aria-hidden="true" />
            {stack.map((s, i) => (
              <li key={s.title} className="tl-item">
                <span className="tl-dot" aria-hidden="true" />
                <div className="tl-card reveal">
                  <p className="tl-tag">
                    {String(i + 1).padStart(2, '0')} · {s.tag}
                  </p>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* ---------- Autor y contacto ---------- */}
        <section className="chapter" id="autor" aria-labelledby="author-title">
          <div className="author-card reveal">
            <div className="avatar-lg" aria-hidden="true">
              AS
            </div>
            <div>
              <p className="kicker">05 · {tr('AUTOR Y CONTACTO')}</p>
              <h2 id="author-title">Aitor Sánchez Gutiérrez</h2>
              <p className="lead">
                {tr(
                  'Autor y responsable de DevTools Toolbox. Escribe en su blog y reúne sus proyectos en Aitor Hub; para cualquier duda o sugerencia, la página de contacto es el mejor camino.',
                )}
              </p>
              <ul className="author-links">
                <li>
                  <a href="https://aitorsanchez.pages.dev/" {...OWN}>
                    <Globe size={15} aria-hidden="true" /> Blog<span className="sr-only"> {tr('(se abre en una pestaña nueva)')}</span>
                  </a>
                </li>
                <li>
                  <a href="https://aitorhub.vercel.app/" {...OWN}>
                    <Globe size={15} aria-hidden="true" /> Aitor Hub<span className="sr-only"> {tr('(se abre en una pestaña nueva)')}</span>
                  </a>
                </li>
                <li>
                  <a href="https://aitorsanchez.pages.dev/contacto/" {...OWN}>
                    <Globe size={15} aria-hidden="true" /> {tr('Contacto')}
                    <span className="sr-only"> {tr('(se abre en una pestaña nueva)')}</span>
                  </a>
                </li>
              </ul>
              <p className="fine">
                {tr('Software de uso no comercial.')} <a href="/legal/#licencia">{tr('Consulta la licencia')}</a>.{' '}
                {tr('Versión {0}.', __APP_VERSION__)}
              </p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
