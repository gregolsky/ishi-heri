type Picture = HTMLImageElement | HTMLCanvasElement;
const small = new WeakMap<Picture, Map<number, HTMLCanvasElement>>();

/** A picture at size `s`, made once: drawing that pixel for pixel is several times faster than shrinking it every frame. */
export function shrunk(img: Picture, s: number): HTMLCanvasElement {
  let made = small.get(img);
  if (!made) small.set(img, made = new Map());
  let c = made.get(s);
  if (!c) {
    const w = 'naturalWidth' in img ? img.naturalWidth : img.width, h = 'naturalHeight' in img ? img.naturalHeight : img.height;
    c = document.createElement('canvas'); c.width = Math.ceil(w * s); c.height = Math.ceil(h * s);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high'; g.scale(s, s); g.drawImage(img, 0, 0);
    made.set(s, c);
  }
  return c;
}

/** `img` with its corner at (x, y), in a view of `s` canvas pixels to the world's one: below 1 the shrunk one, on whole pixels. */
export function blit(g: CanvasRenderingContext2D, img: Picture, x: number, y: number, s = 1) {
  if (s === 1) { g.drawImage(img, x, y); return; }
  const c = shrunk(img, s), whole = (v: number) => Math.round(v * s) / s;
  g.imageSmoothingEnabled = false;
  g.drawImage(c, whole(x), whole(y), c.width / s, c.height / s);
  g.imageSmoothingEnabled = true;
}
