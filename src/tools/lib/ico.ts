/** Construye un .ico que contiene imágenes PNG (válido en todos los navegadores modernos). */
export function buildIco(images: { size: number; data: Uint8Array }[]): Uint8Array {
  const n = images.length;
  const header = 6 + n * 16;
  const total = header + images.reduce((s, i) => s + i.data.length, 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true);
  dv.setUint16(2, 1, true);
  dv.setUint16(4, n, true);
  let offset = header;
  images.forEach((img, i) => {
    const e = 6 + i * 16;
    out[e] = img.size >= 256 ? 0 : img.size;
    out[e + 1] = img.size >= 256 ? 0 : img.size;
    out[e + 2] = 0;
    out[e + 3] = 0;
    dv.setUint16(e + 4, 1, true);
    dv.setUint16(e + 6, 32, true);
    dv.setUint32(e + 8, img.data.length, true);
    dv.setUint32(e + 12, offset, true);
    out.set(img.data, offset);
    offset += img.data.length;
  });
  return out;
}
