// A PNG decoder for tests that check pixels: 8-bit RGBA, not interlaced (what the sprite build writes). Import the
// file with `?inline` (a data URL) through import.meta.glob.

export interface Pixels { w: number; h: number; alpha: (x: number, y: number) => number; rgb: (x: number, y: number) => [number, number, number] }

export async function decodePng(dataUrl: string): Promise<Pixels> {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer), parts: Uint8Array[] = [];
  let w = 0, h = 0;
  for (let at = 8; at < bytes.length;) {
    const len = view.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === 'IHDR') {
      w = view.getUint32(at + 8); h = view.getUint32(at + 12);
      if (bytes[at + 16] !== 8 || bytes[at + 17] !== 6 || bytes[at + 20] !== 0) throw new Error('only 8-bit RGBA, not interlaced');
    }
    if (type === 'IDAT') parts.push(bytes.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = new Uint8Array(await new Response(new Blob(parts as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const stride = w * 4, px = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]!, src = y * (stride + 1) + 1, row = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? px[row + i - 4]! : 0, b = y ? px[row - stride + i]! : 0, c = i >= 4 && y ? px[row - stride + i - 4]! : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      px[row + i] = (raw[src + i]! + pred) & 255;
    }
  }
  const at = (x: number, y: number) => y * stride + x * 4;
  return { w, h, alpha: (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : px[at(x, y) + 3]!), rgb: (x, y) => [px[at(x, y)]!, px[at(x, y) + 1]!, px[at(x, y) + 2]!] };
}
