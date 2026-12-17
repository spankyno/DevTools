import { tr } from '../i18n/core';
export type Suggestion = { toolId: string; reason: string; score: number };

// Selector CSS sin regex anidadas ambiguas (evita retroceso exponencial): se trocea y cada trozo se valida por separado.
const COMPOUND = /^(?:[a-z*][\w-]*)?(?:[.#][\w-]+|\[[^\]]{1,80}\]|::?[\w-]+(?:\([^)]{0,80}\))?)*$/i;
function looksLikeSelector(s: string): boolean {
  if (s.length > 300 || /[{};\n]/.test(s)) return false;
  const parts = s.split(/[\s>+~]+/).filter(Boolean);
  if (!parts.length || parts.length > 12 || !parts.every((p) => COMPOUND.test(p))) return false;
  return parts.length > 1
    ? /[.#:[>+~]/.test(s)
    : parts[0].length > 1 && (/^[.#[:*]/.test(parts[0]) || parts[0].includes('[') || /:[a-z]/i.test(parts[0]));
}
const tryJson = (t: string): unknown => {
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};
const HEADER_NAMES =
  /^(content-type|content-length|cache-control|set-cookie|server|accept|user-agent|host|authorization|etag|location|vary|date|connection|cookie|strict-transport-security|content-security-policy|x-[\w-]+|access-control-[\w-]+)$/i;

/** Sugiere herramientas según el contenido (heurísticas locales; nada sale del navegador). */
const HEAD = 10_000; // las heurísticas solo miran el principio: basta para clasificar y acota el coste
export function detectTools(text: string): Suggestion[] {
  const full = text.trim();
  if (!full) return [];
  const t = full.slice(0, HEAD);
  const out = new Map<string, Suggestion>();
  const add = (toolId: string, score: number, reason: string) => {
    const p = out.get(toolId);
    if (!p || p.score < score) out.set(toolId, { toolId, score, reason });
  };
  const lines = t.split(/\r?\n/);
  const single = lines.length === 1;

  if (/^(Bearer\s+)?eyJ[\w-]+\.eyJ[\w-]+\.[\w-]*$/.test(t)) add('jwt', 100, tr('Parece un JWT'));
  // Claves públicas SSH (formato OpenSSH / authorized_keys, con o sin opciones delante)
  if (
    /(?:^|\s)(?:ssh-(?:rsa|ed25519|dss)|ecdsa-sha2-nistp\d{3}|sk-(?:ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com)\s+AAAA[\w+/=]{20,}/.test(
      t,
    )
  )
    add('ssh-key', 95, tr('Parece una clave pública SSH'));
  // Certificados X.509 en PEM (nunca claves privadas: esas las rechaza la herramienta)
  if (/-----BEGIN (?:TRUSTED )?CERTIFICATE-----/.test(t)) add('x509', 95, tr('Parece un certificado X.509'));
  // Datos gzip (Base64 «H4sI…» o hexadecimal «1f8b08…») y zlib (Base64 «eJ…» / hex «78 9c»): solo si son largos para no confundirlos con texto
  if (/^H4sI[\w+/=-]{10,}$/.test(t) || /^(?:0x)?1f8b08[0-9a-f]{12,}$/i.test(t.replace(/[\s:]/g, '')))
    add('gzip', 90, tr('Parecen datos gzip'));

  if (/^[[{]/.test(t)) {
    const j = full.length <= 2_000_000 ? tryJson(full) : undefined;
    if (j !== undefined) {
      add('json', 90, tr('JSON válido'));
      add('json-viewer', 70, tr('Explorar como árbol'));
      add('jsonpath', 60, tr('Consultar con JSONPath'));
      if (j && typeof j === 'object' && !Array.isArray(j)) {
        const o = j as Record<string, unknown>;
        if ('name' in o && ('dependencies' in o || 'scripts' in o || 'devDependencies' in o))
          add('package-inspector', 95, tr('Parece un package.json'));
        if ('$schema' in o || ('type' in o && 'properties' in o)) add('json-schema', 65, tr('Parece un JSON Schema'));
      }
      if (Array.isArray(j) && j.length && j.every((x) => x && typeof x === 'object' && !Array.isArray(x)))
        add('csv', 65, tr('Convertir a CSV'));
    } else add('json', 60, tr('Parece JSON con errores: el validador indica dónde'));
  }

  if (/^diff --git /m.test(t) || (/^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/m.test(t) && /^[+-]/m.test(t)))
    add('git-diff', 95, tr('Parece un diff unificado'));

  if (/^<\?xml/i.test(t)) {
    add('xml-format', 90, tr('Parece XML'));
    add('xml', 80, tr('Convertir XML a JSON'));
  } else if (/^</.test(t) && full.endsWith('>')) {
    if (/<(html|body|head|div|p|span|a|ul|ol|li|table|h[1-6]|img|form|section|nav|button)\b/i.test(t) || /^<!doctype html/i.test(t)) {
      add('html-validator', 75, tr('Parece HTML'));
      add('html-markdown', 65, tr('Convertir a Markdown'));
      add('preview', 60, tr('Vista previa'));
      add('code-format', 55, tr('Formatear con Prettier'));
      add('html', 55, tr('Formatear HTML'));
    } else {
      add('xml-format', 70, tr('Parece XML'));
      add('xml', 65, tr('Convertir XML a JSON'));
    }
  }

  if (/^\s*(select|insert\s+into|update|delete\s+from|create\s+table|alter\s+table|with)\b/i.test(t)) {
    add('sql', 90, tr('Parece SQL'));
    add('sql-minify', 60, tr('Minificar SQL'));
  }

  const headerLines = lines.filter((l) => /^[A-Za-z][A-Za-z0-9-]*:\s*\S/.test(l));
  if (lines.length >= 2 && headerLines.length >= 2 && headerLines.some((l) => HEADER_NAMES.test(l.split(':')[0])))
    add('http-headers', 85, tr('Parecen cabeceras HTTP'));

  if (lines.length >= 2) {
    const sample = lines.slice(0, 6).filter((l) => l.trim());
    for (const d of [',', ';', '\t', '|']) {
      const n = (l: string) => l.split(d).length - 1;
      if (sample.length >= 2 && n(sample[0]) >= 1 && sample.every((l) => n(l) === n(sample[0])) && !/^[[{<]/.test(t)) {
        add('csv', 80, tr('Parece CSV'));
        add('insert-gen', 55, tr('Generar INSERT'));
        add('create-table', 50, tr('Generar CREATE TABLE'));
        break;
      }
    }
  }

  if (
    !/^[[{]/.test(t) &&
    (/^---\s*$/m.test(lines[0] ?? '') ||
      (lines.filter((l) => /^\s*[\w.-]+:(\s|$)/.test(l)).length >= 2 && !headerLines.some((l) => HEADER_NAMES.test(l.split(':')[0]))))
  ) {
    add('yaml-format', 75, tr('Parece YAML'));
    add('yaml-json', 70, tr('Convertir YAML a JSON'));
  }

  if (single) {
    if (/^https?:\/\/\S+$/i.test(t)) {
      add('url-parser', 85, 'URL: descomponer');
      if (t.includes('?')) add('query-builder', 60, tr('Analizar parámetros'));
      add('qr', 55, tr('Crear un QR'));
      add('url', 45, tr('Codificar/decodificar'));
    } else if (/%[0-9A-Fa-f]{2}/.test(t) && !/\s/.test(t)) add('url', 70, tr('Contiene %XX: decodificar URL'));
    if (/^data:image\//i.test(t)) add('image-tool', 90, tr('Data URI de imagen'));
    else if (/^data:/i.test(t)) add('data-uri', 40, 'Data URI');
    if (/^\d{10}(\d{3})?$/.test(t)) add('timestamp', 90, tr('Parece un timestamp Unix'));
    if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) {
      add('iso8601', 85, tr('Fecha ISO 8601'));
      add('timestamp', 70, tr('Convertir a Unix'));
      add('date-calc', 50, tr('Calcular con la fecha'));
      if (/[T ]\d{2}:/.test(t)) add('timezone', 50, tr('Convertir de zona horaria'));
    }
    if (/^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$/.test(t)) add('iso8601', 90, tr('Duración ISO 8601'));
    if (/^@(daily|hourly|weekly|monthly|yearly|annually|midnight)$/i.test(t)) add('cron', 90, tr('Expresión cron'));
    else {
      const f = t.split(/\s+/);
      if (
        f.length === 5 &&
        /^[\d*/,-]+$/.test(f[0]) &&
        /^[\d*/,-]+$/.test(f[1]) &&
        /^[\d*/,?-]+$/.test(f[2]) &&
        /^[\d*/,A-Za-z-]+$/.test(f[3]) &&
        /^[\d*/,A-Za-z?#L-]+$/.test(f[4]) &&
        /[\d*]/.test(f.join(''))
      )
        add('cron', 88, tr('Expresión cron'));
    }
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t) || /^(rgb|hsl)a?\(.+\)$/i.test(t)) {
      add('color', 90, 'Color CSS');
      add('contrast', 55, tr('Comprobar contraste'));
      add('color-palette', 55, tr('Generar paleta'));
    }
    if (/^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/.test(t)) {
      add('ip-info', 85, tr('Dirección IPv4'));
      add('ip-converter', 75, tr('Convertir IP'));
      if (t.includes('/')) add('cidr', 92, 'Notación CIDR');
    } else if (/^[0-9a-f:.]+$/i.test(t) && (t.match(/:/g) ?? []).length >= 2) {
      add('ip-info', 80, tr('Dirección IPv6'));
      add('ip-converter', 75, tr('Expandir/comprimir IPv6'));
    }
    if (/^([0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64}|[0-9a-f]{96}|[0-9a-f]{128})$/i.test(t)) {
      add('hash-check', 70, tr('Parece un hash'));
      add('hash', 40, tr('Calcular hashes'));
    }
    if (/^v?\d+\.\d+\.\d+([-+][\w.+-]+)?$/.test(t)) add('semver', 85, tr('Versión SemVer'));
    if (/^[A-Za-z0-9+/_-]{16,}={0,2}$/.test(t) && !/^[0-9a-f]+$/i.test(t) && !/^\d+$/.test(t))
      add('base64', 75, tr('Parece Base64: decodificar'));
    if (/^-?\d+(\.\d+)?\s*(km\/h|km|mi|mph|cm|mm|m|ft|in|kg|g|lb|oz|ml|l|gal|c|f|k)$/i.test(t))
      add('unit-converter', 85, tr('Cantidad con unidad'));
    if (/^\d+(\.\d+)?\s*(b|kb|mb|gb|tb|kib|mib|gib)$/i.test(t)) add('byte-converter', 80, tr('Tamaño en bytes'));
    if (/^-?\d+$/.test(t) && !/^\d{10}(\d{3})?$/.test(t)) add('number-base', 60, tr('Convertir de base'));
    if (looksLikeSelector(t)) add('specificity', 70, 'Selector CSS');
  }

  if (/^#{1,6}\s+\S/m.test(t) || /```/.test(t) || (/\*\*[^*]+\*\*/.test(t) && /\[[^\]\n]{1,200}\]\([^)\n]{1,500}\)/.test(t)))
    add('markdown', 70, tr('Parece Markdown'));
  if (/:\s*(string|number|boolean)\b|\binterface\s+\w+\s*\{/.test(t) && /[;{]/.test(t)) add('code-format', 78, tr('Parece TypeScript'));
  if (
    /\b(function\s+\w+\s*\(|function\s*\(|const\s+\w+\s*=|let\s+\w+\s*=|=>|console\.log\(|import\s+.+\s+from\s)/.test(t) &&
    !/^[[{]/.test(t)
  ) {
    add('code-format', 70, tr('Parece JavaScript'));
    add('js-minify', 60, tr('Minificar JavaScript'));
    add('js-playground', 65, tr('Ejecutar en el playground'));
  }
  if (
    !/^[[{]/.test(t) &&
    /^(?:[^{}]+\{[^{}]*:[^{}]*\}|@[\w-]+[^{}]*\{[^{}]+\{[^{}]*:[^{}]*\})/.test(t) &&
    !/\b(function|const|let)\b|=>/.test(t)
  ) {
    add('css', 75, tr('Parece CSS'));
    add('css-minify', 60, tr('Minificar CSS'));
    add('code-format', 55, tr('Formatear con Prettier'));
  }

  if (!out.size && t.length > 0) add('text-counter', 20, tr('Texto: contar palabras y caracteres'));
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, 5);
}
