import { describe, expect, it } from 'vitest';
import { IMAGES } from '../src/app/decorLayer';
import { devilAt } from '../src/app/decorMotion';
import { clearOfPlay, decorFor, fitToRock, poolBeds, LOW_CLEAR, PAD_CLEAR, PAD_DOOR, PAD_SIGN, PAD_WAIT, TALL, pteroDist, routeTime, dinoAt, tumbleAt, tumbleRoute, windAt } from '../src/app/decor';
import { testLevel } from '../src/core/level';
import { LEVELS } from '../src/level/levels';

describe('world decoration', () => {
  it('is deterministic and stays clear of cave pads and water', () => {
    const level = testLevel({ water: [{ x: 700, y: 800, w: 240, h: 100 }] });
    const a = decorFor(level);
    expect(a).toEqual(decorFor(level));
    expect(a.length).toBeGreaterThan(0);
    for (const d of a.filter(x => x.mount === 'floor')) { // pad-end pebbles and pool-bed plants are checked below
      const m = TALL.has(d.kind) ? PAD_CLEAR : LOW_CLEAR; // tall pieces keep further from a pad's ends
      expect(level.caves.some(c => Math.abs(c.floor - d.y) < 120 && d.x > c.x - m && d.x < c.x + c.w + m)).toBe(false);
      expect(level.water.some(w => d.x >= w.x - 25 && d.x <= w.x + w.w + 25 && w.y <= d.y && w.y + w.h >= d.y - 20)).toBe(false);
    }
  });
  it('a fleeing dinosaur never runs onto a pad approach or into water', () => {
    const level = testLevel({ water: [{ x: 1100, y: 800, w: 200, h: 100 }] });
    for (const d of decorFor(level).filter(x => x.mount === 'floor')) {
      for (const c of level.caves) if (c.floor === d.y) expect(d.right <= c.x - LOW_CLEAR || d.left >= c.x + c.w + LOW_CLEAR, `${d.x} vs cave ${c.n}`).toBe(true);
      for (const w of level.water) expect(d.right <= w.x - 25 || d.left >= w.x + w.w + 25, `${d.x} vs water`).toBe(true);
    }
  });
  it('the little dinosaur runs its stretch, stops to look or peck, turns only at the ends: a pure function of the clock', () => {
    const d = { x: 500, left: 300, right: 700 }, c = { look: 2.4, peck: 1.2, speed: 100 };
    const s = Array.from({ length: 3000 }, (_, i) => dinoAt(d, i * 0.02, c));
    expect(s.every(q => q.x >= 300 && q.x <= 700)).toBe(true);
    for (const clip of ['run', 'look', 'peck', 'still']) expect(s.some(q => q.clip === clip), clip).toBe(true);
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1]!, b = s[i]!;
      if (a.clip === 'run' && b.clip === 'run') { expect(Math.abs(b.x - a.x)).toBeLessThanOrEqual(c.speed * 0.02 + 1); expect(Math.sign(b.x - a.x) || b.dir).toBe(b.dir); } // its own pace, facing the way it runs
      else if (a.clip !== 'run' && b.clip !== 'run') expect(b.x).toBe(a.x); // standing still while it looks or pecks
    }
    const turns = s.filter((q, i) => i && q.clip === 'run' && s[i - 1]!.clip !== 'run' && q.dir !== s.slice(0, i).reverse().find(p => p.clip === 'run')?.dir);
    expect(turns.every(q => Math.min(Math.abs(q.x - 300), Math.abs(q.x - 700)) < 45)).toBe(true);
    expect(dinoAt(d, 12.3, c)).toEqual(dinoAt(d, 12.3, c));
  });
  it('does not place props on a buried top behind a ledge', () => {
    // a mass whose top (820) lies just under a wider ledge (780..820): that top is buried, nothing stands on it
    const solids = [...testLevel().solids, { x: 800, y: 780, w: 420, h: 40 }, { x: 820, y: 820, w: 380, h: 80 }];
    expect(decorFor(testLevel({ solids })).some(d => d.y === 820 && d.x >= 820 && d.x < 1200)).toBe(false);
  });

});

describe('decoration on every level', () => {
  it('keeps clear of pads, water, the start, the stone, the tree and the pterodactyl path, and is deterministic', () => {
    let total = 0;
    for (const level of LEVELS) {
      const ds = decorFor(level);
      expect(ds, level.name).toEqual(decorFor(level));
      for (const d of ds) {
        const at = `${level.name} ${d.kind} ${d.x},${d.y}`;
        if (d.mount === 'pad') { // behind the characters: off the sign, the door and the waiting spot
          const c = level.caves.find(k => k.floor === d.y && d.x >= k.x && d.x <= k.x + k.w)!;
          expect(c, at).toBeDefined();
          expect(d.x - c.x, `${at} off the sign`).toBeGreaterThanOrEqual(PAD_SIGN);
          expect(Math.abs(d.x - (c.x + c.w / 2)), `${at} off the door`).toBeGreaterThanOrEqual(PAD_DOOR);
          expect(d.x, `${at} off the waiting spot`).toBeLessThanOrEqual(c.x + c.w - 14 - PAD_WAIT);
        } else if (d.mount === 'roof') { const c = level.caves.find(k => d.x > k.x && d.x < k.x + k.w && k.floor - 175 === d.y)!; expect(c, at).toBeDefined(); expect(Math.abs(d.x - (c.x + c.w / 2)), `${at} off the doorway, however fitToRock shifts it`).toBeGreaterThanOrEqual(24 + 18); expect(d.x, `${at} off the waiting cloud`).toBeLessThanOrEqual(c.x + c.w - 80 - 18); }
        else if (d.mount === 'bed') expect(poolBeds(level).some(b => b.y === d.y && d.x >= b.a && d.x <= b.b), at).toBe(true);
        else if (d.mount === 'surface' || d.kind === 'algae') expect(clearOfPlay(level, d.kind === 'algae' ? d.left : d.x, d.y, d.kind === 'algae', PAD_CLEAR, true), at).toBe(true);
        else expect(clearOfPlay(level, d.x, d.y, d.mount === 'ceiling' || d.mount === 'inside' || (d.mount === 'wall' && level.caves.some(c => c.floor < d.y - 50)), d.mount === 'floor' && !TALL.has(d.kind) ? LOW_CLEAR : PAD_CLEAR), at).toBe(true);
        if (d.mount === 'ceiling') expect(pteroDist(level, { x: d.x, y: d.y + 40 }), at).toBeGreaterThanOrEqual(70);
        if (d.kind === 'devil' || d.kind === 'sand' || d.kind === 'tumble') expect(windAt(level, d.x, d.y - 10, 50), `${at} near wind`).toBeUndefined();
        if (d.front) expect(level.caves.some(c => Math.abs(c.floor - d.y) < 260 && d.x > c.x - 260 && d.x < c.x + c.w + 260), at).toBe(false);
      }
      expect(ds.filter(d => d.front).length).toBeLessThanOrEqual(4);
      total += ds.length;
      // lava stays away from the hot springs
      for (const d of ds) if (d.kind === 'lava') expect(level.water.some(w => d.x > w.x - 240 && d.x < w.x + w.w + 240 && Math.abs(w.y - d.y) < 300)).toBe(false);
    }
    expect(total / LEVELS.length).toBeGreaterThan(4);
    for (const level of LEVELS) {
      const ds = decorFor(level);
      if (level.biome === 'plains') expect(ds.some(d => d.kind === 'bones' || d.kind === 'campfire' || d.kind === 'fire'), `${level.name} has a named prop`).toBe(true);
      if (level.biome === 'desert') expect(ds.some(d => (d.kind === 'sand' || d.kind === 'devil' || d.kind === 'tumble') && !windAt(level, d.x, d.y - 10)), `${level.name} has something moving`).toBe(true);
    }
  });
  it('a tumbleweed moves continuously along its route: no teleports, and it never sinks into a floor', () => {
    let routes = 0;
    // a long open desert floor with a ledge to hop off, plus whatever the real levels hold
    const open = testLevel({ biome: 'desert', caves: [], start: { x: 100, y: 899 }, solids: [{ x: 0, y: 900, w: 3000, h: 100 }, { x: 300, y: 600, w: 1400, h: 40 }, { x: 2400, y: 700, w: 60, h: 200 }] });
    for (const level of [open, ...LEVELS]) for (const d of decorFor(level)) {
      if (d.kind !== 'tumble') continue;
      routes++;
      const r = d.route!, total = routeTime(r);
      expect(r.legs[0]!.x0).toBe(d.x);
      for (let i = 1; i < r.legs.length; i++) { expect(r.legs[i]!.x0).toBeCloseTo(r.legs[i - 1]!.x1, 6); expect(r.legs[i]!.y0).toBeCloseTo(r.legs[i - 1]!.y1, 6); }
      let prev = tumbleAt(r, -r.phase)!;
      expect(prev.x).toBeCloseTo(d.x, 6);
      for (let t = 1 / 60; t < total - 1e-3; t += 1 / 60) {
        const p = tumbleAt(r, t - r.phase)!;
        expect(p, `${level.name} ${t}`).not.toBeNull();
        expect(Math.hypot(p.x - prev.x, p.y - prev.y), `${level.name} jump at ${t.toFixed(2)}`).toBeLessThan(20); // a long fall reaches ~16 px a frame
        prev = p;
      }
      expect(tumbleAt(r, total + r.rest / 2 - r.phase)).toBeNull(); // gone between runs, then a new one breaks loose
    }
    expect(routes).toBeGreaterThan(0);
  });
  it('a tumbleweed rolling off a ledge lands on the floor below it', () => {
    const solids = [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 200, y: 600, w: 500, h: 40 }];
    const level = testLevel({ solids, caves: [], start: { x: 1700, y: 899 } });
    const r = tumbleRoute(level, 400, 600, 1);
    expect(r.legs[0]).toMatchObject({ x0: 400, x1: 700, y0: 600, fall: false });
    expect(r.legs[1]!.fall).toBe(true);
    expect(r.legs[1]!.y1).toBe(900);
    expect(r.legs.at(-1)!.x1).toBeGreaterThan(2000); // and rolls off the level's edge
    expect(r.end).toBe('gone');
  });
});

describe('fitting decoration to the baked rock', () => {
  // a ledge whose baked underside is uneven (300 ± 6) and whose left face wobbles around x = 200, over a floor whose surface wobbles around 900
  const under = (x: number) => 300 + Math.round(Math.sin(x / 7) * 6), face = (y: number) => 200 + Math.round(Math.sin(y / 5) * 4);
  const solid = (x: number, y: number) => (y < under(x) && y > 100 && x >= face(y)) || y >= 900 + Math.round(Math.cos(x / 9) * 3);
  it('hanging pieces start inside the underside, face pieces inside the face, floor pieces on the surface', () => {
    const ds = [
      ...[230, 251, 277, 300].map(x => ({ kind: 'vine' as const, x, y: 300, left: x, right: x, mount: 'ceiling' as const })),
      ...[150, 180, 220].map(y => ({ kind: 'moss' as const, x: 206, y, left: 206, right: 206, mount: 'wall' as const, dir: -1 as const })),
      ...[500, 533, 571].map(x => ({ kind: 'grass' as const, x, y: 900, left: 0, right: 1000, mount: 'floor' as const })),
    ];
    const fit = fitToRock(ds, solid);
    expect(fit.length).toBe(ds.length);
    for (const d of fit) {
      if (d.mount === 'ceiling') { expect(solid(d.x, d.y), `vine ${d.x}`).toBe(true); expect(solid(d.x, d.y + 2), `vine ${d.x} overlaps only a little`).toBe(false); }
      if (d.mount === 'wall') expect(solid(d.x, d.y + 2) && !solid(d.x - 6, d.y + 2), `moss ${d.y}`).toBe(true);
      if (d.mount === 'floor') expect(solid(d.x, d.y) || solid(d.x - 2, d.y) || solid(d.x + 2, d.y), `grass ${d.x}`).toBe(true);
    }
  });
  it('pad pieces stand on the pad floor, not on the cave boulders behind them', () => {
    const boulders = (x: number, y: number) => y >= 1200 || (y >= 1150 && x > 80 && x < 200); // the floor at 1200, boulders 50 px tall behind x 80..200
    const [d] = fitToRock([{ kind: 'grass', x: 120, y: 1200, left: 120, right: 120, mount: 'pad' }], boulders);
    expect(d!.y).toBe(1202); // the same 2 px into the ground a floor piece gets
  });
  it('drops a piece with no rock in reach', () => {
    expect(fitToRock([{ kind: 'vine', x: 120, y: 300, left: 120, right: 120, mount: 'ceiling' }], solid)).toEqual([]); // left of the ledge: open air
  });
  it('a wide piece needs ground under both ends, a mammoth rock under all its corners', () => {
    const flat = (x: number, y: number) => y >= 900, dip = (x: number, y: number) => y >= (x > 520 && x < 600 ? 960 : 900); // a dip right of x = 520
    const log = { kind: 'fallentree' as const, x: 500, y: 900, left: 0, right: 1000, mount: 'floor' as const };
    expect(fitToRock([log], flat).length).toBe(1);
    expect(fitToRock([log], dip)).toEqual([]);
    const m = { kind: 'mammoth' as const, x: 500, y: 500, left: 500, right: 500, mount: 'inside' as const };
    expect(fitToRock([m], (x, y) => Math.abs(x - 500) < 80 && Math.abs(y - 500) < 60).length).toBe(1);
    expect(fitToRock([m], (x, y) => Math.abs(x - 500) < 40 && Math.abs(y - 500) < 60)).toEqual([]); // room for a fossil, not a mammoth
  });
});

describe('decoration images', () => {
  it('every image the layer asks for is shipped, and every shipped decor image is used', () => {
    const files = new Set([...Object.values(IMAGES), 'tumble', 'devil']); // the small dino is drawn from its manifest clips; its still lives in art/
    const shipped = Object.keys(import.meta.glob('../public/sprites/decor-*.png')).map(f => f.replace(/.*decor-|\.png$/g, ''));
    expect(new Set(shipped)).toEqual(files);
  });
  it('the SpriteCook pieces turn up in their biomes, and The Tower shows its frozen mammoth', () => {
    const want: Record<string, string[]> = { plains: ['fallentree'], desert: ['skeleton', 'tumble', 'devil'], winter: ['deadtree', 'iceform', 'mammoth'], volcano: ['basalt', 'chartree', 'lavaflow'] };
    for (const [biome, kinds] of Object.entries(want)) {
      const seen = new Set(LEVELS.filter(l => l.biome === biome).flatMap(l => decorFor(l).map(d => d.kind)));
      for (const k of kinds) expect(seen.has(k as never), `${biome} ${k}`).toBe(true);
    }
    expect(decorFor(LEVELS.find(l => l.name === 'The Tower')!).some(d => d.kind === 'mammoth')).toBe(true);
  });
  it('a dust devil wanders within its range, grows and sinks, and rests between turns', () => {
    let rested = false;
    for (let t = 0; t < 30; t += 0.05) {
      const s = devilAt(500, t, 1.3, 60, 8, 2.5);
      if (!s) { rested = true; continue; }
      expect(Math.abs(s.x - 500)).toBeLessThanOrEqual(60);
      expect(s.grow).toBeGreaterThanOrEqual(0); expect(s.grow).toBeLessThanOrEqual(1);
    }
    expect(rested).toBe(true);
  });
});
