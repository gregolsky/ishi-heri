import type { Rect } from '../../core/geom';
import { SMALL, TINY, type View } from '../camera';
import { shrunk } from '../shrunk';
import { imageParts } from './key';

const TILE = { w: 64, h: 32 };
type Picture = HTMLImageElement | HTMLCanvasElement;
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
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width, h = 'naturalHeight' in img ? img.naturalHeight : img.height;
  try {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    return usedRuns(g.getImageData(0, 0, w, h).data, w, h);
  } catch { return [{ x: 0, y: 0, w, h }]; }
}

/**
 * The baked terrain images, drawn with Canvas2D: the whole lit terrain (the fallback without WebGL2) and the grass
 * fringe drawn over the sprites. Loads each file on first use; draw returns false until it is ready.
 */
export class TerrainImages {
  private images = new Map<string, HTMLImageElement | null>();
  private failed = new Map<string, number>();
  private runs = new WeakMap<Picture, Rect[]>();
  /** Columns decoded for good: a browser decodes an image at its first draw (35 ms for a column) and drops it when unused. */
  private decoded = new WeakMap<HTMLImageElement, ImageBitmap | null>();
  constructor(private now = () => performance.now(), private scan = scanImage) {}
  /** Starts loading on first call, and again RETRY ms after a failed load; true once the image can be drawn. */
  ready(url: string): boolean {
    if (this.images.get(url) === null && this.now() - this.failed.get(url)! > RETRY) this.images.delete(url);
    if (!this.images.has(url)) {
      const img = new Image();
      img.onerror = () => { this.images.set(url, null); this.failed.set(url, this.now()); }; // the caller falls back meanwhile
      img.src = url;
      this.images.set(url, img);
    }
    const img = this.images.get(url);
    return !!img && img.complete && !!img.naturalWidth;
  }
  /**
   * Draws the part of the image under the view; false until that part has loaded. `width`: the level's, for an image
   * baked as columns (key.ts imageParts): the columns under the view are drawn edge to edge, and all are made
   * ready from the first frame, under the title card. `sparse`: the image is nearly empty (the fringe), so only its used tiles are drawn.
   */
  draw(g: CanvasRenderingContext2D, url: string, view: View, width?: number, sparse = false): boolean {
    const k = view.s ?? 1, vx = Math.round(view.x) * k, vy = Math.round(view.y) * k, vw = view.w * k, vh = view.h * k;
    const parts = (width === undefined ? [{ url, x: 0, w: Infinity }] : imageParts(url, width)).map(p => ({ ...p, x: p.x * k, w: p.w * k }));
    const shown = parts.filter(p => p.x < vx + vw && p.x + p.w > vx), waiting = parts.filter(p => !this.ready(p.url));
    if (parts.length > 1) for (const p of parts) if (!waiting.includes(p)) this.prepare(this.images.get(p.url)!, sparse);
    if (view.z !== undefined) for (const p of parts) if (!waiting.includes(p)) for (const s of [SMALL, TINY]) this.used(shrunk(this.images.get(p.url)!, s)); // before it is needed
    if (shown.some(p => waiting.includes(p))) return false;
    if (k !== 1) { g.save(); g.scale(1 / k, 1 / k); g.imageSmoothingEnabled = false; } // the shrunk image, pixel for pixel
    for (const p of shown) {
      const whole = this.images.get(p.url)!, img = k === 1 ? whole : shrunk(whole, k), from = k === 1 ? this.decoded.get(whole) ?? whole : img;
      for (const r of sparse ? this.used(img) : [{ x: 0, y: 0, w: whole.naturalWidth, h: whole.naturalHeight }]) {
        const sx = Math.max(r.x, vx - p.x), sy = Math.max(r.y, vy);
        const sw = Math.min(r.x + r.w, vx + vw - p.x) - sx, sh = Math.min(r.y + r.h, vy + vh) - sy;
        if (sw > 0 && sh > 0) g.drawImage(from, sx, sy, sw, sh, p.x + sx - vx, sy - vy, sw, sh);
      }
    }
    if (k !== 1) g.restore();
    return true;
  }
  /** The slow first-time work on a column, done before it comes into view. */
  private prepare(img: HTMLImageElement, sparse: boolean) {
    if (sparse) this.used(img);
    if (this.decoded.has(img)) return;
    this.decoded.set(img, null);
    createImageBitmap(img).then(b => this.decoded.set(img, b), () => {}); // refused: the image itself is drawn
  }
  private used(img: Picture): Rect[] {
    let r = this.runs.get(img);
    if (!r) this.runs.set(img, r = this.scan(img));
    return r;
  }
  /** True while the last load of the image (or of any of its columns, given the level's width) failed. */
  missing(url: string, width?: number) { return (width === undefined ? [url] : imageParts(url, width).map(p => p.url)).some(u => this.images.get(u) === null); }
}

/** A failed download (not baked, or the network) is tried again after this long (ms). */
const RETRY = 15000;
