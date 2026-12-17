# Seguridad

## Cómo informar de una vulnerabilidad
Escribe desde <https://aitorsanchez.pages.dev/contacto> (o al correo de `/.well-known/security.txt`) con los pasos para reproducirla. No publiques el fallo antes de que pueda corregirse y no pruebes contra datos de otras personas. No hay recompensas, pero se agradece y se cita.

## Modelo de amenazas (resumen)
DevTools Toolbox es un **sitio estático**: no hay servidor propio, cuentas ni base de datos. Lo que se protege es el navegador de quien lo usa:

| Superficie | Riesgo | Control |
|---|---|---|
| Contenido pegado en las herramientas | Que salga del navegador | Todo se procesa en local; CSP; el e2e `privacy.spec.ts` vigila las peticiones externas |
| Vista previa de HTML | Scripts de código ajeno | `iframe sandbox=""` (sin scripts) |
| JavaScript Playground | Código que accede a la app | Página aislada por la directiva CSP `sandbox` (origen opaco); si no está aislada, se niega a ejecutar |
| API Request Tester | La única llamada de red del código | Solo `http(s)`, 15 s, 2 MB, sin credenciales ni `Referer`, sin caché |
| Historial y snippets | Credenciales en `localStorage` | Las herramientas de seguridad y lo que parece una credencial no se guardan |
| Script de analítica (tercero) | Código externo con acceso al DOM | Ver «Analítica» |

## Analítica: lo que hay que tener presente
`tracker.js` se carga desde un Worker propio y **se ejecuta con los mismos privilegios que la página**: en teoría podría leer lo que escribes en las herramientas o el historial de `localStorage`. Hoy lo controla el propietario del sitio, así que el riesgo es el de una cuenta de Cloudflare comprometida. Mitigaciones recomendadas, de más a menos eficaz:
1. Cargarlo solo en `/about/` y `/legal/` (no en la página de las herramientas).
2. Proteger la cuenta de Cloudflare y GitHub con 2FA/passkeys y claves de API con el mínimo alcance.
3. Mantener la CSP (solo ese origen en `script-src`, sin `unsafe-inline`).

La `data-key` va en el HTML y es pública por diseño: **no es un secreto**, y cualquiera puede enviar visitas falsas con ella. El Worker debe defenderse solo (ver siguiente apartado).

## Endurecimiento del Worker de analítica (no está en este repositorio)
Qué debería comprobar el Worker antes de escribir en D1, para que nadie queme la cuota (100 000 peticiones/día en el plan gratuito) ni ensucie las estadísticas:
- **Origen:** aceptar solo `Origin`/`Referer` de `https://devtools-dgh.pages.dev` y rechazar el resto con 403 (y no con 200).
- **Límite de ritmo:** una regla de *Rate Limiting* de Cloudflare o un contador por IP (p. ej. máx. 30 eventos/minuto) y deduplicar por `session_id` + URL en una ventana corta.
- **Tamaño y forma:** máximo ~2 KB de cuerpo, solo `POST` y `application/json`, y validar cada campo (longitud y juego de caracteres de la URL, `app_id` conocido).
- **Sentencias preparadas:** ya se usan; no concatenar nunca valores en el SQL.
- **CORS:** `Access-Control-Allow-Origin` fijo al origen del sitio, nunca `*`.
- **Bots:** descartar User-Agents de rastreadores y cabeceras ausentes; con `cf-ipcountry`/`cf-connecting-ip` ya disponibles no hace falta pedir más datos.
- **Retención:** borrar o anonimizar a los 24 meses (como dice la política) con un *Cron Trigger*.
- **Alertas:** un aviso de Cloudflare cuando las peticiones del Worker superen, por ejemplo, el 50 % de la cuota diaria.

## Protección contra abuso del propio sitio
Las páginas son archivos estáticos servidos por Cloudflare Pages: no hay nada que consuma cuota por visita ni endpoints que agotar. Las reglas de WAF y de *rate limiting* de Cloudflare solo se pueden aplicar con un **dominio propio** proxificado (no en `*.pages.dev`); si algún día el sitio recibe tráfico malicioso, es el paso a dar.

## Dependencias
`npm audit` (2026-12-17): 0 vulnerabilidades. Antes había 3 avisos moderados en `css-what` (selectores CSS anidados que desbordan la pila o reemiten delimitadores), que llegan solo a través de `svgo` y solo con el SVG que pega la propia persona (autoimpacto, sin cruzar ninguna frontera). `svgo` ya está en su última versión y fija `css-what` 7.x, así que se corrige con `overrides` en `package.json` (`css-what` ^8.1.0). Comprobado con la suite y con selectores reales de SVGO (clase, hijo, hermano, `:not()`, anidamiento profundo). **Quitar el `override` cuando una versión nueva de `svgo` dependa de `css-what` ≥ 8.1.** El CI ejecuta `npm audit --omit=dev --audit-level=high`; Dependabot propone las actualizaciones cada semana.

## Comprobaciones tras desplegar
```bash
curl -sI https://devtools-dgh.pages.dev/ | grep -iE "strict-transport|content-security|cross-origin|permissions-policy|x-content-type|referrer"
curl -sI https://devtools-dgh.pages.dev/og-image.png | grep -i cross-origin-resource-policy   # → cross-origin
curl -s  https://devtools-dgh.pages.dev/.well-known/security.txt
```
Y, a mano: Mozilla Observatory y securityheaders.com sobre la URL; renueva `Expires` de `security.txt` cada año.
