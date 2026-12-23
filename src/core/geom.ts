export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export const contains = (r: Rect, p: Point): boolean =>
  p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

/** Two numbers to one that looks random but is always the same for them (0..2^32): every browser agrees. */
export const hash = (a: number, b: number): number => { let n = (a * 73856093 ^ b * 19349663) >>> 0; n = Math.imul(n ^ n >>> 16, 2246822519); return (n ^ n >>> 13) >>> 0; };

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** v moved toward `to` by at most `step`, stopping there. */
export const approach = (v: number, to: number, step: number): number => Math.abs(to - v) <= step ? to : v + Math.sign(to - v) * step;

/** A box of size w×h centred on p. */
export const boxAt = (p: Point, w: number, h: number): Rect => ({ x: p.x - w / 2, y: p.y - h / 2, w, h });

export const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
