import { describe, expect, it } from 'vitest';
import { decorFor } from '../src/app/decor';
import { nearCopter, sceneFigures } from '../src/app/scenes';
import { newCopter } from '../src/core/copter';
import { testLevel, type Scene } from '../src/core/level';
import { TUNING } from '../src/core/tuning';
import { RACES } from '../src/level/races';

const KINDS = ['campfire', 'tree', 'edgeL', 'edgeR', 'cheer', 'point', 'fish', 'chat'];
const scenes: Scene[] = KINDS.map((kind, i) => ({ kind, x: 150 + i * 220, y: kind.startsWith('edge') ? 700 : 900 }));
const island = { x: 585, y: 700, w: 250, h: 40 }; // the edge spots sit a few px in from its ends
const level = testLevel({ scenes, solids: [island, ...testLevel().solids], water: [{ x: 1700, y: 905, w: 200, h: 90 }], race: { laps: 1, gates: [{ x: 1000, y: 600, w: 40, h: 300 }], starts: [] } });

describe('race scenes', () => {
  it('turns every kind into people, deterministic, nobody twice in one scene', () => {
    const f = sceneFigures(level);
    expect(f).toEqual(sceneFigures(level));
    for (const s of scenes) {
      const mine = f.filter(p => Math.abs(p.x - s.x) < 100 && p.y === s.y);
      expect(mine.length, s.kind).toBeGreaterThan(0);
      expect(new Set(mine.map(p => p.sprite)).size, s.kind).toBe(mine.length);
      if (s.kind === 'fish') expect(mine[0]!.face, 'faces the water').toBe(1);
      if (s.kind === 'edgeL') expect(mine[0]!.x, 'on the ledge end').toBe(island.x);
      if (s.kind === 'edgeR') expect(mine[0]!.x, 'on the ledge end').toBe(island.x + island.w);
      if (s.kind === 'tree') expect(mine[0]!.face, 'back to the trunk').toBe(1);
    }
  });

  it('lights a fire at the campfire and keeps plants out of gates and scene spots', () => {
    const d = decorFor(level);
    expect(d.some(x => x.kind === 'campfire' && x.x === 150)).toBe(true);
    for (const x of d.filter(x => x.kind !== 'campfire')) {
      expect(x.x > 960 && x.x < 1080 && x.y > 590 && x.y < 910, `${x.kind} in a gate`).toBe(false);
      expect(scenes.some(s => Math.abs(s.x - x.x) < 90 && Math.abs(s.y - x.y) < 40), `${x.kind} at ${x.x}`).toBe(false);
    }
  });

  it('notices only a live copter passing close', () => {
    const f = { sprite: 'oldman-a', x: 500, y: 900, pose: 'stand' as const, face: 1 as const, phase: 0 };
    const c = newCopter(1, 'ugh', { x: 560, y: 800 }, TUNING);
    expect(nearCopter(f, [c])).toBe(c);
    expect(nearCopter(f, [{ ...c, x: 900 }])).toBeUndefined();
    expect(nearCopter(f, [{ ...c, y: 500 }])).toBeUndefined();
    expect(nearCopter(f, [{ ...c, dead: 1 }])).toBeUndefined();
  });

  it('puts no plant in the open sky on a race course', () => {
    for (const r of RACES) for (const d of decorFor(r).filter(d => d.mount === 'roof' || d.mount === 'floor'))
      expect(r.solids.some(q => Math.abs(q.y - d.y) <= 4 && d.x >= q.x - 4 && d.x <= q.x + q.w + 4), `${r.name} ${d.kind} ${d.mount} at ${d.x},${d.y}`).toBe(true);
  });

  it('every race angler sits by water, the rod tip over it', () => {
    for (const r of RACES) for (const s of r.scenes!.filter(s => s.kind === 'fish')) {
      const f = sceneFigures(r).find(p => p.pose === 'fish' && Math.abs(p.x - s.x) < 40)!;
      const tip = f.x + f.face * 40; // where decorLayer's rod ends, over the water
      expect(r.water.some(w => tip >= w.x && tip <= w.x + w.w && w.y >= f.y - 10 && w.y <= f.y + 60), `${r.name} angler at ${s.x},${s.y}`).toBe(true);
    }
  });

  it('peoples every race course, with nobody standing in a gate', () => {
    expect(RACES.length).toBeGreaterThan(0);
    for (const r of RACES) {
      expect(r.scenes!.length, r.name).toBeGreaterThan(0);
      const f = sceneFigures(r);
      expect(f.length, r.name).toBeGreaterThanOrEqual(r.scenes!.length);
      const trees = f.filter(p => p.pose === 'prop');
      expect(trees.length, `${r.name}: a tree to sit by`).toBeGreaterThan(0);
      for (const t of trees) expect(r.solids.some(q => Math.abs(q.y - t.y) <= 4 && t.x >= q.x + 12 && t.x <= q.x + q.w - 12), `${r.name} tree at ${t.x} on rock`).toBe(true);
      for (const t of trees) expect(r.race!.gates.some(g => g.y + g.h + 20 > t.y - 33 && Math.abs(t.x - (g.x + g.w / 2)) < g.w / 2 + 20 + 43), `${r.name} tree at ${t.x} hides a gate`).toBe(false);
      for (const t of trees) expect(r.solids.some(q => q.y < t.y - 4 && q.y + q.h > t.y - 33 && Math.abs(t.x - (q.x + q.w / 2)) < q.w / 2 + 43), `${r.name} tree at ${t.x} hides rock`).toBe(false); // the smallest tree's box
      for (const p of f.filter(p => p.pose === 'stand' || p.pose === 'chat' || p.pose === 'cheer' || p.pose === 'stone'))
        expect(r.solids.some(q => Math.abs(q.y - p.y) <= 4 && p.x >= q.x + 6 && p.x <= q.x + q.w - 6), `${r.name} ${p.pose} at ${p.x} over the air`).toBe(true);
      for (const p of f) expect(r.race!.gates.some(g => p.x > g.x - 10 && p.x < g.x + g.w + 10 && p.y > g.y && p.y < g.y + g.h + 10), `${r.name} ${p.pose} at ${p.x}`).toBe(false);
    }
  });
});
