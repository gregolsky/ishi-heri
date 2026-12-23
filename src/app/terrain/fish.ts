import type { Rect } from '../../core/geom';

/** A fish on screen: where, which way it faces (+1 right), how visible (0..1: it fades in from the murk and back). */
export interface Fish { x: number; y: number; dir: 1 | -1; alpha: number; body: number }

const hash = (a: number, b: number, s = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Pools narrower or shallower than this get no fish. */
export const FISH_MIN = { w: 120, h: 36 };
const MARGIN = { side: 18, top: 12, bottom: 8 }, FADE = 1.2;

/**
 * The fish in the water at game time t: a pure function of the level's water and the clock, so every player sees the
 * same ones. Each body runs through episodes of 12-24 s; in some of them one fish or a small group crosses at its own
 * depth and speed, fading in from the murk and out again, then the water is empty until the next. They keep inside the
 * swimmable part of the body (below its current surface, off the rock, within 110 px of the surface where the water
 * is clear enough to see them), which follows the water as it rises.
 * `tops[i]`: body i's surface now. `solids`: the level's rock; a crossing keeps to an open stretch of water at its depth
 * (water rectangles often reach into rock), and a depth with no open stretch long enough is not used.
 */
export function fishAt(water: readonly Rect[], tops: readonly number[], t: number, solids: readonly Rect[] = []): Fish[] {
  const out: Fish[] = [];
  water.forEach((r, i) => {
    const top = tops[i] ?? r.y, y0 = top + MARGIN.top, y1 = r.y + r.h - MARGIN.bottom;
    if (r.w < FISH_MIN.w || r.y + r.h - top < FISH_MIN.h) return;
    const P = 12 + hash(i, r.x, 3) * 12, k = Math.floor(t / P), u = t - k * P;
    if (hash(i, k, 5) > 0.55) return; // a quiet episode
    const n = 1 + Math.floor(hash(i, k, 7) ** 2 * 4), speed = 16 + hash(i, k, 9) * 22, dir: 1 | -1 = hash(i, k, 11) < 0.5 ? 1 : -1;
    // a depth with an open stretch: up to 4 tries; the school spreads about 12 px round its depth
    let yc = 0, x0 = 0, x1 = 0;
    for (let j = 0; j < 4 && x1 - x0 < OPEN; j++) {
      yc = y0 + hash(i, k, 17 + j * 2) * Math.min(110, Math.max(0, y1 - y0));
      const runs = openRuns(r.x + MARGIN.side, r.x + r.w - MARGIN.side, yc - BAND, yc + BAND, solids);
      const long = runs.filter(q => q[1] - q[0] >= OPEN); // pools split by rock: any open stretch, by turns
      [x0, x1] = long[Math.floor(hash(i, k, 25 + j) * long.length)] ?? [0, 0];
    }
    if (x1 - x0 < OPEN) return;
    const len = Math.min(x1 - x0, speed * (P - 2)), dur = len / speed, t0 = hash(i, k, 13) * Math.max(0.01, P - 1 - dur);
    const tt = u - t0;
    if (tt < 0 || tt > dur) return;
    const start = dir > 0 ? x0 + hash(i, k, 15) * (x1 - x0 - len) : x1 - hash(i, k, 15) * (x1 - x0 - len);
    const alpha = Math.min(1, tt / FADE, (dur - tt) / FADE);
    for (let m = 0; m < n; m++) {
      const lag = m * (9 + hash(m, k, 19) * 10), dy = m ? (hash(m, k, 21) - 0.5) * 14 : 0;
      const x = start + dir * (speed * tt - lag), y = yc + dy + Math.sin(t * 2 + m * 1.7 + k) * 1.5;
      if ((x - x0) * (x1 - x) < 0) continue; // a straggler still behind the start, or past the end
      out.push({ x: Math.round(x), y: Math.round(Math.min(y1, Math.max(y0, y))), dir, alpha, body: m });
    }
  });
  return out;
}

/** Shortest open stretch a crossing needs (px); half-height of the band a school fills round its depth. */
const OPEN = 60, BAND = 12, CLEAR = 8;
/** The stretches of [a, b) at rows [ya, yb) clear of rock by CLEAR px on each side, as [x0, x1] pairs. */
function openRuns(a: number, b: number, ya: number, yb: number, solids: readonly Rect[]): [number, number][] {
  let runs: [number, number][] = [[a, b]];
  for (const s of solids) {
    if (s.y >= yb || s.y + s.h <= ya || s.x - CLEAR >= b || s.x + s.w + CLEAR <= a) continue;
    runs = runs.flatMap(([p, q]) => [[p, Math.min(q, s.x - CLEAR)], [Math.max(p, s.x + s.w + CLEAR), q]] as [number, number][]).filter(([p, q]) => q > p);
  }
  return runs;
}

/** Biome colours: back, flank, belly. */
const LOOK: Record<string, [string, string, string]> = {
  plains: ['#4e6a7a', '#8eaabb', '#d4dcd8'], jungle: ['#8a3a22', '#d86a3a', '#f0c070'], desert: ['#6e5a3a', '#b89a62', '#e8d8a8'],
  winter: ['#3e5068', '#8ea4bc', '#dce6f0'], volcano: ['#6a4a4e', '#c09088', '#ecd8cc'],
};

/** A fish 7-9 px long: back, flank, belly, a dark eye and a forked tail. */
export function drawFish(g: CanvasRenderingContext2D, f: Fish, biome: string) {
  const [back, side, belly] = LOOK[biome] ?? LOOK.plains!, L = 7 + (f.body % 2) * 2, d = f.dir, hx = f.x + d * (L >> 1);
  g.globalAlpha = f.alpha;
  const px = (dx: number, dy: number, c: string, w = 1) => { g.fillStyle = c; g.fillRect(d > 0 ? hx - dx - w + 1 : hx + dx, f.y + dy, w, 1); };
  px(1, -1, back, L - 3); px(0, 0, side, L - 1); px(1, 1, belly, L - 3);
  px(1, 0, '#1a1418'); // eye
  px(L - 1, -1, back); px(L, -2, back); px(L - 1, 1, back); px(L, 2, back); // tail
  g.globalAlpha = 1;
}
