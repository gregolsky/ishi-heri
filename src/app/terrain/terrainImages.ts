import type { Rect } from '../../core/geom';
import { SMALL, TINY, type View } from '../camera';
import { files, type Files } from '../files';
import { shrunk } from '../shrunk';
import { imageParts } from './key';

const TILE = { w: 64, h: 32 };
type Picture = ImageBitmap | HTMLCanvasElement;
/** The tiles of an image (RGBA) that hold any pixel, side by side ones joined. */
export function usedRuns(px: Uint8ClampedArray, w: number, h: number): Rect[] {
  const all = new Uint32Array(px.buffer, px.byteOffset, w * h), out: Rect[] = [];
  for (let y = 0; y < h; y += TILE.h) {
    const th = Math.min(TILE.h, h - y);
    let run: Rect | null = null;
    for (let x = 0; x < w; x += TILE.w) {
      const tw = Math.min(TILE.w, w - x);
      let used = false;
      for (let r = y; r < y + th && !used; r++) for (let i = r * w + x; i < r * w + x + tw; i++) if (all[i]) { used = true; break; }
      if (!used) run = null; else if (run) run.w += tw; else out.push(run = { x, y, w: tw, h: th });
    }
  }
  return out;
}
/** Read once per image, or the whole of it where its pixels cannot be read. */
function scanImage(img: Picture): Rect[] {
  const { width: w, height: h } = img;
  try {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    return usedRuns(g.getImageData(0, 0, w, h).data, w, h);
  } catch { return [{ x: 0, y: 0, w, h }]; }
}

/** The baked terrain images, drawn with Canvas2D: the whole lit terrain, and the grass fringe drawn over the sprites. */
export class TerrainImages {
  private runs = new WeakMap<Picture, Rect[]>();
  constructor(private from: Pick<Files, 'picture'> = files, private scan = scanImage) {}
  /**
   * Draws the part of the image under the view; false while the image is not here. `width`: the level's, for an image
   * baked as columns (key.ts imageParts): the columns under the view are drawn edge to edge. `sparse`: the image is
   * nearly empty (the fringe), so only its used tiles are drawn.
   */
  draw(g: CanvasRenderingContext2D, url: string, view: View, width?: number, sparse = false): boolean {
    const k = view.s ?? 1, vx = Math.round(view.x) * k, vy = Math.round(view.y) * k, vw = view.w * k, vh = view.h * k;
    const parts = (width === undefined ? [{ url, x: 0, w: Infinity }] : imageParts(url, width)).map(p => ({ x: p.x * k, w: p.w * k, whole: this.from.picture(p.url) }));
    if (parts.some(p => !p.whole)) return false;
    // the slow first-time work on every column, before it comes into view
    for (const { whole } of parts) { if (sparse) this.used(whole!); if (view.z !== undefined) for (const s of [SMALL, TINY]) this.used(shrunk(whole!, s)); }
    if (k !== 1) { g.save(); g.scale(1 / k, 1 / k); g.imageSmoothingEnabled = false; } // the shrunk image, pixel for pixel
    for (const p of parts) {
      if (p.x >= vx + vw || p.x + p.w <= vx) continue;
      const img = k === 1 ? p.whole! : shrunk(p.whole!, k);
      for (const r of sparse ? this.used(img) : [{ x: 0, y: 0, w: p.whole!.width, h: p.whole!.height }]) {
        const sx = Math.max(r.x, vx - p.x), sy = Math.max(r.y, vy);
        const sw = Math.min(r.x + r.w, vx + vw - p.x) - sx, sh = Math.min(r.y + r.h, vy + vh) - sy;
        if (sw > 0 && sh > 0) g.drawImage(img, sx, sy, sw, sh, p.x + sx - vx, sy - vy, sw, sh);
      }
    }
    if (k !== 1) g.restore();
    return true;
  }
  private used(img: Picture): Rect[] {
    let r = this.runs.get(img);
    if (!r) this.runs.set(img, r = this.scan(img));
    return r;
  }
}
