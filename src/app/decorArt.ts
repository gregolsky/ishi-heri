/**
 * Decoration art drawn in code: every item is a small pixel buffer (anchor = the ground / ceiling / wall point it hangs on),
 * built once per variant and frame and cached as a canvas by decorLayer.ts. Pure (no DOM), so tests can inspect it.
 * Light comes from the upper left, outlines are one pixel, colours are 3-4 step ramps picked to sit on the baked terrain.
 */

export interface Pix { w: number; h: number; ax: number; ay: number; px: Uint32Array }

/** 0xAABBGGRR, the byte order ImageData wants on little-endian machines. */
export const rgb = (hex: string, a = 255) => { const n = parseInt(hex.slice(1), 16); return ((a << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >>> 16)) >>> 0; };
const pix = (w: number, h: number, ax: number, ay: number): Pix => ({ w, h, ax, ay, px: new Uint32Array(w * h) });
const put = (p: Pix, x: number, y: number, c: number) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < p.w && y < p.h) p.px[y * p.w + x] = c; };
const get = (p: Pix, x: number, y: number) => (x >= 0 && y >= 0 && x < p.w && y < p.h ? p.px[y * p.w + x]! : 0);

/** A small seeded generator, so variant k of an item is the same everywhere. */
export function rng(seed: number) {
  let s = (seed * 2654435761 + 0x9e3779b9) >>> 0;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Fills an ellipse, shading it in bands by how much it faces the upper-left light. `ramp` is dark..light. */
function blob(p: Pix, cx: number, cy: number, rx: number, ry: number, ramp: readonly number[], lift = 0) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const u = (x + 0.5 - cx) / rx, v = (y + 0.5 - cy) / ry;
      if (u * u + v * v > 1) continue;
      const lit = (-u * 0.6 - v * 0.8) * 0.5 + 0.5 + lift; // 0 = away from the light, 1 = facing it
      put(p, x, y, ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(lit * ramp.length)))]!);
    }
}

/** One-pixel outline around everything drawn (outside it), in `c`; `skipBelow` leaves the bottom edge open (ground contact). */
function outline(p: Pix, c: number, skipBelow = -1) {
  const src = p.px.slice();
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (src[y * p.w + x]) continue;
    if (skipBelow >= 0 && y >= skipBelow) continue;
    const n = (dx: number, dy: number) => { const X = x + dx, Y = y + dy; return X >= 0 && Y >= 0 && X < p.w && Y < p.h && src[Y * p.w + X]! !== 0; };
    if (n(1, 0) || n(-1, 0) || n(0, 1) || n(0, -1)) p.px[y * p.w + x] = c;
  }
}

/** A line of pixels from (x0,y0) to (x1,y1). */
function line(p: Pix, x0: number, y0: number, x1: number, y1: number, c: number) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) put(p, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c);
}

/** Bends a buffer: row y moves `dx(y)` px sideways (whole pixels), for swaying plants; anchor rows stay. */
export function shear(src: Pix, dx: (y: number) => number): Pix {
  const out = pix(src.w, src.h, src.ax, src.ay);
  for (let y = 0; y < src.h; y++) { const d = Math.round(dx(y)); for (let x = 0; x < src.w; x++) { const c = src.px[y * src.w + x]!; if (c) put(out, x + d, y, c); } }
  return out;
}

// ---------- palettes, tuned against the baked terrain and backdrops ----------
const C = {
  ink: rgb('#1d1a24'), inkG: rgb('#182418'), inkJ: rgb('#0e2016'), inkD: rgb('#20130b'), inkW: rgb('#34485c'), inkV: rgb('#161016'),
  grass: ['#26401f', '#3a6230', '#58863a', '#86ad4c', '#b6cf6c'].map(c => rgb(c)),
  leafJ: ['#123626', '#1f5a3a', '#33844a', '#5aae56', '#9cd070'].map(c => rgb(c)),
  shrubD: ['#3a3220', '#5a5230', '#7e7440', '#a49656', '#c8b878'].map(c => rgb(c)),
  twig: ['#4e3420', '#76542e', '#9e7644', '#c49c62', '#e0c08a'].map(c => rgb(c)),
  stoneD: ['#4a3024', '#6e4c38', '#946c52', '#b89070'].map(c => rgb(c)),
  snow: ['#7c9cb8', '#a8c4da', '#d2e4f0', '#f4faff'].map(c => rgb(c)),
  ice: ['#5e98bc', '#92c8e2', '#cceef9', '#ffffff'].map(c => rgb(c)),
  frost: ['#1e3836', '#2c4e48', '#41695e', '#5f8a7a'].map(c => rgb(c)),
  pebV: ['#1a1418', '#2a2228', '#3e3238', '#5a4a4c'].map(c => rgb(c)),
  pebP: ['#2e2018', '#463026', '#604436', '#7e5c46'].map(c => rgb(c)),
  lava: ['#5a1410', '#a42a16', '#e05a1c', '#ff9a28', '#ffe07a'].map(c => rgb(c)),
  crust: rgb('#24181a'), crust2: rgb('#3e2622'),
  bark: ['#3a281a', '#5a402a', '#7e5c3a'].map(c => rgb(c)),
  vine: ['#24301a', '#3a4e22', '#56702e'].map(c => rgb(c)),
  flame: ['#c8401c', '#f07a26', '#ffc24a', '#fff2a8'].map(c => rgb(c)),
};
const FLOWERS = ['#ecd256', '#e2604c', '#f4f0e2', '#b27ad8', '#f29a3a', '#e88ab8'].map(c => rgb(c));

/** Foliage: a shaded dome made of many small leaf clumps, so it reads as leaves at 1×, not as a smooth ball. */
function foliage(p: Pix, cx: number, cy: number, rx: number, ry: number, ramp: readonly number[], r: () => number) {
  blob(p, cx, cy, rx, ry, [ramp[0]!, ramp[0]!, ramp[1]!]);
  const n = Math.round(rx * ry / 5);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()), x = cx + Math.cos(a) * d * rx * 0.92, y = cy + Math.sin(a) * d * ry * 0.92;
    const u = (x - cx) / rx, v = (y - cy) / ry, lit = (-u * 0.6 - v * 0.8) * 0.5 + 0.5;
    const k = Math.max(1, Math.min(ramp.length - 1, Math.floor(lit * (ramp.length - 0.2)) + (r() < 0.3 ? -1 : 0)));
    const s = 1.6 + r() * 1.6;
    blob(p, x, y, s, s * 0.75, [ramp[k - 1]!, ramp[k]!, ramp[Math.min(ramp.length - 1, k + 1)]!]);
  }
}

// ---------- floor plants ----------

/** Tall grass: 9-16 two-pixel blades of mixed height, some with seed heads. Anchor: bottom centre. */
export function grassTuft(v: number): Pix {
  const r = rng(101 + v), n = 9 + Math.floor(r() * 8), H = 22 + Math.floor(r() * 18), W = 18 + n * 2, p = pix(W + 12, H + 6, (W + 12) >> 1, H + 5), g = C.grass;
  for (let i = 0; i < n; i++) {
    const x0 = 6 + (i + 0.5) * W / n + (r() - 0.5) * 3, h = H * (0.4 + r() * 0.6), lean = (r() - 0.5) * 12, back = i % 3 === 0;
    for (let k = 0; k <= h; k++) {
      const u = k / h, x = x0 + lean * u * u, y = p.ay - k, c = back ? g[u < 0.5 ? 0 : 1]! : g[u < 0.25 ? 1 : u < 0.6 ? 2 : u < 0.9 ? 3 : 4]!;
      put(p, x, y, c);
      if (u < 0.7) put(p, x + 1, y, back ? g[0]! : g[u < 0.3 ? 1 : 2]!);
    }
    if (!back && r() < 0.3) for (let s = 0; s < 4; s++) put(p, x0 + lean + (s % 2), p.ay - h - s, C.shrubD[3 + (s % 2)]!); // seed head
  }
  outline(p, C.inkG, p.ay + 1);
  return p;
}

/** A bush: irregular leafy domes over a dark base, twig tips poking out, berries or blossoms. `snowCap` frosts it (winter). */
export function bush(v: number, ramp: readonly number[] = C.grass, ink = C.inkG, snowCap = false): Pix {
  const r = rng(211 + v), W = 34 + Math.floor(r() * 22), H = 20 + Math.floor(r() * 14), p = pix(W + 14, H + 14, (W + 14) >> 1, H + 13);
  const clumps = 4 + Math.floor(r() * 4);
  for (let i = 0; i < clumps; i++) {
    const u = (i + 0.3 + r() * 0.4) / clumps, cx = 7 + u * W, rad = (0.4 + 0.6 * Math.sin(u * Math.PI)) * H * (0.45 + r() * 0.3) + 3;
    foliage(p, cx, p.ay - rad * (0.7 + r() * 0.5), rad * (0.9 + r() * 0.5), rad * (0.7 + r() * 0.3), ramp, r);
  }
  for (let i = 0; i < 4; i++) { // twig tips break the silhouette
    const a = Math.PI * (0.15 + r() * 0.7), x0 = p.ax + Math.cos(a) * W * 0.3, y0 = p.ay - H * 0.5;
    line(p, x0, y0, x0 + Math.cos(a) * (W * 0.32), y0 - Math.sin(a) * H * 0.62, C.bark[1]!);
  }
  if (snowCap) for (let x = 0; x < p.w; x++) for (let y = 0; y < p.h; y++) {
    if (!get(p, x, y)) continue;
    const d = 2 + Math.round(1.5 + Math.sin(x * 0.7 + v) * 1.5);
    for (let k = 0; k < d; k++) if (get(p, x, y + k)) put(p, x, y + k, C.snow[k === 0 ? 3 : k < d - 1 ? 2 : 1]!);
    break;
  }
  else if (v % 4 !== 3) {
    const c = FLOWERS[[1, 0, 5, 2, 4, 1][v % 6]!]!, berry = v % 2 === 0;
    for (let i = 0, n = 5 + Math.floor(r() * 6); i < n; i++) {
      const x = 6 + Math.floor(r() * (W + 2)), y = p.ay - 5 - Math.floor(r() * (H - 4));
      if (!get(p, x, y) || !get(p, x + 1, y + 1) || !get(p, x - 1, y - 1)) continue;
      if (berry) { put(p, x, y, c); put(p, x + 1, y, c); put(p, x, y + 1, c); put(p, x + 1, y + 1, C.ink); put(p, x, y, rgb('#ffffff')); put(p, x, y, c); }
      else { put(p, x, y - 1, c); put(p, x - 1, y, c); put(p, x + 1, y, c); put(p, x, y + 1, c); put(p, x, y, rgb('#f6e08a')); }
    }
  }
  outline(p, ink, p.ay + 1);
  return p;
}

/** A clump of flowers: a leafy base, stems, five-petal heads. */
export function flowers(v: number): Pix {
  const r = rng(307 + v), n = 3 + Math.floor(r() * 4), p = pix(34, 34, 17, 33), c1 = FLOWERS[Math.floor(r() * FLOWERS.length)]!, c2 = FLOWERS[Math.floor(r() * FLOWERS.length)]!;
  for (let i = 0; i < n; i++) {
    const x0 = 7 + (i + 0.5) * 20 / n + (r() - 0.5) * 3, h = 12 + r() * 16, lean = (r() - 0.5) * 8, hx = x0 + lean, hy = p.ay - h, c = i % 2 ? c1 : c2;
    line(p, x0, p.ay, hx, hy, C.grass[1]!); line(p, x0 + 1, p.ay, hx + 1, hy + 2, C.grass[2]!);
    for (const [dx, dy] of [[0, -2], [-2, -1], [2, -1], [-1, 1], [1, 1], [0, -1], [-1, 0], [1, 0], [0, 0]]) put(p, hx + dx!, hy + dy!, c);
    put(p, hx, hy - 1, rgb('#f6e08a')); put(p, hx, hy, rgb('#c89040'));
  }
  foliage(p, 17, p.ay - 3, 9, 4, C.grass, r);
  outline(p, C.inkG, p.ay + 1);
  return p;
}

/** A jungle fern: fronds arching out from the base, leaflets along each, tips drooping. */
export function fern(v: number): Pix {
  const r = rng(401 + v), H = 30 + Math.floor(r() * 16), W = H * 2 + 14, p = pix(W, H + 8, W >> 1, H + 7), n = 6 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (0.1 + 0.8 * (i + 0.5) / n) + (r() - 0.5) * 0.15, len = H * (0.75 + r() * 0.35), back = i % 2 === 1;
    for (let k = 0; k < len; k++) {
      const u = k / len, ang = a + (a < Math.PI / 2 ? -1 : 1) * u * u * 1.0;
      const x = p.ax - Math.cos(ang) * k, y = p.ay - Math.sin(ang) * k * (1 - u * 0.3);
      put(p, x, y, C.leafJ[back ? 0 : 1]!); put(p, x, y + 1, C.leafJ[0]!);
      if (k % 2 === 0 && u > 0.1) {
        const l = 4 * (1 - u) + 1.5;
        for (let s = 1; s <= l; s++) { put(p, x - Math.sin(ang) * s, y - Math.cos(ang) * s, C.leafJ[back ? 1 : u < 0.4 ? 3 : 4]!); put(p, x + Math.sin(ang) * s * 0.7, y + Math.cos(ang) * s * 0.7, C.leafJ[back ? 0 : 2]!); }
      }
    }
  }
  outline(p, C.inkJ, p.ay + 1);
  return p;
}

/** Broad jungle leaves (elephant ear): big, thick, overlapping pointed blades on stalks at several heights, lit tops, midribs. */
export function broadleaf(v: number): Pix {
  const r = rng(503 + v), n = 5 + Math.floor(r() * 4), H = 40 + Math.floor(r() * 20), p = pix(96, H + 22, 48, H + 21);
  foliage(p, p.ax, p.ay - 5, 20, 6, C.leafJ, r);
  const leaves = [...Array(n)].map((_, i) => ({ side: i % 2 ? 1 : -1, h: H * (0.35 + r() * 0.65) })).sort((a, b) => b.h - a.h); // tall ones behind
  for (const { side, h } of leaves) {
    const bx = p.ax + side * (2 + r() * 10), by = p.ay - h;
    line(p, p.ax + (r() - 0.5) * 6, p.ay, bx, by, C.leafJ[1]!); line(p, p.ax + 1, p.ay, bx + 1, by, C.leafJ[0]!);
    const L = 20 + r() * 12, Wd = 7 + r() * 4, droop = 0.35 + r() * 0.5;
    for (let k = 0; k < L; k++) {
      const u = k / L, half = Wd * Math.sin(Math.PI * Math.min(1, u * 1.1)) * (1 - u * 0.15), cx = bx + side * k * 0.95, cy = by + u * u * L * droop - 3;
      for (let s = -half; s <= half; s++) put(p, cx, cy + s, C.leafJ[s < -half * 0.45 ? 4 : s < 0 ? 3 : s < half * 0.6 ? 2 : 1]!);
      put(p, cx, cy, C.leafJ[1]!);
      if (k % 4 === 2) put(p, cx, cy - half * 0.5, C.leafJ[2]!); // veins
    }
  }
  outline(p, C.inkJ, p.ay + 1);
  return p;
}

/** A dry desert shrub: a tangle of twigs with a few tired leaf clusters (tumbleweeds break loose from these). */
export function scrub(v: number): Pix {
  const r = rng(601 + v), W = 32 + Math.floor(r() * 16), H = 18 + Math.floor(r() * 10), p = pix(W + 8, H + 8, (W + 8) >> 1, H + 7);
  for (let i = 0; i < 14; i++) {
    const a = Math.PI * (0.08 + 0.84 * r()), len = H * (0.6 + r() * 0.5), ex = p.ax - Math.cos(a) * len * (W / H) * 0.55, ey = p.ay - Math.sin(a) * len;
    const mx = (p.ax + ex) / 2 + (r() - 0.5) * 6, my = (p.ay + ey) / 2;
    line(p, p.ax + (r() - 0.5) * 5, p.ay, mx, my, C.twig[1 + (i % 2)]!); line(p, mx, my, ex, ey, C.twig[2 + (i % 2)]!);
    if (r() < 0.6) foliage(p, ex, ey, 3.5, 2.6, C.shrubD, r);
  }
  outline(p, C.inkD, p.ay + 1);
  return p;
}

/** Rocks: one to three stones, sunk a little into the floor. */
export function rocks(v: number, ramp: readonly number[] = C.stoneD, ink = C.inkD): Pix {
  const r = rng(701 + v), p = pix(44, 22, 22, 21), n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const rx = 5 + r() * 8, ry = rx * (0.55 + r() * 0.3), cx = 22 + (i - (n - 1) / 2) * 12 + (r() - 0.5) * 3;
    blob(p, cx, p.ay - ry * 0.75, rx, ry, ramp);
    line(p, cx - rx * 0.3, p.ay - ry * 1.2, cx + rx * 0.1, p.ay - ry * 0.6, ramp[0]!); // a crack
  }
  outline(p, ink, p.ay + 1);
  return p;
}

/** Volcano pebbles: 4-8 dark stones and cinders scattered along a strip of floor, a few still warm. */
export function pebbles(v: number): Pix {
  const r = rng(801 + v), p = pix(60, 16, 30, 15), n = 4 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) { const rx = 2.5 + r() * 4.5, ry = rx * (0.6 + r() * 0.3); blob(p, 5 + r() * 50, p.ay - ry * 0.8, rx, ry, r() < 0.25 ? C.pebP : C.pebV); }
  for (let i = 0; i < 4; i++) { const x = 5 + Math.floor(r() * 50); if (get(p, x, p.ay - 1)) put(p, x, p.ay - 1, C.lava[i % 2 ? 1 : 2]!); }
  outline(p, C.inkV, p.ay + 1);
  return p;
}

/** A cooled lava lump: a black ropy blob, glowing orange where it has cracked. */
export function lavaLump(v: number): Pix {
  const r = rng(851 + v), W = 26 + Math.floor(r() * 18), H = 10 + Math.floor(r() * 8), p = pix(W + 6, H + 6, (W + 6) >> 1, H + 5);
  for (let i = 0; i < 3; i++) blob(p, 3 + W * (0.25 + i * 0.25) + (r() - 0.5) * 4, p.ay - H * (0.35 + r() * 0.2), W * 0.24 + r() * 3, H * (0.4 + r() * 0.2), C.pebV);
  for (let y = 0; y < p.h; y += 3) for (let x = 0; x < p.w; x++) if (get(p, x, y) && (x + y * 2) % 7 === 0) put(p, x, y, C.pebV[0]!); // ropy folds
  for (let i = 0; i < 2 + (v % 3); i++) { // glowing cracks
    let x = 5 + r() * (W - 6), y = p.ay - 2 - r() * (H - 4);
    for (let k = 0; k < 6 + r() * 6; k++) { if (get(p, x, y)) put(p, x, y, C.lava[k % 3 === 0 ? 4 : 3]!); x += r() < 0.5 ? 1 : 0; y += r() < 0.5 ? -1 : 1; }
  }
  outline(p, C.inkV, p.ay + 1);
  return p;
}

/** A small steam vent: a low lip of dark crust around a glowing slit, the rock beside it warm (steam: decorMotion.steam). */
export function vent(v: number): Pix {
  const r = rng(871 + v), W = 26 + Math.floor(r() * 10), H = 6 + Math.floor(r() * 3), p = pix(W + 8, H + 6, (W + 8) >> 1, H + 5);
  for (let x = -W / 2 - 3; x <= W / 2 + 3; x++) for (let k = 0; k < 3; k++) put(p, p.ax + x, p.ay - k, rgb('#ff6a20', Math.max(0, Math.round(60 - Math.abs(x) * 3))));
  for (const side of [-1, 1]) { // two lips of crust
    for (let x = 2; x < W / 2; x++) { const h = Math.round(H * Math.sin(Math.PI * (x - 2) / (W / 2 - 2)) * (0.7 + 0.3 * Math.sin(x + v))); for (let k = 0; k < h; k++) put(p, p.ax + side * x, p.ay - k, C.pebV[k >= h - 1 ? 3 : side < 0 ? 2 : 1]!); }
  }
  for (let k = 0; k < 4; k++) for (let x = -1; x <= 1; x++) put(p, p.ax + x, p.ay - k, C.lava[k === 0 ? 2 : Math.abs(x) ? 3 : 4]!);
  outline(p, C.inkV, p.ay + 1);
  return p;
}

/** A snowdrift: a long soft mound, blue in its shadow, a crest line and sparkles. */
export function snowdrift(v: number): Pix {
  const r = rng(901 + v), W = 50 + Math.floor(r() * 50), H = 9 + Math.floor(r() * 10), p = pix(W + 4, H + 3, (W + 4) >> 1, H + 2);
  const peak = 0.3 + r() * 0.4;
  for (let x = 0; x < W; x++) {
    const u = x / W, s = u < peak ? u / peak / 2 : 0.5 + (u - peak) / (1 - peak) / 2, h = H * Math.pow(Math.sin(Math.PI * s), 0.75) + Math.sin(x * 0.4 + v) * 0.6;
    for (let k = 0; k < h; k++) put(p, 2 + x, p.ay - k, C.snow[k > h - 2 ? 3 : u > peak + 0.05 && k > 1 ? 1 : k > h * 0.45 ? 2 : 1]!);
  }
  for (let i = 0; i < 4; i++) { const x = 3 + Math.floor(r() * (W - 4)); for (let y = 0; y < p.h; y++) if (get(p, x, y)) { put(p, x, y + 1 + (i % 2), rgb('#ffffff')); break; } }
  outline(p, C.snow[0]!, p.ay + 1);
  return p;
}

/** A campfire: ring of stones and crossed logs (the flames are frames: campfireFlame). Anchor: ground centre. */
export function campfireBase(v: number): Pix {
  const r = rng(1001 + v), p = pix(46, 16, 23, 15);
  line(p, 10, 14, 34, 7, C.bark[1]!); line(p, 10, 13, 34, 6, C.bark[2]!); line(p, 11, 7, 35, 14, C.bark[0]!); line(p, 11, 6, 35, 13, C.bark[1]!);
  for (let i = 0; i < 7; i++) blob(p, 4 + i * 6.3 + (r() - 0.5), 13 - (i === 0 || i === 6 ? 0 : 1), 3.2 + r(), 2.6, C.pebP);
  outline(p, C.ink, p.ay + 1);
  return p;
}

/** Flame frame k of 4: tongues licking up from the logs. */
export function campfireFlame(v: number, k: number): Pix {
  const r = rng(1101 + v * 7 + k), p = pix(26, 30, 13, 29);
  for (let i = 0; i < 4; i++) {
    const cx = 6 + i * 4.5 + (r() - 0.5) * 2, h = 12 + r() * 13 * (i === 1 || i === 2 ? 1.2 : 0.7);
    for (let y = 0; y < h; y++) { const u = y / h, w = (1 - u) * 3.6 * (1 - u * 0.3); for (let x = -w; x <= w; x++) put(p, cx + x + Math.sin(u * 5 + k) * u * 2, p.ay - y, C.flame[u > 0.7 ? 0 : Math.abs(x) > w * 0.6 ? 1 : u > 0.35 ? 2 : 3]!); }
  }
  return p;
}

// ---------- hanging and wall pieces ----------

/** A vine hanging from a ceiling (anchor at the top): a rope stem, leaves of uneven size and spacing, bare stretches, some flowering. */
export function vine(v: number): Pix {
  const r = rng(1201 + v), L = 44 + Math.floor(r() * 84), p = pix(36, L + 10, 18, 0), bend = (r() - 0.5) * 9, ph = r() * 6, flowering = v % 3 === 0;
  const xAt = (y: number) => 18 + Math.sin(y / L * 3 + ph) * bend * (y / L);
  for (let y = 0; y < L; y++) { const x = xAt(y); put(p, x, y, C.vine[2]!); put(p, x + 1, y, (y >> 1) % 2 ? C.vine[0]! : C.vine[1]!); } // twisted rope
  let side = r() < 0.5 ? 1 : -1;
  for (let y = 3 + r() * 4; y < L - 2; y += 4 + r() * 7) {
    if (r() < 0.18) { y += 6 + r() * 8; continue; } // a bare stretch of rope
    const x = xAt(y), len = 5 + r() * 7, wid = 1.6 + len * 0.3, ang = 0.45 + r() * 0.6; // a pointed leaf hanging out and down
    for (let k = 0; k < len; k++) {
      const u = k / len, half = wid * Math.sin(Math.PI * u), cx = x + side * Math.cos(ang) * k, cy = y + Math.sin(ang) * k;
      for (let s = -half; s <= half; s++) put(p, cx, cy + s, C.leafJ[s < 0 ? (u < 0.5 ? 3 : 4) : 2]!);
      put(p, cx, cy + half, C.leafJ[1]!);
    }
    if (flowering && r() < 0.35) { const fx = x - side * 2, fy = y + 1, c = FLOWERS[[1, 5, 4][v % 3]!]!; put(p, fx, fy, c); put(p, fx - 1, fy + 1, c); put(p, fx + 1, fy + 1, c); put(p, fx, fy + 2, c); put(p, fx, fy + 1, rgb('#f6e08a')); }
    side = r() < 0.75 ? -side : side;
  }
  for (let k = 0; k < 6; k++) put(p, xAt(L) + Math.cos(k * 0.9) * 2, L + Math.sin(k * 0.9) * 2, C.vine[2]!); // curling tip
  outline(p, C.inkJ);
  return p;
}

/** Icicles hanging from a ceiling (anchor at the top): 2-6 tapering spikes under a lip of snow, lit edge. */
export function icicles(v: number): Pix {
  const r = rng(1301 + v), n = 2 + Math.floor(r() * 5), p = pix(10 + n * 7, 34, (10 + n * 7) >> 1, 0);
  for (let x = 2; x < p.w - 2; x++) { put(p, x, 0, C.snow[3]!); put(p, x, 1, C.snow[2]!); if ((x * 5 + v) % 4) put(p, x, 2, C.snow[1]!); }
  for (let i = 0; i < n; i++) {
    const cx = 5 + i * 7 + (r() - 0.5) * 2, len = 7 + r() * 24, w = 2 + r() * 2;
    for (let y = 2; y < len; y++) { const half = w * (1 - y / len); for (let x = -half; x <= half; x++) put(p, cx + x, y, C.ice[x < -half * 0.3 ? 3 : x < half * 0.4 ? 2 : 1]!); }
  }
  outline(p, C.inkW);
  return p;
}

/**
 * A lava tongue seeping out of a glowing crack in a rock face and creeping down it, frame k of LAVA_FRAMES (one slow cycle):
 * a jagged crack glowing along the rock, a crusted channel with bright lava pulsing down it, sometimes a branch, a tip that
 * swells, drips and cools dark, and a soft glow on the rock around it. Anchor: the crack. It hangs on the face, never on a floor.
 */
export const LAVA_FRAMES = 8;
export function lavaTongue(v: number, k: number): Pix {
  const r = rng(1401 + v), L = 34 + Math.floor(r() * 36), W = 8 + Math.floor(r() * 4), p = pix(W + 40, L + 30, (W + 40) >> 1, 6), wig = r() * 6, lean = v % 2 ? 3 : -3;
  const xAt = (y: number) => p.ax + Math.sin(y / 11 + wig) * 2.5 + (y / L) * lean;
  const widthAt = (y: number) => Math.max(2, W * (1 - (y / L) * 0.55));
  for (let y = -4; y < L + 10; y++) for (let x = -W - 10; x <= W + 10; x++) { // soft glow on the rock
    const yy = Math.max(0, Math.min(L, y)), d = Math.abs(x) - widthAt(yy) / 2;
    if (d > 0) put(p, xAt(yy) + x, y + 6, rgb('#ff6a1e', Math.max(0, Math.round(80 - d * 9))));
  }
  let cy = 6; // the crack it seeps from: a jagged line across the rock, dark lips and a bright core
  for (let x = -W / 2 - 14; x <= W / 2 + 14; x++) {
    cy += r() < 0.3 ? (r() < 0.5 ? -1 : 1) : 0; cy = Math.max(4, Math.min(8, cy));
    const hot = Math.abs(x) < W / 2 + 6;
    put(p, p.ax + x, cy - 1, C.crust); put(p, p.ax + x, cy, hot ? C.lava[Math.abs(x) < W / 2 ? 4 : 3]! : C.lava[1]!); put(p, p.ax + x, cy + 1, C.crust);
  }
  const channel = (x0: (y: number) => number, len: number, w0: number) => {
    for (let y = 0; y < len; y++) {
      const w = Math.max(2, w0 * (1 - (y / len) * 0.55)), xs = x0(y) - w / 2, u = y / len;
      for (let x = -1; x <= w; x++) {
        const edge = x < 1 || x >= w - 1, pulse = ((y - k * 3 + 240) % 24) < 5;
        put(p, xs + x, y + 7, x < 0 || x >= w ? C.crust : edge ? C.lava[0]! : (y < 3 ? C.lava[4]! : C.lava[pulse ? 3 : x < w / 3 && u < 0.4 ? 3 : u > 0.7 ? 1 : 2]!));
      }
    }
  };
  channel(xAt, L, W);
  if (v % 3 === 1) { const at = Math.floor(L * 0.35), side = v % 2 ? 1 : -1; channel(y => xAt(at) + side * y * 0.6, Math.floor(L * 0.45), W * 0.45); }
  const tipY = L + 7, sw = (k % LAVA_FRAMES) / LAVA_FRAMES; // the tip swells; a drop falls from it and cools dark
  blob(p, xAt(L), tipY, 2 + sw * 2, 2 + sw * 1.5, [C.lava[0]!, C.lava[1]!, C.lava[2]!]);
  if (sw >= 0.5) { const dy = Math.round((sw - 0.5) * 2 * 16); for (let j = 0; j < 2; j++) { put(p, xAt(L) + j, tipY + 4 + dy, sw > 0.8 ? C.crust2 : C.lava[3]!); put(p, xAt(L) + j, tipY + 5 + dy, sw > 0.8 ? C.crust : C.lava[2]!); } }
  for (let i = 0; i < 4; i++) { const y = 10 + Math.floor(r() * (L - 10)); put(p, xAt(y) + (i % 2 ? 1 : -1) * (widthAt(y) / 2 + 1), y + 7, C.crust2); }
  return p;
}

/** Roots hanging from a ledge's underside or out of a rock face's top corner (anchor at the top): a few thin, forking strands. */
export function roots(v: number, ramp: readonly number[] = C.bark, ink = C.inkD): Pix {
  const r = rng(1601 + v), L = 14 + Math.floor(r() * 26), p = pix(28, L + 4, 14, 0);
  for (let s = 0, n = 2 + Math.floor(r() * 3); s < n; s++) {
    let x = 14 + (r() - 0.5) * 12, len = L * (0.5 + r() * 0.5), dx = (r() - 0.5) * 0.5;
    for (let y = 0; y < len; y++) { put(p, x, y, ramp[y < 3 ? 0 : 1 + ((y >> 2) % 2)]!); x += dx + (r() - 0.5) * 0.5; if (r() < 0.06) { const bx = x; for (let k = 0; k < 4; k++) put(p, bx + (dx > 0 ? -k : k) * 0.7, y + k, ramp[1]!); } }
  }
  outline(p, ink);
  return p;
}

/** Moss (or rime) clinging to a rock face below its top corner (anchor at the top): a lumpy patch with dripping tendrils. */
export function moss(v: number, ramp: readonly number[] = C.leafJ, ink = C.inkJ): Pix {
  const r = rng(1701 + v), W = 14 + Math.floor(r() * 14), p = pix(W + 6, 34, (W + 6) >> 1, 0);
  for (let x = 3; x < W + 3; x++) {
    const h = 3 + Math.round(Math.sin((x - 3) / W * Math.PI) * (4 + r() * 3) + (r() < 0.2 ? 6 + r() * 12 : 0));
    for (let y = 0; y < h; y++) put(p, x, y, ramp[y === 0 ? 3 : y > h - 2 ? 1 : (x + y) % 3 ? 2 : 3]!);
  }
  outline(p, ink);
  return p;
}

/** Water plants on a pool's bed (seen through the water): a few long ribbons. Anchor: bottom centre. */
export function weed(v: number): Pix {
  const r = rng(1801 + v), H = 16 + Math.floor(r() * 18), p = pix(22, H + 2, 11, H + 1);
  for (let s = 0, n = 3 + Math.floor(r() * 3); s < n; s++) {
    const x0 = 11 + (r() - 0.5) * 12, h = H * (0.5 + r() * 0.5), ph = r() * 6;
    for (let y = 0; y < h; y++) { const x = x0 + Math.sin(y / 5 + ph) * 1.5; put(p, x, p.ay - y, C.grass[y > h * 0.6 ? 3 : 2]!); put(p, x + 1, p.ay - y, C.grass[1]!); }
  }
  outline(p, C.inkG, p.ay + 1);
  return p;
}

// ---------- large pieces: one or two per cluster, so a screen has a few landmarks ----------


/** A giant rib cage half sunk in the ground: a curved spine and 5-8 ribs, bleached bone. */
export function ribcage(v: number): Pix {
  const r = rng(2001 + v), n = 5 + Math.floor(r() * 4), L = 60 + n * 10, H = 34 + Math.floor(r() * 16), p = pix(L + 16, H + 8, (L + 16) >> 1, H + 6);
  const bone = ['#8a7a62', '#b8a888', '#ddd0b0', '#f4ecd8'].map(c => rgb(c));
  const spineY = (x: number) => p.ay - H + 6 + Math.pow((x - p.ax) / (L / 2), 2) * 10;
  for (let x = 8; x < L + 8; x++) { put(p, x, spineY(x), bone[3]!); put(p, x, spineY(x) + 1, bone[1]!); if (x % 5 === 0) put(p, x, spineY(x) - 1, bone[2]!); }
  for (let i = 0; i < n; i++) {
    const x0 = 14 + i * (L - 12) / n, h = (p.ay - spineY(x0)) * (0.85 + r() * 0.15), lean = (x0 - p.ax) / L * 10;
    for (let k = 0; k < h; k++) { const u = k / h, x = x0 + Math.sin(u * Math.PI * 0.9) * (8 + lean) ; put(p, x, spineY(x0) + k, bone[u < 0.5 ? 2 : 1]!); put(p, x + 1, spineY(x0) + k, bone[u < 0.3 ? 3 : 2]!); }
  }
  outline(p, rgb('#2a2018'), p.ay + 1);
  return p;
}

/** A tall saguaro-like cactus with one to three arms, ribbed. */
export function cactus(v: number): Pix {
  const r = rng(2101 + v), H = 50 + Math.floor(r() * 34), p = pix(44, H + 6, 22, H + 5), g = ['#2c4a26', '#3e6632', '#5a8a40', '#86b25a'].map(c => rgb(c));
  const trunk = (cx: number, y0: number, y1: number, w: number) => { for (let y = y0; y <= y1; y++) for (let x = -w; x <= w; x++) put(p, cx + x, y, g[x < -w / 2 ? 2 : x === 0 ? 3 : x > w / 2 ? 0 : 1]!); for (let x = -w + 1; x < w; x++) put(p, cx + x, y0 - 1, g[2]!); };
  trunk(22, p.ay - H, p.ay, 4);
  for (let a = 0, n = 1 + (v % 3); a < n; a++) {
    const side = a % 2 ? 1 : -1, y = p.ay - H * (0.35 + r() * 0.3), up = 10 + r() * 14, cx = 22 + side * 12;
    for (let x = 22 + side * 4; side > 0 ? x <= cx : x >= cx; x += side) for (let k = -2; k <= 2; k++) put(p, x, y + k, g[k < 0 ? 2 : 1]!);
    trunk(cx, y - up, y + 2, 3);
  }
  for (let y = p.ay - H; y < p.ay; y += 4) put(p, 22 + ((y >> 2) % 2 ? 2 : -2), y, rgb('#e8e0b0')); // spines
  outline(p, C.inkG, p.ay + 1);
  return p;
}

/** A tall termite mound: a lumpy earthen spire. */
export function mound(v: number): Pix {
  const r = rng(2201 + v), H = 40 + Math.floor(r() * 30), W = 24 + Math.floor(r() * 10), p = pix(W + 16, H + 6, (W + 16) >> 1, H + 5);
  for (let y = 0; y < H; y++) { const u = y / H, w = W / 2 * (1 - u * 0.75) + Math.sin(y * 0.7 + v) * 1.5; for (let x = -w; x <= w; x++) put(p, p.ax + x + Math.sin(u * 3 + v) * 2, p.ay - y, C.stoneD[x < -w * 0.3 ? 3 : x < w * 0.4 ? 2 : 1]!); }
  for (let i = 0; i < 3; i++) { const sx = p.ax + (i - 1) * W * 0.35, sh = H * (0.3 + r() * 0.25); for (let y = 0; y < sh; y++) for (let x = -3; x <= 3; x++) put(p, sx + x, p.ay - y, C.stoneD[x < 0 ? 2 : 1]!); }
  for (let i = 0; i < 6; i++) put(p, p.ax + (r() - 0.5) * W * 0.6, p.ay - r() * H * 0.8, C.stoneD[0]!); // holes
  outline(p, C.inkD, p.ay + 1);
  return p;
}

/** A small snow-laden pine. */
export function pine(v: number): Pix {
  const r = rng(2301 + v), H = 54 + Math.floor(r() * 30), p = pix(52, H + 6, 26, H + 5), n = 4 + Math.floor(r() * 2);
  for (let y = 0; y < 8; y++) { put(p, 25, p.ay - y, C.bark[0]!); put(p, 26, p.ay - y, C.bark[1]!); }
  for (let i = 0; i < n; i++) {
    const top = p.ay - 6 - (H - 6) * (i + 1) / n, base = top + (H - 6) / n * 1.6, w0 = 23 * (1 - i / (n + 0.5));
    for (let y = Math.floor(top); y < base; y++) { const w = w0 * (y - top) / (base - top); for (let x = -w; x <= w; x++) { const snowy = y - top < 3 + Math.abs(x) * 0.25 || (y === Math.floor(base) - 1 && (x + i) % 3); put(p, 26 + x, y, snowy ? C.snow[x < 0 ? 3 : 2]! : C.frost[x < -w / 3 ? 2 : x < w / 3 ? 1 : 0]!); } }
  }
  outline(p, C.inkW, p.ay + 1);
  return p;
}

/** Basalt spikes: a few dark columns with glowing ember cracks. */
export function spikes(v: number): Pix {
  const r = rng(2401 + v), n = 3 + Math.floor(r() * 3), p = pix(70, 70, 35, 68);
  for (let i = 0; i < n; i++) {
    const cx = 35 + (i - (n - 1) / 2) * (10 + r() * 4), h = 26 + r() * 38, w = 4 + r() * 3, lean = (r() - 0.5) * 8;
    for (let y = 0; y < h; y++) { const u = y / h, ww = w * (1 - u * 0.85); for (let x = -ww; x <= ww; x++) put(p, cx + x + lean * u, p.ay - y, C.pebV[x < -ww / 3 ? 3 : x < ww / 3 ? 2 : 1]!); }
    let x = cx, y = p.ay - h * 0.2; for (let k = 0; k < h * 0.5; k++) { put(p, x, y, C.lava[k % 4 ? 3 : 4]!); y -= 1; x += r() < 0.3 ? (r() < 0.5 ? -1 : 1) : 0; }
  }
  outline(p, C.inkV, p.ay + 1);
  return p;
}

// ---------- set into rock faces: low contrast (drawn see-through), never a flat shelf ----------

/** A fossil in the rock: a spiral shell or a fish skeleton. Anchor: centre. */
export function fossil(v: number): Pix {
  const p = pix(48, 40, 24, 20), c = rgb('#e8dcc0'), d = rgb('#5a4a3a');
  if (v % 2 === 0) for (let a = 0; a < 19; a += 0.05) { const rr = 1 + a * 0.95; for (const k of [0, 0.6]) put(p, 24 + Math.cos(a) * (rr + k), 20 + Math.sin(a) * (rr + k) * 0.9, a % 1.6 < 0.2 ? d : c); }
  else { line(p, 3, 20, 40, 20, c); line(p, 3, 21, 40, 21, c); for (let x = 7; x < 34; x += 4) { line(p, x, 20, x + 3, 10, c); line(p, x, 21, x + 3, 31, c); } for (let k = 0; k < 9; k++) { put(p, 40 + (k % 3), 16 + k, c); } put(p, 38, 18, d); line(p, 3, 20, 0, 14, c); line(p, 3, 21, 0, 27, c); }
  return p;
}

/** A cave painting: ochre animals and a hunter. Anchor: centre. */
export function painting(v: number): Pix {
  const r = rng(2501 + v), p = pix(60, 28, 30, 14), o = [rgb('#b0482a'), rgb('#c8783a'), rgb('#2a1a14')][v % 3]!;
  for (let i = 0, n = 2 + (v % 2); i < n; i++) { // beasts: body, legs, horns
    const cx = 10 + i * 18 + r() * 4, cy = 12 + r() * 4;
    for (let x = -6; x <= 6; x++) for (let y = -2; y <= 2; y++) if (x * x / 36 + y * y / 4 <= 1) put(p, cx + x, cy + y, o);
    for (const lx of [-4, -2, 3, 5]) line(p, cx + lx, cy + 2, cx + lx, cy + 5, o);
    line(p, cx + 6, cy - 1, cx + 9, cy - 3, o); line(p, cx + 8, cy - 3, cx + 10, cy - 6, o);
  }
  const hx = 52; line(p, hx, 8, hx, 16, o); line(p, hx, 16, hx - 2, 21, o); line(p, hx, 16, hx + 2, 21, o); line(p, hx - 3, 11, hx + 3, 11, o); put(p, hx, 6, o); line(p, hx - 8, 6, hx + 1, 12, o);
  return p;
}

/** Crystals or an ice vein in the rock. Anchor: centre. */
export function crystal(v: number, ice = true): Pix {
  const r = rng(2601 + v), p = pix(56, 48, 28, 24), ramp = ice ? C.ice : ['#4a2a5a', '#7a4a9a', '#b07ad0', '#e8c8ff'].map(c => rgb(c));
  if (v % 2 && ice) { let x = 2, y = 10 + r() * 28; for (let k = 0; k < 70; k++) { put(p, x, y, ramp[k % 3 ? 2 : 3]!); put(p, x, y + 1, ramp[1]!); x += 0.75; y += (r() - 0.5) * 2; } return p; }
  for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (r() - 0.5) * 1.8, L = 10 + r() * 16; for (let k = 0; k < L; k++) for (let s = -2.5; s <= 2.5; s++) put(p, 28 + Math.cos(a) * k - Math.sin(a) * s * (1 - k / L), 44 + Math.sin(a) * k + Math.cos(a) * s * (1 - k / L), ramp[s < 0 ? 3 : s < 1 ? 2 : 1]!); }
  return p;
}

/** An ember crack in volcanic rock: a branching glowing line. Anchor: centre. */
export function emberCrack(v: number): Pix {
  const r = rng(2701 + v), p = pix(70, 100, 35, 50);
  const walk = (x: number, y: number, n: number, depth: number) => { for (let k = 0; k < n; k++) { put(p, x, y, C.lava[k % 5 ? 2 : 3]!); put(p, x + 1, y, C.lava[1]!); y += 1; x += r() < 0.4 ? (r() < 0.5 ? -1 : 1) : 0; if (depth < 2 && r() < 0.08) walk(x, y, n / 2, depth + 1); } };
  walk(35, 4, 60 + r() * 30, 0);
  return p;
}


/** The floor plant palettes, so a layer can pick by biome. */
export const RAMPS = { snow: C.snow, bark: C.bark, stoneD: C.stoneD, grass: C.grass, jungle: C.leafJ, desert: C.shrubD, frost: C.frost, pebV: C.pebV, inkG: C.inkG, inkJ: C.inkJ, inkD: C.inkD, inkW: C.inkW, inkV: C.inkV };

/** A flat-topped stone to sit on, h px tall (a seated figure's leg length, so the feet reach the ground). Anchor: bottom centre. */
export function seatStone(h: number): Pix {
  const p = pix(26, h + 3, 13, h + 2);
  blob(p, 13, h / 2 + 3, 11, h / 2 + 1, C.stoneD);
  for (let x = 4; x < 22; x++) for (let y = 1; y < 4; y++) if (get(p, x, y + 2)) put(p, x, y, C.stoneD[C.stoneD.length - 1]!); // the worn, lit seat
  outline(p, C.inkD, h + 2);
  return p;
}
