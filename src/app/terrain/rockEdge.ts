import type { Rect } from '../../core/geom';
import type { Level } from '../../core/level';

/**
 * How far the painted rock lies inside each solid's box: the bake paints rock edges ragged, up to some 30 px in from the box
 * the rules use. Read once per level from the baked rock picture's alpha, as a profile round every solid's outline (sampled
 * each STEP px, clockwise from its top-left corner, see outlineAt), smoothed so that what is put on the rock (torch
 * brackets, creatures) never shows a gap and does not jitter over the ragged edge; it may sink a few px into the rock.
 */
export type Opaque = (x: number, y: number) => boolean;
/** Profile samples (px along the outline); how deep it looks for rock (px); the smoothing window, each way (px). */
export const STEP = 4, DEEPEST = 40, SMOOTH = 12;
/** Half a walker's feet (px): it rests on the outermost painted rock this near, as a body on bumps. */
export const FEET = 6;
/** How far the painted rock may stand out past the box (px), for what walks on it. */
const BULGE = 12, NONE = -128;

/** Depth (px) from a box edge point (x, y), whose side faces out along (nx, ny), to the first painted rock pixel; 0 if none within `deepest`. */
export const insetAt = (opaque: Opaque, x: number, y: number, nx: number, ny: number, deepest = DEEPEST) => Math.max(0, depth(opaque, x, y, nx, ny, deepest));
/** As insetAt, -1 if no rock within `deepest`. */
function depth(opaque: Opaque, x: number, y: number, nx: number, ny: number, deepest = DEEPEST): number {
  for (let i = 0; i < deepest; i++) if (opaque(x - nx * i - (nx > 0 ? 1 : 0), y - ny * i - (ny > 0 ? 1 : 0))) return i;
  return -1;
}

/** A rect's outline at s (clockwise from its top-left): the point, and which side (0 top, 1 right, 2 bottom, 3 left: its turn is side · 90°). */
export function outlineAt(r: Rect, s: number): { x: number; y: number; side: number } {
  const P = 2 * (r.w + r.h);
  s = ((s % P) + P) % P;
  if (s < r.w) return { x: r.x + s, y: r.y, side: 0 };
  if ((s -= r.w) < r.h) return { x: r.x + r.w, y: r.y + s, side: 1 };
  if ((s -= r.h) < r.w) return { x: r.x + r.w - s, y: r.y + r.h, side: 2 };
  return { x: r.x, y: r.y + r.h - (s - r.w), side: 3 };
}
/** Which way each side faces out. */
export const NORMAL = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
/** Where a point on a rect's edge lies along its outline (the inverse of outlineAt). */
export function alongOutline(r: Rect, x: number, y: number): number {
  if (y === r.y) return x - r.x;
  if (x === r.x + r.w) return r.w + (y - r.y);
  if (y === r.y + r.h) return r.w + r.h + (r.x + r.w - x);
  return 2 * r.w + r.h + (r.y + r.h - y);
}

/**
 * The smoothed profile of one rect: at each sample the largest raw inset within 2·SMOOTH, averaged over ±SMOOTH. Each average
 * only takes maxima whose window holds the sample itself, so it is never less than the raw inset there: no gap.
 */
export const profile = (r: Rect, opaque: Opaque): Float32Array => profiles(r, opaque).smooth;
/** The raw depths round a rect's outline (-1: no rock within reach), and the smoothed insets. */
function profiles(r: Rect, opaque: Opaque) {
  const n = Math.max(1, Math.round(2 * (r.w + r.h) / STEP)), deep = new Float32Array(n), raw = new Float32Array(n), big = new Float32Array(n), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = outlineAt(r, i * STEP), [nx, ny] = NORMAL[p.side]!; deep[i] = depth(opaque, p.x, p.y, nx, ny); raw[i] = Math.max(0, deep[i]!); }
  const k = Math.round(SMOOTH / STEP), at = (a: Float32Array, i: number) => a[((i % n) + n) % n]!; // round the loop
  for (let i = 0; i < n; i++) { let m = 0; for (let j = -2 * k; j <= 2 * k; j++) m = Math.max(m, at(raw, i + j)); big[i] = m; }
  for (let i = 0; i < n; i++) { let sum = 0; for (let j = -k; j <= k; j++) sum += at(big, i + j); out[i] = sum / (2 * k + 1); }
  // the painted edge at every px round the outline, for what walks along it (lazily: torches only need the smooth one)
  let fine: Int8Array | null = null;
  const edgeAt = (s: number) => {
    if (!fine) {
      const m = 2 * (r.w + r.h);
      fine = new Int8Array(m);
      for (let i = 0; i < m; i++) {
        const p = outlineAt(r, i), [nx, ny] = NORMAL[p.side]!, at = (k: number) => opaque(p.x - nx * k - (nx > 0 ? 1 : 0), p.y - ny * k - (ny > 0 ? 1 : 0));
        let d = depth(opaque, p.x, p.y, nx, ny);
        if (d < 0) d = NONE;
        else if (d === 0) while (d > -BULGE && at(d - 1)) d--; // painted out past the box: its outermost pixel
        fine[i] = d;
      }
    }
    const m = fine.length, i = Math.round(s);
    let best = DEEPEST;
    for (let j = i - FEET; j <= i + FEET; j++) { const d = fine[((j % m) + m) % m]!; if (d === NONE) return NaN; best = Math.min(best, d); }
    return best;
  };
  return { deep, smooth: out, edgeAt };
}

/**
 * A level's insets at s along rect r's outline (r one of the level's solids): `inset` smoothed (never a gap, sunk a little
 * where the edge is ragged: for what stands still, as torches); `edge` the outermost painted rock under a walker's feet
 * (FEET px each way, negative where it stands out past the box: for what walks along it; NaN where no rock is in reach).
 */
export interface Edges { inset(r: Rect, s: number): number; edge(r: Rect, s: number): number }
export function edgesFrom(level: Pick<Level, 'solids'>, opaque: Opaque): Edges {
  const byRect = new Map(level.solids.map(r => [r, profiles(r, opaque)]));
  const get = (a: Float32Array, i: number) => a[((i % a.length) + a.length) % a.length]!;
  return {
    inset(r, s) { const p = byRect.get(r); return p ? get(p.smooth, Math.round(s / STEP)) : 0; },
    edge(r, s) { const p = byRect.get(r); return p ? p.edgeAt(s) : 0; },
  };
}

const edges = new WeakMap<Level, Edges>();
/** The level's insets once its rock picture has been read (TerrainLayer does it), else undefined. */
export const edgesOf = (level: Level) => edges.get(level);
export const setEdges = (level: Level, e: Edges) => { edges.set(level, e); };
