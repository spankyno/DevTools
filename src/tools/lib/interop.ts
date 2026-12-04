/** Normaliza la importación dinámica de paquetes CommonJS/ESM (el «default» puede venir anidado). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function dflt<T = any>(mod: unknown): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m = mod as any;
  return (m && typeof m === 'object' && 'default' in m ? m.default : m) as T;
}
