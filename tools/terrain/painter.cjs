'use strict';
// CPU light for the surface fields: the baked terrain PNGs the game draws. paintWater is a static CPU water for the lookdev sheets only; the game draws water live.
const P = require('/home/gregolsky/.claude/skills/codixel/core/pixel.js');
const fs = require('fs');
const { buildSurface, levelFromTmj, KINDS, RAMP_KEYS } = require('./surface.mjs');
const { BIOMES } = require('../../src/app/terrain/biomes.mjs');
const { bodyShade, rockTint, VEIL, FACE_CUT } = require('../../src/app/terrain/waterShade.mjs');

const loadLevel = file => levelFromTmj(JSON.parse(fs.readFileSync(file, 'utf8')));
const LIVE = { amb: 1, sun: 1 };
const HAZE = 0.4; // how far back walls fade toward the backdrop
const Q = 8; // colours off the palette (back walls, rock under water) are dithered to steps of this, so the PNGs stay small

function paintLevel(lv, biomeName = 'plains', seed = 7) {
  const B = BIOMES[biomeName], t0 = Date.now(), S = buildSurface(lv, B, seed), t1 = Date.now();
  const { W, H, kind, ramp, val, nx, ny, shade, haze } = S;
  const under = submerged(lv, i => kind[i] === KINDS.K_TERRAIN || kind[i] === KINDS.K_OVER || haze[i] === 2, W, H), wpal = B.water, HZ = B.haze; // under: all the rock picture holds (ledge lips too)
  // where the live veil (water.ts) is laid over this rock: still water, all but rock deeper than FACE_CUT inside a rect
  const veiled = (x, y) => lv.water.some(w => !w.rise && x >= w.x && x < w.x + w.w && y >= w.y + 2 && y < w.y + w.h) && !lv.solids.some(s => x >= s.x + FACE_CUT && x < s.x + s.w - FACE_CUT && y >= s.y && y < s.y + s.h);
  const airNear = (x, y, r) => { // px to the nearest open air (no rock, no back wall), up to r
    for (let d = 1; d <= r; d++) for (let k = -d; k <= d; k++) for (const [ax, ay] of [[x + k, y - d], [x + k, y + d], [x - d, y + k], [x + d, y + k]]) {
      if (ax < 0 || ay < 0 || ax >= W || ay >= H) continue;
      if (!kind[ay * W + ax]) return d;
    }
    return r + 1;
  };
  const pals = S.ramps.map(r => r.map(P.col));
  // the light, on the CPU: unlit albedo = the surface's ramp step, times (ambient + warm sun x (face 0.5 + N.L)), then
  // the nearest colour of the whole palette
  const lin = v => (v / 255) ** 2.2, srgb = v => 255 * Math.max(0, Math.min(1, v)) ** (1 / 2.2);
  const rgb = c => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];
  const all = [...pals.flat(), P.col(B.waterHi)].map(c => [c, ...rgb(c)]), near = new Map();
  const nearest = (r, g, b) => {
    const key = (r >> 2) << 12 | (g >> 2) << 6 | (b >> 2);
    let c = near.get(key);
    if (c === undefined) { let best = 1e9; for (const [cc, R, G, Bb] of all) { const d = 3 * (R - r) ** 2 + 4 * (G - g) ** 2 + 2 * (Bb - b) ** 2; if (d < best) { best = d; c = cc; } } near.set(key, c); }
    return c;
  };
  const AMB = [0x58, 0x50, 0x68].map(v => lin(v) * LIVE.amb), SUN = [0xff, 0xf0, 0xdc].map(v => lin(v) * LIVE.sun), LX = -0.62, LY = -0.78;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const terrain = new P.Buf(W, H), back = new P.Buf(W, H), raw = new Uint32Array(W * H); // raw: the rock before the water's tint
  const isRock = j => kind[j] === KINDS.K_TERRAIN || kind[j] === KINDS.K_OVER;
  const FADE = 32; // a pool's base takes on the rock above it, mirrored, fading to its own over this many rows: no step where the rock ends
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, k = kind[i];
    if (!k) continue;
    const pal = pals[ramp[i]], n = pal.length;
    let c;
    if (k === KINDS.K_OVER || k === KINDS.K_MOUTH) c = pal[P.ditherIndex(val[i] / (n - 1), n, x, y, 0.3)];
    else if (haze[i] === 1) { // a back wall: low contrast, flat light, faded toward the backdrop, its outer edge soft
      const ai = Math.max(0, Math.min(n - 1, Math.round((n - 1) * 0.6 + val[i] * 0.55 + (shade[i] - 1) * 2)));
      const sun = 0.5 + (Math.max(0, Math.min(1, 0.5 + nx[i] * LX + ny[i] * LY)) - 0.5) * 0.6, a = rgb(pal[ai]), dz = BAYER[(y & 3) * 4 + (x & 3)] / 16 * Q;
      const lit = a.map((v, j) => srgb(lin(v) * (AMB[j] + SUN[j] * sun)));
      const fog = lit.map((v, j) => Math.floor((v * (1 - HAZE) + HZ[j] * HAZE + dz) / Q) * Q), al = [0, 0.35, 0.6, 0.85, 1][Math.min(4, airNear(x, y, 3))];
      const [r, g, bl] = fog.map(v => Math.max(0, Math.min(255, v)));
      c = ((Math.round(255 * al) << 24) | (bl << 16) | (g << 8) | r) >>> 0;
    } else {
      const ai = Math.max(0, Math.min(n - 1, Math.round((n - 1) * 0.92 + val[i] + (shade[i] - 1) * 4 - (k === KINDS.K_BACK ? 1 : 0))));
      const sun = Math.max(0, Math.min(1, 0.5 + nx[i] * LX + ny[i] * LY)), a = rgb(pal[ai]), dz = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 14;
      c = nearest(...a.map((v, j) => Math.round(srgb(lin(v) * (AMB[j] + SUN[j] * sun)) + dz)));
    }
    const base = haze[i] === 2; // a pool's base: drawn with the rock
    if (isRock(i)) raw[i] = c;
    else if (base) {
      let d = 1; while (d <= FADE && y - d >= 0 && !isRock(i - d * W)) d++;
      const m = i - (2 * d - 1) * W;
      if (d <= FADE && m >= 0 && isRock(m)) { const a = rgb(raw[m]), b = rgb(c), f = d / FADE; c = P.col(a.map((v, j) => Math.round(v * (1 - f) + b[j] * f))); }
    }
    const t = under[i];
    if (t >= 0 && (base || (k !== KINDS.K_BACK && k !== KINDS.K_MOUTH))) { // rock under water: still solid, tinted by the water at its depth
      const [wi, wa] = bodyShade(t, y & 3, wpal.length, 1), a = rgb(c), T = wa * rockTint(t), v = wa * VEIL; // deeper: darker, as the water
      const f = veiled(x, y) ? Math.max(0, 1 - (1 - T) / (1 - v)) : T; // the veil adds the rest
      const dz = BAYER[(y & 3) * 4 + (x & 3)] / 16 * Q;
      c = P.col(a.map((v, j) => Math.min(255, Math.floor((v * (1 - f) + wpal[wi][j] * f + dz) / Q) * Q)));
    }
    ((k === KINDS.K_BACK && !base) || k === KINDS.K_MOUTH ? back : terrain).px[i] = c;
  }
  const water = paintWater(lv, B, S.M, terrain, seed);
  // fringe: the bottom 2 rows of the grass tufts, drawn again OVER the sprites so feet stand in the grass, not on it
  const fringe = new P.Buf(W, H);
  for (let y = 0; y < H - 2; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (kind[i] === KINDS.K_OVER && S.ramp[i] !== RAMP_KEYS.indexOf('flower') && (S.M[i + W] || S.M[i + 2 * W]) && !S.M[i]) fringe.px[i] = terrain.px[i];
  }
  return { terrain, back, water, fringe, ms: { surface: t1 - t0, light_water: Date.now() - t1 } };
}

/**
 * Rock under water: px -> depth under the surface of the water it stands in, -1 if dry. In a pool's rect, or a run of rock
 * across the row with water at both its ends (an island or pedestal between pools: the whole run, however wide).
 */
function submerged(lv, rock, W, H) {
  const out = new Int16Array(W * H).fill(-1), rows = new Map(); // y -> water spans [x0, x1, surface]
  // rising water tints its rock live (water.ts), never in the bake
  for (const w of lv.water) if (!w.rise) for (let y = Math.max(0, w.y + 1); y <= Math.min(H - 1, w.y + w.h); y++) {
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push([w.x, w.x + w.w, w.y]);
  }
  const depth = (spans, x, y) => { let t = -1; for (const [a, b, top] of spans) if (x >= a && x < b) t = Math.max(t, y - top); return t; };
  // water just past an end of a run: the face may sit back from the rect edge up to FACE_CUT
  const near = (spans, x, dx, y) => { for (let k = 1; k <= FACE_CUT + 1; k++) { const t = depth(spans, x + dx * k, y); if (t >= 0) return t; } return -1; };
  for (const [y, spans] of rows) for (let x = 0; x < W;) {
    if (!rock(y * W + x)) { x++; continue; }
    let e = x; while (e < W && rock(y * W + e)) e++;
    const lt = near(spans, x, -1, y), rt = near(spans, e - 1, 1, y), both = lt >= 0 && rt >= 0 ? Math.min(lt, rt) : -1;
    for (let u = x; u < e; u++) { const t = depth(spans, u, y); out[y * W + u] = t >= 0 ? t : both; }
    x = e;
  }
  return out;
}

/** Water: a lit surface line, ripple dashes that thin with depth, the rock above mirrored, dark at the bottom. */
function paintWater(lv, B, M, terrain, seed) {
  const W = lv.width, H = lv.height, buf = new P.Buf(W, H), pal = B.water.map(P.col), n = pal.length, hl = P.col(B.waterHi);
  for (const r of lv.water) for (let y = Math.max(0, r.y); y < Math.min(H, r.y + r.h); y++) for (let x = Math.max(0, r.x); x < Math.min(W, r.x + r.w); x++) {
    const i = y * W + x, d = y - r.y, depth = d / r.h;
    if (d === 0) { buf.px[i] = P.noise(x / 5, 0, seed + 80) > 0.28 ? hl : pal[n - 2]; continue; }
    let v = 0.72 - Math.pow(depth, 0.7) * 0.62;
    if (d < 6) v += (6 - d) / 6 * 0.18;
    const dash = P.noise(x / (14 - Math.min(depth, 1) * 6), y / 2.2, seed + 81 + (d & 1));
    if (dash > 0.72 - depth * 0.08) v += 0.16 * (1 - depth);
    if (dash < 0.18) v -= 0.08;
    if ((M[i - 1] || M[i + 1] || M[i - 2] || M[i + 2]) && d < 5) v += 0.3; // lap against a wall
    const sy = r.y - 1 - d * 2;
    if (d < 14 && sy >= 0 && M[sy * W + x] && (terrain.px[sy * W + x] >>> 24)) v -= 0.18 * (1 - d / 14);
    buf.px[i] = pal[P.ditherIndex(P.clamp(v, 0, 0.999), n, x, y, 0.3)];
  }
  return buf;
}

module.exports = { loadLevel, paintLevel, BIOMES };
