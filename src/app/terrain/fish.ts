import type { Rect } from '../../core/geom';
import { surfaceAt, type WaterBody } from '../../core/water';

/** A fish on screen: where, which way it faces (+1 right), how visible (0..1: it fades in from the murk and back);
 *  `kind`: 0 the small schooling one, 1.. the bigger loners (the biome picks the species); `tail`: its beat, 0 or 1. */
export interface Fish { x: number; y: number; dir: 1 | -1; alpha: number; body: number; kind: number; tail: 0 | 1 }

const hash = (a: number, b: number, s = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Pools narrower or shallower than this get no fish. */
export const FISH_MIN = { w: 120, h: 36 };
const MARGIN = { side: 18, top: 12, bottom: 8 }, FADE = 1.2;
/** Half the longest fish (px): a crossing keeps its fish this far inside its open stretch. */
const HALF = 19;

/**
 * The fish in the water at game time t: a pure function of the level's water and the clock, so every player sees the
 * same ones. Each body has lanes of episodes (one per 500 px of width for the schools, one for a loner): in most
 * episodes a school of small fish, or one bigger fish, crosses at its own depth and speed, fading in from the murk and out
 * again. They keep inside the swimmable part of the body (below its current surface, off the rock, within 110 px of the
 * surface where the water is clear enough to see them). Rising water: each crossing takes its depth and stretch from the
 * surface as it stood when the crossing began (surfaceAt), so a school never jumps while the water climbs over it.
 * `tops[i]`: body i's surface now. `solids`: the level's rock; a crossing keeps to an open stretch of water at its depth
 * (water rectangles often reach into rock), and a depth with no open stretch long enough is not used.
 */
export function fishAt(water: readonly (Rect | WaterBody)[], tops: readonly number[], t: number, solids: readonly Rect[] = []): Fish[] {
  const out: Fish[] = [];
  water.forEach((r, i) => {
    const now = tops[i] ?? r.y, y1 = r.y + r.h - MARGIN.bottom;
    if (r.w < FISH_MIN.w) return;
    const lanes = 1 + Math.floor(r.w / 500);
    for (let lane = 0; lane <= lanes; lane++) { // lanes 0..lanes-1: schools; the last: a loner
      const loner = lane === lanes, id = i * 16 + lane;
      const P = (loner ? 16 : 11) + hash(id, r.x, 3) * 10, k = Math.floor(t / P + hash(id, 1, 4)), u = t - (k - hash(id, 1, 4)) * P;
      if (hash(id, k, 5) < (loner ? 0.35 : 0.15)) continue; // a quiet episode
      const top = 'rise' in r && r.rise ? Math.max(now, surfaceAt(r, Math.max(0, t - u))) : now, y0 = top + MARGIN.top; // the surface when this crossing began
      if (r.y + r.h - top < FISH_MIN.h) continue;
      const n = loner ? 1 : 3 + Math.floor(hash(id, k, 7) * 4), speed = loner ? 10 + hash(id, k, 9) * 8 : 18 + hash(id, k, 9) * 16;
      const dir: 1 | -1 = hash(id, k, 11) < 0.5 ? 1 : -1, kind = loner ? 1 + Math.floor(hash(id, k, 23) * 2) : 0;
      // a depth with an open stretch: up to 4 tries; a school spreads about 10 px round its depth
      let yc = 0, x0 = 0, x1 = 0;
      for (let j = 0; j < 4 && x1 - x0 < OPEN; j++) {
        yc = y0 + 4 + hash(id, k, 17 + j * 2) * Math.min(106, Math.max(0, y1 - y0 - 8));
        const runs = openRuns(r.x + MARGIN.side, r.x + r.w - MARGIN.side, yc - BAND, yc + BAND, solids).map(([a, b]) => [a + HALF, b - HALF] as [number, number]);
        const long = runs.filter(q => q[1] - q[0] >= OPEN); // pools split by rock: any open stretch, by turns
        [x0, x1] = long[Math.floor(hash(id, k, 25 + j) * long.length)] ?? [0, 0];
      }
      if (x1 - x0 < OPEN) continue;
      const len = Math.min(x1 - x0, speed * (P - 2)), dur = len / speed, t0 = hash(id, k, 13) * Math.max(0.01, P - 1 - dur);
      const tt = u - t0;
      if (tt < 0 || tt > dur) continue;
      const start = dir > 0 ? x0 + hash(id, k, 15) * (x1 - x0 - len) : x1 - hash(id, k, 15) * (x1 - x0 - len);
      for (let m = 0; m < n; m++) {
        const lag = m * (17 + hash(m, k, 19) * 10), dy = m ? (hash(m, k, 21) - 0.5) * 12 : 0;
        const x = start + dir * (speed * tt - lag), y = yc + dy + Math.sin(t * 2 + m * 1.7 + k) * 1.5;
        if ((x - x0) * (x1 - x) < 0) continue; // a straggler still behind the start, or past the end
        const alpha = Math.max(0, Math.min(1, (tt - lag / speed) / FADE, (dur - tt) / FADE)); // each fades in from where it shows
        out.push({ x: Math.round(x), y: Math.round(Math.min(y1, Math.max(y0, y))), dir, alpha, body: m, kind, tail: (Math.floor(t * (loner ? 3 : 6) + m * 0.5) % 2) as 0 | 1 });
      }
    }
  });
  return out;
}

/** Shortest open stretch a crossing needs (px); half-height of the band a school fills round its depth. */
const OPEN = 60, BAND = 12, CLEAR = 8;
/** The stretches of [a, b) at rows [ya, yb) clear of rock by CLEAR px on each side, as [x0, x1] pairs. */
export function openRuns(a: number, b: number, ya: number, yb: number, solids: readonly Rect[]): [number, number][] {
  let runs: [number, number][] = [[a, b]];
  for (const s of solids) {
    if (s.y >= yb || s.y + s.h <= ya || s.x - CLEAR >= b || s.x + s.w + CLEAR <= a) continue;
    runs = runs.flatMap(([p, q]) => [[p, Math.min(q, s.x - CLEAR)], [Math.max(p, s.x + s.w + CLEAR), q]] as [number, number][]).filter(([p, q]) => q > p);
  }
  return runs;
}

/** A species: length and height (px), back, flank, belly, fin colours, and a mark (bars, a stripe, spots, whiskers). */
export interface Species { L: number; H: number; c: [string, string, string, string]; mark?: 'bars' | 'stripe' | 'spots' | 'whiskers' }
/** Per biome: [the schooling one, two loners]. */
export const SPECIES: Record<string, [Species, Species, Species]> = { // warm or pale against each biome's dark water; schools 14-16 px, loners 30-36
  plains: [{ L: 15, H: 5, c: ['#8a6a2a', '#e8b84a', '#fff0c0', '#c86a2a'] }, { L: 30, H: 10, c: ['#8a2a1a', '#e0603a', '#ffd0a0', '#f0a040'], mark: 'bars' }, { L: 34, H: 9, c: ['#5a6a2a', '#b8c878', '#f4f4d8', '#7a8a3a'], mark: 'spots' }],
  jungle: [{ L: 14, H: 6, c: ['#1a4a9a', '#4aa8f0', '#f0f8ff', '#e83a2a'], mark: 'stripe' }, { L: 30, H: 12, c: ['#8a3a10', '#f08a3a', '#ffe0a0', '#d84a20'] }, { L: 36, H: 10, c: ['#5a6468', '#c8d0d0', '#f8f8f0', '#e04a3a'] }],
  desert: [{ L: 15, H: 5, c: ['#8a5a2a', '#e8a050', '#fff0d0', '#c06030'] }, { L: 32, H: 10, c: ['#5a4024', '#b08850', '#f0dcb0', '#7a5a34'], mark: 'whiskers' }, { L: 30, H: 9, c: ['#7a5a20', '#e0b050', '#fff0c0', '#a07020'], mark: 'bars' }],
  winter: [{ L: 14, H: 5, c: ['#5a6a80', '#d0dce8', '#ffffff', '#90a0b4'] }, { L: 32, H: 10, c: ['#3a4a3a', '#8a9a7a', '#f8a060', '#f0e0c0'], mark: 'spots' }, { L: 36, H: 10, c: ['#4a5058', '#b0b8c0', '#f4f8fc', '#6a7480'], mark: 'bars' }],
  volcano: [{ L: 15, H: 5, c: ['#a08888', '#f0d8d0', '#fff8f4', '#d0a0a0'] }, { L: 30, H: 9, c: ['#a07870', '#f0c8b8', '#fff4ec', '#e08060'], mark: 'spots' }, { L: 34, H: 10, c: ['#b08880', '#f8e0d4', '#ffffff', '#f07040'], mark: 'stripe' }], // hot springs: pale cave fish
};

/** A fish of species `s`, facing right, tail beat `tail`, into a w x h canvas: a tapered body, a fin, an eye, a forked tail. */
function fishPicture(s: Species, tail: 0 | 1): HTMLCanvasElement {
  const T = Math.max(3, Math.round(s.L * 0.22)), w = s.L + 3, h = s.H + 6, c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = w; c.height = h;
  g.translate(1, 1); // room for the outline
  const [back, side, belly, fin] = s.c, mid = h >> 1, body = s.L - T;
  const px = (x: number, y: number, col: string, n = 1) => { g.fillStyle = col; g.fillRect(x, y, n, 1); };
  for (let x = 0; x < body; x++) { // column by column: thickest a third of the way back, rounded snout
    const u = x / body, half = Math.max(1, Math.round((s.H / 2) * Math.sin(Math.min(1, (u + 0.12) * 1.25) * Math.PI) ** 0.6)), cx = T + x;
    for (let y = -half; y < half; y++) px(cx, mid + y, y < -half / 3 ? back : y < half / 3 ? side : belly);
    if (s.mark === 'bars' && x % 5 === 2 && u > 0.2 && u < 0.85) for (let y = -half; y < 0; y++) px(cx, mid + y, back);
    if (s.mark === 'stripe' && u > 0.1) px(cx, mid - 1, fin);
    if (s.mark === 'spots' && (x * 7) % 9 === 0 && half > 2) px(cx, mid - 1 - (x % 2), back);
  }
  for (let x = 0; x < Math.round(body * 0.3); x++) px(T + Math.round(body * 0.35) + x, mid - Math.round(s.H / 2) - (x < body * 0.2 ? 1 : 0), fin); // dorsal fin
  const head = T + body - 2; px(head - 1, mid - 1, '#1a1418'); // eye, then the mouth line
  px(head + 1, mid, back);
  if (s.mark === 'whiskers') { px(head + 1, mid + 1, back, 2); px(head, mid + 2, back, 2); }
  for (let k = 0; k < T; k++) { const spread = Math.round((k / T) * (s.H / 2 + 1)) + (tail ? 1 : 0), o = tail ? 1 : 0; px(T - 1 - k, mid - spread + o, fin); px(T - 1 - k, mid + spread - 1 + o, fin); } // the forked tail, beating
  // a dark outline round it all, so it reads against the water and the plants
  const im = g.getImageData(0, 0, w, h), d = im.data, solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3]! > 0, ink: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) ink.push((y * w + x) * 4);
  for (const o of ink) { d[o] = 14; d[o + 1] = 12; d[o + 2] = 18; d[o + 3] = 255; }
  g.putImageData(im, 0, 0);
  return c;
}

const pictures = new Map<string, HTMLCanvasElement>();
/** Draws a fish (its picture cached per biome, kind, tail beat), mirrored when it swims left. */
export function drawFish(g: CanvasRenderingContext2D, f: Fish, biome: string) {
  const sp = (SPECIES[biome] ?? SPECIES.plains!)[Math.min(2, f.kind)]!, key = `${biome}:${f.kind}:${f.tail}`;
  let pic = pictures.get(key);
  if (!pic) { pic = fishPicture(sp, f.tail); pictures.set(key, pic); }
  g.globalAlpha = f.alpha;
  const x = f.x - (pic.width >> 1), y = f.y - (pic.height >> 1);
  if (f.dir > 0) g.drawImage(pic, x, y);
  else { g.save(); g.translate(x + pic.width, y); g.scale(-1, 1); g.drawImage(pic, 0, 0); g.restore(); }
  g.globalAlpha = 1;
}
