import type { Biome } from '../core/level';
import { clamp } from '../core/geom';
import type { View } from './camera';

/** The painted biome backdrop, the bottom-most layer (built by tools/build-backgrounds.mjs); each image pixel is drawn 2×2. */
export const BACKDROP = { scale: 2, px: 0.15, py: 0.05 };
export const backdropFile = (biome: Biome) => `./backgrounds/${biome}.png`;

/**
 * Where the backdrop's top-left sits on screen for a view: it scrolls at `px`/`py` of the camera, slowed further on a
 * level too big for the image's slack, so it never shows an edge.
 */
export function backdropOffset(view: View, level: { width: number; height: number }, img: { w: number; h: number }) {
  const axis = (cam: number, size: number, max: number, imgSize: number, k: number) => {
    const slack = Math.max(0, imgSize - size), range = Math.max(0, max - size);
    return -clamp(cam * (range ? Math.min(k, slack / range) : 0), 0, slack);
  };
  return { x: axis(view.x, view.w, level.width, img.w, BACKDROP.px), y: axis(view.y, view.h, level.height, img.h, BACKDROP.py) };
}

/** Loads each biome's backdrop on first use; `draw` returns false until it is ready (the caller then fills its own sky). */
export class Backdrop {
  private images = new Map<Biome, HTMLImageElement>();
  private drawn = '';
  /** `own`: it has a canvas of its own that nothing else clears, so a frame where it has not moved needs no redraw. */
  constructor(private own = false) {}
  draw(g: CanvasRenderingContext2D, biome: Biome, view: View, level: { width: number; height: number }): boolean {
    let img = this.images.get(biome);
    if (!img) { img = new Image(); img.src = backdropFile(biome); this.images.set(biome, img); }
    if (!img.complete || !img.naturalWidth) return false;
    const w = img.naturalWidth * BACKDROP.scale, h = img.naturalHeight * BACKDROP.scale, o = backdropOffset(view, level, { w, h });
    const key = `${biome}|${Math.round(o.x)}|${Math.round(o.y)}|${g.canvas.width}x${g.canvas.height}`;
    if (this.own && key === this.drawn) return true; // scrolls at 0.15 of the camera: most frames it has not moved a pixel
    this.drawn = key;
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(img, Math.round(o.x), Math.round(o.y), w, h);
    g.imageSmoothingEnabled = smooth;
    return true;
  }
}
