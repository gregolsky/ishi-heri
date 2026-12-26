import { describe, expect, it } from 'vitest';
import * as A from '../src/app/decorArt';
import { camo, CRITTER_ROOM, CRITTER_SNUG, CRITTERS, shoreOf, WIDE_FLOOR, decorFor, FOSSIL_APART, FOSSILS, HOLLOW_CLEAR, wetRock, WATERY, clearOfPlay, floors } from '../src/app/decor';
import { CRITTER, critterAt, eyesAt } from '../src/app/decorMotion';
import { LEVELS } from '../src/level/levels';
import { edgeRun } from './edges';

const all = LEVELS.map(l => ({ l, ds: decorFor(l) }));
const rock = (l: (typeof LEVELS)[number], x: number, y: number) => l.solids.some(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);

describe('fossils', () => {
  it('a few per level, of the biome\'s kinds, the same kind never close by', () => {
    for (const { l, ds } of all) {
      const fs = ds.filter(d => d.mount === 'inside' && FOSSILS[l.biome].includes(d.kind));
      expect(fs.length, l.name).toBeLessThanOrEqual(2 + Math.floor(l.width * l.height / 2e6));
      for (const a of fs) for (const b of fs) if (a !== b && a.kind === b.kind) expect(Math.hypot(a.x - b.x, a.y - b.y), `${l.name} ${a.kind}`).toBeGreaterThanOrEqual(FOSSIL_APART);
    }
  });
  it('the game shows many kinds, varied in size, tilt and mirroring', () => {
    const kinds = new Set(all.flatMap(({ l, ds }) => ds.filter(d => FOSSILS[l.biome].includes(d.kind)).map(d => d.kind)));
    expect(kinds.size).toBeGreaterThanOrEqual(6);
    const looks = new Set([0, 1, 2, 3, 4, 5].map(v => { const p = A.fossilKind('trilobite', v); return `${p.w}x${p.h}:${p.px.reduce((a, c) => a + (c ? 1 : 0), 0)}`; }));
    expect(looks.size).toBeGreaterThanOrEqual(4);
  });
  it('turn mirrors and grows the canvas to hold the turned picture', () => {
    const p = A.fossilKind('tooth', 0), n = (q: A.Pix) => q.px.reduce((a, c) => a + (c ? 1 : 0), 0);
    expect(Math.abs(n(A.turn(p, 0, true)) - n(p))).toBeLessThanOrEqual(2);
    expect(Math.abs(n(A.turn(p, 0.5, false)) - n(p)) / n(p)).toBeLessThan(0.2);
  });
  it('the same every time', () => { expect(decorFor(LEVELS[16]!)).toEqual(decorFor(LEVELS[16]!)); });
});

describe('hollows in the rock', () => {
  it('never beside or under water, nor where it rises later', () => {
    for (const { l, ds } of all) for (const h of ds.filter(d => d.kind === 'hollow')) expect(wetRock(l, h.x, h.y), `${l.name} hollow ${h.x},${h.y}`).toBe(false);
    expect(wetRock({ water: [{ x: 100, y: 500, w: 200, h: 100, rise: { to: 300, speed: 1, delay: 0 } }] } as never, 150, 400)).toBe(true);
  });
  it('no wall plant or moss sits over a fossil or a hollow', () => {
    const inside = new Set(['hollow', ...Object.values(FOSSILS).flat()]);
    for (const { l, ds } of all) for (const w of ds.filter(d => d.mount === 'wall' && d.kind !== 'algae')) for (const i of ds.filter(d => inside.has(d.kind)))
      expect(Math.hypot(w.x - i.x, w.y - i.y), `${l.name} ${w.kind} on ${i.kind}`).toBeGreaterThanOrEqual(40);
  });
  it('1-4 per level by size, on most levels, well inside the rock, clear of caves, the start and the other pieces', () => {
    let some = 0;
    for (const { l, ds } of all) {
      const hs = ds.filter(d => d.kind === 'hollow');
      expect(hs.length, l.name).toBeLessThanOrEqual(4);
      if (hs.length) some++;
      for (const h of hs) {
        expect([[-40, -30], [40, -30], [-40, 30], [40, 30]].every(([dx, dy]) => rock(l, h.x + dx!, h.y + dy!)), `${l.name} hollow at ${h.x},${h.y} across an edge`).toBe(true);
        expect(l.caves.some(c => Math.abs(c.floor - h.y) < HOLLOW_CLEAR && h.x > c.x - HOLLOW_CLEAR && h.x < c.x + c.w + HOLLOW_CLEAR), `${l.name}: by a cave`).toBe(false);
        expect(ds.filter(d => d !== h && d.mount === 'inside').every(d => Math.hypot(d.x - h.x, d.y - h.y) >= 200), `${l.name}: by another piece`).toBe(true);
      }
    }
    expect(some).toBeGreaterThanOrEqual(LEVELS.length / 2);
  });
  it('small and dark, never a door: at most 36 x 26 px', () => {
    for (const b of ['plains', 'jungle', 'desert', 'winter', 'volcano']) for (let v = 0; v < 6; v++) { const p = A.hollow(v, b); expect(p.w).toBeLessThanOrEqual(36); expect(p.h).toBeLessThanOrEqual(26); expect(edgeRun(p)).toBeLessThan(5); }
  });
  it('the eyes blink now and then and draw back for a while, the same on every machine', () => {
    const s = Array.from({ length: 2400 }, (_, i) => eyesAt(i * 0.025, 3.3));
    expect(s.some(e => e === null)).toBe(true);
    expect(s.some(e => e && !e.open)).toBe(true);
    expect(s.filter(e => e && e.open).length).toBeGreaterThan(s.length * 0.6);
    expect(eyesAt(12.34, 3.3)).toEqual(eyesAt(12.34, 3.3));
  });
});

describe('small animals', () => {
  it('a few per level, of the biome\'s kinds, on long free floor, frogs and crabs by the water, off the runner\'s run', () => {
    for (const { l, ds } of all) {
      const cs = ds.filter(d => CRITTERS[l.biome].includes(d.kind) && d.mount === 'floor');
      expect(cs.length, l.name).toBeLessThanOrEqual(2 + Math.floor(l.width * l.height / 1.5e6));
      for (const c of cs) {
        const at = `${l.name} ${c.kind} ${c.left}-${c.right}`;
        // a short range only on a wide floor; frogs and crabs keep to the 80 px by the water
        const short = c.right - c.left < (WATERY.has(c.kind) ? 79 : CRITTER_ROOM - 1);
        expect(floors(l).some(f => f.y === c.y && f.a + 20 <= c.left && f.b - 20 >= c.right && f.b - f.a >= Math.max(CRITTER_ROOM, WIDE_FLOOR * +short) && c.right - c.left >= CRITTER_SNUG - 1), `${at}: on a step`).toBe(true);
        for (const x of [c.left, c.right]) expect(clearOfPlay(l, x, c.y), `${at}: in play`).toBe(true);
        if (WATERY.has(c.kind)) expect(floors(l).some(f => f.y === c.y && shoreOf(l, f, c.left, c.right)), `${at}: away from the water`).toBe(true);
        for (const e of ds.filter(e => e.mount === 'floor' && e.y === c.y && camo(c.kind, l.biome).includes(e.kind))) expect(Math.abs(e.x - c.x), `${at}: lost against a ${e.kind}`).toBeGreaterThan((c.right - c.left) / 2 + 30);
        for (const r of ds.filter(d => d.kind === 'runner' && d.y === c.y)) expect(c.right <= r.left - 30 || c.left >= r.right + 30, `${at}: in the runner's run`).toBe(true);
      }
    }
  });
  it('every biome has its own, on the levels with free floor (most floors carry pads)', () => {
    expect(all.filter(({ l, ds }) => ds.some(d => CRITTERS[l.biome].includes(d.kind))).length).toBeGreaterThanOrEqual(16);
    expect(all.some(({ ds }) => ds.some(d => d.kind === 'crab')), 'a crab by some water').toBe(true);
    for (const b of ['plains', 'jungle', 'desert', 'winter', 'volcano'] as const) expect(all.some(({ l, ds }) => l.biome === b && ds.some(d => CRITTERS[b].includes(d.kind))), b).toBe(true);
  });
  it('never jump: on every level no animal moves more in a tick than its speed allows (each errand ends before the next)', () => {
    for (const { l, ds } of all) for (const d of ds.filter(d => d.kind in CRITTER)) for (let i = 0; i < (d.kind === 'bird' ? 1 + (d.v ?? 0) % 3 : 1); i++) {
      const seed = d.x * 0.011 + (d.v ?? 0) + i * 0.37, step = CRITTER[d.kind]!.speed / 60 + 1; // as decorLayer draws it; +1 for rounding
      let prev = critterAt(d.kind, d.left, d.right, 0, seed).x;
      let worst = 0, at = 0;
      for (let n = 1; n < 60 * 60; n++) { const x = critterAt(d.kind, d.left, d.right, n / 60, seed).x, j = Math.abs(x - prev); if (j > worst) { worst = j; at = n / 60; } prev = x; }
      expect(worst, `${l.name} ${d.kind} at ${at}`).toBeLessThanOrEqual(step);
    }
  });
  it('move within their range as a pure function of the clock, now going, now resting', () => {
    for (const k of ['frog', 'lizard', 'beetle', 'crab', 'hare', 'bird']) {
      const s = Array.from({ length: 1200 }, (_, i) => critterAt(k, 100, 260, i * 0.05, 1.7));
      expect(s.every(c => c.x >= 100 && c.x <= 260 && c.frame >= 0 && c.frame <= 3), k).toBe(true);
      expect(s.some(c => c.moving) && s.some(c => !c.moving), k).toBe(true);
      expect(critterAt(k, 100, 260, 7.7, 1.7)).toEqual(critterAt(k, 100, 260, 7.7, 1.7));
    }
  });
  it('small (never taken for a passenger or an obstacle) and drawn with a ragged outline, mirrored cleanly', () => {
    for (const b of ['plains', 'jungle', 'desert', 'winter', 'volcano']) for (const k of CRITTERS[b as 'plains']) for (let f = 0; f < 4; f++) {
      const p = A.critter(k, f, b), rows = [...Array(p.h).keys()].filter(y => [...Array(p.w).keys()].some(x => p.px[y * p.w + x]));
      expect(rows.length, `${k} ${f}`).toBeLessThanOrEqual(15);
      expect(edgeRun(p), `${k} ${f}`).toBeLessThan(5);
      expect(A.mirror(A.mirror(p))).toEqual(p);
    }
  });
});

describe('desert movers', () => {
  it('sand, tumbleweeds and dust devils never roam across the stone or the tree', () => {
    for (const { l, ds } of all) for (const d of ds.filter(d => ['sand', 'tumble', 'devil'].includes(d.kind) && d.mount === 'floor'))
      for (const [p, r] of [[l.stone, 80], [l.tree, 120]] as const) if (p && Math.abs(p.y - d.y) < 120)
        expect(d.right < p.x - r || d.left > p.x + r, `${l.name} ${d.kind} ${d.left}-${d.right} over ${p.x}`).toBe(true);
  });
});

describe('scared birds', () => {
  it('come back after a level restart: a flight from before the clock went back is forgotten', async () => {
    const { DecorLayer } = await import('../src/app/decorLayer');
    const layer = new DecorLayer(), bird = { kind: 'bird', x: 500, y: 300, left: 450, right: 550, v: 0, mount: 'floor' } as const;
    const world = (t: number, x: number) => ({ t, copters: [{ x, y: 300, dead: false }] }) as never;
    layer.flee(bird, world(40, 520));
    expect(layer.flight.has(bird)).toBe(true);
    layer.flee(bird, world(1, 2000)); // restarted, the copter far away
    expect(layer.flight.has(bird)).toBe(false);
  });
  it('never pop: they fade over the last half second going, and fade in flying home the same way (60 Hz, scared again on the way)', async () => {
    const { DecorLayer } = await import('../src/app/decorLayer');
    const { flightAt } = await import('../src/app/decorMotion');
    const layer = new DecorLayer(), bird = { kind: 'bird', x: 500, y: 300, left: 450, right: 550, v: 0, mount: 'floor' } as const;
    // the copter comes by at 0-1 s, is gone, comes back at 9.5 s (the birds on their way home, 8-10.5 s) and leaves at 10 s
    const copterX = (t: number) => (t < 1 || (t > 9.5 && t < 10) ? 520 : 3000);
    let prev = { x: 0, y: 0, a: 1 }, jump = 0, pop = 0, homeAt = -1;
    for (let n = 0; n < 40 * 60; n++) {
      const t = n / 60;
      layer.flee(bird, { t, copters: [{ x: copterX(t), y: 300, dead: false }] } as never);
      const fl = layer.flight.get(bird), f = fl ? flightAt(fl, t) : { dx: 0, dy: 0, alpha: 1 }, cur = f ? { x: f.dx, y: f.dy, a: f.alpha } : { x: prev.x, y: prev.y, a: 0 };
      if (cur.a > 0 && prev.a > 0) jump = Math.max(jump, Math.hypot(cur.x - prev.x, cur.y - prev.y));
      pop = Math.max(pop, Math.abs(cur.a - prev.a));
      if (n && !fl && homeAt < 0) homeAt = t;
      prev = cur;
    }
    expect(jump).toBeLessThan(6);
    expect(pop).toBeLessThanOrEqual(1 / 30 + 1e-9);
    expect(homeAt, "home and settled, after a second trip").toBeGreaterThan(19);
  });
});
