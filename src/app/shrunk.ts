import { SMALL } from './camera';

type Picture = HTMLImageElement | HTMLCanvasElement;
const small = new WeakMap<Picture, HTMLCanvasElement>();

/** A picture at SMALL size, made once: drawing that pixel for pixel is several times faster than shrinking it every frame. */
export function shrunk(img: Picture): HTMLCanvasElement {
  let c = small.get(img);
  if (!c) {
    const w = 'naturalWidth' in img ? img.naturalWidth : img.width, h = 'naturalHeight' in img ? img.naturalHeight : img.height;
    c = document.createElement('canvas'); c.width = Math.ceil(w * SMALL); c.height = Math.ceil(h * SMALL);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high'; g.scale(SMALL, SMALL); g.drawImage(img, 0, 0);
    small.set(img, c);
  }
  return c;
}

/** `img` with its corner at (x, y), in a view of `s` canvas pixels to the world's one: at SMALL the shrunk one, on whole pixels. */
export function blit(g: CanvasRenderingContext2D, img: Picture, x: number, y: number, s = 1) {
  if (s === 1) { g.drawImage(img, x, y); return; }
  const c = shrunk(img), whole = (v: number) => Math.round(v * s) / s;
  g.imageSmoothingEnabled = false;
  g.drawImage(c, whole(x), whole(y), c.width / s, c.height / s);
  g.imageSmoothingEnabled = true;
}
