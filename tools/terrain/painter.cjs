'use strict';
// CPU light for the surface fields: the baked terrain PNGs the game draws. paintWater is a static CPU water for the lookdev sheets only; the game draws water live.
const P = require('/home/gregolsky/.claude/skills/codixel/core/pixel.js');
const fs = require('fs');
const { buildSurface, levelFromTmj, KINDS, RAMP_KEYS } = require('./surface.mjs');
const { BIOMES } = require('../../src/app/terrain/biomes.mjs');

const loadLevel = file => levelFromTmj(JSON.parse(fs.readFileSync(file, 'utf8')));
const LIVE = { amb: 1, sun: 1 }; // gains on the engine ambient and sun, calibrated so the PNG matches the live shots (walls-v1.png)

function paintLevel(lv, biomeName = 'plains', seed = 7) {
  const B = BIOMES[biomeName], t0 = Date.now(), S = buildSurface(lv, B, seed), t1 = Date.now();
  const { W, H, kind, ramp, val, nx, ny, shade } = S;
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
  const terrain = new P.Buf(W, H), back = new P.Buf(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, k = kind[i];
    if (!k) continue;
    const pal = pals[ramp[i]], n = pal.length;
    let c;
    if (k === KINDS.K_OVER || k === KINDS.K_MOUTH) c = pal[P.ditherIndex(val[i] / (n - 1), n, x, y, 0.3)];
    else {
      const ai = Math.max(0, Math.min(n - 1, Math.round((n - 1) * 0.92 + val[i] + (shade[i] - 1) * 4 - (k === KINDS.K_BACK ? 1 : 0))));
      const sun = Math.max(0, Math.min(1, 0.5 + nx[i] * LX + ny[i] * LY)), a = rgb(pal[ai]), dz = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 14;
      c = nearest(...a.map((v, j) => Math.round(srgb(lin(v) * (AMB[j] + SUN[j] * sun)) + dz)));
    }
    (k === KINDS.K_BACK || k === KINDS.K_MOUTH ? back : terrain).px[i] = c;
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
