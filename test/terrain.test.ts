import { describe, expect, it } from 'vitest';
import { bakeStamp, imageParts, painterKey, PAINTER_SOURCES, terrainFiles, terrainKey } from '../src/app/terrain/key';
import { buildSurface, caveKind, CAVE_KINDS, KINDS, RAMP_KEYS } from '../tools/terrain/surface.mjs';
import { bodyBands, bodyShade, HEAD, shoreEdges, trickles } from '../src/app/terrain/water';
import { fishAt, FISH_MIN } from '../src/app/terrain/fish';
import { BIOMES as RAMPS } from '../src/app/terrain/biomes.mjs';
import { BIOMES, testLevel } from '../src/core/level';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACE_FILES, RACES } from '../src/level/races';
import { hangingEnds, rimFree } from '../tools/terrain/race.mjs';

// the painter sources as text (a glob must be a literal, so the list is repeated; the test checks it matches)
const painterTexts = import.meta.glob<string>(['../tools/build-terrain.mjs', '../tools/terrain/surface.mjs', '../tools/terrain/painter.cjs', '../tools/terrain/race.mjs', '../src/app/terrain/biomes.mjs', '../src/app/bubble.ts', '../src/app/roman.ts'], { eager: true, query: '?raw', import: 'default' });
const baked = import.meta.glob<{ default: Record<string, string> }>('../public/terrain/index.json', { eager: true });
const files = Object.keys(import.meta.glob('../public/terrain/*.png'));

describe('terrain bake', () => {
  it('every level is baked from its current rects and painter sources (else: npm run build:terrain)', () => {
    const index = Object.values(baked)[0]?.default ?? {};
    expect(Object.keys(painterTexts).sort()).toEqual(PAINTER_SOURCES.map(f => `../${f}`).sort());
    const painter = painterKey(PAINTER_SOURCES.map(f => painterTexts[`../${f}`]!));
    LEVELS.forEach((lv, i) => {
      const name = LEVEL_FILES[i]!.split('/').pop()!.replace('.tmj', '');
      expect(index[name], `${name} is stale or not baked`).toBe(bakeStamp(lv, painter));
      for (const f of [terrainFiles(name).png, terrainFiles(name).fringe]) expect(files, f).toContain(`../public/${f.slice(2)}`);
    });
  });
  it('every race course is baked from its current rects, gates and painter sources, in columns of at most 4096 px', () => {
    const index = Object.values(baked)[0]?.default ?? {};
    const painter = painterKey(PAINTER_SOURCES.map(f => painterTexts[`../${f}`]!));
    expect(RACES.length).toBeGreaterThan(0);
    RACES.forEach((lv, i) => {
      const name = RACE_FILES[i]!.split('/').pop()!.replace('.tmj', '');
      expect(index[name], `${name} is stale or not baked`).toBe(bakeStamp({ ...lv, gates: lv.race!.gates }, painter));
      for (const f of [terrainFiles(name).png, terrainFiles(name).fringe]) for (const p of imageParts(f, lv.width)) expect(files, p.url).toContain(`../public/${p.url.slice(2)}`);
    });
  });
  it('a gate moved makes a course stale; a level has no gates and keeps its key', () => {
    const lv = testLevel(), g = { x: 100, y: 0, w: 40, h: 200 };
    expect(terrainKey({ ...lv, gates: [g] })).not.toBe(terrainKey({ ...lv, gates: [{ ...g, x: 120 }] }));
    expect(terrainKey({ ...lv, gates: undefined })).toBe(terrainKey(lv));
  });
  it('the key changes with any rect, the biome or the size', () => {
    const lv = testLevel(), k = terrainKey(lv);
    expect(terrainKey(testLevel())).toBe(k);
    expect(terrainKey({ ...lv, solids: [{ ...lv.solids[0]!, y: 901 }] })).not.toBe(k);
    expect(terrainKey({ ...lv, biome: 'desert' })).not.toBe(k);
    expect(terrainKey({ ...lv, caves: [{ ...lv.caves[0]!, w: 361 }, lv.caves[1]!] })).not.toBe(k);
  });
});

describe('terrain painter: rects to pixels', () => {
  const lv = { width: 400, height: 200, solids: [{ x: 0, y: 150, w: 400, h: 50 }, { x: 200, y: 60, w: 120, h: 30 }], caves: [{ n: 1, x: 10, w: 160, floor: 150 }], water: [] };
  const S = buildSurface(lv, RAMPS.plains);
  it('the walkable top is exactly the rect top, edge to edge (sprites stand on it)', () => {
    for (const r of lv.solids) for (let x = r.x; x < r.x + r.w; x++) {
      expect(S.M[r.y * S.W + x], `${x},${r.y}`).toBe(1);
      expect(S.M[(r.y - 1) * S.W + x], `${x},${r.y - 1}`).toBe(0);
    }
  });
  it('never paints solid outside the rects; overhang (tufts, drips) is not solid', () => {
    const outside: string[] = [], solidOver: string[] = []; // counted, asserted once: an expect per pixel is too slow
    for (let y = 0; y < S.H; y++) for (let x = 0; x < S.W; x++) {
      const i = y * S.W + x;
      if (S.M[i] && !lv.solids.some(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)) outside.push(`${x},${y}`);
      if (S.kind[i] === KINDS.K_OVER && S.M[i]) solidOver.push(`${x},${y}`);
    }
    expect(outside.slice(0, 5)).toEqual([]);
    expect(solidOver.slice(0, 5)).toEqual([]);
  });
  it('a floating slab keeps its underside within 12 px of the rect bottom (drips reach it)', () => {
    const r = lv.solids[1]!;
    let touch = 0;
    for (let x = r.x + 6; x < r.x + r.w - 6; x++) {
      let y = r.y + r.h - 1; while (!S.M[y * S.W + x]) y--;
      expect(r.y + r.h - 1 - y, `${x}`).toBeLessThanOrEqual(12);
      if (y === r.y + r.h - 1) touch++;
    }
    expect(touch).toBeGreaterThan(0);
  });
  it('the pad is flagstones over the whole cave width, with no tufts standing on it', () => {
    const c = lv.caves[0]!, flag = RAMP_KEYS.indexOf('flag');
    let stones = 0;
    for (let x = c.x; x < c.x + c.w; x++) {
      if (S.ramp[(c.floor + 2) * S.W + x] === flag) stones++;
      expect(S.kind[(c.floor - 3) * S.W + x], `tuft at ${x}`).not.toBe(KINDS.K_OVER);
    }
    expect(stones / c.w).toBeGreaterThan(0.85);
  });
  it('has ramps for every biome', () => { for (const b of BIOMES) expect(RAMPS[b], b).toBeTruthy(); });
});

describe('race course islands and gates', () => {
  it('tapers the leg ends of an arch hung from the top, never the inside of the arch or rock standing on the floor', () => {
    const W = 60, H = 80, S = new Uint8Array(W * H), fill = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) S[y * W + x] = 1; };
    fill(28, 0, 32, 10); fill(10, 10, 50, 14); fill(10, 14, 16, 50); fill(44, 14, 50, 50); // a column, a beam, two legs ending in the air
    fill(0, 76, W, H); fill(54, 30, 58, 76); // the floor and a pillar on it
    const runs = hangingEnds(S, S, W, H).map(r => [r.x0, r.x1, r.y1]);
    expect(runs).toEqual([[10, 15, 49], [44, 49, 49]]);
  });
  it('rims the sides and underside of free rock only, never its top or the floor', () => {
    const W = 20, H = 20, M = new Uint8Array(W * H);
    for (let y = 5; y < 9; y++) for (let x = 5; x < 15; x++) M[y * W + x] = 1; // a free block
    for (let y = 16; y < H; y++) for (let x = 0; x < W; x++) M[y * W + x] = 1; // the floor
    const hit = new Map<number, number>();
    rimFree((j: number) => !!M[j], W, H, 2, (j: number, d: number) => hit.set(j, d));
    expect(hit.get(8 * W + 10)).toBe(0); // underside
    expect(hit.get(6 * W + 5)).toBe(0); // left side
    expect(hit.get(6 * W + 13)).toBe(1); // one in from the right side
    expect(hit.has(5 * W + 10)).toBe(false); // the top row's middle is open only above
    expect([...hit.keys()].every(j => j < 16 * W)).toBe(true); // the floor is left alone
  });
  // a small course: floor, an island of three stepped rects, a gate over the floor
  const island = [{ x: 300, y: 120, w: 260, h: 40 }, { x: 330, y: 160, w: 200, h: 30 }, { x: 370, y: 190, w: 120, h: 30 }];
  const lv = { width: 900, height: 420, biome: 'plains', solids: [{ x: 0, y: 360, w: 900, h: 60 }, ...island], caves: [], water: [], gates: [{ x: 700, y: 100, w: 40, h: 260 }] };
  const S = buildSurface(lv, RAMPS.plains), at = (x: number, y: number) => y * S.W + x, inRect = (x: number, y: number) => lv.solids.some(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  it('paints solid only inside the rects, and the taper takes no more than a few px from any row of the island', () => {
    let outside = 0;
    for (let y = 0; y < S.H; y++) for (let x = 0; x < S.W; x++) if (S.M[at(x, y)] && !inRect(x, y)) outside++;
    expect(outside).toBe(0);
    for (const r of island) for (let y = r.y + 8; y < r.y + r.h - 12; y++) { // above the drips at each step's foot
      let n = 0; for (let x = r.x; x < r.x + r.w; x++) n += S.M[at(x, y)]!;
      expect(r.w - n, `row ${y}`).toBeLessThanOrEqual(2 * 22);
    }
  });
  it('hangs a keel of back rock under the island, never solid, deepest near the middle', () => {
    const depth = (x: number) => { let y = 221; while (S.kind[at(x, y)] === KINDS.K_BACK) y++; return y - 221; };
    expect(depth(430)).toBeGreaterThan(15);
    expect(depth(430)).toBeGreaterThan(depth(380));
    for (let y = 221; y < 300; y++) expect(S.M[at(430, y)]).toBe(0);
  });
  it('marks the gate: a post on the floor side and pennants down the gap, none of it solid', () => {
    let pennant = 0;
    for (let y = 110; y < 350; y++) { expect(S.M[at(720, y)]).toBe(0); if (S.kind[at(720, y)] === KINDS.K_OVER) pennant++; }
    expect(pennant).toBeGreaterThan(200);
    let post = 0; for (let y = 0; y < 100; y++) if (S.kind[at(720, y)] === KINDS.K_OVER) post++;
    expect(post).toBeGreaterThan(80); // the upper post hangs from the gap's top to the sky edge
  });
});

describe('back rock behind rising water', () => {
  it('has no floating scraps: every piece is joined to solid rock or the level side', () => {
    const lv = { width: 700, height: 600, biome: 'winter', solids: [{ x: 0, y: 0, w: 120, h: 600 }, { x: 580, y: 0, w: 120, h: 600 }, { x: 120, y: 560, w: 460, h: 40 }, { x: 120, y: 200, w: 140, h: 30 }],
      caves: [], water: [{ x: 120, y: 500, w: 460, h: 60, rise: { to: 260 } }] };
    const S = buildSurface(lv, RAMPS.winter), seen = new Uint8Array(S.W * S.H), stack: number[] = [];
    for (let i = 0; i < S.W * S.H; i++) if (S.M[i]) { seen[i] = 1; stack.push(i); }
    while (stack.length) { const i = stack.pop()!; for (const n of [i - 1, i + 1, i - S.W, i + S.W]) if (n >= 0 && n < seen.length && !seen[n] && S.kind[n] === KINDS.K_BACK) { seen[n] = 1; stack.push(n); } }
    let back = 0, loose = 0;
    for (let i = 0; i < S.W * S.H; i++) if (S.kind[i] === KINDS.K_BACK && !S.M[i]) { back++; if (!seen[i]) loose++; }
    expect(back).toBeGreaterThan(1000);
    expect(loose).toBe(0);
  }, 30000);
});

describe('terrain caves', () => {
  it('neighbouring caves get different kinds of opening, and every kind turns up', () => {
    for (const b of BIOMES) {
      const kinds = [1, 2, 3, 4, 5].map(n => caveKind({ n, x: 100 }, b));
      for (let i = 1; i < kinds.length; i++) expect(kinds[i], `${b} ${i}`).not.toBe(kinds[i - 1]);
      expect(new Set(kinds).size).toBe(CAVE_KINDS.length);
    }
  });
  it('paints an open mouth over the pad centre, a pale sign with the numeral at the left end clear of a parked copter, and nothing past the cave ends', () => {
    for (const n of [1, 2, 3, 4, 7]) for (const biome of ['plains', 'volcano'] as const) {
      const lv = { width: 600, height: 300, biome, solids: [{ x: 0, y: 250, w: 600, h: 50 }], caves: [{ n, x: 100, w: 360, floor: 250 }], water: [] };
      const S = buildSurface(lv, RAMPS[biome]), c = lv.caves[0]!, cave = RAMP_KEYS.indexOf('cave'), flag = RAMP_KEYS.indexOf('flag');
      expect(S.kind[(c.floor - 20) * S.W + c.x + c.w / 2], `mouth ${biome} ${n}`).toBe(KINDS.K_MOUTH);
      let ink = 0, slab = 0, inkPastCopter = 0;
      const past: number[] = [];
      for (let i = 0; i < S.W * S.H; i++) {
        const x = i % S.W, y = Math.floor(i / S.W), sign = S.kind[i] === KINDS.K_BACK && y > c.floor - 50 && x < c.x + 70;
        if (sign && S.ramp[i] === flag) slab++;
        if (sign && S.ramp[i] === cave && S.val[i]! < -5) { ink++; if (x >= c.x + 68) inkPastCopter++; } // a parked copter reaches c.x + 68
        if ((S.kind[i] === KINDS.K_BACK || S.kind[i] === KINDS.K_MOUTH) && !(x >= c.x - 2 && x < c.x + c.w + 2)) past.push(x);
      }
      expect(past.slice(0, 5), `past the cave ends ${biome} ${n}`).toEqual([]);
      expect(ink, `numeral ${biome} ${n}`).toBeGreaterThan(60); // 22 px tall, 2 px strokes: even I is over 60 px
      expect(slab, `sign stone ${biome} ${n}`).toBeGreaterThan(ink);
      expect(inkPastCopter).toBe(0);
    }
  }, 30000);
});

describe('fish in the real levels', () => {
  it('never swim through rock, at the start, halfway up and at full rise, in any level', async () => {
    const { LEVELS } = await import('../src/level/levels');
    const bad: string[] = [];
    for (const lv of LEVELS) for (const risen of [0, 0.5, 1]) {
      const tops = lv.water.map(r => Math.round(r.y + (((r as { rise?: { to: number } }).rise?.to ?? r.y) - r.y) * risen));
      let n = 0, inRock = 0;
      for (let t = 0; t < 240; t += 0.25) for (const f of fishAt(lv.water, tops, t, lv.solids)) {
        n++;
        if (lv.solids.some(s => f.x + 5 > s.x && f.x - 5 < s.x + s.w && f.y + 3 > s.y && f.y - 3 < s.y + s.h)) inRock++;
      }
      if (inRock) bad.push(`${lv.name} rise ${risen}: ${inRock} of ${n}`);
    }
    expect(bad).toEqual([]);
  }, 30000);
});

describe('water body fill', () => {
  it('bands cover exactly the rows and spans the per-row fill did, overlapping rects included', () => {
    const water = [{ x: 0, y: 100, w: 300, h: 200 }, { x: 200, y: 150, w: 300, h: 300 }, { x: 100, y: 250, w: 100, h: 100 }];
    const surf = [100, 160, 250];
    for (let i = 0; i < water.length; i++) {
      const r = water[i]!, y0 = surf[i]! + 2, y1 = r.y + r.h, got = new Map<number, string>();
      for (const b of bodyBands(water, surf, i, y0, y1, [surf[i]! + HEAD])) for (let y = b.y0; y < b.y1; y++) got.set(y, JSON.stringify(b.spans));
      for (let y = y0; y < y1; y++) { // the old per-row rule
        let spans: [number, number][] = [[r.x, r.x + r.w]];
        for (let j = 0; j < i; j++) { const o = water[j]!; if (y < surf[j]! + 2 || y >= o.y + o.h) continue; spans = spans.flatMap(([a, b]) => [[a, Math.min(b, o.x)], [Math.max(a, o.x + o.w), b]] as [number, number][]).filter(([a, b]) => b > a); }
        expect(got.get(y) ?? '[]', `body ${i} row ${y}`).toBe(spans.length ? JSON.stringify(spans) : '[]');
      }
    }
  });
  it('past the gradient the colour repeats every 4 rows, so the deep rest can be a pattern', () => {
    for (let t = HEAD; t < HEAD + 400; t++) expect(bodyShade(t, t, 7, 1)).toEqual(bodyShade(HEAD, t, 7, 1));
    expect(bodyShade(0, 0, 7, 1)[1]).toBeLessThan(bodyShade(150, 0, 7, 1)[1]); // clearer near the top
  });
});

describe('live water', () => {
  const solids = [{ x: 0, y: 300, w: 200, h: 200 }, { x: 500, y: 100, w: 100, h: 400 }, { x: 200, y: 480, w: 300, h: 20 }];
  const pool = { x: 200, y: 300, w: 300, h: 180 };
  it('finds where the surface meets rock, at any height', () => {
    expect(shoreEdges(pool, 300, solids)).toEqual([{ x: 200, dir: 1 }, { x: 500, dir: -1 }]);
    expect(shoreEdges(pool, 470, solids)).toEqual([{ x: 200, dir: 1 }, { x: 500, dir: -1 }]);
    expect(shoreEdges({ x: 600, y: 300, w: 100, h: 100 }, 300, [])).toEqual([]);
  });
  it('a full pool spills into a lower one beside it; a low one does not', () => {
    const upper = { x: 0, y: 200, w: 200, h: 100 }, lower = pool;
    expect(trickles([upper, lower], [200, 350], solids)).toEqual([{ x: 200, y0: 200, y1: 350 }]);
    expect(trickles([upper, lower], [240, 350], solids)).toEqual([]);
  });
});

describe('fish', () => {
  const pool = { x: 100, y: 500, w: 600, h: 200 }, tops = [500];
  const timeline = (water = [pool], t = tops, n = 2400) => Array.from({ length: n }, (_, k) => fishAt(water, t, k * 0.1));
  it('stay inside the water, below the surface and off the rock', () => {
    for (const fs of timeline()) for (const f of fs) {
      expect(f.x).toBeGreaterThanOrEqual(pool.x + 10); expect(f.x).toBeLessThanOrEqual(pool.x + pool.w - 10);
      expect(f.y).toBeGreaterThan(500 + 8); expect(f.y).toBeLessThan(pool.y + pool.h - 4);
    }
  });
  it('follow the surface as the water rises above its rect', () => {
    for (const fs of timeline([pool], [380])) for (const f of fs) expect(f.y).toBeGreaterThan(380 + 8);
  });
  it('are the same for every player: a pure function of the level and the clock', () => {
    expect(fishAt([pool], tops, 123.4)).toEqual(fishAt([pool], tops, 123.4));
  });
  it('come now and then: some seconds with fish, long quiet stretches between', () => {
    const busy = timeline().map(fs => fs.length > 0), share = busy.filter(Boolean).length / busy.length;
    expect(share).toBeGreaterThan(0.1); expect(share).toBeLessThan(0.7);
    let quiet = 0, run = 0; for (const b of busy) { run = b ? 0 : run + 1; quiet = Math.max(quiet, run); }
    expect(quiet).toBeGreaterThan(50); // at least 5 s without a fish
  });
  it('fade in and out instead of popping, and move smoothly', () => {
    const tl = timeline();
    for (let k = 1; k < tl.length; k++) {
      if (tl[k]!.length && !tl[k - 1]!.length) expect(Math.max(...tl[k]!.map(f => f.alpha))).toBeLessThan(0.2);
      const a = tl[k - 1]![0], b = tl[k]![0];
      if (a && b && a.dir === b.dir) expect(Math.abs(b.x - a.x)).toBeLessThan(8);
    }
  });
  it('skip pools too small or too shallow', () => {
    expect(timeline([{ x: 0, y: 0, w: FISH_MIN.w - 1, h: 200 }], [0]).flat()).toEqual([]);
    expect(timeline([{ x: 0, y: 0, w: 600, h: FISH_MIN.h - 1 }], [0]).flat()).toEqual([]);
  });
});
