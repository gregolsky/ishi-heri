import { describe, expect, it, vi } from 'vitest';
import { bakeStamp, imageParts, painterKey, PAINTER_SOURCES, terrainFiles, terrainKey } from '../src/app/terrain/key';
import { buildSurface, caveKind, CAVE_KINDS, KINDS, ledgeKind, RAMP_KEYS, regionAt, rockChoice } from '../tools/terrain/surface.mjs';
import { bodyBands, bodyShade, FACE_CUT, HEAD, offRock, rockSpans, shoreEdges, splitAlpha, trickles, VEIL } from '../src/app/terrain/water';
import { fishAt, FISH_MIN, SPECIES } from '../src/app/terrain/fish';
import { BIOMES as RAMPS } from '../src/app/terrain/biomes.mjs';
import { BIOMES, testLevel } from '../src/core/level';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACE_FILES, RACES } from '../src/level/races';
import { hangingEnds, rimFree } from '../tools/terrain/race.mjs';
import { decodePng } from './png';
import { toRoman } from '../src/app/roman';
import { LETTERS, textWidth } from '../src/app/bubble';

// painting real rock takes seconds on a busy machine (CI runs three shards at once)
vi.setConfig({ testTimeout: 60000 });

// the painter sources as text (a glob must be a literal, so the list is repeated; the test checks it matches)
const painterTexts = import.meta.glob<string>(['../tools/build-terrain.mjs', '../tools/terrain/surface.mjs', '../tools/terrain/painter.cjs', '../tools/terrain/race.mjs', '../src/app/terrain/biomes.mjs', '../src/app/terrain/waterShade.mjs', '../src/app/bubble.ts', '../src/app/roman.ts'], { eager: true, query: '?raw', import: 'default' });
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
      for (const f of [terrainFiles(name).back, terrainFiles(name).png, terrainFiles(name).fringe]) expect(files, f).toContain(`../public/${f.slice(2)}`);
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
      expect(terrainFiles(name).back, 'a course has no back picture').toBe('');
      expect(files.filter(f => f.includes(`/${name}-back`)), 'nor any left over').toEqual([]);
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

describe('rock and ledge kinds by region', () => {
  const kinds = (n: number, sc: number, s: number) => { const g: number[][] = []; for (let y = 0; y < 3000; y += 20) { const row: number[] = []; for (let x = 0; x < 3000; x += 20) row.push(regionAt(x, y, n, sc, s).k); g.push(row); } return g; };
  it('is the same every time, and every kind turns up in a level-sized area', () => {
    expect(regionAt(1234, 567, 3, 360, 117)).toEqual(regionAt(1234, 567, 3, 360, 117));
    const seen = new Set(kinds(3, 360, 117).flat());
    expect([...seen].sort()).toEqual([0, 1, 2]);
    expect(regionAt(10, 10, 1, 360, 117)).toEqual({ k: 0, seam: 99 });
  });
  it('makes big regions, and a seam lies where the kind changes', () => {
    const g = kinds(3, 360, 117);
    let same = 0, all = 0, seamless = 0;
    for (let j = 0; j < g.length; j++) for (let i = 1; i < g[j]!.length; i++) {
      all++;
      if (g[j]![i] === g[j]![i - 1]) { same++; continue; }
      if (Math.min(regionAt(i * 20, j * 20, 3, 360, 117).seam, regionAt(i * 20 - 20, j * 20, 3, 360, 117).seam) > 30) seamless++;
    }
    expect(same / all).toBeGreaterThan(0.93);
    expect(seamless).toBe(0);
  });
  it('a small mass is one rock kind; a big one lies in beds (the kind changes far more downwards than across)', () => {
    const small = { x0: 100, x1: 480, y0: 300, y1: 340 }, ks = new Set<number>();
    for (let x = small.x0; x <= small.x1; x += 3) for (let y = small.y0; y <= small.y1; y += 3) ks.add(rockChoice(x, y, small, 3, 7).k);
    expect(ks.size).toBe(1);
    const big = { x0: 0, x1: 3000, y0: 0, y1: 3000 };
    let across = 0, down = 0, faults = 0, all = new Set<number>();
    for (let y = 0; y < 3000; y += 10) for (let x = 0; x < 3000; x += 10) {
      const a = rockChoice(x, y, big, 3, 7);
      all.add(a.k); if (a.fault) faults++;
      if (rockChoice(x + 10, y, big, 3, 7).k !== a.k) across++;
      if (rockChoice(x, y + 10, big, 3, 7).k !== a.k) down++;
    }
    expect(all.size).toBe(3);
    expect(down).toBeGreaterThan(across * 1.3); // the interlocking bed edges change kind sideways too
    expect(faults / 90000).toBeLessThan(0.01);
  });
  it('every biome names 2-3 rock kinds and 2-3 ledge kinds the painter knows', () => {
    for (const b of BIOMES) {
      const B = RAMPS[b] as { rocks: string[]; ledges: string[] };
      expect(B.rocks.length, b).toBeGreaterThanOrEqual(2); expect(B.rocks.length, b).toBeLessThanOrEqual(3);
      expect(B.ledges.length, b).toBeGreaterThanOrEqual(2); expect(B.ledges.length, b).toBeLessThanOrEqual(3);
      for (const k of B.rocks) expect(['slabs', 'strata', 'ice', 'blocky', 'rounded', 'basalt', 'veins'], `${b} ${k}`).toContain(k);
      for (const k of B.ledges) expect(['drip', 'chunky', 'hung', 'keel'], `${b} ${k}`).toContain(k);
      expect(B.ledges, b).toContain(ledgeKind(B, 700, 300, 7));
    }
  });
  // a long slab and a long ceiling in every biome: whatever kinds fall on them, the silhouette rules hold
  const lv = { width: 2400, height: 400, solids: [{ x: 0, y: 330, w: 2400, h: 70 }, { x: 100, y: 140, w: 2200, h: 40 }, { x: 0, y: 0, w: 2400, h: 30 }], caves: [], water: [] };
  const inRects = new Uint8Array(lv.width * lv.height); // shared by the biomes: per-px rect lookups were most of the cost
  for (const q of lv.solids) for (let y = q.y; y < q.y + q.h; y++) inRects.fill(1, y * lv.width + q.x, y * lv.width + q.x + q.w);
  for (const b of BIOMES) it(`${b}: top is the rect top, nothing solid outside the rects, undersides within 12 px`, () => {
    const S = buildSurface({ ...lv, biome: b }, RAMPS[b]), bad: string[] = [], r = lv.solids[1]!;
    for (const q of lv.solids) for (let x = q.x; x < q.x + q.w; x++) if (q.y > 0 && (!S.M[q.y * S.W + x] || S.M[(q.y - 1) * S.W + x])) bad.push(`top ${x},${q.y}`);
    for (let y = 0; y < S.H; y++) for (let x = 0; x < S.W; x++) {
      const i = y * S.W + x;
      if (S.M[i] && !inRects[i]) bad.push(`out ${x},${y}`);
      if (S.kind[i] === KINDS.K_OVER && S.M[i] && !(b === 'volcano' && S.ramp[i] === RAMP_KEYS.indexOf('moss_'))) bad.push(`over ${x},${y}`); // the volcano's ember rim is paint on the rock's faces
    }
    for (let x = r.x + 10; x < r.x + r.w - 10; x++) { let y = r.y + r.h - 1; while (!S.M[y * S.W + x]) y--; if (r.y + r.h - 1 - y > 12) bad.push(`under ${x}`); } // the ends: the side cut (up to 9 px)
    expect(bad.slice(0, 5)).toEqual([]);
  });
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

describe('water kept off the rock', () => {
  it('drops the rock that covers all the rows from the spans, keeps the rest', () => {
    const solids = [{ x: 100, y: 0, w: 50, h: 100 }, { x: 300, y: 50, w: 20, h: 10 }];
    expect(offRock([[0, 400]], 20, 40, solids)).toEqual([[0, 100], [150, 400]]);
    expect(offRock([[0, 400]], 50, 60, solids)).toEqual([[0, 100], [150, 300], [320, 400]]);
    expect(offRock([[0, 400]], 45, 60, solids)).toEqual([[0, 100], [150, 400]]); // a rect that covers only part of the rows stays (bands break at rect edges)
  });
});

describe('rock under rising water, drawn live', () => {
  it('rows the water has risen over get the rock tint over the pillar, open water the veil beside it', () => {
    const solids = [{ x: 0, y: 0, w: 120, h: 600 }, { x: 580, y: 0, w: 120, h: 600 }, { x: 120, y: 560, w: 460, h: 40 }, { x: 300, y: 300, w: 60, h: 260 }];
    const spans = bodyBands([{ x: 120, y: 500, w: 460, h: 60 }], [260], 0, 262, 560, [300, 560])[0]!.spans, open = offRock(spans, 300, 340, solids);
    expect(open).toEqual([[120, 300], [360, 580]]);
    expect(rockSpans(spans, open)).toEqual([[300, 360]]);
    expect(rockSpans([[0, 100]], [[0, 100]])).toEqual([]);
    expect(rockSpans([[0, 100]], [[10, 20], [40, 60]])).toEqual([[0, 10], [20, 40], [60, 100]]);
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

// every rock face in a pool, as baked: within FACE_CUT of its rect's edge, where the water's veil still reaches (not the underside: its last 12 px curve in)
const BAKED = import.meta.glob<string>('../public/terrain/*.png', { query: '?inline', import: 'default' });
describe('rock faces in pools', () => {
  it('sit back no more than FACE_CUT px from the rect edge, in still and risen water, in every level', async () => {
    const bad: string[] = [];
    let n = 0;
    for (const [f, lv] of LEVEL_FILES.map((f, i) => [f, LEVELS[i]!] as const)) {
      if (!lv.water.length) continue;
      const parts = await Promise.all(imageParts(terrainFiles(f).png, lv.width).map(async p => ({ ...p, px: await decodePng(await BAKED[`../public/${p.url.slice(2)}`]!()) })));
      const a = (x: number, y: number) => { const p = parts.find(q => x >= q.x && x < q.x + q.w); return p ? p.px.alpha(x - p.x, y) > 128 : false; };
      const inSolid = (x: number, y: number) => lv.solids.some(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
      for (const r of lv.water) for (const s of lv.solids) for (const sd of [1, -1]) {
        const ex = sd > 0 ? s.x : s.x + s.w - 1, out = ex - sd; // the face column, and the water beside it
        if (out < r.x || out >= r.x + r.w) continue;
        for (let y = Math.max((r.rise?.to ?? r.y) + 3, s.y + 2); y < Math.min(r.y + r.h, s.y + s.h - 12); y += 4) {
          if (inSolid(out, y)) continue;
          let d = 0; while (d < 80 && !a(ex + sd * d, y)) d++;
          n++; if (d > FACE_CUT) bad.push(`${lv.name} x ${ex} y ${y}: ${d}`);
        }
      }
    }
    expect(n).toBeGreaterThan(300);
    expect(bad).toEqual([]);
  }, 60000);

  // still water only: rising water tints its rock live. A tinted pixel's channels are all steps of 8 (painter.cjs Q).
  const still = LEVEL_FILES.map((f, i) => [f, LEVELS[i]!] as const).filter(([, lv]) => lv.water.some(r => !r.rise));
  const load = async (f: string, lv: (typeof LEVELS)[number]) => {
    const parts = await Promise.all(imageParts(terrainFiles(f).png, lv.width).map(async p => ({ ...p, px: await decodePng(await BAKED[`../public/${p.url.slice(2)}`]!()) })));
    const at = (x: number) => parts.find(q => x >= q.x && x < q.x + q.w);
    return { a: (x: number, y: number) => { const p = at(x); return p ? p.px.alpha(x - p.x, y) > 128 : false; }, rgb: (x: number, y: number) => { const p = at(x)!; return p.px.rgb(x - p.x, y); } };
  };
  const tinted = (c: number[]) => c.every(v => v % 8 === 0);
  const wet = (lv: (typeof LEVELS)[number], x: number, y: number) => lv.water.some(r => !r.rise && x >= r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
  it('one tint for all the rock under still water, pools\' banks and the rock between two pools alike', async () => {
    const bad: string[] = [];
    for (const [f, lv] of still) {
      const P = await load(f, lv);
      for (const r of lv.water) if (!r.rise) for (let y = r.y + 4; y < r.y + r.h; y += 6) {
        // each run of rock across the row that stands in the water or between two pools
        for (let x = Math.max(0, r.x - 400); x < Math.min(lv.width, r.x + r.w + 400);) {
          if (!P.a(x, y)) { x++; continue; }
          let e = x; while (e < lv.width && P.a(e, y)) e++;
          const inPool = (u: number) => wet(lv, u, y), between = inPool(x - FACE_CUT - 1) || inPool(x - 1), after = inPool(e + FACE_CUT) || inPool(e);
          if ((between && after) || inPool(x)) { let n = 0, k = 0; for (let u = x; u < e; u++) { n++; if (!tinted(P.rgb(u, y))) k++; } if (k > n * 0.05 + 2) bad.push(`${lv.name} y ${y} x ${x}-${e}: ${k} of ${n} dry`); }
          x = e;
        }
      }
    }
    expect(bad).toEqual([]);
  }, 60000);
  it('no step in colour where a rock ends in a pool and its base goes on to the bed', async () => {
    const bad: string[] = [];
    let n = 0;
    for (const [f, lv] of still) {
      const P = await load(f, lv), lum = (c: number[]) => 0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]!;
      for (const r of lv.water) if (!r.rise) for (const s of lv.solids) {
        const sb = s.y + s.h;
        if (sb <= r.y + 8 || sb >= r.y + r.h - 8 || s.x + s.w <= r.x || s.x >= r.x + r.w) continue;
        let up = 0, dn = 0, m = 0;
        for (let x = Math.max(s.x, r.x) + 14; x < Math.min(s.x + s.w, r.x + r.w) - 14; x++) { // the rock above its underside's curve, the base just under it
          if (![1, 2, 3, 4].every(k => P.a(x, sb - 14 - k) && P.a(x, sb + 2 + k))) continue;
          for (let k = 1; k <= 4; k++) { up += lum(P.rgb(x, sb - 14 - k)); dn += lum(P.rgb(x, sb + 2 + k)); } m++;
        }
        if (m < 6) continue;
        n++; if (Math.abs(up - dn) / (4 * m) > 14) bad.push(`${lv.name} rock ${s.x},${s.y}: ${(up / 4 / m).toFixed(0)} above, ${(dn / 4 / m).toFixed(0)} below`);
      }
    }
    expect(n).toBeGreaterThan(3);
    expect(bad).toEqual([]);
  }, 60000);
  it('flush at the waterline: a still pool\'s banks and pillars meet its surface on the rect edge, where its wet band lies', async () => {
    const bad: string[] = [];
    let n = 0;
    for (const [f, lv] of still) {
      const P = await load(f, lv), inSolid = (x: number, y: number) => lv.solids.some(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
      for (const r of lv.water) if (!r.rise) for (const s of lv.solids) for (const sd of [1, -1]) {
        const ex = sd > 0 ? s.x : s.x + s.w - 1, out = ex - sd;
        if (out < r.x || out >= r.x + r.w || s.y > r.y - 10 || s.y + s.h < r.y + 4) continue;
        for (let y = r.y - 7; y <= r.y + 2; y++) {
          if (inSolid(out, y) || inSolid(ex, y - 12) === false) continue;
          n++; if (!P.a(ex, y) || !P.a(ex + sd, y)) bad.push(`${lv.name} x ${ex} y ${y}`);
        }
      }
    }
    expect(n).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  }, 60000);
});

describe('terrain caves', () => {
  // a pile's end: the outermost column of its stones holds at most a big stone's flank (24 px), never a long straight cut (the old cuts: 25-68 px)
  const SIGN = [RAMP_KEYS.indexOf('flag'), RAMP_KEYS.indexOf('cave')]; // the numbered sign slab is square on purpose
  const ends = (S: { W: number; kind: Uint8Array; ramp: Uint8Array }, c: { x: number; w: number; floor: number }) => {
    const col = (x: number) => { let n = 0; for (let y = c.floor - 130; y < c.floor; y++) { const j = y * S.W + x; if (S.kind[j] === KINDS.K_BACK && !SIGN.includes(S.ramp[j]!)) n++; } return n; };
    let l = c.x - 12; while (l < c.x + c.w && !col(l)) l++;
    let r = c.x + c.w + 12; while (r > c.x && !col(r)) r--;
    return [col(l), col(r)] as const;
  };
  it('cave piles end in round stones, not a straight vertical cut (narrow caves, every kind of opening)', () => {
    const bad: string[] = [];
    for (const b of ['plains', 'jungle', 'desert', 'winter'] as const) for (let n = 1; n <= 5; n++) { // the volcano's basalt columns are straight by nature
      const lv = { width: 520, height: 400, biome: b, solids: [{ x: 0, y: 330, w: 520, h: 70 }], caves: [{ n, x: 180, w: 160, floor: 330 }], water: [] };
      const [l, r] = ends(buildSurface(lv, RAMPS[b]), lv.caves[0]!);
      if (l > 24 || r > 24) bad.push(`${b} n${n}: ${l} | ${r}`);
    }
    for (const i of [0, 3]) { // First Flight cave II, Stalactites cave III were cut
      const lv = LEVELS[i]!, S = buildSurface({ ...lv, water: [] }, RAMPS[lv.biome]);
      for (const c of lv.caves) { const [l, r] = ends(S, c); if (l > 24 || r > 24) bad.push(`${lv.name} ${c.n}: ${l} | ${r}`); }
    }
    expect(bad).toEqual([]);
   }, 60000); // builds 22 surfaces
  // every row of every pile as baked: no straight upright edge against the sky (a stone's side is round; 20 px: the
  // flank of a big stone at its widest holds one column for up to about 16; the cuts were 25-68). The volcano's basalt columns are straight on purpose, the sign is square.
  const PNGS = import.meta.glob<string>('../public/terrain/*.png', { query: '?inline', import: 'default' });
  it('baked cave piles: no straight upright edge longer than 20 px anywhere on the pile, in every level', async () => {
    const bad: string[] = [];
    for (const [f, lv] of LEVEL_FILES.map((f, i) => [f, LEVELS[i]!] as const)) {
      if (lv.biome === 'volcano' || !lv.caves.length) continue;
      const parts = await Promise.all(imageParts(terrainFiles(f).back, lv.width).map(async p => ({ ...p, px: await decodePng(await PNGS[`../public/${p.url.slice(2)}`]!()) })));
      const a = (x: number, y: number) => { const p = parts.find(q => x >= q.x && x < q.x + q.w); return p ? p.px.alpha(x - p.x, y) > 128 : false; };
      for (const c of lv.caves) {
        const sx0 = Math.round(c.x + 6), sw = textWidth(toRoman(c.n)) + 14, sy0 = c.floor - (LETTERS.I!.length + 18);
        for (let x = Math.floor(c.x) - 2; x <= c.x + c.w + 2; x++) for (const sd of [-1, 1]) {
          if (y0sign(x)) continue;
          let run = 0;
          for (let y = c.floor - 200; y <= c.floor; y++) {
            const edge = y < c.floor && a(x, y) && a(x - sd, y) && a(x - 2 * sd, y) && !a(x + sd, y);
            if (edge) run++; else { if (run > 20) bad.push(`${lv.name} cave ${c.n}: x ${x}, y ${y - run}-${y - 1} (${run} px)`); run = 0; }
          }
        }
        function y0sign(x: number) { return x >= sx0 - 2 && x <= sx0 + sw + 1 && sy0 > 0; } // the sign's columns (its slab is square)
      }
    }
    expect(bad).toEqual([]);
  }, 60000);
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

describe('water drawn in two passes round the sprites', () => {
  it('bare water composites back to the body alpha; what sits between gets only the light veil', () => {
    for (let a = 0.5; a <= 1; a += 0.05) {
      const [under, over] = splitAlpha(a);
      expect(1 - (1 - under) * (1 - over)).toBeCloseTo(a, 9);
      expect(over).toBeCloseTo(a * VEIL, 9);
      expect(over).toBeLessThan(a / 2);
      expect(under).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('fish species', () => {
  it('schools are 14-18 px, the loners 30 px or more', () => {
    for (const [biome, [school, ...loners]] of Object.entries(SPECIES)) {
      expect(school.L, biome).toBeGreaterThanOrEqual(14); expect(school.L, biome).toBeLessThanOrEqual(18);
      for (const l of loners) expect(l.L, biome).toBeGreaterThanOrEqual(30);
    }
  });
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
    expect(shoreEdges(pool, 300, solids)).toEqual([{ x: 200, dir: 1, rock: solids[0] }, { x: 500, dir: -1, rock: solids[1] }]);
    expect(shoreEdges(pool, 470, solids)).toEqual([{ x: 200, dir: 1, rock: solids[0] }, { x: 500, dir: -1, rock: solids[1] }]);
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
  it('are there most of the time: a school or a loner in a pool, with short quiet spells', () => {
    const busy = timeline().map(fs => fs.length > 0), share = busy.filter(Boolean).length / busy.length;
    expect(share).toBeGreaterThan(0.6);
    expect(timeline().flat().some(f => f.kind === 0)).toBe(true); // schools of small ones
    expect(timeline().flat().some(f => f.kind > 0)).toBe(true); // and a bigger one alone
  });
  it('fade in and out instead of popping, move smoothly, and beat their tails', () => {
    const tl = timeline();
    for (let k = 1; k < tl.length; k++) for (const b of tl[k]!) {
      const prev = tl[k - 1]!.filter(a => a.dir === b.dir && a.kind === b.kind && Math.abs(a.y - b.y) < 4 && Math.abs(a.x - b.x) < 8);
      if (!prev.length) expect(b.alpha, `fish at ${b.x} at ${k / 10} s pops in`).toBeLessThan(0.2);
    }
    expect(new Set(tl.flat().map(f => f.tail)).size).toBe(2);
  });
  it('skip pools too small or too shallow', () => {
    expect(timeline([{ x: 0, y: 0, w: FISH_MIN.w - 1, h: 200 }], [0]).flat()).toEqual([]);
    expect(timeline([{ x: 0, y: 0, w: 600, h: FISH_MIN.h - 1 }], [0]).flat()).toEqual([]);
  });
});
