import { describe, expect, it } from 'vitest';
import { formatBytes, pkgSize, pkgState, savedIds, selectionPlan } from './offlinepkgs';
import type { PackageInfo } from './pwa';

const F = (f: string, raw: number, br: number, cached = false) => ({ f, raw, br, cached });
// «std» lo comparten dos paquetes, como el núcleo de Prettier entre sus lenguajes.
const PKGS: PackageInfo[] = [
  { id: 'ts', label: 'TS', desc: '', tools: '', files: [F('std', 100_000, 30_000, true), F('ts', 900_000, 270_000)] },
  { id: 'css', label: 'CSS', desc: '', tools: '', files: [F('std', 100_000, 30_000, true), F('css', 160_000, 40_000, true)] },
  { id: 'svgo', label: 'SVGO', desc: '', tools: '', files: [F('svgo', 565_000, 118_000)] },
];

describe('formatBytes', () => {
  it('bytes, kB enteros y MB con coma decimal', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1000)).toBe('1 kB');
    expect(formatBytes(155_400)).toBe('155 kB');
    expect(formatBytes(1_370_000)).toBe('1,4 MB');
    expect(formatBytes(4_940_000)).toBe('4,9 MB');
  });
});

describe('pkgState / savedIds / pkgSize', () => {
  it('guardado, parcial y no guardado', () => {
    expect(PKGS.map(pkgState)).toEqual(['partial', 'saved', 'none']);
    expect(savedIds(PKGS)).toEqual(['css']);
    expect(pkgState({ ...PKGS[0], files: [] })).toBe('none');
  });
  it('el tamaño de un paquete cuenta todos sus archivos', () => {
    expect(pkgSize(PKGS[0])).toEqual({ disk: 1_000_000, download: 300_000 });
  });
});

describe('selectionPlan', () => {
  const plan = (...ids: string[]) => selectionPlan(PKGS, new Set(ids));
  it('sin cambios: lo elegido es justo lo guardado', () => {
    const p = plan('css');
    expect(p.download.files + p.remove.files).toBe(0);
    expect(p.total).toEqual({ files: 2, disk: 260_000, download: 70_000 });
  });
  it('añadir un paquete descarga solo lo que falta (el archivo compartido ya está)', () => {
    expect(plan('css', 'ts').download).toEqual({ files: 1, disk: 900_000, download: 270_000 });
    expect(plan('css', 'svgo').download).toEqual({ files: 1, disk: 565_000, download: 118_000 });
  });
  it('quitar un paquete conserva los archivos que otro paquete elegido sigue necesitando', () => {
    // se desmarca CSS y se marca TS: «std» se queda (lo usa TS); solo sale «css»
    const p = plan('ts');
    expect(p.remove).toEqual({ files: 1, disk: 160_000, download: 40_000 });
    expect(p.download.files).toBe(1);
  });
  it('quitar el último paquete que usa un archivo compartido sí lo quita', () => {
    expect(plan().remove).toEqual({ files: 2, disk: 260_000, download: 70_000 });
  });
  it('elegirlo todo cuenta cada archivo compartido una sola vez', () => {
    expect(plan('ts', 'css', 'svgo').total).toEqual({ files: 4, disk: 1_725_000, download: 458_000 });
  });
  it('lo guardado «por uso» de un paquete no elegido cuenta como lo que se quitaría', () => {
    expect(plan('css', 'ts').remove.files).toBe(0);
    expect(plan('svgo').remove.files).toBe(2);
  });
});
