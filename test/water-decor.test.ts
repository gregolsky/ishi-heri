import { describe, expect, it } from 'vitest';
import * as A from '../src/app/decorArt';
import { clearOfPlay, decorFor, fitToRock, PAD_CLEAR, poolBeds, RUN_ROOM, runStretch } from '../src/app/decor';
import { testLevel } from '../src/core/level';
import { LEVELS } from '../src/level/levels';

const LEAFY = new Set(['kelp', 'weed', 'algae', 'lily', 'reed']);
const FLOATERS = { lily: A.lily, floe: A.floe, driftwood: A.driftwood, scum: A.scum } as const;

describe('under the water', () => {
  it('every sizeable pool in the game has something on its bed, bottom-edge pools included', () => {
    const bare = LEVELS.filter(l => l.water.some(w => w.w >= 200 && w.h >= 60) && !decorFor(l).some(d => d.mount === 'bed')).map(l => l.name);
    expect(bare).toEqual([]);
  });
  it('a pool running to the level bottom gets plants rising from that edge', () => {
    const level = testLevel({ height: 1000, solids: [{ x: 0, y: 700, w: 600, h: 300 }, { x: 1400, y: 700, w: 600, h: 300 }], water: [{ x: 600, y: 760, w: 800, h: 240 }] });
    const bed = poolBeds(level);
    expect(bed.some(b => b.y === 1000 && b.a === 600 && b.b === 1400)).toBe(true);
    const ds = decorFor(level).filter(d => d.mount === 'bed');
    expect(ds.length).toBeGreaterThan(5);
    expect(ds.every(d => d.y === 1000)).toBe(true);
    expect(fitToRock(ds, () => false).length, 'nothing baked under an open bottom edge: kept').toBe(ds.length);
  });
  it('tall plants fit under the surface', () => {
    for (const l of LEVELS) for (const d of decorFor(l).filter(d => d.kind === 'kelp')) {
      const top = Math.min(...l.water.filter(w => d.x >= w.x && d.x <= w.x + w.w && w.y < d.y).map(w => w.y));
      expect(A.kelp(d.v ?? 0).h, `${l.name} kelp at ${d.x}`).toBeLessThanOrEqual(d.y - top - 10);
    }
  });
  it('hot springs grow nothing leafy: crusts and stones', () => {
    for (const l of LEVELS.filter(l => l.biome === 'volcano')) {
      const ds = decorFor(l).filter(d => d.mount === 'bed' || d.mount === 'surface' || d.kind === 'algae');
      expect(ds.filter(d => LEAFY.has(d.kind)).map(d => d.kind), l.name).toEqual([]);
      if (l.water.some(w => w.w >= 300)) expect(ds.some(d => d.kind === 'crust'), l.name).toBe(true);
    }
  });
});

describe('on the water', () => {
  it('floaters are groups 30-60 px across but low: nothing that looks like a place to land', () => {
    for (const [k, make] of Object.entries(FLOATERS)) for (let v = 0; v < 6; v++) { const p = make(v); expect(p.w, k).toBeGreaterThanOrEqual(30); expect(p.w, k).toBeLessThanOrEqual(64); expect(p.h, k).toBeLessThanOrEqual(10); }
  });
  it('keep clear of pads, their approaches and the pillars standing in the water, and ride a real surface', () => {
    for (const l of LEVELS) for (const d of decorFor(l).filter(d => d.mount === 'surface')) {
      const w = l.water[d.pool!]!, high = Math.min(w.rise?.to ?? w.y, w.y), at = `${l.name} ${d.kind} at ${d.x}`;
      expect(d.x >= w.x && d.x <= w.x + w.w && d.y === w.y, at).toBe(true);
      const half = d.kind === 'reed' ? 0 : FLOATERS[d.kind as keyof typeof FLOATERS](d.v ?? 0).w / 2; // the whole group, both ends
      for (const x of [d.x - half, d.x + half]) {
        expect(l.caves.some(c => c.floor > high - 80 && c.floor < w.y + w.h + 20 && x > c.x - PAD_CLEAR && x < c.x + c.w + PAD_CLEAR), `${at}: by a pad`).toBe(false);
        if (d.kind !== 'reed') expect(l.solids.some(r => r.y < w.y + w.h && r.y + r.h > high - 10 && x > r.x - 6 && x < r.x + r.w + 6), `${at}: by a pillar`).toBe(false);
      }
    }
  });
  it('a pool squeezed between pads still gets something floating where there is room (Stalactites)', () => {
    expect(decorFor(LEVELS.find(l => l.name === 'Stalactites')!).some(d => d.mount === 'surface' && d.kind !== 'reed')).toBe(true);
  });
  it('lily pads where it is green, floes in the winter, and the jungle and plains get reeds', () => {
    const kinds = (b: string) => new Set(LEVELS.filter(l => l.biome === b).flatMap(l => decorFor(l).filter(d => d.mount === 'surface').map(d => d.kind)));
    expect(kinds('plains').has('lily')).toBe(true);
    expect(kinds('jungle').has('lily')).toBe(true);
    expect(kinds('winter').has('floe')).toBe(true);
    expect([...kinds('winter')].filter(k => LEAFY.has(k))).toEqual([]);
  });
});

describe('the running dinosaur', () => {
  it('only on a floor with a long clear stretch, its run free of other pieces', () => {
    for (const l of LEVELS) { const ds = decorFor(l); for (const d of ds.filter(d => d.kind === 'runner')) {
      expect(d.right - d.left, l.name).toBeGreaterThanOrEqual(RUN_ROOM - 24);
      expect(ds.filter(e => e !== d && e.mount === 'floor' && e.y === d.y && e.x > d.left - 12 && e.x < d.right + 12).map(e => `${e.kind} ${e.x}`), l.name).toEqual([]);
    } }
  });
  it('runs in the plains, the jungle and the desert, off the start, the stone and the tree; Stalactites has one', () => {
    const runs = LEVELS.flatMap(l => decorFor(l).filter(d => d.kind === 'runner').map(d => ({ l, d })));
    expect(runs.every(({ l }) => ['plains', 'jungle', 'desert'].includes(l.biome))).toBe(true);
    expect(runs.some(({ l }) => l.name === 'Stalactites')).toBe(true);
    for (const { l, d } of runs) for (const x of [d.left, d.x, d.right]) expect(clearOfPlay(l, x, d.y), `${l.name} ${x}`).toBe(true);
  });
  it('none on steps and pillars', () => {
    const steps = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, ...[300, 600, 900, 1200].map(x => ({ x, y: 700, w: 150, h: 200 }))], caves: [{ n: 1, x: 100, w: 360, floor: 900 }, { n: 2, x: 460, w: 1540, floor: 900 }] });
    expect(runStretch(steps, [])).toBeNull();
    const open = testLevel({ start: { x: 160, y: 849 } }); // the start off the open stretch between the pads
    const run = runStretch(open, []);
    expect(run && run.b - run.a).toBeGreaterThanOrEqual(RUN_ROOM);
  });
});
