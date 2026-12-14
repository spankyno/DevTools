/** Utilidades comunes de los motores (módulos puros: sin DOM, pensados para ejecutarse en un Worker). */
export const bytesText = (n: number) => `${n} bytes`;
export const stats = (a: number, b: number) =>
  `${bytesText(a)} → ${bytesText(b)} (${b <= a ? '−' : '+'}${Math.abs(Math.round((1 - b / a) * 100))} %)`;
