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

/** A blob's centre x kept far enough from the canvas sides that it, and its outline, are not cut straight (m: room left). */
const fitX = (p: Pix, cx: number, rx: number, m = 2) => Math.max(rx + m, Math.min(p.w - rx - m, cx));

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
  let m = 0;
  for (let y = 0; y < src.h; y++) m = Math.max(m, Math.abs(Math.round(dx(y))));
  const out = pix(src.w + 2 * m, src.h, src.ax + m, src.ay); // wider by the lean on both sides: nothing is cut off at the canvas edge
  for (let y = 0; y < src.h; y++) { const d = Math.round(dx(y)) + m; for (let x = 0; x < src.w; x++) { const c = src.px[y * src.w + x]!; if (c) put(out, x + d, y, c); } }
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
export function bush(v: number, ramp: readonly number[] = C.grass, ink = C.inkG, snowCap = false, small = false): Pix {
  // a low, broad, lumpy mound: 2-4 overlapping rounded clusters of different heights (no central peak), 1.4-2.2 times as wide as tall;
  // `small` for a narrow ledge or a pad (a smaller bush, not a taller one)
  const r = rng(211 + v), W = small ? 24 + Math.floor(r() * 10) : 40 + Math.floor(r() * 24), H = Math.round(W / (1.8 + r() * 0.3));
  const p = pix(W + 14, H + 10, (W + 14) >> 1, H + 8), A = W / 2, B = H - 3, by = p.ay - 1, top = new Float64Array(p.w).fill(Infinity), lit = new Float64Array(p.w);
  // a broad flat-topped base with sloping feet, and 2-4 rounded lumps of different heights on it, anywhere across (no central peak)
  const n = small ? 2 + Math.floor(r() * 2) : 3 + Math.floor(r() * 2), lumps: { c: number; a: number; e: number }[] = [];
  for (let i = 0; i < n; i++) lumps.push({ c: p.ax + A * (-0.62 + 1.24 * (i + 0.2 + r() * 0.6) / n), a: A * (0.22 + r() * 0.16), e: (0.1 + r() * 0.14) * (small ? 0.7 : 1) });
  const raw = (x: number) => { const q = (x - p.ax) / A; if (q * q >= 1) return 0; // a round-shouldered base, the lumps at most 0.18 over it: its broad top stays in the crown
    return 0.82 * Math.pow(1 - q * q, 0.3) + Math.min(0.18, lumps.reduce((t, { c, a, e }) => { const u = (x - c) / a; return t + (u * u < 1 ? e * (1 - u * u) * Math.min(1, (1 - q * q) * 3) : 0); }, 0)); };
  let hi = 0; for (let x = 0; x < p.w; x++) hi = Math.max(hi, raw(x + 0.5));
  const mound = (x: number) => B * raw(x) / hi;
  for (let x0 = 2; x0 < p.w - 2;) { // leaf scallops along the top
    const w = 4 + Math.floor(r() * 3), a = 2.2 + r() * 1.8, j = (r() - 0.5) * 2; // each cluster its own height: neighbours never line up flat
    for (let x = x0; x < x0 + w; x++) {
      const m = mound(x + 0.5), k = (x + 0.5 - x0) / w;
      if (m > 0.5) { top[x] = by - m - (Math.sqrt(Math.max(0, 1 - (2 * k - 1) ** 2)) * a + j) * Math.min(1, m / 9); lit[x] = k; } // flat clusters at the feet: a tall one there is a straight side
    }
    x0 += w;
  }
  // whole rows: the feet rise at most 4 px a column (from 3), and no 5 columns of the top line up flat (a straight side or top)
  for (let x = 0; x < p.w; x++) if (top[x]! < Infinity) top[x] = Math.ceil(top[x]! - 0.5);
  for (const dir of [1, -1]) for (let x = dir > 0 ? 0 : p.w - 1, h = 3; x >= 0 && x < p.w; x += dir) {
    if (top[x] === Infinity) { h = 3; continue; }
    top[x] = Math.max(top[x]!, by - h); h = by - top[x]! + 4;
  }
  for (let x = 2; x < p.w - 2; x++) if (top[x] !== Infinity && [-2, -1, 1, 2].every(d => top[x + d] === top[x])) top[x]! -= 1;
  foliage(p, p.ax, by - B * 0.45, A * 0.95, B * 0.62, ramp, r);
  for (let i = 0, n = 4 + Math.floor(r() * 3); i < n; i++) foliage(p, p.ax + (i / (n - 1) - 0.5) * A * 1.3, by - B * (0.35 + r() * 0.3), A * 0.32, B * 0.32, ramp, r);
  for (let x = 0; x < p.w; x++) for (let y = 0; y < p.h; y++) {
    if (y < top[x]! - 0.5 || y > by + 1) put(p, x, y, 0); // trim to the dome
    else if (!get(p, x, y)) put(p, x, y, ramp[0]!);
  }
  for (let x = 0; x < p.w; x++) if (top[x]! < by) { // each cluster's lit rim, brighter to the upper left
    const y = Math.ceil(top[x]! - 0.5), u = (x - p.ax) / A, c = Math.max(1, Math.min(ramp.length - 1, Math.round((ramp.length - 1) * (0.75 - u * 0.35 - lit[x]! * 0.25))));
    put(p, x, y, ramp[c]!); if (lit[x]! < 0.6) put(p, x, y + 1, ramp[c - 1]!);
  }
  const leafy = p.px.slice();
  for (let i = 0; i < 4; i++) { // twigs among the leaves (only over leaves: one poking out makes a straight shelf)
    const a = Math.PI * (0.15 + r() * 0.7), x0 = p.ax + Math.cos(a) * W * 0.3, y0 = p.ay - H * 0.5;
    for (let k = 0, x1 = x0 + Math.cos(a) * W * 0.22, y1 = y0 - Math.sin(a) * H * 0.4, n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); k <= n; k++) {
      const x = Math.round(x0 + (x1 - x0) * k / n), y = Math.round(y0 + (y1 - y0) * k / n);
      if (leafy[y * p.w + x]) put(p, x, y, C.bark[1]!);
    }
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
    const a = Math.PI * (0.08 + 0.84 * r()), len = H * (0.6 + r() * 0.5), ex = fitX(p, p.ax - Math.cos(a) * len * (W / H) * 0.55, 4.5), ey = Math.max(5, p.ay - Math.sin(a) * len); // the leafy tip inside the canvas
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
    const rx = 5 + r() * 8, ry = rx * (0.55 + r() * 0.3), cx = fitX(p, 22 + (i - (n - 1) / 2) * 12 + (r() - 0.5) * 3, rx);
    blob(p, cx, p.ay - ry * 0.75, rx, ry, ramp);
    line(p, cx - rx * 0.3, p.ay - ry * 1.2, cx + rx * 0.1, p.ay - ry * 0.6, ramp[0]!); // a crack
  }
  outline(p, ink, p.ay + 1);
  return p;
}

/** Volcano pebbles: 4-8 dark stones and cinders scattered along a strip of floor, a few still warm. */
export function pebbles(v: number): Pix {
  const r = rng(801 + v), p = pix(60, 16, 30, 15), n = 4 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) { const rx = 2.5 + r() * 4.5, ry = rx * (0.6 + r() * 0.3); blob(p, fitX(p, 5 + r() * 50, rx), p.ay - ry * 0.8, rx, ry, r() < 0.25 ? C.pebP : C.pebV); }
  for (let i = 0; i < 4; i++) { const x = 5 + Math.floor(r() * 50); if (get(p, x, p.ay - 1)) put(p, x, p.ay - 1, C.lava[i % 2 ? 1 : 2]!); }
  outline(p, C.inkV, p.ay + 1);
  return p;
}

/** A cooled lava lump: a black ropy blob, glowing orange where it has cracked. */
export function lavaLump(v: number): Pix {
  const r = rng(851 + v), W = 26 + Math.floor(r() * 18), H = 10 + Math.floor(r() * 8), p = pix(W + 6, H + 6, (W + 6) >> 1, H + 5);
  for (let i = 0; i < 3; i++) { const cx = 3 + W * (0.25 + i * 0.25) + (r() - 0.5) * 4, cy = p.ay - H * (0.35 + r() * 0.2), rx = W * 0.24 + r() * 3; blob(p, fitX(p, cx, rx), cy, rx, H * (0.4 + r() * 0.2), C.pebV); }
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
  for (let y = -4; y < L + 10; y++) for (let x = -W - 10; x <= W + 10; x++) { // soft glow on the rock, fading out past the tip too
    const yy = Math.max(0, Math.min(L, y)), d = Math.hypot(Math.max(0, Math.abs(x) - widthAt(yy) / 2), y - yy);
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
  const r = rng(1701 + v), W = 14 + Math.floor(r() * 14), p = pix(W + 8, 34, (W + 8) >> 1, 0), x0 = 4;
  // a cushion with a ragged, rounded top (clumps of uneven height, ends curling in) and strands of uneven width and length
  const bot = new Float64Array(p.w), tp = new Float64Array(p.w).fill(Infinity);
  for (let x = x0, k = 0; x < x0 + W; k++) {
    const w = 3 + Math.floor(r() * 3), d = r() * 2.5;
    for (let i = 0; i < w && x < x0 + W; i++, x++) {
      const u = (x + 0.5 - x0) / W, end = 1 - Math.sin(u * Math.PI), m = (i + 0.5) / w;
      tp[x] = end * 3.5 + d + (1 - Math.sin(m * Math.PI)) * 1.8;
      bot[x] = tp[x]! + (3 + Math.sin(u * Math.PI) * (2 + r() * 2) + Math.sin(m * Math.PI) * 1.5) * Math.min(1, (Math.min(x - x0, x0 + W - 1 - x) + 1) / 3); // thin at the ends
    }
  }
  for (let x = x0 + 1; x < x0 + W - 1;) { // strands: tapering drips of uneven width and length, some bending aside
    const w0 = 1 + Math.floor(r() * 3), L = 2 + Math.floor(r() * r() * (4 * w0 + 3)), lean = L <= 4 ? 0 : r() < 0.5 ? -1 : 1; // a long one bends: plumb it is a straight edge
    if (r() < 0.75) for (let k = 0; k < L; k++) {
      const w = Math.max(1, Math.ceil(w0 * (1 - k / L))), xl = x + Math.floor(k / 3) * lean + ((w0 - w) >> 1), y = Math.round(bot[x]!) + k;
      for (let i = 0; i < w; i++) if (y < p.h - 1) put(p, xl + i, y, ramp[k > L - 2 ? 1 : (k + i) % 3 ? 2 : 1]!);
    }
    x += w0 + 1 + Math.floor(r() * 2);
  }
  for (let x = x0; x < x0 + W; x++) for (let y = Math.ceil(tp[x]!); y <= bot[x]!; y++) {
    const t = (y - tp[x]!) / (bot[x]! - tp[x]! + 0.01);
    put(p, x, y, ramp[t < 0.2 || t > 0.85 ? 1 : r() < 0.3 ? 3 : 2]!); // dim where it meets the rock, speckled across its face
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

// ---------- under and on the water ----------
const W = {
  kelp: ['#1e4424', '#3a7a34', '#64a844', '#9cd060'].map(c => rgb(c)), kelpJ: ['#163e2c', '#2e7a40', '#56ac50', '#8ed46e'].map(c => rgb(c)),
  kelpD: ['#3e3a14', '#6e6a22', '#a49a3a', '#d8c868'].map(c => rgb(c)), kelpW: ['#4a2a14', '#8a5424', '#c08a3a', '#ecc674'].map(c => rgb(c)), bladder: [rgb('#c8b47a'), rgb('#f0e2b0')],
  swordTip: rgb('#c0503a'), // the water's light veil goes over them
  shell: ['#8a6a5a', '#c8a48a', '#ecd4bc', '#fff2e4'].map(c => rgb(c)), crust: ['#6a4a2e', '#a8784a', '#d8b47a', '#f2e2b8'].map(c => rgb(c)),
  algae: ['#1a3a22', '#2e5e30', '#4e8a3e', '#7cb456'].map(c => rgb(c)), lily: ['#1e4424', '#2e6a2e', '#4e9238', '#84bc4e'].map(c => rgb(c)),
  reed: ['#3a3a1c', '#5e5e2a', '#8a8240', '#b4a85a'].map(c => rgb(c)), reedD: ['#5a4426', '#86683a', '#b0924e', '#d4b872'].map(c => rgb(c)),
  cattail: rgb('#5a3418'), petal: [rgb('#f4c8dc'), rgb('#fff4f8'), rgb('#e88ab8')], heart: rgb('#f2d24a'),
};

/** The tall water plant of each biome, rising from a bed (v 0..9: 26..116 px tall, so in deep pools it reaches the clear
 * water near the top); the layer sways it slowly. Anchor: bottom centre. Plains: pondweed (wavy stems hung with leaves, a
 * leafy crown); jungle: a sword-plant rosette (long broad blades fanning from the base, red tips); desert: stonewort (stiff
 * jointed stalks with whorls of needles, olive); winter: strap kelp (broad brown ribbons with pale floats). */
export function kelp(v: number, biome: string = 'plains'): Pix {
  const r = rng(2101 + v), H = 26 + v * 10, p = pix(40, H + 6, 20, H + 5);
  if (biome === 'jungle') swordPlant(p, H, r);
  else if (biome === 'desert') stonewort(p, H, r);
  else if (biome === 'winter') strapKelp(p, H, r);
  else pondweed(p, H, r);
  outline(p, C.inkG, p.ay + 1);
  return p;
}

function pondweed(p: Pix, H: number, r: () => number) {
  const ramp = W.kelp, dark = [ramp[0]!, ramp[1]!, ramp[1]!];
  for (let s = 0, n = 2 + Math.floor(r() * 3); s < n; s++) {
    const x0 = p.ax + (s - (n - 1) / 2) * 6 + (r() - 0.5) * 2, h = (H - 7) * (0.55 + r() * 0.45), ph = r() * 6, back = s % 2 === 1; // the crown fits above the tallest stem
    const at = (y: number) => x0 + Math.sin(y / 9 + ph) * 2.5;
    for (let y = 0; y < h; y++) { put(p, at(y), p.ay - y, ramp[back ? 0 : 1]!); put(p, at(y) + 1, p.ay - y, ramp[0]!); }
    for (let y = 5 + Math.floor(r() * 3); y < h - 3; y += 5 + Math.floor(r() * 2)) { // leaves, alternating sides, longer low down
      const side = (Math.floor(y / 5) + s) % 2 ? 1 : -1, len = 3.2 + (1 - y / h) * 2 + r();
      blob(p, fitX(p, at(y) + side * (len - 0.5), len), p.ay - y - 1.5, len, 1.8, back ? dark : ramp.slice(1));
    }
    const crx = 3.5 + r() * 1.5;
    foliage(p, fitX(p, at(h), crx + 4), p.ay - h, crx, 3 + r(), back ? dark : ramp, r); // the crown
  }
}

function swordPlant(p: Pix, H: number, r: () => number) {
  const ramp = W.kelpJ, spread = Math.min(0.45, 9 / H); // the outer blades reach ~12 px out at most: inside the 40 px canvas
  for (let i = 0, n = 5 + Math.floor(r() * 3); i < n; i++) { // blades fanning out from the base, the outer ones lower and back
    const u = (i + 0.5) / n - 0.5, len = H * (1 - Math.abs(u) * 0.9) * (0.85 + r() * 0.15), ang = u * 1.5, wide = 2.2 + r(), back = Math.abs(u) > 0.3;
    for (let k = 2; k < len; k++) {
      const f = k / len, bend = Math.sin(f * 2.6) * u * 8, x = p.ax + Math.sin(ang) * k * spread * 2.2 + bend * Math.min(1, 40 / H), y = p.ay - k * Math.cos(ang * 0.6);
      const half = wide * Math.sin(Math.min(1, f * 1.3) * Math.PI) + 0.5;
      for (let dx = -half; dx <= half; dx += 1) put(p, x + dx, y, back ? ramp[dx < 0 ? 0 : 1]! : ramp[dx < -half / 3 ? 1 : dx < half / 2 ? 2 : 3]!);
      put(p, x, y, ramp[back ? 1 : 2]!); // the midrib
      if (f > 0.92) put(p, x, y, W.swordTip);
    }
  }
}

function stonewort(p: Pix, H: number, r: () => number) {
  const ramp = W.kelpD;
  for (let s = 0, n = 2 + Math.floor(r() * 2); s < n; s++) {
    const x0 = p.ax + (s - (n - 1) / 2) * 8 + (r() - 0.5) * 2, h = H * (0.6 + r() * 0.4), lean = (r() - 0.5) * 5, back = s === 1;
    const at = (y: number) => x0 + lean * (y / h);
    for (let y = 0; y < h; y++) put(p, at(y), p.ay - y, ramp[back ? 0 : 1]!);
    for (let y = 6; y < h; y += 7) { // a joint: a whorl of needles splaying up and out
      for (const dir of [-1, 1]) for (let k = 1; k <= 5; k++) put(p, at(y) + dir * k, p.ay - y - Math.floor(k * 0.6), ramp[back ? 1 : k < 3 ? 2 : 3]!);
      put(p, at(y), p.ay - y, ramp[3]!);
    }
    blob(p, at(h), p.ay - h, 2.5, 2, ramp.slice(1)); // the bushy tip
  }
}

function strapKelp(p: Pix, H: number, r: () => number) {
  const ramp = W.kelpW;
  for (let s = 0, n = 2 + Math.floor(r() * 2); s < n; s++) {
    const x0 = p.ax + (s - (n - 1) / 2) * 9, h = H * (0.6 + r() * 0.4), ph = r() * 6, back = s % 2 === 1;
    for (let y = 0; y < h; y++) { // a broad ribbon (3-4 px), rippling, lit on one edge
      const x = x0 + Math.sin(y / 11 + ph) * 3, half = y < 5 ? 0.8 : 2.6 + Math.sin(y / 5 + ph) * 0.8;
      for (let dx = -half; dx <= half; dx += 1) put(p, x + dx, p.ay - y, back ? ramp[0]! : ramp[dx > half - 1 ? 3 : dx < -half + 1 ? 1 : 2]!);
      if (!back && y > 8 && y % 13 === 5) { put(p, x + half + 1, p.ay - y, W.bladder[0]!); put(p, x + half + 1, p.ay - y - 1, W.bladder[1]!); put(p, x + half + 2, p.ay - y, W.bladder[0]!); } // a float
    }
  }
}
/** A shell on the bed: a ribbed clam or a little spiral, pale. Anchor: bottom centre. */
export function shell(v: number): Pix {
  const r = rng(2201 + v), p = pix(10, 7, 5, 6), s = W.shell;
  if (v % 2) { blob(p, 5, 4, 3.4, 2.4, s); for (let x = 3; x <= 7; x += 2) line(p, 5, 6, x, 2, s[1]!); } // a clam: ribs fanning from the hinge
  else { blob(p, 5, 4, 2.8, 2.4, s); put(p, 5, 4, s[0]!); put(p, 6, 3, s[1]!); put(p, 4, 3, s[1]!); put(p, 7, 5, s[2]!); } // a spiral
  if (r() < 0.5) put(p, 2 + Math.floor(r() * 6), 5, s[3]!);
  outline(p, C.inkD, p.ay);
  return p;
}

/** A hot spring's mineral crust on the bed: a lumpy pale chimney with its vent on top (the layer adds the bubbles). Anchor: bottom centre. */
export function crust(v: number): Pix {
  const r = rng(2301 + v), H = 12 + Math.floor(r() * 14), Wd = 14 + Math.floor(r() * 10), p = pix(Wd + 12, H + 4, (Wd + 12) >> 1, H + 3);
  for (let y = 0; y < H; y++) { const w = Wd * (1 - y / H * 0.65) / 2 + (r() - 0.5) * 1.5; blob(p, p.ax + Math.sin(y / 4) * 0.8, p.ay - y, w, 1.6, W.crust); }
  for (let k = 0; k < 3; k++) blob(p, p.ax + (r() - 0.5) * Wd, p.ay - r() * H * 0.4, 2 + r() * 2, 1.6, W.crust); // lumps at its foot
  for (let y = 2; y < H - 2; y += 3) put(p, p.ax + (y % 2 ? -1 : 1) * Math.round(Wd * (1 - y / H * 0.65) / 4), p.ay - y, W.crust[0]!); // ridges
  for (const dx of [-1, 0, 1]) put(p, p.ax + dx, p.ay - H + 1, C.inkV); put(p, p.ax, p.ay - H + 2, C.inkV); // the vent
  outline(p, C.inkD, p.ay);
  return p;
}

/** Growth on a submerged rock face: a leafy clump hugging it, three tones, with a few fronds trailing down and out (round,
 * no flat lit top: nothing that reads as a ledge). Anchor: its top, on the face. */
export function algae(v: number): Pix {
  const r = rng(2901 + v), Wd = 12 + Math.floor(r() * 6), p = pix(Wd + 8, 24, (Wd + 8) >> 1, 2), g = W.algae;
  foliage(p, p.ax, 7, Wd / 2, 5, g, r);
  for (let i = 0, n = 2 + Math.floor(r() * 3); i < n; i++) { // trailing fronds
    const x0 = p.ax + (r() - 0.5) * Wd * 0.8, L = 6 + r() * 10, lean = (r() - 0.5) * 6;
    for (let k = 0; k < L; k++) { const x = x0 + lean * (k / L) + Math.sin(k / 3 + i) * 0.8; put(p, x, 11 + k, g[k % 3 ? 1 : 2]!); if (k % 4 === 1) put(p, x + (i % 2 ? 1 : -1), 11 + k, g[2]!); }
  }
  outline(p, C.inkG);
  return p;
}
/** A group of lily pads floating flat (each a shaded oval seen low, with a notch), 30-60 px across, with one or two open
 * flowers. Anchor: the waterline under it (the pads end just above it; at most 10 px high with the flowers). */
export function lily(v: number): Pix {
  const r = rng(2401 + v), Wd = 30 + Math.floor(r() * 26), p = pix(Wd + 6, 10, (Wd + 6) >> 1, 10), l = W.lily, pads: [number, number][] = [];
  for (let x = 7, rx = 5; x + rx <= Wd + 2; x += rx * 2 + 1 + Math.floor(r() * 3), rx = 3 + Math.floor(r() * 4)) pads.push([x, rx]);
  for (const [cx, rx] of pads) {
    blob(p, cx, 8, rx + 0.5, 1.6, [l[1]!, l[2]!, l[3]!]);
    for (let x = -rx; x <= rx; x++) put(p, cx + x, 9, l[0]!); // the rim in shadow
    put(p, cx + 1, 7, 0); put(p, cx + 1, 8, 0); put(p, cx + 2, 7, 0); // the notch
  }
  outline(p, C.inkG, 9);
  const [a, b, c] = W.petal;
  for (let f = 0, nf = 1 + (v % 2); f < nf && f < pads.length; f++) { // flowers on pads: a cup of petals, a gold heart
    const x = pads[Math.floor((f + 0.5) * pads.length / nf)]![0] - 1;
    for (const [dx, dy, col] of [[-3, 6, c], [3, 6, c], [-2, 6, a], [2, 6, a], [-1, 6, b], [0, 6, b], [1, 6, b], [-2, 5, a], [2, 5, a], [-1, 5, b], [1, 5, b], [-2, 4, c], [2, 4, c], [-1, 4, a], [1, 4, a], [0, 4, b], [-1, 3, b], [1, 3, b], [0, 2, a]] as const) put(p, x + dx, dy, col!);
    put(p, x, 5, W.heart);
  }
  return p;
}
/** Reeds at a bank: thin stalks standing out of the water, some with a cattail head. `dry`: the desert's pale papyrus. Anchor: the waterline. */
export function reeds(v: number, dry = false): Pix {
  const r = rng(2501 + v), H = 16 + Math.floor(r() * 14), n = 3 + Math.floor(r() * 4), p = pix(18, H + 4, 9, H + 4), s = dry ? W.reedD : W.reed;
  for (let i = 0; i < n; i++) {
    const x0 = 9 + (i - (n - 1) / 2) * 2.6 + (r() - 0.5), h = H * (0.5 + r() * 0.5), lean = (r() - 0.5) * 4;
    for (let y = 0; y < h; y++) put(p, x0 + lean * (y / h) ** 2, p.ay - 1 - y, s[y < h * 0.4 ? 1 : y < h * 0.8 ? 2 : 3]!);
    if (r() < 0.4) for (let k = 0; k < 4; k++) put(p, x0 + lean, p.ay - 1 - h + k, dry ? s[3]! : W.cattail); // a head
  }
  return p;
}

/** A raft of ice floes riding low (30-55 px across in two to four slabs, 5-6 px thick), the tops lit, an ink edge against
 * the pale water and sky. Anchor: the waterline (its bottom row under the surface). */
export function floe(v: number): Pix {
  const r = rng(2601 + v), Wd = 30 + Math.floor(r() * 26), p = pix(Wd + 4, 9, (Wd + 4) >> 1, 8), s = C.ice;
  for (let x = 2; x <= Wd + 1;) {
    const L = 8 + Math.floor(r() * 12), e = Math.min(Wd + 2, x + L), tall = r() < 0.4 ? 1 : 0;
    for (let k = x; k < e; k++) {
      const end = k === x || k === e - 1;
      for (let y = 3 - tall; y <= 4; y++) put(p, k, y, s[end || y > 3 ? 2 : 3]!); // the lit top
      put(p, k, 5, s[1]!); put(p, k, 6, s[1]!); put(p, k, 7, s[0]!); put(p, k, 8, s[0]!); // the side, darker down to the water
    }
    x = e + 1 + Math.floor(r() * 3); // a crack of water between slabs
  }
  outline(p, C.inkW, 8);
  return p;
}
/** A drifting branch (30-50 px), bark ringed, a forked stub and a leaf or two (flash floods bring them). Anchor: the waterline. */
export function driftwood(v: number): Pix {
  const r = rng(2701 + v), L = 28 + Math.floor(r() * 22), p = pix(L + 4, 8, (L + 4) >> 1, 7), b = C.bark;
  for (let x = 2; x < L + 2; x++) { const thin = x > L - 4 ? 1 : 0; put(p, x, 6, b[0]!); put(p, x, 5, b[x % 5 ? 2 : 1]!); if (!thin) put(p, x, 4, b[x % 7 ? 2 : 1]!); }
  for (const k of [6 + Math.floor(r() * 6), Math.floor(L * 0.6)]) { line(p, k, 4, k + 3, 1, b[2]!); line(p, k + 1, 4, k + 4, 1, b[1]!); }
  const lf = Math.floor(L * 0.6) + 4; put(p, lf, 0, W.lily[3]!); put(p, lf + 1, 0, W.lily[2]!); put(p, lf + 1, 1, W.lily[2]!);
  outline(p, C.inkD, 6);
  return p;
}
/** A raft of pale mineral flakes on a hot spring (30-50 px, two rows, crusty lumps). Anchor: the waterline. */
export function scum(v: number): Pix {
  const r = rng(2801 + v), L = 30 + Math.floor(r() * 20), p = pix(L + 2, 5, (L + 2) >> 1, 4), s = W.crust;
  for (let x = 1; x <= L; x++) { if (r() < 0.85) put(p, x, 3, s[r() < 0.5 ? 1 : 2]!); if (r() < 0.6) put(p, x, 2, s[r() < 0.6 ? 2 : 3]!); if (r() < 0.15) put(p, x, 1, s[3]!); }
  outline(p, C.inkD, 3);
  return p;
}
// ---------- set into rock: more fossils, and hollows ----------

/** A picture turned by `a` radians about its centre (nearest pixel) and mirrored when `flip`: the canvas grows to hold it. Anchor: centre. */
export function turn(src: Pix, a: number, flip: boolean): Pix {
  const c = Math.cos(a), s = Math.sin(a), w = Math.ceil(Math.abs(src.w * c) + Math.abs(src.h * s)) + 2, h = Math.ceil(Math.abs(src.w * s) + Math.abs(src.h * c)) + 2;
  const p = pix(w, h, w >> 1, h >> 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + 0.5 - w / 2, dy = y + 0.5 - h / 2, sx = c * dx + s * dy, sy = -s * dx + c * dy;
    put(p, x, y, get(src, Math.floor((flip ? -sx : sx) + src.w / 2), Math.floor(sy + src.h / 2)));
  }
  return p;
}

const BONE = ['#5a4a3a', '#a8987a', '#d8ccb0', '#f2ead6'].map(c => rgb(c)), PRINT = ['#2a221c', '#3e3228', '#6a5a46', '#8a7a62'].map(c => rgb(c));
const AMBER = ['#6a3208', '#b8640e', '#e8a030', '#ffe090'].map(c => rgb(c));

/** The fossil kinds besides the old spiral and fish bones; v varies size (3 steps), tilt (5 steps) and mirroring. Anchor: centre. */
export function fossilKind(kind: 'trilobite' | 'leafprint' | 'footprint' | 'skull' | 'amber' | 'tooth', v: number): Pix {
  const k = 0.8 + (v % 3) * 0.2, r = rng(3001 + v), p = pix(40, 40, 20, 20);
  if (kind === 'trilobite') {
    blob(p, 20, 20, 7 * k, 10 * k, BONE.slice(1));
    blob(p, 20, 20 - 8 * k, 7.5 * k, 3.5 * k, BONE.slice(1)); // the head shield
    for (let y = Math.round(20 - 5 * k); y < 20 + 9 * k; y += 2) line(p, 20 - 6.5 * k * Math.sqrt(Math.max(0, 1 - ((y - 20) / (10 * k)) ** 2)), y, 20 + 6.5 * k * Math.sqrt(Math.max(0, 1 - ((y - 20) / (10 * k)) ** 2)), y, BONE[0]!); // segments
    line(p, 20 - 2, 20 - 6 * k, 20 - 2, 20 + 8 * k, BONE[1]!); line(p, 20 + 2, 20 - 6 * k, 20 + 2, 20 + 8 * k, BONE[1]!); // the three lobes
    put(p, 20 - 3 * k, 20 - 8 * k, BONE[0]!); put(p, 20 + 3 * k, 20 - 8 * k, BONE[0]!); // eyes
    outline(p, BONE[0]!);
  } else if (kind === 'leafprint') {
    blob(p, 20, 20, 5.5 * k, 13 * k, [PRINT[0]!, PRINT[1]!, PRINT[1]!]);
    line(p, 20, 20 - 13 * k, 20, 20 + 17 * k, PRINT[3]!); // the midrib and stem
    for (let y = -10; y < 11; y += 3) for (const s of [-1, 1]) line(p, 20, 20 + y * k, 20 + s * 4.5 * k, 20 + (y - 3) * k, PRINT[2]!); // veins
  } else if (kind === 'footprint') { // a three-toed track pressed into the rock: a dark hollow with a lit lower rim
    const toe = (a: number, L: number) => { for (let t = 0; t < L * k; t += 0.5) blob(p, 20 + Math.sin(a) * t, 24 - Math.cos(a) * t, 2.2 * k * (1 - t / (L * k) * 0.6), 2.2 * k * (1 - t / (L * k) * 0.6), [PRINT[0]!]); };
    blob(p, 20, 26, 4.5 * k, 3.5 * k, [PRINT[0]!]); toe(-0.55, 11); toe(0, 13); toe(0.55, 11);
    for (let x = 0; x < 40; x++) for (let y = 39; y > 0; y--) if (get(p, x, y - 1) === PRINT[0] && !get(p, x, y)) { put(p, x, y, PRINT[3]!); break; }
  } else if (kind === 'skull') { // a small dinosaur skull, side on: long snout, big eye socket, a row of teeth
    blob(p, 17, 19, 11 * k, 6 * k, BONE.slice(1)); blob(p, 27 * k + 2, 21, 7 * k, 3.5 * k, BONE.slice(1));
    blob(p, 14, 17, 3 * k, 2.6 * k, [PRINT[0]!]); blob(p, 22, 18, 1.6 * k, 1.6 * k, [PRINT[1]!]); // eye socket, nostril window
    for (let x = 10; x < 27 * k + 6; x += 2) put(p, x, 21 + 3.5 * k, BONE[3]!); // teeth
    line(p, 9, 22 + 3 * k, 30 * k, 22 + 3 * k, BONE[0]!); // the jaw line
    outline(p, BONE[0]!);
  } else if (kind === 'amber') { // a drop of amber with an insect caught in it (brighter than the bone fossils)
    blob(p, 20, 20, 6.5 * k, 7.5 * k, AMBER);
    blob(p, 20, 20, 1.2, 2.6 * k, [rgb('#2a1608')]); line(p, 20, 17, 23 + r() * 2, 15, rgb('#f8e8c0')); line(p, 20, 17, 17 - r() * 2, 15, rgb('#f8e8c0')); // body and wings
    for (const s of [-1, 1]) for (const y of [19, 21, 23]) put(p, 20 + s * 2, y, rgb('#3a2010')); // legs
    put(p, 17, 15, AMBER[3]!); put(p, 18, 14, rgb('#ffffff')); // the shine
    outline(p, AMBER[0]!);
  } else { // a big curved tooth, serrated, its root darker
    for (let t = 0; t < 16 * k; t += 0.4) { const u = t / (16 * k), x = 20 + Math.sin(u * 1.4) * 5 * k - 2, y = 12 + t; blob(p, x, y, 3.4 * k * (1 - u * 0.85) + 0.4, 0.8, u < 0.25 ? [BONE[0]!, BONE[1]!] : BONE.slice(1)); }
    for (let t = 4; t < 15 * k; t += 2) { const u = t / (16 * k); put(p, 20 + Math.sin(u * 1.4) * 5 * k - 2 + 3.4 * k * (1 - u * 0.85), 12 + t, BONE[0]!); } // serration
    outline(p, BONE[0]!);
  }
  return turn(p, ((v * 37) % 5 - 2) * 0.25, v % 2 === 1);
}

/** What a hollow holds, per biome (v picks one); 'eyes' are drawn by the layer, blinking. */
const HOLLOW: Record<string, readonly ('mushrooms' | 'nest' | 'eyes')[]> = {
  plains: ['mushrooms', 'nest', 'eyes'], jungle: ['mushrooms', 'eyes', 'nest'], desert: ['eyes', 'nest'], winter: ['eyes', 'nest'], volcano: ['eyes', 'mushrooms'],
};
export const hollowHolds = (biome: string, v: number) => (HOLLOW[biome] ?? HOLLOW.plains!)[v % (HOLLOW[biome] ?? HOLLOW.plains!).length]!;
/** The glow of a hollow's eyes, per biome. */
export const EYES: Record<string, string> = { plains: '#f0d060', jungle: '#c8f060', desert: '#f08a3a', winter: '#a8e0ff', volcano: '#ff6a2a' };
const CAP: Record<string, number[]> = {
  plains: ['#7a2418', '#c0402a', '#e8765a', '#f4e8d8'].map(c => rgb(c)), jungle: ['#1a5a5a', '#2aa8a0', '#6ae8d8', '#d8fff8'].map(c => rgb(c)),
  volcano: ['#6a2a10', '#c0601a', '#ffa040', '#fff0b0'].map(c => rgb(c)),
};

/**
 * A small hollow in a rock face (about 28 x 18 px): a ragged dark recess, its top in deep shadow and its lower lip catching
 * the light, holding mushrooms or a nest of eggs (or nothing seen but eyes, which the layer draws). Small and rounded,
 * high in the rock: not a cave door, and no flat lit top to land on. Anchor: centre.
 */
export function hollow(v: number, biome: string): Pix {
  const r = rng(3101 + v), p = pix(36, 26, 18, 13), rx = 11 + r() * 3, ry = 6.5 + r() * 2, ph = r() * 6, holds = hollowHolds(biome, v);
  const inside = (x: number, y: number) => { const a = Math.atan2(y - 13, x - 18), e = 1 + Math.sin(a * 3 + ph) * 0.08 + Math.sin(a * 7 + ph) * 0.05; return ((x - 18) / rx) ** 2 + ((y - 13) / ry) ** 2 < e * e; };
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (inside(x + 0.5, y + 0.5)) put(p, x, y, rgb(y < 13 - ry * 0.2 ? '#0e0a0c' : y < 13 + ry * 0.5 ? '#1a1214' : '#2a1e1a'));
    else if (inside(x + 0.5, y - 1.5) && y > 13) put(p, x, y, rgb('#fff0dc', 70)); // the lit lower lip
    else if (inside(x + 0.5, y + 2.5) && y < 13) put(p, x, y, rgb('#000000', 110)); // the shadowed brow above
  }
  const floor = Math.round(13 + ry * 0.75);
  if (holds === 'mushrooms') {
    const cap = CAP[biome] ?? CAP.plains!;
    for (let i = 0, n = 2 + (v % 3); i < n; i++) {
      const x = 18 - rx * 0.55 + i * (rx * 1.1 / Math.max(1, n - 1)) + (r() - 0.5) * 2, h = 3 + Math.floor(r() * 3);
      line(p, x, floor, x, floor - h, rgb('#e8dcc8'));
      blob(p, x, floor - h, 2.4, 1.4, cap.slice(0, 3)); put(p, x - 1, floor - h - 1, cap[3]!);
    }
  } else if (holds === 'nest') {
    const egg = biome === 'volcano' ? [rgb('#c0501a'), rgb('#ffb060')] : biome === 'winter' ? [rgb('#c8d8e0'), rgb('#ffffff')] : [rgb('#9ac0c8'), rgb('#e8f4f0')];
    for (let i = 0, n = 2 + (v % 2); i < n; i++) blob(p, 18 - 3 + i * 3, floor - 2, 1.6, 2.1, egg);
    for (let x = 18 - 7; x <= 18 + 7; x++) { put(p, x, floor, C.twig[1 + (x % 2)]!); if (Math.abs(x - 18) > 4) put(p, x, floor - 1, C.twig[2]!); } // the twig bowl
    line(p, 18 - 8, floor - 2, 18 - 4, floor, C.twig[3]!); line(p, 18 + 8, floor - 2, 18 + 4, floor, C.twig[3]!);
  }
  return p;
}

// ---------- small animals (code-drawn, 4 frames: 0 rest, 1 idle move, 2-3 moving), facing right ----------

const CRIT: Record<string, Record<string, string[]>> = { // per kind and biome: dark, mid, light, accent
  frog: { plains: ['#1e3a18', '#3e7a2e', '#7ab448', '#e8e0a0'], jungle: ['#101830', '#2a5ad8', '#6aa8ff', '#101010'] }, // jungle: a blue poison frog with black spots
  lizard: { // jungle: an orange gecko
    desert: ['#5a3a1a', '#b07a3a', '#e0b870', '#3a2414'], jungle: ['#5a2a0a', '#c8641a', '#f0a848', '#3a1a08'], volcano: ['#0c0a10', '#2c2834', '#5a5468', '#ffd030'] }, // volcano: a black fire salamander with big yellow blotches (red would vanish against the lava)
  beetle: { desert: ['#0e1a20', '#1e4a52', '#3e8a8a', '#a8f0e0'], jungle: ['#200c38', '#5a2aa0', '#a070e8', '#f0d8ff'], volcano: ['#3a2408', '#8a6a1a', '#e0c050', '#fff0a0'] }, // jungle: a violet jewel beetle; volcano: a bronze one, never lost against the leaves or the cinders
  crab: { desert: ['#5a1a0e', '#c0482a', '#f08a5a', '#ffe0c0'], volcano: ['#3a3a44', '#8e8c98', '#d4d0d8', '#ffffff'] }, // volcano: a pale ash crab, plain against the dark crust
  hare: { winter: ['#6a7a8a', '#c8d4e0', '#ffffff', '#e89aa8'] },
  bird: { plains: ['#3a2618', '#7a5432', '#c8a070', '#f0e0c0'], winter: ['#1a1e24', '#5a6470', '#f4f8fc', '#e8a040'] },
};
const critInk = rgb('#141018');

/** A small animal's picture: `kind` (frog, lizard, beetle, crab, hare, bird), frame 0-3, its biome's colours. Anchor: bottom centre (feet). */
export function critter(kind: string, frame: number, biome: string): Pix {
  const tab = CRIT[kind] ?? CRIT.beetle!, c = (tab[biome] ?? Object.values(tab)[0]!).map(h => rgb(h));
  const p = kind === 'frog' || kind === 'lizard' ? pix(30, 16, 15, 15) : pix(24, 16, 12, 15), [d, m, l, a] = c as [number, number, number, number];
  if (kind === 'frog') { // ~20 px, facing right: a squat body, a big eye on top, the long back leg folded
    if (frame >= 2) { // mid-leap: stretched out, legs trailing and reaching
      blob(p, 15, 9, 6.5, 2.8, [d, m, l]); blob(p, 21.5, 8.5, 2.8, 2.2, [d, m, l]); blob(p, 21, 6.5, 1.5, 1.3, [m, l]); put(p, 22, 6, critInk);
      line(p, 10, 10, 5, 12, m); line(p, 5, 12, 3, 14 - (frame - 2), d); line(p, 11, 11, 6, 13, d); line(p, 20, 11, 24, 13, m);
    } else {
      blob(p, 10.5, 12.5, 3.6, 2.6, [d, m]); line(p, 7, 15, 14, 15, d); // back leg folded, its long foot
      blob(p, 15, 11, 6, 3.6, [d, m, l]); blob(p, 21, 10, 3.4, 2.8, [d, m, l]); // body, head
      blob(p, 20.5, 6.8, 2.2, 1.9, [m, l, l]); put(p, 21, 7, critInk); put(p, 21, 6, critInk); put(p, 20, 6, rgb('#ffffff')); // the bulging eye on top, its pupil and shine
      line(p, 21, 11.5, 24, 11.5, d); line(p, 19, 13, 20, 15, d); put(p, 21, 15, d); // mouth, front leg and toe
      line(p, 11, 14, 18, 14, l); // pale belly
      if (frame === 1) blob(p, 22, 13, 2, 1.5, [l, a]); // the throat puffed out
      if (biome === 'jungle') for (const [x, y] of [[12, 9], [15, 11], [17, 9], [13, 12]]) { put(p, x!, y!, a); put(p, x! + 1, y!, a); }
    }
  } else if (kind === 'lizard') { // ~24 px, facing right: a curving tail, the body on four splayed legs, a clear head
    const sway = frame === 2 ? 1 : frame === 3 ? -1 : 0;
    for (let x = 2; x <= 12; x++) { // the tail curls up toward its tip
      const u = (x - 2) / 10, y = 12.5 - Math.sin((1 - u) * Math.PI * 0.9) * (2.2 + sway * 0.6), th = 0.5 + u * 1.1;
      for (let k = -th; k <= th; k += 0.5) put(p, x, y + k, k < -th / 3 ? l : k > th / 3 ? d : m);
    }
    blob(p, 16.5, 12.5, 5, 2, [d, m, l]); // body
    const hy = frame === 1 ? 10.5 : 11.5;
    blob(p, 23, hy, 3, 1.9, [d, m, l]); put(p, 24, hy - 0.8, critInk); put(p, 26, hy + 0.6, d); // head, eye, snout
    const legs = frame === 3 ? [[13, 1], [19, -1]] : frame === 2 ? [[13, -1], [19, 1]] : [[13, 0], [19, 0]];
    for (const [x, sw] of legs) { line(p, x!, 13.5, x! - 1 + sw!, 15, d); put(p, x! - 2 + sw!, 15, d); line(p, x! + 1, 11.5, x! + 2 - sw!, 10, d); } // near legs down, far legs up behind
    if (biome === 'volcano') { for (const [x, y] of [[7, 11], [14, 11], [18, 12], [23, 10]]) { put(p, x!, y!, a); put(p, x! + 1, y!, a); put(p, x!, y! + 1, a); put(p, x! + 1, y! + 1, a); } put(p, 24, 10, critInk); } // yellow blotches, the eye kept dark
  } else if (kind === 'beetle') {
    blob(p, 11, 11, 5.6, 3.8, [d, m, l]); line(p, 11, 8, 11, 14, d); put(p, 8, 9, a); put(p, 9, 8, a); // the wing cases, their seam, a shine
    blob(p, 17.5, 12.5, 2.2, 1.8, [d, m]); line(p, 19, 11, 21, 8, d); line(p, 18, 11, 19, 8, d); // head, feelers
    for (const x of [8, 11, 14]) { const k = ((frame === 2) === (x === 11) ? 1 : -1) * (frame >= 2 ? 1 : 0); put(p, x + k, 15, d); put(p, x, 14, d); } // legs
  } else if (kind === 'crab') {
    blob(p, 12, 12, 4.5, 2.6, [d, m, l]); put(p, 10, 9, critInk); put(p, 14, 9, critInk); line(p, 10, 10, 10, 9, m); line(p, 14, 10, 14, 9, m); // shell, eyes on stalks
    const up = frame === 1 ? 2 : 0;
    blob(p, 6, 10 - up, 1.8, 1.5, [m, l]); blob(p, 18, 10 - up, 1.8, 1.5, [m, l]); put(p, 5, 9 - up, d); put(p, 19, 9 - up, d); // claws (snapping up)
    for (const x of [8, 10, 14, 16]) put(p, x + (frame >= 2 ? (x < 12 ? 1 : -1) * (frame - 2) : 0), 15, d); // legs
  } else if (kind === 'hare') {
    if (frame >= 2) { blob(p, 12, 10, 6, 2.6, [m, l, l]); blob(p, 18, 9, 2.4, 2, [m, l]); line(p, 18, 7, 15, 4, l); line(p, 19, 7, 16, 4, m); line(p, 7, 11, 3, 13 - (frame - 2) * 2, m); put(p, 19, 8, critInk); } // stretched in the hop
    else {
      blob(p, 11, 11, 4.5, 3.6, [m, l, l]); blob(p, 15.5, 9, 2.4, 2.2, [m, l]); blob(p, 7, 10, 1.4, 1.2, [l]); // body, head, tail
      line(p, 15, 7, frame === 1 ? 12 : 14, 2, l); line(p, 16, 7, frame === 1 ? 14 : 16, 2, m); put(p, 14, 3, a); // ears (one twitching back)
      put(p, 17, 9, critInk); put(p, 18, 10, a); line(p, 10, 15, 13, 15, m);
    }
  } else { // a small bird: standing, pecking, or the two wing beats of a flight
    if (frame >= 2) { blob(p, 12, 9, 3.4, 1.8, [d, m, l]); put(p, 15, 8, critInk); put(p, 16, 9, a); line(p, 11, 8, 8, frame === 2 ? 3 : 12, m); line(p, 12, 8, 10, frame === 2 ? 4 : 12, l); }
    else {
      const peck = frame === 1;
      blob(p, 11, 11.5, 3.4, 2.4, [d, m, l]); blob(p, peck ? 14.5 : 14, peck ? 13 : 9.5, 1.8, 1.6, [d, m, l]); // body, head (down to peck)
      put(p, peck ? 16 : 15.5, peck ? 14 : 9, a); put(p, peck ? 15 : 14.5, peck ? 12.5 : 9, critInk); line(p, 8, 11, 6, 10, d); // beak, eye, tail
      line(p, 11, 14, 11, 15, d); line(p, 12, 14, 13, 15, d); // legs
    }
  }
  outline(p, critInk, p.ay + 1);
  return p;
}

/** A picture mirrored left to right (the animals walking left). */
export function mirror(src: Pix): Pix {
  const p = pix(src.w, src.h, src.w - 1 - src.ax, src.ay);
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) p.px[y * src.w + (src.w - 1 - x)] = src.px[y * src.w + x]!;
  return p;
}

// ---------------------------------------------------------------- caves: glowing mushrooms and crystals, in art pixels of 2x2
// (the sprites' pixel size), so they stand beside the copter and people as their kin. The caves' dark falls on them as on all
// else, but most are faint lights in it (caveLight.ts glowsOf).
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
type RGB = readonly [number, number, number];
export const CAVE_GLOW: RGB = [80, 236, 196], CAVE_VIOLET: RGB = [176, 132, 255];
const mixRgb = (a: RGB, b: RGB, k: number): RGB => [0, 1, 2].map(i => a[i]! + (b[i]! - a[i]!) * k) as unknown as RGB;
const toInt = (c: RGB | string) => typeof c === 'string' ? rgb(c) : ((255 << 24) | (Math.round(Math.min(255, Math.max(0, c[2]))) << 16) | (Math.round(Math.min(255, Math.max(0, c[1]))) << 8) | Math.round(Math.min(255, Math.max(0, c[0])))) >>> 0;
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
/** A buffer drawn in 2x2 art pixels round its anchor (ax, ay in px); `px(c, x, y, w, h)` in art pixels from the anchor. */
function art2(w: number, h: number, ax: number, ay: number) {
  const p = pix(w, h, ax, ay);
  const px = (c: RGB | string, x: number, y: number, ww = 1, hh = 1) => { const n = toInt(c); for (let j = 0; j < hh * 2; j++) for (let i = 0; i < ww * 2; i++) put(p, ax + x * 2 + i, ay + y * 2 + j, n); };
  return { p, px };
}

/** Glowing mushrooms: a clump of mixed sizes, or (big) one large cap with two small ones; anchor: the floor point. */
function shroomClump(v: number, s: number, n: number): Pix {
  const glow = CAVE_GLOW, hi = mixRgb(glow, [255, 255, 255], 0.6), lo = mixRgb(glow, [10, 20, 40], 0.5), gill = scaled(glow, 0.28), body = scaled(glow, 0.95);
  const W = Math.ceil(s * (0.75 * n + 1.4)) * 2 + 8, H = Math.ceil(s * 1.3 + 6) * 2;
  const { p, px } = art2(W, H, W >> 1, H);
  for (let k = n - 1; k >= 0; k--) {
    const cw = Math.max(3, Math.round(s * (1 - k * 0.3))) | 1, r = cw / 2, dome = Math.max(2, Math.round(cw / 2.4)), h = Math.round(cw * 0.75) + 2;
    const mx = Math.round((k - (n - 1) / 2) * s * 0.75) + ((k + v) % 2) * 2, sw = Math.max(1, Math.round(cw / 5)), cy = -h - dome;
    for (let i = 0; i < h; i++) { const bw = sw + (i < 2 ? 1 : 0); px('#7a8a86', mx - (bw >> 1), -i - 1, bw, 1); px('#dce8e2', mx - (bw >> 1), -i - 1, 1, 1); } // stem, a little foot
    for (let i = 0; i < dome; i++) { // the cap: a dome, glowing on top, darker toward the rim, a highlight up left
      const f = (dome - i) / dome, rw = Math.max(1, Math.round(2 * r * Math.sqrt(1 - f * f * 0.85))), l = mx - (rw >> 1);
      px(lo, l, cy + i, rw, 1); if (rw > 2) px(body, l + 1, cy + i, rw - 2 - (i > dome / 2 ? 1 : 0), 1);
      if (i < dome / 2 && rw > 4) px(hi, l + 1 + (rw >> 3), cy + i, Math.max(1, rw >> 2), 1);
    }
    if (cw >= 9) for (let sp = 0; sp < cw / 5; sp++) { const sx = mx - (cw >> 1) + 3 + sp * 5, sy = cy + 1 + Math.round(dome * 0.4) + (sp % 2) * 2; px(hi, sx, sy, 2, 2); px(lo, sx, sy + 2, 2, 1); } // pale spots, each with a shadow
    px(lo, mx - (cw >> 1), cy + dome - 1, cw, 1); // the rim turning under
    px(gill, mx - (cw >> 1) + 1, cy + dome, cw - 2, 1); // the gills, dark, ticked with light
    if (cw >= 9) { for (let gx = mx - (cw >> 1) + 2; gx < mx + (cw >> 1) - 1; gx += 2) px(scaled(glow, 0.55), gx, cy + dome, 1, 1); px(gill, mx - (cw >> 1) + 3, cy + dome + 1, cw - 6, 1); }
  }
  return p;
}
export const shroom = (v: number): Pix => shroomClump(v, 4 + (v % 3) * 2, 2 + (v % 3));
export const bigshroom = (v: number): Pix => shroomClump(v, 18 + (v % 3) * 3, v % 2 ? 2 : 1);

/** A cluster of faceted crystals, blue-green or (odd v) violet: up from a floor, or hanging (anchor at the ceiling).
 *  Each prism: a shaded face with a darkest edge, a lit face, a ridge, slanting bands where the facets turn, a bright tip. */
function crystalCluster(v: number, H: number, n: number, hang: boolean): Pix {
  const glow = v % 2 ? CAVE_VIOLET : CAVE_GLOW, up = hang ? 1 : -1;
  const deep = scaled(glow, 0.2), dark = scaled(glow, 0.38), mid = scaled(glow, 0.66), lit = mixRgb(glow, [255, 255, 255], 0.25), shine = mixRgb(glow, [255, 255, 255], 0.7);
  const W = (H + n * 6 + 8) * 2, Hh = (H + 3) * 2, { p, px } = art2(W, Hh, W >> 1, hang ? 0 : Hh);
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => Math.abs(b - (n - 1) / 2) - Math.abs(a - (n - 1) / 2)); // the tall middle one last, in front
  for (const k of order) {
    const off = k - (n - 1) / 2, h = Math.max(4, Math.round(H * (1 - Math.abs(off) * 0.32))), w = Math.max(2, Math.round(h / 4.5)), lean = off * 0.35, bx = Math.round(off * (w + 1));
    for (let i = 0; i < h; i++) {
      const yy = up * i - (hang ? 0 : 1), tip = i > h - w - 1, ww = tip ? Math.max(1, Math.round(w * (h - i) / (w + 1))) : w, l = Math.round(bx + i * lean);
      const band = w >= 3 && (i + k * 3 + v) % 9 < 2; // a facet turning: shade and light swap for two rows
      px(band ? mid : dark, l - ww, yy, ww, 1); px(deep, l - ww, yy, 1, 1);
      px(band ? dark : mid, l, yy, ww, 1); if (ww > 2) px(lit, l + 1, yy, ww - 2, 1);
      px(tip ? shine : lit, l, yy, 1, 1);
      if ((i + k) % 7 === 4 && ww > 1) px(shine, l + ww - 1, yy, 1, 1);
    }
  }
  return p;
}
export const crystals = (v: number, hang: boolean): Pix => crystalCluster(v, hang ? 10 + (v % 3) * 5 : 8 + (v % 3) * 3, 2 + (v % 3), hang);
/** The landmark: a tall cluster, 60 to 84 px, standing or hanging. */
export const geode = (v: number, hang = false): Pix => crystalCluster(v, 30 + (v % 3) * 6, 5, hang);

/**
 * The caves' fruit tree: a giant glowing mushroom as big as tree-a (169 x 271, anchor 85, 253; its cap is the tree's crown,
 * so the canopy, the hit area and the fruit's spots stay the rules'). Warm amber, unlike the cool decorative ones, with
 * ripe pods under the rim: the fruit itself is drawn by the game at the tree's fruit points.
 */
export function fruitShroom(): Pix {
  const { p, px } = art2(170, 272, 85, 254);
  const cap: RGB = [255, 170, 70], hi = mixRgb(cap, [255, 255, 230], 0.6), lo = mixRgb(cap, [60, 20, 30], 0.55), rim = mixRgb(cap, [40, 14, 24], 0.75), gill = mixRgb(cap, [30, 10, 20], 0.82);
  // the stem: thick, creamy, leaning a little and swelling at the foot, streaked, a frilled ring under the cap
  for (let y = 0; y < 64; y++) {
    const half = 8 + (y < 8 ? Math.round((8 - y) * 0.8) : 0), l = -half + Math.round(Math.sin(y / 64 * Math.PI) * 3);
    px('#8a7a62', l, -y - 1, half * 2, 1); px('#e8dcc0', l + 2, -y - 1, half + 1, 1); px('#fff6e0', l + 4, -y - 1, 2, 1); px('#4a3c30', l, -y - 1, 1, 1); px('#4a3c30', l + half * 2 - 1, -y - 1, 1, 1);
    if ((y * 7) % 11 < 2) px('#b8a888', l + 3 + (y % 5) * 2, -y - 1, 1, 1);
  }
  px('#cdbd9c', -9, -58, 22, 2); px('#f0e4c8', -8, -58, 9, 1); px('#8a7a62', -10, -56, 24, 1); px('#6a5a48', -9, -55, 4, 1); px('#6a5a48', 6, -55, 5, 1); // a skirt-like ring
  // the cap: a round dome (a half ellipse) from y -126 (art px) down to the rim at -72, shaded as a dome lit from the upper left
  const top = -126, rimY = -72, R = 42, deep = mixRgb(cap, [40, 10, 24], 0.7), tones = [deep, lo, cap, mixRgb(cap, hi, 0.5), hi];
  for (let y = top; y <= rimY; y++) {
    const e = (rimY - y) / (rimY - top), half = Math.round(R * Math.sqrt(Math.max(0, 1 - e * e)));
    for (let x = -half; x < half; x++) {
      const u = (x + 0.5) / R, z = Math.sqrt(Math.max(0, 1 - u * u - e * e)), d = -u * 0.55 + e * 0.5 + z * 0.67; // the dome's normal on the light
      const band = d + (BAYER4[(y & 3) * 4 + (x & 3)]! / 16 - 0.5) * 0.12;
      px(tones[Math.max(0, Math.min(4, Math.floor((band - 0.15) * 5)))]!, x, y);
    }
    px(rim, -half, y); px(rim, half - 1, y);
    if (y > top) px(rim, -half, y - 1, 1, 1);
  }
  px(rim, -R, rimY + 1, R * 2, 1); px(gill, -R + 2, rimY + 2, R * 2 - 4, 2); // the rim turning under, the gills
  for (let x = -R + 4; x < R - 4; x += 3) px(mixRgb(cap, [255, 220, 160], 0.3), x, rimY + 2);
  const spots: [number, number, number][] = [[-20, -110, 4], [-4, -118, 3], [14, -106, 4], [-30, -92, 3], [27, -92, 3], [2, -96, 5], [-14, -82, 3], [18, -80, 3]];
  for (const [x, y, s] of spots) { px('#fff4d8', x, y, s, s - 1); px('#ffffff', x, y, 1, 1); px(lo, x + 1, y + s - 1, s, 1); }
  return p;
}
