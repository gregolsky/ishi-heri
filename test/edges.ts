import type * as A from '../src/app/decorArt';

/** The longest run of visible pixels (5 or more reads as a straight cut) along the picture's left, right and top edges (the top is skipped for pieces hung from it). */
export function edgeRun(p: A.Pix): number {
  let best = 0;
  const run = (n: number, at: (i: number) => number) => { for (let i = 0, c = 0; i < n; i++) { c = at(i) >>> 24 ? c + 1 : 0; best = Math.max(best, c); } }; // alpha > 0 only
  run(p.h, y => p.px[y * p.w]!); run(p.h, y => p.px[y * p.w + p.w - 1]!);
  if (p.ay > 0) run(p.w, x => p.px[x]!);
  return best;
}

/** The longest straight stretch of the silhouette itself: a run of visible pixels whose neighbour on one side (left, right, above or below)
 * is empty, along one column or row. For a piece standing on the ground (ay > 0) its bottom two rows are left out (the base sits flat). */
export function sideRun(p: A.Pix): number {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < p.w && y < p.h && (p.px[y * p.w + x]! >>> 24) > 0;
  let bottom = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (on(x, y)) bottom = y;
  let best = 0;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
    const vertical = dx !== 0, n = vertical ? p.w : p.h, m = vertical ? p.h : p.w;
    for (let a = 0; a < n; a++) for (let b = 0, c = 0; b <= m; b++) {
      const x = vertical ? a : b, y = vertical ? b : a;
      const edge = b < m && on(x, y) && !on(x + dx, y + dy) && !(p.ay > 0 && dy === 1 && y >= bottom - 1);
      c = edge ? c + 1 : 0; best = Math.max(best, c);
    }
  }
  return best;
}

/** A picture's visible width and height, and how wide its top 20% (the crown) spreads. */
export function bushShape(p: A.Pix) {
  const on = (x: number, y: number) => (p.px[y * p.w + x]! >>> 24) > 0;
  let x0 = p.w, x1 = -1, y0 = p.h, y1 = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (on(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  let c0 = p.w, c1 = -1;
  for (let y = y0; y < y0 + Math.max(1, Math.round(h * 0.2)); y++) for (let x = 0; x < p.w; x++) if (on(x, y)) { c0 = Math.min(c0, x); c1 = Math.max(c1, x); }
  return { w, h, crown: c1 - c0 + 1 };
}
