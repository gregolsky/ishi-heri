import { describe, expect, it } from 'vitest';
import { ACTOR_LAYERS, breath, breathMouths, DINO_ART, DINO_FACE, dinoHead, dinoSpot, facesLeft, groundLip, hangingFruit, pteroKind, PTERO_KINDS, treeSprite } from '../src/app/worldLook';
import { testLevel } from '../src/core/level';
import { LEVELS } from '../src/level/levels';
import type { Manifest } from '../src/app/sprites';
import manifest from '../public/sprites/manifest.json';

describe('pterodactyl kind', () => {
  it('is fixed per level and both kinds fly somewhere', () => {
    expect(pteroKind('Ptero Patrol')).toBe(pteroKind('Ptero Patrol'));
    expect(new Set(LEVELS.filter(l => l.ptero).map(l => pteroKind(l.name))).size).toBe(PTERO_KINDS.length);
  });
  it('art faces right; flipped when flying left', () => {
    expect(facesLeft(-1)).toBe(true);
    expect(facesLeft(1)).toBe(false);
  });
});

describe('sleeping dino', () => {
  const lv = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 1500, y: 600, w: 300, h: 300 }] });
  it('a wind blowing right has the dino at its left edge, mouth right, head on the ground, neck to the level edge', () => {
    expect(dinoSpot(lv, { area: { x: 800, y: 300, w: 400, h: 500 }, ax: 300, ay: 0 })).toMatchObject({ x: 800, y: 900, flip: false, dir: 1, tail: 0 });
  });
  it('a wind blowing left has it at the right edge, mirrored, neck to the right level edge', () => {
    expect(dinoSpot(testLevel(), { area: { x: 600, y: 300, w: 400, h: 500 }, ax: -300, ay: 0 })).toMatchObject({ x: 1000, y: 900, flip: true, dir: -1, tail: 2000 });
  });
  it('rock in the way of the head pushes the dino upwind until the head is clear', () => {
    const s = dinoSpot(lv, { area: { x: 1000, y: 300, w: 500, h: 700 }, ax: -300, ay: 0 })!; // the block at 1500-1800 is at the upwind edge
    expect(s.x).toBe(1800 + DINO_ART.w - DINO_ART.mouthX);
    for (const r of lv.solids) expect(overlap(dinoHead(s.x, s.y, s.dir), r)).toBe(false);
  });
  it('the neck stops in a wall tall enough to hide it', () => {
    const walled = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 100, y: 300, w: 80, h: 600 }] });
    expect(dinoSpot(walled, { area: { x: 1200, y: 400, w: 400, h: 400 }, ax: 300, ay: 0 })!.tail).toBe(180);
  });
  it('an updraft has no dino', () => {
    expect(dinoSpot(lv, { area: { x: 400, y: 300, w: 200, h: 500 }, ax: 0, ay: -700 })).toBeNull();
  });
  it('in every level, no dino head overlaps rock, and every neck reaches a level edge or a wall', () => {
    for (const l of LEVELS) for (const z of l.wind) {
      const s = dinoSpot(l, z);
      if (!s) continue;
      for (const r of l.solids) expect(overlap(dinoHead(s.x, s.y, s.dir), r), `${l.name}`).toBe(false);
      const edge = s.dir > 0 ? 0 : l.width;
      expect(s.tail === edge || l.solids.some(r => r.x === s.tail || r.x + r.w === s.tail), l.name).toBe(true);
    }
  });
  it('a zone at the level edge puts the dino there, only its face in the level, body off it (no neck repeat needed)', () => {
    const l = LEVELS.find(k => k.name === 'Crosswind')!, s = dinoSpot(l, l.wind[0]!)!;
    expect(s).toMatchObject({ x: l.width - DINO_FACE, flip: true, tail: l.width, y: 300 }); // on its rock at the right edge
    const head = dinoHead(s.x, s.y, s.dir);
    expect(head.x + head.w).toBeGreaterThan(l.width); // the neck leaves the level
  });
  it('in every level the dino face covers no cave pad', () => {
    for (const l of LEVELS) for (const z of l.wind) {
      const s = dinoSpot(l, z);
      if (!s) continue;
      const head = dinoHead(s.x, s.y, s.dir);
      for (const c of l.caves) expect(c.floor > head.y && c.floor <= head.y + head.h && c.x < head.x + head.w && head.x < c.x + c.w, `${l.name} cave ${c.n}`).toBe(false);
    }
  });
  it('breath leaves the mouth and drifts downwind at the wind speed, never past the zone', () => {
    const s = dinoSpot(lv, { area: { x: 800, y: 300, w: 400, h: 500 }, ax: 300, ay: 0 })!;
    const pts = breath({ x: 800, y: 850 }, s, 1.7);
    expect(pts.length).toBeGreaterThanOrEqual(24);
    for (const p of pts) { expect(p.x).toBeGreaterThanOrEqual(800); expect(p.x).toBeLessThanOrEqual(1200); }
    const a = breath({ x: 800, y: 850 }, s, 0)[0]!, b = breath({ x: 800, y: 850 }, s, 0.1)[0]!;
    expect(b.x - a.x).toBeCloseTo(s.speed * 0.1, 5);
  });
});

describe('world art in the manifest', () => {
  const m = manifest as unknown as Manifest;
  it('the tree lists its fruit hang points (the painted fruit, now leaves), all in the canopy above the anchor', () => {
    const pts = m.sprites['tree-a']!.fruit!;
    expect(pts.length).toBeGreaterThanOrEqual(5);
    for (const [, y] of pts) expect(y).toBeLessThan(-100);
  });
  it('the dino has a neck piece left of its head', () => {
    const [x, w] = m.sprites['dino-a']!.neck!;
    expect(x + w).toBeLessThan(DINO_ART.mouthX - 300);
  });
});

describe('tree fruit', () => {
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }], spawn = { x: 21, y: 0 };
  it('all hang until one falls; then the one nearest the drop spot goes first', () => {
    expect(hangingFruit(pts, spawn, 0)).toEqual(pts);
    expect(hangingFruit(pts, spawn, 1)).toEqual([pts[0], pts[1]]);
    expect(hangingFruit(pts, spawn, 3)).toEqual([]);
  });
  it('a bare tree regrows: the supply never ends', () => {
    expect(hangingFruit(pts, spawn, 4)).toEqual([pts[0], pts[1]]);
  });
});

const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('draw order', () => {
  const at = (k: (typeof ACTOR_LAYERS)[number]) => ACTOR_LAYERS.indexOf(k);
  it('a fallen fruit is drawn in front of the stone, so it never hides behind it at the tree\'s foot', () => expect(at('fruit')).toBeGreaterThan(at('stone')));
  it('passengers on foot walk behind the copter; the backdrop is first', () => {
    expect(at('passengers')).toBeLessThan(at('copters'));
    expect(at('back')).toBe(0);
    expect(at('hops')).toBeGreaterThan(at('copters')); // a hop goes over the tub rim
  });
});

describe('wind on a race course', () => {
  it('blows from no dinosaur (its neck would hang in the open sky like a ceiling): streaks over the whole height of the zone, from its upwind edge', () => {
    const zone = { x: 2600, y: 0, w: 2600, h: 200 }, wind = { area: zone, ax: -180, ay: 0 }, race = { laps: 2, gates: [], starts: [] };
    const plain = testLevel({ wind: [wind] }), s = dinoSpot(plain, wind)!;
    expect(breathMouths(plain, s, 40)).toEqual([{ x: s.x, y: s.y + 40 }]);
    const ys = breathMouths({ ...plain, race }, s, 40);
    expect(ys.map(p => p.x)).toEqual([5200, 5200, 5200]); expect(ys.map(p => Math.round(p.y))).toEqual([33, 100, 167]);
  });
});

describe('the fruit tree by biome (user, 2026-12-24: bare and snowy in winter)', () => {
  const m = manifest as unknown as Manifest;
  it('every winter level with a tree grows the snowy one, every cave level the mushroom, every other level the green one', () => {
    const trees = LEVELS.filter(l => l.tree);
    expect(trees.some(l => l.biome === 'winter') && trees.some(l => l.biome === 'caves')).toBe(true);
    for (const l of trees) expect(treeSprite(l.biome), l.name).toBe(l.biome === 'winter' ? 'tree-a-winter' : l.biome === 'caves' ? 'shroom' : 'tree-a');
  });
  it('loose ground (sand, snow, ash) drifts over the root ends in its own colours; grass needs none', () => {
    for (const b of ['plains', 'jungle'] as const) expect(groundLip(b), b).toBeUndefined();
    for (const b of ['desert', 'winter', 'volcano'] as const) expect(groundLip(b)!.length, b).toBeGreaterThan(2);
  });
  it('both trees share frame count, size, foot point, fruit hang points and roots, so they drop into the same place', () => {
    const [a, b] = ['tree-a', 'tree-a-winter'].map(id => m.sprites[id]!);
    const shape = (s: typeof a) => ({ frames: s!.anims.idle!.frames.map(f => [f.w, f.h, f.ax, f.ay, f.ms]), fruit: s!.fruit, base: (s as { base?: number }).base });
    expect(shape(b)).toEqual(shape(a));
  });
});
