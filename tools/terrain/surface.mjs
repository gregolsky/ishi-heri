// Terrain surface: a level's rectangles (solids, caves, water) -> per-px fields, no light:
//   kind  0 empty · 1 terrain (solid) · 2 overhang (tufts, drapes, flowers; non-colliding) · 3 cave heap/door · 4 cave mouth
//   ramp  which ramp of RAMP_KEYS the px uses · val: ramp-step offset (kinds 1, 3) or absolute ramp index (2, 4)
//   nx ny 2D normal (y down; light reads it) · shade: baked occlusion multiplier (lip shadow, contact, under lintel)
// Consumer: painter.cjs lights it on the CPU into the baked PNGs (tools/build-terrain.mjs). Deterministic (same
// level+biome+seed = same bytes).

import { toRoman } from '../../src/app/roman.ts';
import { LETTERS, textWidth } from '../../src/app/bubble.ts';
import { fillNooks, floatingIslands, gatePosts, hangIslands, hangingEnds, keelIslands, rimFree, roundCorners, taperIslands } from './race.mjs'; // race courses only // the stop numerals the bubbles show: one glyph source

export const RAMP_KEYS = ['rock', 'soil', 'top', 'moss_', 'pebble', 'flag', 'cave', 'ochre', 'flower'];
const RK = Object.fromEntries(RAMP_KEYS.map((k, i) => [k, i]));
const K_TERRAIN = 1, K_OVER = 2, K_BACK = 3, K_MOUTH = 4;
export const KINDS = { K_TERRAIN, K_OVER, K_BACK, K_MOUTH };

// ---- noise (the codixel core's functions, so the Node bake and the browser give the same px) ----
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), flr = Math.floor;
export const hash = (a, b, s = 0) => {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const noise = (x, y, s = 0) => {
  const ix = flr(x), iy = flr(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
};
export const fbm = (x, y, oct = 4, s = 0) => {
  let v = 0, amp = 0.5, f = 1, sum = 0;
  for (let i = 0; i < oct; i++) { v += noise(x * f, y * f, s + i * 17) * amp; sum += amp; amp *= 0.5; f *= 2; }
  return v / sum;
};
export const rng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const voronoi = (x, y, s = 0) => {
  const ix = flr(x), iy = flr(y);
  let f1 = 9, f2 = 9, cx = 0, cy = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const gx = ix + dx, gy = iy + dy, px = gx + hash(gx, gy, s), py = gy + hash(gx, gy, s + 1), d = Math.hypot(x - px, y - py);
    if (d < f1) { f2 = f1; f1 = d; cx = gx; cy = gy; } else if (d < f2) f2 = d;
  }
  return { f1, f2, edge: f2 - f1, cx, cy, r: hash(cx, cy, s + 2) };
};
/**
 * Regions of a level, each one of `n` kinds: a warped voronoi of cells about `sc` px wide, so one big mass can change
 * kind along its length on a ragged line. -> { k: the kind, seam: px to the nearest region of another kind (99: none near) }
 */
export const regionAt = (x, y, n, sc, s = 0) => {
  if (n <= 1) return { k: 0, seam: 99 };
  const wx = x + (fbm(x / 190, y / 190, 2, s + 1) - 0.5) * sc * 0.6 + (noise(x / 11, y / 11, s + 3) - 0.5) * 3 + (noise(x / 31, y / 31, s + 6) - 0.5) * 8;
  const wy = y + (fbm(x / 190, y / 190, 2, s + 2) - 0.5) * sc * 0.4 + (noise(x / 11, y / 11, s + 4) - 0.5) * 3;
  const X = wx / sc, Y = wy / (sc * 1.4), ix = flr(X), iy = flr(Y);
  let f1 = 99, k1 = 0;
  const cells = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const gx = ix + dx, gy = iy + dy, d = Math.hypot(X - gx - hash(gx, gy, s), Y - gy - hash(gx, gy, s + 1)), k = flr(hash(gx, gy, s + 5) * n);
    cells.push(d, k);
    if (d < f1) { f1 = d; k1 = k; }
  }
  let f2 = 99;
  for (let j = 0; j < cells.length; j += 2) if (cells[j + 1] !== k1 && cells[j] < f2) f2 = cells[j];
  return { k: k1, seam: f2 < 99 ? (f2 - f1) * sc * 0.5 : 99 };
};
/**
 * The rock kind (an index into n) at a px of a mass of connected rock: a small mass (both sides under 500 px) is one kind;
 * a big one lies in long, gently tilted beds about 200 px thick, one kind over another, whose edges interlock in blobs over
 * up to 30 px. `fault`: on the rare bed edge that is a fault line instead (a dark joint); `below`: px under the top of the
 * px's bed (999: far).
 */
export const rockChoice = (x, y, ms, n, seed) => {
  if (n <= 1) return { k: 0, fault: false, below: 999 };
  if (ms.x1 - ms.x0 < 500 && ms.y1 - ms.y0 < 500) return { k: flr(hash(ms.x0 >> 4, ms.y0 >> 4, seed + 111) * n), fault: false, below: y - ms.y0 };
  const tilt = (hash(ms.x0 >> 4, ms.y0 >> 4, seed + 117) - 0.5) * 0.14, L = y + x * tilt + (fbm(x / 300, y / 300, 2, seed + 112) - 0.5) * 120;
  const u = L / 200 + (noise(L / 500, 0, seed + 113) - 0.5) * 0.8, b = flr(u), fr = u - b, nb = fr < 0.5 ? b - 1 : b + 1;
  const kind = q => flr(hash(q, 0, seed + 114) * n), k = kind(b), k2 = kind(nb), d = Math.min(fr, 1 - fr) * 200;
  const below = kind(b - 1) === k ? 999 : fr * 200; // px under the top of this bed
  if (k2 === k) return { k, fault: false, below };
  if (hash(Math.min(b, nb), 1, seed + 116) < 0.15) return { k, fault: d < 1.2, below }; // a fault: a clean break
  return { k: d < 30 && fbm(x / 9, y / 9, 2, seed + 115) > 0.5 + 0.5 * d / 30 ? k2 : k, fault: false, below };
};
/** Square-ish voronoi (Chebyshev distance): angular blocks. */
const cheb = (x, y, s) => {
  const ix = flr(x), iy = flr(y);
  let f1 = 9, f2 = 9, cx = 0, cy = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const gx = ix + dx, gy = iy + dy, d = Math.max(Math.abs(x - gx - 0.15 - hash(gx, gy, s) * 0.7), Math.abs(y - gy - 0.15 - hash(gx, gy, s + 1) * 0.7));
    if (d < f1) { f2 = f1; f1 = d; cx = gx; cy = gy; } else if (d < f2) f2 = d;
  }
  return { edge: f2 - f1, cx, cy };
};
/** The underside kind (B.ledges) of an underside at column x whose bottom row is `face`. */
export const ledgeKind = (B, x, face, seed) => B.ledges[regionAt(x, face * 3, B.ledges.length, 300, seed + 170).k];

/** Faceted rock relief (codixel rockHeight): tilted voronoi plates at two scales, cracks along their seams. */
const rockHeight = (o = {}) => {
  const sx = o.sx ?? 28, sy = o.sy ?? 14, s = o.seed ?? 1, crack = o.crack ?? 0.1, tilt = o.tilt ?? 1.3, warp = o.warp ?? 10, sub = o.sub ?? 0.45;
  const facet = (x, y, ax, ay, ss) => {
    const v = voronoi(x / ax, y / ay, ss), tx = (hash(v.cx, v.cy, ss + 3) - 0.5) * tilt, ty = (hash(v.cx, v.cy, ss + 4) - 0.62) * tilt;
    return { h: tx * (x / ax - v.cx) + ty * (y / ay - v.cy) + v.r * 0.35, c: Math.max(0, 1 - v.edge / crack) };
  };
  return (x, y) => {
    const wx = x + (fbm(x * 0.03, y * 0.03, 2, s + 11) - 0.5) * warp * 2, wy = y + (fbm(x * 0.03, y * 0.03, 2, s + 13) - 0.5) * warp;
    const a = facet(wx, wy, sx, sy, s), b = facet(wx, wy, sx * 0.42, sy * 0.5, s + 20);
    const keep = clamp((fbm(x * 0.05, y * 0.05, 2, s + 15) - 0.5) * 4 + 0.5);
    let h = a.h + b.h * sub * 0.6 + fbm(x * 0.012, y * 0.02, 2, s + 5) * 1.2 + fbm(x * 0.09, y * 0.09, 3, s + 7) * 0.35 + fbm(x * 0.4, y * 0.4, 2, s + 9) * 0.07;
    return h - a.c * 0.5 * (0.5 + 0.5 * fbm(x * 0.07, y * 0.07, 2, s + 17)) - b.c * 0.3 * keep;
  };
};

/** Run lengths to the nearest empty px in 4 directions (1 = edge px); outside the level counts as solid. */
function dists(M, W, H) {
  const N = W * H, CAP = 999, up = new Uint16Array(N), dn = new Uint16Array(N), lf = new Uint16Array(N), rt = new Uint16Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (M[i]) { up[i] = y ? Math.min(CAP, up[i - W] + 1) : CAP; lf[i] = x ? Math.min(CAP, lf[i - 1] + 1) : CAP; }
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (M[i]) { dn[i] = y < H - 1 ? Math.min(CAP, dn[i + W] + 1) : CAP; rt[i] = x < W - 1 ? Math.min(CAP, rt[i + 1] + 1) : CAP; }
  }
  return { up, dn, lf, rt };
}

/** Parse a Tiled .tmj (already JSON-parsed) into the rects the painter needs. */
export function levelFromTmj(d) {
  const L = n => d.layers.find(l => l.name === n)?.objects ?? [];
  const R = o => ({ x: o.x, y: o.y, w: o.width, h: o.height });
  const prop = n => d.properties?.find(p => p.name === n)?.value;
  return {
    name: prop('name'), biome: prop('biome') ?? 'plains', width: d.width * d.tilewidth, height: d.height * d.tileheight,
    solids: L('solid').map(R),
    water: L('water').map(o => { const to = o.properties?.find(p => p.name === 'riseTo')?.value; return to === undefined ? R(o) : { ...R(o), rise: { to } }; }),
    caves: L('caves').map(o => ({ n: +o.name, x: o.x, w: o.width, floor: o.y + o.height })),
    // a race course: its gates (in order), and its caves are plain rest pads
    ...(d.layers.some(l => l.name === 'gates') ? { gates: L('gates').map(o => ({ ...R(o), n: +o.name })).sort((a, b) => a.n - b.n) } : {}),
  };
}

export function buildSurface(lv, B, seed = 7) {
  const W = lv.width, H = lv.height, N = W * H;
  const kind = new Uint8Array(N), ramp = new Uint8Array(N), val = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N), shade = new Float32Array(N).fill(1);
  const S0 = new Uint8Array(N);
  for (const r of lv.solids) for (let y = Math.max(0, r.y); y < Math.min(H, r.y + r.h); y++) S0.fill(1, y * W + Math.max(0, r.x), y * W + Math.min(W, r.x + r.w));
  const D0 = dists(S0, W, H);
  // masses of connected rock (the rock kinds are chosen per mass, rockChoice)
  const mass = new Int32Array(N).fill(-1), masses = [];
  for (let s0 = 0; s0 < N; s0++) {
    if (!S0[s0] || mass[s0] >= 0) continue;
    const id = masses.length, st = [s0], ms = { x0: W, x1: 0, y0: H, y1: 0 };
    mass[s0] = id;
    while (st.length) {
      const i = st.pop(), x = i % W, y = (i - x) / W;
      if (x < ms.x0) ms.x0 = x; if (x > ms.x1) ms.x1 = x; if (y < ms.y0) ms.y0 = y; if (y > ms.y1) ms.y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && S0[j] && mass[j] < 0) { mass[j] = id; st.push(j); }
    }
    masses.push(ms);
  }
  const inWater = (x, y) => lv.water.some(w => x >= w.x && x < w.x + w.w && y > w.y && y <= w.y + w.h + 1);
  const pad = (x, top) => lv.caves.find(c => c.floor === top && x >= c.x && x < c.x + c.w);

  // SHAPE: break the side and under edges; never the walkable top (rows within 6 px of it keep the rect's width)
  const M = new Uint8Array(N);
  // Underside: the rock body ends a wavy few px above the rect bottom; stalactites hang from it, rounded and tapered,
  // of varied length and width, in irregular clusters; the longest reach the true bottom, so the edge still reads.
  const bodyAt = (x, face, thick) => Math.max(2, Math.round((4 + fbm(x / 29, face * 0.07, 2, seed + 5) * 8) * Math.min(1, thick / 40)));
  // chunky: broken blocks of their own depths, some down to the true bottom, chipped corners; no drips
  const chunkAt = (x, face, up, thick) => {
    const bx = (x + noise(x / 29, face * 0.05, seed + 171) * 10) / 16, b = flr(bx), fx = bx - b, hb = hash(b, face, seed + 172);
    const R = hb < 0.22 ? 0 : Math.round((2 + hb * 9) * Math.min(1, thick / 40)) + (fx < 0.08 || fx > 0.92 ? 1 : 0);
    return up >= R ? { u: 0, t: -1, L: 0 } : null;
  };
  const bellyAt = (x, face, thick) => Math.max(2, Math.round((3 + fbm(x / 53, face * 0.07, 2, seed + 173) * 4) * Math.min(1, thick / 40)));
  const BELLY = [[9, 60, 0]], DRIPS = [[16, 40, 1], [27, 50, 1], [9, 60, 0]];
  const dripAt = (x, face, up, thick) => { // up: px above the bottom row. -> { u: -1..1 across, t: 0 root..1 tip } or null
    const lk = ledgeKind(B, x, face, seed);
    if (lk === 'chunky') return chunkAt(x, face, up, thick);
    const belly = lk !== 'drip'; // hung, keel: a calmer body line and only a few small drips
    const body = belly ? bellyAt : bodyAt, R = body(x, face, thick), cl = noise(x / 37, face * 0.05, seed + 6); // cl: clusters of long drips and bare runs
    let best = null;
    for (const [cw, s0, big] of belly ? BELLY : DRIPS) {
      const c0 = flr(x / cw);
      for (let c = c0 - 1; c <= c0 + 1; c++) {
        if (hash(c, face, s0) > (big ? 0.15 + cl * 0.6 : belly ? 0.12 : 0.3) * B.drip) continue;
        const cx = (c + 0.2 + hash(c, face, s0 + 1) * 0.6) * cw, rootR = body(Math.floor(cx), face, thick);
        const L = big ? Math.max(2, Math.round(rootR * (0.5 + 0.5 * Math.min(1, hash(c, face, s0 + 2) * 0.8 + cl * 0.7)))) : 1 + flr(hash(c, face, s0 + 2) * 3);
        const w0 = big ? 1.6 + hash(c, face, s0 + 3) * 2.8 * (0.6 + cl) : 0.9 + hash(c, face, s0 + 3) * 0.8;
        const d = rootR - up;                       // px below this drip's root
        if (d < -2 || d > L) continue;
        const t = Math.max(0, d) / L, hw = w0 * Math.pow(1 - t, 0.65) + 0.55 + Math.max(0, 1.5 - d) * 0.9; // taper, round tip, fillet at the root
        const u = (x + 0.5 - cx) / hw;
        if (Math.abs(u) < 1 && (!best || t < best.t)) best = { u, t, L };
      }
    }
    return up >= R ? (best ?? { u: 0, t: -1, L: 0 }) : best; // t -1: rock body
  };
  // Sides: stacked blocks of their own heights; some stand proud, others sit back up to 7 px, corners rounded, so a tall
  // face reads as stones and ledges, not a ruled wall. -> px the face sits back at row y (0 = on the rect's edge).
  const sideBlock = (y, fx, sd) => { const t = (y + noise(y / 23, fx * 0.1 + sd * 7, seed + 3) * 10) / 17, b = flr(t); return { b, f: t - b }; };
  const sideCut = (y, fx, sd) => {
    const { b, f } = sideBlock(y, fx, sd), h0 = hash(b, fx * 2 + sd, seed + 3);
    return 1 + (h0 < 0.3 ? 0 : 2 + Math.round(h0 * 6)) + Math.round(Math.max(0, 3 - Math.min(f, 1 - f) * 17) ** 1.4 * 0.6);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!S0[i]) continue;
    let keep = 1;
    const du = D0.up[i];
    if (du > 6) {
      const cap = du < 11 ? 1 : 9;
      // flush where water lies against the face (the water's edge is the rect's), cut back elsewhere
      const wet = inWater(x, y + 3); // rock inside a pool: the water is drawn behind it, so its face may be uneven too
      // flush round a still pool's line, where the wet band lies (water.ts): no band hanging in the air beside a cut face
      const line = lv.water.some(w => !w.rise && x >= w.x - 12 && x < w.x + w.w + 12 && y >= w.y - 8 && y <= w.y + 3);
      if (!line && D0.lf[i] <= 10 && (wet || !inWater(x - D0.lf[i], y + 3)) && D0.lf[i] <= Math.min(cap, sideCut(y, x - D0.lf[i], 0))) keep = 0;
      if (!line && D0.rt[i] <= 10 && (wet || !inWater(x + D0.rt[i], y + 3)) && D0.rt[i] <= Math.min(cap, sideCut(y, x + D0.rt[i], 1))) keep = 0;
      const thick = du + D0.dn[i] - 1;
      if (D0.dn[i] <= 12 && du > 9 && thick < 900 && !dripAt(x, y + D0.dn[i] - 1, D0.dn[i] - 1, thick)) keep = 0;
    }
    M[i] = keep;
  }
  const islands = lv.gates ? floatingIslands(S0, W, H) : [];
  taperIslands(islands, S0, M, W);
  if (lv.gates) roundCorners(M, D0, W, H, (x, y) => !!pad(x, y - D0.up[y * W + x] + 1), seed);
  const D = dists(M, W, H);

  // MATERIAL (+ tone) and FORM (height) per terrain px
  const h = new Float32Array(N);
  const rockH = rockHeight({ seed: seed + 1, sx: 46 * B.rockScale, sy: 15 * B.rockScale, crack: 0.06, tilt: 1.0 });
  const crackAt = (x, y) => { // a few long cracks: jagged lines, one per lucky 260 px cell, tapering at both ends
    const gx = flr(x / 260), gy = flr(y / 260);
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const a = gx + k, b = gy + j;
      if (hash(a, b, seed + 47) > 0.45) continue;
      const cx = (a + hash(a, b, seed + 54)) * 260, cy = (b + hash(a, b, seed + 55)) * 260, an = 1.2 + hash(a, b, seed + 56) * 0.75, L = 50 + hash(a, b, seed + 57) * 90;
      const dx = x - cx, dy = y - cy, t = dx * Math.cos(an) + dy * Math.sin(an);
      if (t < 0 || t > L) continue;
      const off = -dx * Math.sin(an) + dy * Math.cos(an) - (noise(t / 9, a * 7 + b, seed + 58) - 0.5) * 8;
      if (Math.abs(off) < 0.5 + 0.9 * Math.sin(Math.PI * t / L)) return true;
    }
    return false;
  };
  const boulder = (x, y) => { // warped voronoi: cells 60-110 px wide, 40-70 px tall, no visible repeat
    const wx = x + (fbm(x * 0.011, y * 0.011, 2, seed + 41) - 0.5) * 44, wy = y + (fbm(x * 0.011, y * 0.011, 2, seed + 43) - 0.5) * 30;
    const sc = 105 * B.rockScale, v = voronoi(wx / sc, wy / (sc * 0.5), seed + 44);
    return { ...v, px: (v.cx + 0.5) * sc };
  };
  const flagEdges = new Map();
  for (const c of lv.caves) {
    const r = rng(seed * 131 + c.n), xs = [c.x];
    while (xs[xs.length - 1] < c.x + c.w) xs.push(xs[xs.length - 1] + 14 + flr(r() * 18));
    xs[xs.length - 1] = c.x + c.w;
    flagEdges.set(c, xs);
  }
  const pebble = (x, y, cw, ch, s, p, r0, r1) => { // round stones on a jittered grid: [dist 0..1, cell hash] or null
    const gx = flr(x / cw), gy = flr(y / ch);
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const a = gx + k, b = gy + j;
      if (hash(a, b, s) > p) continue;
      const cx = (a + hash(a, b, s + 1)) * cw, cy = (b + hash(a, b, s + 2)) * ch, r = r0 + hash(a, b, s + 3) * (r1 - r0);
      const d = Math.hypot((x + 0.5 - cx) / (r * 1.35), (y + 0.5 - cy) / r);
      if (d < 1) return [d, hash(a, b, s + 4)];
    }
    return null;
  };
  const gTop = (x, top) => B.topMin + flr(noise(x / 9, top * 0.07, seed + 7) * B.topVar);
  const MOSS_ROOT = 255; // marker: roots use the soil ramp, darker
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!M[i]) continue;
    const du = D0.up[i], top = y - du + 1, open = du < 900;
    const gT = gTop(x, top), wet = open && inWater(x, top);
    const drip = hash(x, top, seed + 8) < 0.22 * B.fringe ? 1 + flr(hash(x, top, seed + 9) * 4) : 0;
    const sT = gT + 6 + flr(fbm(x / 31, top * 0.05, 2, seed + 10) * 12) + flr((noise(x / 5, y / 5, seed + 11) - 0.5) * 5);
    const c = open && du <= 11 ? pad(x, top) : null;
    let m, hh = 0, tn = 0;
    if (c) { // one course of flagstones: each its own width, thickness and tone; joints and chipped corners dark
      const xs = flagEdges.get(c);
      let k = 1; while (xs[k] <= x) k++;
      const a = xs[k - 1], b = xs[k], th = 6 + flr(hash(k, c.n, seed + 17) * 4), hk = hash(k, c.n, seed + 13);
      const chip = du === 1 && ((x === a + 1 && hk < 0.5) || (x === b - 1 && hk > 0.6));
      if (du > th + 1) { m = RK.soil; tn = -0.5; }
      else if (du === th + 1 || (x === a && a !== c.x) || chip) { m = RK.soil; tn = -3; }
      else {
        m = RK.flag;
        const e = Math.min(x - a - 1, b - 1 - x, du - 1, th - du);
        hh = Math.min(e, 2) * 0.6 + fbm(x * 0.35, y * 0.7, 2, seed + 12) * 0.35;
        tn = (hk - 0.5) * 2.2 + (noise(x / 4, y / 2, seed + 14) - 0.5) * 0.9 - (hash(x, k, seed + 18) < 0.04 ? 1.5 : 0);
      }
    } else if (open && !wet && du <= gT + drip) {
      m = RK.top; hh = noise(x * 0.8, y * 0.25, seed + 15) * 0.5; tn = (noise(x / 7, y / 3, seed + 16) - 0.5) * 1.2;
    } else if (open && du <= sT) {
      const pb = pebble(x, y, 11, 8, seed + 20, 0.5, 1.1, 2.6);
      if (pb) { m = RK.pebble; hh = Math.sqrt(1 - pb[0] * pb[0]) * 1.6; tn = (pb[1] - 0.5) * 2; }
      else { m = RK.soil; hh = fbm(x * 0.3, y * 0.3, 2, seed + 21) * 0.4; tn = (noise(x / 9, y / 4, seed + 22) - 0.5) * 1.2 - (du - gT) / (sT - gT) * 0.6; }
    } else {
      const bd = open && du - sT < 9 ? pebble(x, y, 26, 16, seed + 30, 0.55, 3, 6.5) : null;
      if (bd) { m = RK.pebble; hh = Math.sqrt(1 - bd[0] * bd[0]) * 2.6 + rockH(x, y) * 0.3; tn = (bd[1] - 0.5) * 1.5 + 0.4; }
      else {
        m = RK.rock;
        const thick = du + D.dn[i] - 1, dr = D0.dn[i] <= 12 && du > 9 && thick < 900 ? dripAt(x, y + D0.dn[i] - 1, D0.dn[i] - 1, thick) : null;
        if (dr && dr.t >= 0) { // a stalactite: round across (lit side from the key), darker at the root, a wet glint low on the lit side
          kind[i] = K_TERRAIN; ramp[i] = RK.rock;
          h[i] = Math.sqrt(Math.max(0, 1 - dr.u * dr.u)) * 1.4 + Math.min(Math.min(D.up[i], D.dn[i], D.lf[i], D.rt[i]), 4) * 0.2;
          val[i] = -0.9 * (1 - dr.t) + 0.3 * dr.t + (dr.t > 0.7 && dr.u < -0.2 ? 0.8 : 0) + (noise(x / 3, y / 5, seed + 36) - 0.5) * 0.4;
          continue;
        }
        const ms = masses[mass[i]], rf = rockChoice(x, y, ms, B.rocks.length, seed), rk = B.rocks[rf.k];
        if (rk === 'slabs' || rk === 'veins') {
          // big faces: large boulders and slabs wedged together, each with its own tone and a grain at its own angle, dark
          // joints and shaded recesses between them, a few long deep cracks; calmer and darker than the caves
          const bv = boulder(x, y), ed = bv.edge * 60, tight = noise(x / 90, y / 60, seed + 52); // tight: where joints gape (high) or close up
          const cell = hash(bv.cx, bv.cy, seed + 46), ang = (bv.r - 0.5) * (B.strata > 1.5 ? 0.5 : 1.6);
          const gs = x * Math.sin(ang) + y * Math.cos(ang), grain = noise(gs / (B.band * 0.9), cell * 40 + (x * Math.cos(ang) - y * Math.sin(ang)) / 40, seed + 45);
          hh = (tight > 0.55 ? Math.sqrt(Math.min(ed, 5) / 5) : 1) * 1.4 + (tight > 0.55 ? (hash(bv.cx, bv.cy, seed + 48) - 0.5) * (x - bv.px) * 0.02 : 0) + fbm(x * 0.2, y * 0.2, 2, seed + 49) * 0.4;
          tn = (cell - 0.5) * (tight > 0.55 ? 0.6 : 0.25) - 1.1 + (grain > 0.64 ? 0.25 : grain < 0.28 ? -0.25 : 0) * Math.min(B.strata, 1.2) + (noise(x / 60, y / 30, seed + 33) - 0.5) * 0.5;
          if (B.strata > 1.5) { // the desert keeps its layering, broken at each slab
            const sy = y + x * B.tilt + (noise(x / 45, y / 45, seed + 31) - 0.5) * 9, band = flr(sy / B.band);
            tn += (hash(band, bv.cx, seed + 32) - 0.5) * 1.1;
          }
          if (ed < 1.3 && tight > 0.55) { tn -= 0.4 + tight * 1.2; hh -= 1; } else if (ed < 4.5 && tight > 0.55) shade[i] *= 0.72 + ed * 0.06;
          if (crackAt(x, y)) { tn -= 2; hh -= 1.6; } // a long deep crack
          if (ed < 4 && boulder(x, y - 4).cx * 7919 + boulder(x, y - 4).cy !== bv.cx * 7919 + bv.cy) { // a boulder's top: snow, moss or dust settles
            if (B.settle === 'snow' && ed < 2.5 && fbm(x * 0.08, y * 0.3, 2, seed + 53) > 0.5) { m = RK.top; tn = -0.6; }
            else if (B.settle === 'dust') { m = RK.soil; tn = 0.6; }
            else if (B.settle === 'moss' && fbm(x * 0.15, y * 0.3, 2, seed + 51) > 0.45) m = RK.moss_;
          }
          if (rk === 'veins') { // veins along a coarse crack net, only some of it: embers in the volcano, pale crystal elsewhere
            const vx = x + (noise(x / 13, y / 13, seed + 161) - 0.5) * 5, vv = voronoi(vx / 80, y / 52, seed + 160);
            if (vv.edge < 0.022 && fbm(x / 90, y / 90, 2, seed + 162) > 0.52) { if (B.settle === '') { m = RK.moss_; tn = vv.edge < 0.011 ? 0.2 : -0.8; } else tn += 1.6; hh += 0.3; }
          }
        } else if (rk === 'strata' || rk === 'ice') { // layered: a few beds of uneven thickness and their own tone, bedding lines that break off
          const th = B.band * (rk === 'ice' ? 4.5 : 5), s0 = y + x * B.tilt + (noise(x / 80, y / 80, seed + 31) - 0.5) * 12, sy = s0 + (noise(s0 / 40, 0, seed + 126) - 0.5) * th * 0.8;
          const f = sy / th, bi = flr(f), fr = f - bi, hb = hash(bi, 0, seed + 120);
          hh = Math.sin(fr * Math.PI) * 0.6 - (hb > 0.75 ? 0.6 : 0) + fbm(x * 0.2, y * 0.2, 2, seed + 49) * 0.5;
          tn = (hb - 0.5) * 0.7 - 1.1 + (noise(x / 8, y / 8, seed + 121) - 0.5) * 0.5 + (noise(x / 60, y / 30, seed + 33) - 0.5) * 0.5;
          if (fr < 1.3 / th && noise(x / 25, bi, seed + 127) > 0.55) { tn -= 0.9; hh -= 0.5; } // a bedding line, here and there
          const bv = boulder(x, y); if (bv.edge * 60 < 1.1 && noise(x / 90, y / 60, seed + 52) > 0.5) { tn -= 1; hh -= 0.6; } // cracks across the beds
          if (crackAt(x, y)) { tn -= 2; hh -= 1.6; }
          if (rk === 'ice' && hb < 0.22) { m = RK.top; tn = -2.2 + hb + (noise(x / 14, y / 4, seed + 125) - 0.5) * 0.5; hh = Math.sin(fr * Math.PI) * 0.6; } // a band of old blue ice
        } else if (rk === 'blocky') { // a few big angular blocks, some split into smaller ones (sizes about 3x apart), tilted with the mass; joints fade out here and there
          const an = (hash(ms.x0 >> 4, ms.y0 >> 4, seed + 118) - 0.5) * 0.35, ca = Math.cos(an), sa = Math.sin(an);
          const rx = x * ca + y * sa + (noise(x / 23, y / 23, seed + 133) - 0.5) * 6, ry = -x * sa + y * ca + (noise(x / 23, y / 23, seed + 136) - 0.5) * 6;
          const bs = 96 * B.rockScale; let v = cheb(rx / bs, ry / (bs * 0.62), seed + 130), sc = bs * 0.62;
          if (hash(v.cx, v.cy, seed + 131) < 0.45) { v = cheb(rx / (bs * 0.36), ry / (bs * 0.24), seed + 132 + v.cx * 7 + v.cy); sc = bs * 0.24; }
          const e = v.edge * sc, cell = hash(v.cx, v.cy, seed + 134), joint = fbm(x / 60, y / 60, 2, seed + 135) > 0.4;
          hh = (joint ? Math.sqrt(Math.min(e, 5) / 5) : 1) * 1.6 + fbm(x * 0.2, y * 0.2, 2, seed + 49) * 0.5;
          tn = (cell - 0.5) * 0.7 - 1.1 + (noise(x / 7, y / 5, seed + 137) - 0.5) * 0.5 + (noise(x / 60, y / 30, seed + 33) - 0.5) * 0.5;
          if (joint && e < 1.2) { tn -= 1.3; shade[i] *= 0.78; }
        } else if (rk === 'rounded') { // a few big boulders, small stones among them, plain rock between
          const sc = B.rockScale, pb = pebble(x, y, 64 * sc, 46 * sc, seed + 140, 0.55, 13 * sc, 22 * sc) ?? pebble(x, y, 17 * sc, 12 * sc, seed + 145, 0.45, 2.5 * sc, 6 * sc);
          if (pb) { hh = Math.sqrt(1 - pb[0] * pb[0]) * 1.8 + fbm(x * 0.25, y * 0.25, 2, seed + 143) * 0.4; tn = (pb[1] - 0.5) * 0.8 - 0.9 + (noise(x / 6, y / 6, seed + 144) - 0.5) * 0.4 - (pb[0] > 0.88 ? 0.6 : 0); }
          else { hh = fbm(x * 0.2, y * 0.2, 2, seed + 141) * 0.5; tn = -1.3 + (noise(x / 5, y / 5, seed + 142) - 0.5) * 0.5 + (noise(x / 60, y / 30, seed + 33) - 0.5) * 0.5; }
        } else { // basalt: long columns of uneven widths (about 1:2), rare cross joints, some merging, tops ragged under the bed's top
          const cw = 15, wx = x + (noise(y / 90, 0, seed + 150) - 0.5) * 8, c0 = flr(wx / cw);
          let ci = c0, d1 = 99, d2 = 99; // 1D voronoi: column edges at jittered points
          for (let c = c0 - 1; c <= c0 + 2; c++) { const px = (c + 0.25 + hash(c, 0, seed + 155) * 0.5) * cw, d = Math.abs(wx - px); if (d < d1) { d2 = d1; d1 = d; ci = c; } else if (d < d2) d2 = d; }
          const left = (ci + 0.25 + hash(ci, 0, seed + 155) * 0.5) * cw > wx, e = (d2 - d1) / 2; // e: px to the column edge
          const plain = (rf.below < 8 + hash(ci, 2, seed + 156) * 50) || fbm(x / 70, y / 110, 2, seed + 157) < 0.3; // ragged tops; patches of plain rock
          const jl = 120 + hash(ci, 1, seed + 151) * 180, jy = (y + hash(ci, 3, seed + 152) * jl) / jl, seg = flr(jy);
          if (plain) { hh = fbm(x * 0.2, y * 0.2, 2, seed + 49) * 0.5; tn = -1.2 + (noise(x / 6, y / 6, seed + 158) - 0.5) * 0.5 + (noise(x / 60, y / 30, seed + 33) - 0.5) * 0.5; }
          else {
            hh = Math.min(e, 4) / 4 * 1.2 * (left ? 1 : 0.8);
            tn = (hash(ci, seg, seed + 153) - 0.5) * 0.7 - 1 + (noise(x / 4, y / 14, seed + 154) - 0.5) * 0.4 + (left ? 0.3 : -0.3) * (e < 4 ? 1 : 0.4);
            if (jy - seg < 1.5 / jl) { tn -= 1.1; hh -= 0.5; }
            if (e < 0.8 && hash(ci, flr(y / 160), seed + 159) > 0.2) { tn -= 1.1; shade[i] *= 0.65; } // the seam, unless two columns merge here
          }
        }
        if (rf.fault) { tn -= 1.5; hh -= 1; shade[i] *= 0.75; } // a rare fault between two beds
        for (const sd of [0, 1]) { // side blocks: a dark joint between them, and shadow under one that stands proud
          const d0 = sd ? D0.rt[i] : D0.lf[i], d1 = sd ? D.rt[i] : D.lf[i];
          if (du <= 10 || d0 > 14 || inWater(sd ? x + d0 : x - d0, y + 3)) continue; // flush by water: no blocks
          const fx = sd ? x + d0 : x - d0, { f } = sideBlock(y, fx, sd);
          if (f < 0.07 && d0 < 9 + hash(y, fx, seed + 37) * 6) { tn -= 1.6; shade[i] *= 0.7; }
          if (d0 < 16) hh += Math.sin(f * Math.PI) * 1.8 * (1 - d0 / 16); // each block bulges: lit on top, shaded under
          const e = sd ? x + d1 : x - d1;
          if (d1 <= 4) for (let k = 2; k <= 7; k++) if (y - k >= 0 && M[(y - k) * W + e]) { shade[i] *= 0.62 + k * 0.03; break; }
        }
        const near = open ? du - sT : 99; // moss creeps down from the soil line
        if (fbm(x * 0.13, y * 0.13, 3, seed + 34) > 1 - B.moss * (near < 10 ? 1 : 0.55) + Math.max(0, near - 10) * 0.004) m = RK.moss_;
      }
    }
    if (m !== RK.top && m !== RK.flag && open && du > gT && du - gT <= 2) shade[i] = 0.72; // the grass lip's shadow
    h[i] = hh + Math.min(Math.min(D.up[i], D.dn[i], D.lf[i], D.rt[i]), 4) * 0.45;
    kind[i] = K_TERRAIN; ramp[i] = m; val[i] = tn;
  }
  // roots: short random walks hanging from the grass into the soil
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!M[i] || M[i - W] || hash(x, y, seed + 40) > 0.06 * B.roots || pad(x, y)) continue;
    const r = rng(x * 7919 + y), len = 4 + flr(r() * 10);
    let px = x, py = y + B.topMin + 1;
    for (let k = 0; k < len; k++) {
      const j = py * W + px;
      if (py >= H || !M[j] || ramp[j] !== RK.soil || val[j] < -2) break;
      val[j] = -2.5; py++; if (r() < 0.35) px += r() < 0.5 ? -1 : 1;
    }
  }
  // wet shores and the bed (before the normals, so the bed stones get their relief)
  for (const w of lv.water) {
    const x0 = Math.max(0, w.x - 14), x1 = Math.min(W, w.x + w.w + 14);
    for (let y = Math.max(0, w.y); y < Math.min(H, w.y + w.h + 10); y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      if (!M[i] || kind[i] !== K_TERRAIN) continue;
      const side = x < w.x ? w.x - x : x >= w.x + w.w ? x - (w.x + w.w - 1) : 0;
      if (side === 0 && D.up[i] <= 5) { // the bed
        const pb = pebble(x, y, 8, 5, seed + 90, 0.8, 1.3, 3);
        ramp[i] = pb ? RK.pebble : RK.soil; val[i] = pb ? (pb[1] - 0.5) * 1.6 - 0.4 : -1.2;
        if (pb) { h[i] += Math.sqrt(1 - pb[0] * pb[0]) * 1.4; }
        continue;
      }
      if (ramp[i] === RK.top) ramp[i] = RK.soil;
      val[i] -= 0.9 * (1 - side / 15);
      if (B.moss > 0 && side < 8 && fbm(x * 0.25, y * 0.18, 2, seed + 91) > 0.6) ramp[i] = RK.moss_;
    }
  }
  // normals from the height field; an empty neighbour is a drop, so edges bevel and the top lip faces up
  const hv = (i, j) => (M[j] ? h[j] : h[i] - 1.6), KN = 1.1;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!M[i]) continue;
    const gx = -(hv(i, i + 1) - hv(i, i - 1)) * KN, gy = -(hv(i, i + W) - hv(i, i - W)) * KN, l = Math.hypot(gx, gy, 1);
    nx[i] = gx / l; ny[i] = gy / l;
    const hd = h[i] - 2, ao = (M[i - 3] ? h[i - 3] : hd) + (M[i + 3] ? h[i + 3] : hd) + (i >= 3 * W && M[i - 3 * W] ? h[i - 3 * W] : hd) + (i + 3 * W < N && M[i + 3 * W] ? h[i + 3 * W] : hd);
    shade[i] *= 0.55 + 0.45 * clamp(0.6 + (h[i] - ao / 4) * 0.9, 0.35, 1);
  }

  // OVERHANG (non-colliding, above or beside the true edge): tufts and flowers on top, grass draping over side edges
  const over = (px, py, r, v, n = -0.6) => { const j = py * W + px; if (px >= 0 && px < W && py >= 0 && py < H && !M[j]) { kind[j] = K_OVER; ramp[j] = r; val[j] = v; nx[j] = -0.2; ny[j] = n; shade[j] = 1; } };
  const nTop = B.top.length;
  const tuft = (x, y0, len, lean, r) => { for (let k = 0; k < len; k++) { const u = (k + 1) / len; over(Math.round(x + lean * u * u), y0 - k, RK.top, clamp(2 + u * (nTop - 3) + r - 0.5, 0, nTop - 1)); } };
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!M[i] || M[i - W] || inWater(x, y)) continue;
    const onPad = pad(x, y), hs = hash(x, y, seed + 50), cl = noise(x / 6, y, seed + 51);
    if (B.tufts && !onPad && hs < 0.5 * B.tufts * (0.4 + cl)) {
      const tall = hash(x, y, seed + 52), len = 1 + flr(tall * tall * 4 + cl * 2 * B.tufts);
      tuft(x, y - 1, len, (hash(x, y, seed + 53) - 0.5) * len * 0.9, hash(x, y, seed + 54));
      if (B.flowers && len >= 3 && hash(x, y, seed + 55) < 0.05 * B.flowers) {
        const fc = flr(hash(x, y, seed + 56) * B.flower.length);
        for (const [a, b] of [[0, 0], [1, 0], [0, -1], [1, -1]]) over(x + a, y - len - 1 + b, RK.flower, fc);
      }
    } else if (onPad && hash(x, y, seed + 57) < 0.03) tuft(x, y - 1, 1, 0, 0); // a blade between flagstones
    for (const dx of [-1, 1]) { // drape: at a top corner, grass and roots hang down the outside of the face
      const ox = x + dx;
      if (ox < 0 || ox >= W || M[y * W + ox] || hash(x, dx, seed + 58) > 0.85 || (lv.gates && S0[y * W + ox])) continue; // a race's rounded corner is no face to hang from
      const r = rng(x * 31 + y * 17 + dx), strands = 2 + flr(r() * 3);
      for (let s = 0; s < strands; s++) {
        let px = ox + dx * flr(r() * 2);
        const len = (B.vine ? 6 : 2) + flr(r() * (B.vine ? 16 : 7));
        for (let k = 0; k < len; k++) {
          const py = y + k;
          if (py >= H || M[py * W + px]) break;
          over(px, py, RK.top, clamp(3 - k * 0.25 + r(), 0, 5), 0);
          if (r() < 0.2) px += dx;
        }
      }
    }
  }

  // SHORES (the water itself is drawn live, at its current height): rock under the high-water line darkens and grows
  // algae near the water, the bed under it is loose stones, and reeds stand in the shallows and on the banks
  const reedy = B.tufts >= 1;
  for (const w of lv.water) {
    const x0 = Math.max(0, w.x - 14), x1 = Math.min(W, w.x + w.w + 14);
    if (!reedy) continue;
    for (let x = x0; x < x1; x++) {
      const edge = Math.min(Math.abs(x - w.x), Math.abs(x - (w.x + w.w)));
      if (edge > 16 || hash(x, w.y, seed + 92) > 0.4 * (1 - edge / 18)) continue;
      let y = Math.max(0, w.y - 12); while (y < H - 1 && !M[y * W + x]) y++;
      if (y - w.y > 34 || y < w.y - 10) continue; // shallows and low banks only
      const tip = w.y - 3 - flr(hash(x, w.y, seed + 93) * 14), lean = (hash(x, w.y, seed + 94) - 0.5) * 3;
      for (let yy = y - 1; yy >= tip; yy--) {
        const u = (y - yy) / (y - tip);
        over(Math.round(x + lean * u * u), yy, RK.top, clamp(1 + u * 3 + hash(x, 1, seed + 95), 0, nTop - 1), 0);
      }
      if (hash(x, w.y, seed + 96) < 0.3) for (let k = 0; k < 3; k++) over(Math.round(x + lean), tip - k, RK.soil, 3 - k * 0.5, -0.4); // a seed head
    }
  }
  // a few drops hanging under stalactite tips (inside the rect, so they never sit below the true edge)
  for (let y = 1; y < H - 3; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!M[i] || M[i + W] || M[i - 1] || M[i + 1] || !M[i - W] || !S0[i + 2 * W] || !S0[i + 3 * W] || hash(x, y, seed + 59) > 0.22 * B.drip) continue;
    over(x, y + 2, RK.pebble, B.pebble.length - 2, 0.3);
    if (hash(x, y, seed + 61) < 0.4 && S0[i + 4 * W] && !M[i + 4 * W]) over(x, y + 3, RK.pebble, B.pebble.length - 3, 0.3);
  }
  // under a level's ledges (a race's islands do their own): hung ones get the biome's roots, icicles or crumbs, as under
  // a race's islands; chunky and keel ones an underhang of back rock (darker, behind, never solid) in lobes 90-220 px long
  if (!lv.gates) {
    const hung = [], runs = new Map(); // runs: face row -> columns with a chunky or keel underside there
    for (let x = 0; x < W; x++) for (let y = 1; y < H - 1; y++) {
      const i = y * W + x;
      if (!M[i] || M[i + W] || D0.dn[i] > 13 || D0.up[i] <= 9 || D0.up[i] + D0.dn[i] - 1 >= 900) continue;
      const face = y + D0.dn[i] - 1, lk = ledgeKind(B, x, face, seed);
      if (lk === 'chunky' || lk === 'keel') { if (!runs.has(face)) runs.set(face, []); runs.get(face).push([x, lk]); continue; }
      if (lk !== 'hung') continue;
      let room = 0; while (y + room + 1 < H && !M[(y + room + 1) * W + x] && !inWater(x, y + room + 1)) room++;
      hung.push({ x0: x, x1: x, y0: face, bottom: [y], room: [room] });
    }
    hangIslands(hung, M, W, H, lv.biome ?? 'plains', RK, B, over, seed + 7);
    const lobes = [];
    for (const [face, cs] of runs) for (let a = 0; a < cs.length;) {
      let b = a, len = 90 + flr(hash(cs[a][0], face, seed + 175) * 130);
      while (b + 1 < cs.length && cs[b + 1][0] === cs[b][0] + 1 && cs[b + 1][1] === cs[a][1] && cs[b + 1][0] - cs[a][0] < len) b++;
      if (cs[b][0] - cs[a][0] >= 24 && hash(cs[a][0], face, seed + 176) < 0.7) lobes.push({ x0: cs[a][0], x1: cs[b][0], y0: face - 24, y1: face, kind: cs[a][1], soft: true });
      a = b + 1;
    }
    keelIslands(lobes, M, W, H, (x, y, v, gx, gy) => { const j = y * W + x; if (!M[j] && !kind[j] && !inWater(x, y)) { kind[j] = K_BACK; ramp[j] = RK.rock; val[j] = v; nx[j] = gx; ny[j] = gy; shade[j] = 0.92; } }, seed);
  }
  if (lv.gates) {
    fillNooks(M, dists(M.map(v => 1 - v), W, H), W, H, (x, y, gx, gy) => { const j = y * W + x; if (!M[j] && !kind[j] && !inWater(x, y)) { kind[j] = K_BACK; ramp[j] = RK.rock; val[j] = -0.55 + hash(x >> 1, y >> 1, seed + 352) * 0.4; nx[j] = gx; ny[j] = gy; shade[j] = 0.9; } }, seed); // against the rock as painted
    islands.push(...hangingEnds(S0, M, W, H)); // leg ends of rock hung from the top keel and dress like islands
    for (const isl of islands) isl.kind = ledgeKind(B, (isl.x0 + isl.x1) >> 1, isl.y1, seed);
    keelIslands(islands, M, W, H, (x, y, v, gx, gy) => { const j = y * W + x; if (!M[j] && !kind[j]) { kind[j] = K_BACK; ramp[j] = RK.rock; val[j] = v; nx[j] = gx; ny[j] = gy; shade[j] = 0.8; } }, seed);
    hangIslands(islands, M, W, H, lv.biome ?? 'plains', RK, B, over, seed);
    hangIslands(islands.filter(isl => isl.kind === 'hung'), M, W, H, lv.biome ?? 'plains', RK, B, over, seed + 9); // hung ones: twice the dressing
    gatePosts(lv.gates, M, W, H, RK, B, over, seed);
    // volcano: an ember rim, steady and thinner than the lava drips; jungle: one px of lit moss. Both to read at speed.
    const rim = lv.biome === 'volcano' ? [3, 2] : lv.biome === 'jungle' ? [B.moss_.length - 1] : [];
    if (rim.length) rimFree(j => M[j] || kind[j] === K_BACK, W, H, rim.length, (j, d) => {
      kind[j] = K_OVER; ramp[j] = RK.moss_; val[j] = d === 0 && hash(j % W >> 2, j / W | 0, seed + 360) > 0.85 ? Math.min(rim[0] + 1, B.moss_.length - 1) : rim[d];
      nx[j] = 0; ny[j] = 0; shade[j] = 1;
    });
  }
  // rising water climbs in front of rock: back walls of big dark slabs grow out from the side walls, each reaching its own
  // way out row by row, with rubble heaped on the floor; between them the background still shows. Their top is a broken
  // line of slabs, and the slabs are rounded (normals from their bulge), so the walls have form, not a flat fill.
  const hb = (x, y) => { const v = boulder(x, y); return Math.sqrt(Math.min(v.edge * 60, 6) / 6) * 1.6 + hash(v.cx, v.cy, seed + 48) * 0.8; };
  // not in the caves: their own painted backdrop is the far wall, blocky, and these smooth slabs did not match it
  for (const w of lv.water) {
    if (!w.rise || lv.biome === 'caves') continue;
    const xa = Math.max(0, w.x), xb = Math.min(W, w.x + w.w), ya = Math.max(0, Math.round(w.rise.to - 140)), yb = Math.min(H, w.y + w.h);
    const bw = xb - xa, D = new Float32Array(bw * (yb - ya)), mine = new Uint8Array(bw * (yb - ya)); // chamfer distance to the nearest rock (the level sides count)
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) D[(y - ya) * bw + x - xa] = M[y * W + x] || x === 0 || x === W - 1 ? 0 : 1e9;
    for (let pass = 0; pass < 2; pass++) {
      const s0 = pass ? -1 : 1;
      for (let j = pass ? yb - ya - 1 : 0; pass ? j >= 0 : j < yb - ya; j += s0) for (let i = pass ? bw - 1 : 0; pass ? i >= 0 : i < bw; i += s0) {
        const k = j * bw + i; let d = D[k];
        if (i - s0 >= 0 && i - s0 < bw) d = Math.min(d, D[k - s0] + 1);
        if (j - s0 >= 0 && j - s0 < yb - ya) { d = Math.min(d, D[k - s0 * bw] + 1);
          if (i - s0 >= 0 && i - s0 < bw) d = Math.min(d, D[k - s0 * bw - s0] + 1.414);
          if (i + s0 >= 0 && i + s0 < bw) d = Math.min(d, D[k - s0 * bw + s0] + 1.414); }
        D[k] = d;
      }
    }
    for (let y = ya; y < yb; y++) {
      for (let x = xa; x < xb; x++) {
        const i = y * W + x;
        if (M[i] || kind[i]) continue;
        const top = w.rise.to - 16 - fbm(x / 130, w.x * 0.01, 3, seed + 97) * 90 - Math.abs(noise(x / 17, y * 0.001, seed + 100) - 0.5) * 26;
        if (y < top) continue;
        const reach = 24 + fbm(x / 160, y / 150, 3, seed + 102) * 190 + (noise(x / 21, y / 21, seed + 101) - 0.5) * 36;
        const floor = w.y + w.h - (24 + fbm(x / 80, 5, 2, seed + 104) * 70);
        if (!(D[(y - ya) * bw + x - xa] < reach || y > floor)) continue;
        const bv = boulder(x, y), ed = bv.edge * 60, cell = hash(bv.cx, bv.cy, seed + 98), tight = noise(x / 90, y / 60, seed + 52);
        const h0 = hb(x, y), gx = -(hb(x + 1, y) - h0) * 1.2, gy = -(hb(x, y + 1) - h0) * 1.2, l = Math.hypot(gx, gy, 1);
        kind[i] = K_BACK; ramp[i] = RK.rock; nx[i] = gx / l; ny[i] = gy / l;
        val[i] = -1.7 + cell * 0.5 + (ed < 1.3 && tight > 0.5 ? -0.8 : 0) + (noise(x / 9, y / 7, seed + 99) - 0.5) * 0.3;
        shade[i] = 0.8;
        mine[(y - ya) * bw + x - xa] = 1;
      }
    }
    // no floating scraps: keep only the back rock joined to solid rock or the level side, drop islands the noise cut off
    const keep = new Uint8Array(mine.length), stack = [];
    for (let k = 0; k < mine.length; k++) {
      if (!mine[k]) continue;
      const x = xa + (k % bw), y = ya + Math.floor(k / bw);
      if (x === 0 || x === W - 1 || M[y * W + x - 1] || M[y * W + x + 1] || (y > 0 && M[(y - 1) * W + x]) || (y < H - 1 && M[(y + 1) * W + x])) { keep[k] = 1; stack.push(k); }
    }
    while (stack.length) {
      const k = stack.pop(), i = k % bw;
      for (const n of [i > 0 ? k - 1 : -1, i < bw - 1 ? k + 1 : -1, k - bw, k + bw]) if (n >= 0 && n < mine.length && mine[n] && !keep[n]) { keep[n] = 1; stack.push(n); }
    }
    for (let k = 0; k < mine.length; k++) if (mine[k] && !keep[k]) { const i = (ya + Math.floor(k / bw)) * W + xa + (k % bw); kind[i] = 0; ramp[i] = 0; val[i] = 0; nx[i] = 0; ny[i] = 0; shade[i] = 1; }
  }
  // pools: rock that ends above a pool's bed stands on a base down to it, so nothing hangs in the water (not solid: the
  // painter draws it as deep rock, tinted by the water)
  const bases = [];
  for (const w of lv.water) for (const r of lv.solids) {
    const rb = r.y + r.h, wb = w.y + w.h;
    if (rb <= w.y || rb >= wb || r.x + r.w <= w.x || r.x >= w.x + w.w) continue;
    for (let x = Math.max(r.x, w.x, 0); x < Math.min(r.x + r.w, w.x + w.w, W); x++) {
      let y = rb; while (y > r.y && !M[(y - 1) * W + x]) y--; // the rock's drawn underside in this column
      if (y === r.y) continue; // cut away: no rock in this column
      const edge = Math.min(x - r.x, r.x + r.w - 1 - x);
      for (; y < Math.min(wb, H); y++) {
        const i = y * W + x;
        if (M[i]) break;
        const t = Math.max(0, y - rb) / Math.max(1, wb - rb), inset = 2 + t * 6 + noise(x / 9, y / 13, seed + 120) * 5; // a little narrower and ragged lower down
        if (edge < inset || (kind[i] && kind[i] !== K_BACK)) continue; // in front of a back wall
        kind[i] = K_BACK; ramp[i] = RK.rock; val[i] = -0.5 + (noise(x / 14, y / 10, seed + 121) - 0.5) * 0.6; nx[i] = 0; ny[i] = 0; shade[i] = 0.9; bases.push(i);
      }
    }
  }
  // volcano: an ember rim on the sides and undersides of the rock, as the race courses have, so dark rock reads on a dark sky
  if (!lv.gates && lv.biome === 'volcano') rimFree(j => M[j], W, H, 2, (j, d) => {
    const x = j % W, y = j / W | 0, wet = (x, y) => inWater(x, y) || lv.water.some(w => w.rise && x >= w.x && x < w.x + w.w && y > w.rise.to && y <= w.y); // risen water too
    if (kind[j] !== K_TERRAIN || wet(x, y) || wet(x - 3, y) || wet(x + 3, y) || wet(x, y + 3) || wet(x - 3, y + 3) || wet(x + 3, y + 3)) return; // none under a pool's surface, nor at its corner
    kind[j] = K_OVER; ramp[j] = RK.moss_; val[j] = d === 0 && hash(j % W >> 2, j / W | 0, seed + 360) > 0.85 ? 4 : 3 - d; nx[j] = 0; ny[j] = 0; shade[j] = 1;
  }, true);
  // haze: back walls (not cave heaps) are background; the painter fades them toward the backdrop so only rock reads solid
  const haze = Uint8Array.from(kind, k => k === K_BACK ? 1 : 0); // 2: a pool's base (drawn with the rock)
  for (const i of bases) if (kind[i] === K_BACK) haze[i] = 2;
  if (!lv.gates) buildCaves(lv, B, seed, { W, H, M, kind, ramp, val, nx, ny, shade, haze }); // a race's pads have no caves
  return { W, H, M, kind, ramp, val, nx, ny, shade, haze, water: lv.water, ramps: RAMP_KEYS.map(k => B[k]) };
}

/**
 * Caves: a dry-stone pile behind the pad, stone on stone, highest over the entrance, and a natural opening in it. Five seeded
 * kinds of opening, so neighbours differ: leaning slabs, a boulder wedged over a gap, a cleft, a low wide arch, a hole
 * under the heap. Biome dressing: roots (jungle), snow and icicles (winter), basalt columns (volcano), banded sandstone
 * (desert). The number is cut into one stone and rubbed with ochre. Behind the actors and not colliding.
 */
export const CAVE_KINDS = ['slabs', 'boulder', 'cleft', 'arch', 'hole'];
export const caveKind = (c, biome) => (c.n * 2 + ['plains', 'jungle', 'desert', 'winter', 'volcano'].indexOf(biome) + (c.x >> 6)) % 5;

function buildCaves(lv, B, seed, F) {
  const { W, H, M, kind, ramp, val, nx, ny, shade, haze } = F;
  const rockH = rockHeight({ seed: seed + 60, sx: 22, sy: 12 });
  const biome = lv.biome ?? 'plains';
  for (const c of lv.caves) {
    const r = rng(seed * 977 + c.n * 13 + (c.x | 0)), fl = c.floor, K = caveKind(c, biome);
    const cx = Math.round(c.x + c.w / 2 + (r() - 0.5) * 16);
    let room = fl;
    for (const s of lv.solids) if (s.y + s.h <= fl && s.x < cx + 120 && s.x + s.w > cx - 120) room = Math.min(room, fl - (s.y + s.h));
    const mh = Math.min(165, room - 14), mH = Math.max(40, Math.min(100, mh - 48));
    // the opening: half-width at `up` px above the floor, per kind; each side wobbles on its own
    const prof = [
      up => 46 * Math.pow(Math.max(0, 1 - up / (mH + 14)), 0.75),                                   // slabs lean together
      up => (up < mH ? 38 : 0) * Math.sqrt(Math.max(0, 1 - Math.pow(up / mH, 6))),                  // gap; the boulder caps it
      up => (34 - 26 * up / (mH + 30)) * (up < mH + 30 ? 1 : 0),                                    // cleft
      up => 54 * Math.sqrt(Math.max(0, 1 - Math.pow(up / (mH - 10), 2))),                           // low wide arch
      up => 40 * (up < mH / 2 ? 1 : Math.sqrt(Math.max(0, 1 - Math.pow((up - mH / 2) / (mH / 2), 2)))), // hole
    ][K];
    const lean = K === 2 ? (r() < 0.5 ? -1 : 1) * 0.28 : 0, wob = K === 2 ? 4 : 2.5;
    const mouthAt = (x, y) => {
      const up = fl - 1 - y, mc = cx + up * lean, hw = prof(up);
      if (hw <= 0) return false;
      const dx = x + 0.5 - mc, side = dx < 0 ? 1 : 2;
      return Math.abs(dx) < hw + (noise(up / 7, side * 9 + c.n, seed + 62) - 0.5) * 2 * wob;
    };
    const mTop = fl - [mH + 14, mH, mH + 30, mH - 10, mH][K];

    // stones: irregular chipped polygons; `front` ones overlap the opening, the rest sit behind it
    const stones = [];
    const addStone = (x, y, rx, ry, o = {}) => {
      const n = 9 + flr(r() * 4), rot = o.rot ?? (r() - 0.5) * 0.3, flat = o.flat ?? 0.75, pts = [];
      if (biome === 'desert') ry *= 0.8;
      for (let k = 0; k < n; k++) {
        const a = (k + (r() - 0.5) * 0.5) / n * Math.PI * 2, rad = 1 - r() * 0.16;
        let px = Math.cos(a) * rx * rad, py = Math.sin(a) * ry * rad;
        if (py > ry * flat) py = ry * flat + (py - ry * flat) * 0.3; // they rest on a flattened underside
        pts.push([x + px * Math.cos(rot) - py * Math.sin(rot), y + px * Math.sin(rot) + py * Math.cos(rot)]);
      }
      // an upright facet reads as a cut, not a chip: split it, its middle bowed out sideways (y kept, so the halves are
      // half as tall and this ends), until no piece is over 6 px tall
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k], q = pts[(k + 1) % pts.length], dy = Math.abs(q[1] - p[1]);
        if (dy > 6 && Math.abs(q[0] - p[0]) < dy * 0.6) {
          const mx = (p[0] + q[0]) / 2;
          pts.splice(k + 1, 0, [mx + Math.sign(mx - x) * dy * 0.22, (p[1] + q[1]) / 2]); k--; // look at the first half again
        }
      }
      const reach = Math.max(...pts.map(p => Math.hypot(p[0] - x, p[1] - y))) + 1; // the raster's box holds every corner
      const st = { x, y, rx: reach, ry: reach, sx: rx, sy: ry, rot, pts, tone: r(), front: !!o.front, label: !!o.label };
      stones.push(st);
      return st;
    };
    // the pile's silhouette: a mound with its crest over the entrance, lower toward the cave's ends
    const crest = fl - mTop + 26 + r() * 26, shoulder = 0.25 + r() * 0.4, lop = [0.55 + r() * 0.5, 0.55 + r() * 0.5]; // each side its own slope
    const pileH = x => {
      const u = Math.abs(x - cx) / (c.w / 2);
      const end = Math.min(1, Math.min(x - c.x, c.x + c.w - x) / 45); // round off at the cave's ends
      const sl = lop[x < cx ? 0 : 1], k = u < 0.25 ? 1 : 1 - (1 - shoulder) * Math.min(1, (u - 0.25) / 0.75 / sl);
      return Math.min(mh, crest * Math.max(0.15, k) + (noise(x / 40, c.n, seed + 66) - 0.5) * 22) * Math.sqrt(Math.max(0, end));
    };
    for (let yb = fl, row = 0; yb > fl - mh + 8; row++) { // rows from the foot up, stones shrinking with height
      const h0 = (fl - yb) / Math.max(1, crest), ry0 = Math.max(9, 24 - h0 * 13);
      let x = c.x + 6 + (row % 2) * ry0 * 0.9 - r() * 8;
      while (x < c.x + c.w - 6) {
        const big = r() < 0.18 ? 1.5 : 1, ry = ry0 * (0.6 + r() * 0.7) * big, rx = ry * (0.95 + r() * 0.9), sx = x + rx;
        if (fl - yb + ry * 0.6 < pileH(sx) && sx < c.x + c.w - 4) addStone(sx, yb - ry * 0.85, rx, ry);
        x += rx * (1.45 + r() * 0.4);
      }
      yb -= ry0 * (1.35 + r() * 0.3);
    }
    // the opening's own stones (in front), one of them carries the number
    let label;
    if (K === 0) { // two long slabs leaning together, a capstone where they meet
      const hh = mH + 14, len = Math.hypot(46, hh) / 2 + 8;
      for (const sd of [-1, 1]) addStone(cx + sd * 34, fl - hh / 2 + 4, len, 11 + r() * 4, { rot: sd * Math.atan2(hh, 46), front: true, flat: 1 });
      label = addStone(cx + (r() - 0.5) * 6, fl - hh + 2, 27, 18, { front: true, rot: (r() - 0.5) * 0.2 });
    } else if (K === 1) { // a boulder fallen across the gap, chocked by two smaller ones
      for (const sd of [-1, 1]) addStone(cx + sd * (44 + r() * 6), fl - mH + 12, 16 + r() * 5, 13 + r() * 4, { front: true });
      label = addStone(cx + (r() - 0.5) * 10, fl - mH - 10, 42 + r() * 6, 27 + r() * 4, { front: true, flat: 0.85 });
    } else if (K === 2) { // a cleft: the number on a flat stone over the crack's shoulder
      label = addStone(cx - lean * 120, fl - mH - 30 - 14, 28, 17, { front: true, rot: lean * 0.4 });
    } else if (K === 3) { // a ring of wedge stones round a low wide arch, the crown stone biggest
      const ax = 60, ay = mH + 2;
      for (let k = 0; k <= 6; k++) {
        if (k === 3) continue;
        const a = Math.PI * (0.06 + k * 0.88 / 6), sx = cx - Math.cos(a) * ax, sy = fl - Math.sin(a) * ay;
        addStone(sx, sy, 15 + r() * 4, 11 + r() * 3, { front: true, rot: Math.PI / 2 - a, flat: 1 });
      }
      label = addStone(cx, fl - ay - 4, 25, 17, { front: true, flat: 1 });
    } else { // a hole low in the heap, the number on the big boulder at its shoulder
      const sd = r() < 0.5 ? -1 : 1;
      label = addStone(cx + sd * 58, fl - mH + 4, 32, 24, { front: true });
      addStone(cx - sd * 50, fl - mH - 2, 22, 16, { front: true });
    }
    label.label = true;
    // every stone ends inside the drawn range (the pad +-1 px, less higher up): one that would cross it slides in by up to half its width,
    // then shrinks about its foot for the rest, so it stays round and seated (and keeps holding up what rests on it)
    for (const st of stones) {
      const inset = Math.max(0, fl - st.y - 8) * 0.45, L0 = c.x - 1 + inset, R0 = c.x + c.w + 1 - inset; // the pile's end slopes in as it rises, so stones don't stack flush into a wall
      let xs = st.pts.map(p => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
      const dx = hi > R0 ? -Math.min(hi - R0, (hi - lo) / 2) : lo < L0 ? Math.min(L0 - lo, (hi - lo) / 2) : 0;
      if (!dx) continue;
      st.x += dx; st.pts = st.pts.map(([px, py]) => [px + dx, py]); lo += dx; hi += dx;
      const f = Math.min(1, hi > R0 ? (R0 - st.x) / (hi - st.x) : 1, lo < L0 ? (st.x - L0) / (st.x - lo) : 1);
      if (f >= 1) continue;
      const g = Math.max(f, 0.2), foot = Math.max(...st.pts.map(p => p[1]));
      st.pts = st.pts.map(([px, py]) => [st.x + (px - st.x) * g, foot + (py - foot) * g]);
      st.y = foot + (st.y - foot) * g; st.sx *= g; st.sy *= g; st.rx = st.ry = Math.max(...st.pts.map(p => Math.hypot(p[0] - st.x, p[1] - st.y))) + 1;
    }
    // two stones stacked with their sides in one line read as a cut too: the upper one steps in toward the opening
    const ext = st => { const xs = st.pts.map(p => p[0]), ys = st.pts.map(p => p[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; };
    for (const a of stones) for (const b of stones) {
      if (a === b || a.front || b.front || b.y >= a.y) continue; // b sits above a
      const [al, ar, at] = ext(a), [bl, br, , bb] = ext(b);
      if (Math.abs(bb - at) > 6) continue;
      const d = Math.abs(bl - al) < 3 && b.x < cx ? 6 : Math.abs(br - ar) < 3 && b.x > cx ? -6 : 0;
      if (d) { b.x += d; b.pts = b.pts.map(([px, py]) => [px + d, py]); }
    }
    const inside = (b, x, y) => {
      let ok = false;
      for (let a = 0, j = b.pts.length - 1; a < b.pts.length; j = a++) {
        const p = b.pts[a], q = b.pts[j];
        if ((p[1] > y) !== (q[1] > y) && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0]) ok = !ok;
      }
      return ok;
    };
    // basalt (volcano): a few columns of their own heights on each side of the opening, in front of the pile
    const cols = [];
    if (biome === 'volcano') for (const sd of [-1, 1]) {
      let x = cx + sd * (prof(0) + 4);
      const nCol = 4 + flr(r() * 4);
      for (let k = 0; k < nCol; k++) { // packed side by side, highest by the opening, each its own width and broken top
        const w = 8 + flr(r() * 11), top = fl - mH * (1.1 - k / nCol * 0.65) - (r() - 0.5) * 22;
        const a = Math.max(c.x - 1, sd < 0 ? x - w : x), b = Math.min(c.x + c.w + 1, sd < 0 ? x : x + w); // no column sticks out of the drawn range
        if (b - a >= 6) cols.push({ a, b, top, slant: (r() - 0.5) * 0.9, jh: 11 + flr(r() * 14), jo: flr(r() * 20), t: r() });
        x += sd * w;
      }
    }
    // jungle roots and winter icicles hang from the opening's top edge
    const hang = new Map();
    if (biome === 'jungle' || biome === 'winter') for (let x = cx - 60; x < cx + 60; x++) {
      if (hash(x, c.n, seed + 69) > (biome === 'jungle' ? 0.16 : 0.22)) continue;
      let y = fl - 1; while (y > fl - mh && mouthAt(x, y)) y--;
      if (y >= fl - 2 || !mouthAt(x, y + 1)) continue;
      const len = biome === 'jungle' ? 8 + flr(hash(x, c.n, seed + 70) * 34) : 4 + flr(hash(x, c.n, seed + 70) * 12);
      let px = x;
      for (let k = 1; k <= len && y + k < fl - 30; k++) {
        if (biome === 'jungle' && hash(x, k, seed + 71) < 0.18) px += hash(x, k, seed + 72) < 0.5 ? -1 : 1;
        hang.set((y + k) * W + px, biome === 'jungle' ? k / len : -k / len);
        if (biome === 'winter' && k < len * 0.45) hang.set((y + k) * W + px + 1, -k / len);
      }
    }

    const x0 = Math.max(0, flr(c.x) - 2), x1 = Math.min(W, Math.ceil(c.x + c.w) + 2), y0 = Math.max(0, fl - mh - 30);
    const bw = x1 - x0 + 2, RH = new Float32Array(bw * (fl - y0 + 2)); // rock relief over the pile, once
    for (let y = y0 - 1; y <= fl; y++) for (let x = x0 - 1; x <= x1; x++) RH[(y - y0 + 1) * bw + x - x0 + 1] = rockH(x, y);
    const rh = (x, y) => RH[(y - y0 + 1) * bw + x - x0 + 1];
    // mouth depth: chamfer distance to the opening's edge
    const bh = fl - y0, MD = new Float32Array(bw * bh).fill(0);
    for (let y = y0; y < fl; y++) for (let x = x0; x < x1; x++) if (mouthAt(x, y)) MD[(y - y0) * bw + x - x0 + 1] = 99;
    for (let pass = 0; pass < 2; pass++) for (let j = pass ? bh - 1 : 0; pass ? j >= 0 : j < bh; j += pass ? -1 : 1) for (let i = pass ? bw - 2 : 1; pass ? i >= 1 : i < bw - 1; i += pass ? -1 : 1) {
      const k = j * bw + i; if (!MD[k]) continue;
      const a = MD[k - (pass ? -1 : 1)], b = j - (pass ? -1 : 1) >= 0 && j - (pass ? -1 : 1) < bh ? MD[k - (pass ? -bw : bw)] : 0;
      MD[k] = Math.min(MD[k], a + 1, b + 1);
    }
    // stone rasters, front and back: the topmost stone's index + 1 per px, and whether another lies under it
    const SF = new Int16Array(bw * bh), SB = new Int16Array(bw * bh), SU = new Uint8Array(bw * bh);
    stones.forEach((st, k) => {
      const R = st.front ? SF : SB;
      for (let y = Math.max(y0, flr(st.y - st.ry)); y <= Math.min(fl - 1, st.y + st.ry); y++) for (let x = Math.max(x0 - 1, flr(st.x - st.rx)); x <= Math.min(x1, st.x + st.rx); x++) {
        if (!inside(st, x + 0.5, y + 0.5)) continue;
        const j = (y - y0) * bw + x - x0 + 1;
        if (R[j] && !st.front) SU[j] = 1;
        R[j] = k + 1;
      }
    });
    const stoneAt = (x, y, front) => {
      if (y < y0 || y >= fl || x < x0 - 1 || x > x1) return null;
      const j = (y - y0) * bw + x - x0 + 1, k = (front ? SF : SB)[j];
      return k ? { b: stones[k - 1], behind: !front && SU[j] === 1 } : null;
    };
    for (let y = y0; y < fl; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      if (M[i] || kind[i] === K_OVER) continue;
      let NX = 0, NY = 0, tn = 0, sh = 1, rp = RK.rock, part = null;
      const hg = hang.get(i), col = cols.find(q => x >= q.a && x < q.b && y >= q.top + Math.round((x - q.a) * q.slant + (hash(x >> 1, q.jo, seed + 77) < 0.3 ? 1 : 0)));
      if (hg !== undefined) {
        part = 'hang';
        if (hg >= 0) { rp = hash(x, y, seed + 73) < 0.25 ? RK.top : RK.soil; tn = -1.5 + hg * 0.8; NX = -0.3; }
        else { rp = RK.top; tn = 1 + hg; NX = -0.5; } // ice
      } else if (col && !stoneAt(x, y, true)?.b.label) { // the numbered stone stays in front
        part = 'basalt'; // a hexagonal prism seen side-on: lit facet, face, shaded facet; broken top lit; cross joints
        const u = (x + 0.5 - col.a) / (col.b - col.a), ty = col.top + (x - col.a) * col.slant;
        NX = u < 0.3 ? -0.75 : u > 0.72 ? 0.65 : 0; NY = y < ty + 3 ? -0.9 : 0;
        tn = (col.t - 0.5) * 1.0 - 0.5 + (u < 0.3 ? 0.7 : u > 0.72 ? -0.8 : 0) + (noise(x / 4, y / 12, seed + 74) - 0.5) * 0.5;
        if ((y + col.jo) % col.jh === 0) { tn -= 1.2; NY = 0.5; }
        if (x === col.a) sh *= 0.55; // the seam between neighbours
      } else {
        const fs = stoneAt(x, y, true);
        if (!fs && mouthAt(x, y)) part = 'mouth';
        else {
          const st = fs ?? stoneAt(x, y, false);
          if (!st && x > c.x + 4 && x < c.x + c.w - 4 && fl - y < pileH(x) - 7 && (stoneAt(x, y - 7, false) || (stoneAt(x - 9, y, false) && stoneAt(x + 9, y, false)))) { // between stones only: no bare slope // the crevices between stones: dark rock deep in the pile
            part = 'gap'; tn = -2.2 + (noise(x / 5, y / 5, seed + 76) - 0.5); sh = 0.55;
          }
          if (st) {
            const b = st.b; part = 'stone';
            const gx = (rh(x + 1, y) - rh(x - 1, y)) * 0.8, gy = (rh(x, y + 1) - rh(x, y - 1)) * 0.8;
            const ca = Math.cos(-b.rot), sa = Math.sin(-b.rot), lx = (x - b.x) * ca - (y - b.y) * sa, ly = (x - b.x) * sa + (y - b.y) * ca;
            const u = lx / b.sx, v = ly / b.sy, ru = u * Math.cos(b.rot) - v * Math.sin(b.rot), rv = u * Math.sin(b.rot) + v * Math.cos(b.rot);
            const flat = b.label ? 0.35 : 1;
            NX = (ru * 0.7 - gx) * flat; NY = (rv * 0.7 - gy) * flat;
            tn = (noise(x / 16, y / 10, seed + 68) - 0.5) * 1.1 + (b.tone - 0.5) * 1.6 - 0.5 + (b.label ? 0.5 : 0);
            if (biome === 'desert') tn += Math.sin((y + b.tone * 20) * 0.55 + noise(x / 20, y / 9, seed + 75) * 3) * 0.45;
            if (st.behind && !b.front) sh *= 0.7;
            if (!b.front && stoneAt(x - 2, y - 4, true)) sh *= 0.68; // the front stones' shadow
            if (Math.hypot(u, v) > 0.86) sh *= 0.72; // the crevice round each stone
            if (!b.front && y > fl - 10) sh *= 0.75 + (fl - 1 - y) * 0.025;
            if (!b.front && MD[(y - y0) * bw + x - x0 + 1] === 0 && y < fl && y + 6 < fl && mouthAt(x, y + 4)) sh *= 0.7; // over the opening
            if (v < -0.55 && !inside(b, x + 0.5, y - 2.5)) { // the stone's top face
              if (biome === 'winter') { rp = RK.top; tn = 0.6; NX *= 0.3; NY = -0.6; }
              else if (B.moss > 0 && fbm(x * 0.2, y * 0.2, 2, seed + 71) > 0.62) rp = RK.moss_;
            }
          }
        }
      }
      if (!part) continue;
      if (part === 'mouth') { // depth: a little light at the rim, black inside, a floor glimpse at the bottom
        const ed = MD[(y - y0) * bw + x - x0 + 1], fy = fl - 1 - y;
        const v = (biome === 'volcano' ? 0.72 : 0.5) - Math.min(ed, 14) / 14 * (biome === 'volcano' ? 0.3 : 0.42) - Math.min(Math.max(y - mTop, 0), 20) / 20 * 0.22 + (fy < 10 ? (10 - fy) / 10 * 0.3 * Math.max(0, 1 - Math.abs(x - cx) / 45) : 0);
        kind[i] = K_MOUTH; haze[i] = 0; ramp[i] = RK.cave; val[i] = clamp(v, 0, 0.99) * (B.cave.length - 1); nx[i] = 0; ny[i] = 0; shade[i] = 1;
        continue;
      }
      const l = Math.hypot(NX, NY, 1);
      kind[i] = K_BACK; haze[i] = 0; ramp[i] = rp; val[i] = tn; nx[i] = NX / l; ny[i] = NY / l; shade[i] = sh * (part === 'stone' ? 0.88 : 1);
    }
    // the sign: a pale standing slab at the pad's left end with the stop's Roman numeral cut deep and dark, as big as the
    // bubbles show it. Clear of a parked copter (on the narrowest pad it reaches c.x + 68) and the waiting spot (right end).
    const text = toRoman(c.n), tw = textWidth(text), TH = LETTERS.I.length, sw = tw + 14, sh0 = TH + 18, sx0 = Math.round(c.x + 6), sy0 = fl - sh0;
    const ink = (x, y) => { // a numeral px, in slab coordinates
      const lx = x - sx0 - 7, ly = y - sy0 - 7;
      if (ly < 0 || ly >= TH || lx < 0 || lx >= tw) return false;
      let at = 0;
      for (const ch of text) { const g = LETTERS[ch], w = g[0].length; if (lx < at + w) return g[ly][lx - at] === '#'; at += w + (textWidth(ch + ch) - 2 * w); }
      return false;
    };
    for (let y = sy0; y < fl; y++) for (let x = sx0; x < sx0 + sw; x++) {
      if (x < 0 || x >= W || y < 0) continue;
      const i = y * W + x, ex = Math.min(x - sx0, sx0 + sw - 1 - x), ey = y - sy0;
      if (M[i] || ey < Math.round(hash(x >> 2, c.n, seed + 81) * 3) || (ex < 4 && ey < 4 && Math.hypot(4 - ex, 4 - ey) > 4.2)) continue; // a chipped top, rounded shoulders
      let rp = RK.flag, tn = 0.3 + (noise(x / 6, y / 5, seed + 82) - 0.5) * 0.5, NX = ex < 2 ? (x - sx0 < sw / 2 ? -0.7 : 0.7) : 0, NY = ey < 3 ? -0.8 : 0, sh = y > fl - 4 ? 0.8 : 1;
      if (ink(x, y)) { rp = RK.cave; tn = -6; NX = 0; NY = 0; }
      else if (ink(x - 1, y - 1)) { tn -= 1.4; } // a shadowed and a lit edge round each cut: it reads as depth
      else if (ink(x + 1, y + 1)) { tn += 0.8; }
      const l = Math.hypot(NX, NY, 1);
      kind[i] = K_BACK; haze[i] = 0; ramp[i] = rp; val[i] = tn; nx[i] = NX / l; ny[i] = NY / l; shade[i] = sh;
    }
  }
}
