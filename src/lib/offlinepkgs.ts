import { locale } from '../i18n/core';
import type { PackageInfo } from './pwa';

/** 1 234 567 → «1,2 MB»; 340 000 → «340 kB». Decimales con coma. */
export function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${Math.round(n / 1000)} kB`;
  return `${(n / 1_000_000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

export type PkgState = 'saved' | 'partial' | 'none';

/** Guardado = todos sus archivos están en la caché (por haberlo pedido o por haber usado la herramienta). */
export function pkgState(p: PackageInfo): PkgState {
  const n = p.files.filter((f) => f.cached).length;
  return n === 0 ? 'none' : n === p.files.length ? 'saved' : 'partial';
}

const sum = (files: { raw: number; br: number }[]) => ({
  disk: files.reduce((a, f) => a + f.raw, 0),
  download: files.reduce((a, f) => a + f.br, 0),
});

/** Tamaño de UN paquete (sus archivos compartidos cuentan enteros: es lo que ocupa si es el único que se guarda). */
export const pkgSize = (p: PackageInfo) => sum(p.files);

/**
 * Qué hará «Aplicar» si se dejan elegidos exactamente `selected`: se baja la unión de sus archivos que aún no está guardada y se quita lo
 * guardado que ningún paquete elegido necesita (un archivo compartido solo se quita si NO lo necesita ningún paquete elegido).
 */
export function selectionPlan(packages: PackageInfo[], selected: ReadonlySet<string>) {
  const byFile = new Map<string, { raw: number; br: number; cached: boolean }>();
  const wanted = new Set<string>();
  for (const p of packages)
    for (const f of p.files) {
      byFile.set(f.f, { raw: f.raw, br: f.br, cached: f.cached });
      if (selected.has(p.id)) wanted.add(f.f);
    }
  const download = [...wanted].filter((f) => !byFile.get(f)!.cached).map((f) => byFile.get(f)!);
  const remove = [...byFile].filter(([f, v]) => v.cached && !wanted.has(f)).map(([, v]) => v);
  const keep = [...wanted].map((f) => byFile.get(f)!);
  return {
    download: { files: download.length, ...sum(download) },
    remove: { files: remove.length, ...sum(remove) },
    total: { files: keep.length, ...sum(keep) },
  };
}

/** Paquetes que ya están completos (los que se marcan de inicio). */
export const savedIds = (packages: PackageInfo[]) => packages.filter((p) => pkgState(p) === 'saved').map((p) => p.id);
