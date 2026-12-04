// Detección prudente de secretos: el historial y los snippets se guardan en claro en este navegador,
// así que nunca deben contener credenciales aunque se hayan pegado en una herramienta «normal».
const PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/, // JWT
  /\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|token|bearer)\b["']?\s*[:=]\s*["']?[^\s"',;]{6,}/i,
  /\bAKIA[0-9A-Z]{16}\b/, // clave de acceso AWS
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, // token de GitHub
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/, // token de Slack
  /\bsk-[A-Za-z0-9_-]{20,}/, // claves tipo sk-…
  /\bAuthorization:\s*(Bearer|Basic)\s+\S{8,}/i,
  /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/]+:[^\s:@/]+@[^\s/]+/i, // credenciales en una URL (esquema acotado: sin retroceso cuadrático)
];
export function containsSecret(...texts: string[]): boolean {
  return texts.some((t) => !!t && PATTERNS.some((p) => p.test(t)));
}
