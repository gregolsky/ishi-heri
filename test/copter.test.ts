import { describe, expect, it } from 'vitest';
import { testLevel } from '../src/core/level';
import { fly, H, restY, seconds, T, W } from './helpers';

describe('copter flight', () => {
  it('Down unwinds: pulled down faster than a free fall, at no stamina cost, but no faster than terminal speed', () => {
    const free = fly({ y: 300 }, {}, 20).c, down = fly({ y: 300 }, { down: true }, 20).c;
    expect(down.vy).toBeGreaterThan(free.vy * 1.3);
    expect(down.stamina).toBe(free.stamina);
    expect(down.unwind).toBe(1);
    expect(fly({ y: -20000, vy: 0 }, { down: true }, seconds(8)).c.vy).toBeLessThanOrEqual(T.gravity / T.dragY + 1e-6);
  });
  it('unwinding into the ground still lands hard or crashes', () => {
    const { c, count } = fly({ y: restY - 300 }, { down: true }, seconds(3));
    expect(count('hardLanding') + count('crash')).toBeGreaterThan(0);
    expect(c.unwind).toBe(0);
  });
  it('pedalling climbs', () => expect(fly({ y: 500 }, { up: true }, 30).c.vy).toBeLessThan(0));
  it('pedalling while exhausted sinks', () => expect(fly({ y: 500, stamina: 0 }, { up: true }, 30).c.vy).toBeGreaterThan(0));
  it('pedalling tires the pilot', () => expect(fly({ y: 500 }, { up: true }, seconds(1)).c.stamina).toBeCloseTo(T.stamina.max - T.stamina.tire, 0));

  it('leaning right while pedalling flies right', () => {
    const { c } = fly({ y: 600 }, { up: true, right: true }, 40);
    expect(c.ang).toBeGreaterThan(30);
    expect(c.vx).toBeGreaterThan(0);
  });
  it('carries sideways momentum after the pilot releases the controls', () => {
    const start = { x: 1000, y: 200, vx: 300, vy: 0 };
    const half = fly(start, {}, seconds(0.5)).c;
    expect(half.vx).toBeGreaterThan(180);
    expect(half.x - start.x).toBeGreaterThan(100);
  });
  it('takes time to reverse horizontal travel after leaning the other way', () => {
    const right = fly({ x: 1000, y: 600 }, { up: true, right: true }, seconds(0.7)).c;
    expect(right.vx).toBeGreaterThan(100);
    const opposed = fly(right, { up: true, left: true }, seconds(0.3)).c;
    expect(opposed.ang).toBeLessThan(0);
    expect(opposed.vx).toBeGreaterThan(0); // nose points left, but the copter still drifts right
    expect(fly(opposed, { up: true, left: true }, seconds(0.8)).c.vx).toBeLessThan(0);
  });
  it('letting go of steering levels the copter', () => {
    const { c } = fly({ y: 600, ang: 35 }, { up: true }, 30);
    expect(c.ang).toBe(0);
  });
  it('the lean never passes the limit', () => expect(fly({ y: 400 }, { up: true, left: true }, 120).c.ang).toBe(-T.maxTilt));

  it('a load makes climbing slower', () => {
    const empty = fly({ y: 500 }, { up: true }, 30).c, loaded = fly({ y: 500, load: T.weight.heavy }, { up: true }, 30).c;
    expect(loaded.vy).toBeGreaterThan(empty.vy);
  });
});

/** Tall enough to fall to nearly terminal speed (gravity / dragY) before the floor. */
const deep = testLevel({ height: 3000, solids: [{ x: 0, y: 2900, w: 2000, h: 100 }] });

describe('landing and crashing', () => {
  it('a short drop lands softly', () => {
    const r = fly({ y: restY - 40 }, {}, seconds(1));
    expect(r.c.ground).toBe(true);
    expect(r.count('landed')).toBe(1);
    expect(r.c.y).toBe(restY);
  });
  // Only a fall at nearly terminal speed crashes; shorter drops are hard landings.
  it('a release from hover that falls about 360 px is a hard landing, not a crash', () => {
    const r = fly({ y: restY - 360 }, {}, seconds(3));
    expect(r.c.crashes).toBe(0);
    expect(r.count('hardLanding')).toBe(1);
  });
  it('a fall that reaches about terminal speed crashes', () => expect(fly({ y: 100 }, {}, seconds(8), deep).c.crashes).toBe(1));
  it('a medium drop is a hard landing: it bounces and costs stamina', () => {
    const speed = (T.softLanding + T.crashSpeed) / 2;
    const r = fly({ y: restY - 2, vy: speed }, {}, 1);
    expect(r.count('hardLanding')).toBe(1);
    expect(r.c.vy).toBeLessThan(0);
    expect(r.c.stamina).toBe(T.stamina.max - T.hardLandingStamina);
  });
  it('touching down leaned over is not a landing', () => {
    // Starts touching distance above the floor so this one tick reaches it.
    const r = fly({ y: restY - 0.5, vy: 60, ang: 30 }, { right: true }, 1);
    expect(r.c.vy).toBeLessThan(0); // it reached the floor and bounced
    expect(r.c.ground).toBe(false);
  });
  it('resting on the ground restores stamina', () => expect(fly({ y: restY, ground: true, stamina: 10 }, {}, seconds(1)).c.stamina).toBeCloseTo(10 + T.stamina.rest, 0));

  // Stamina rework (user, 2026-12-24): a long bar, but resting only gets a pilot back to a third of it; fruit does the rest.
  describe('stamina: a long bar that resting only partly refills', () => {
    it('a full bar lasts about 40 s of pedalling', () => expect(T.stamina.max / T.stamina.tire).toBeCloseTo(40, 0));
    it('resting refills slowly, up to restTo, about a third of the bar', () => {
      expect(T.stamina.restTo / T.stamina.max).toBeCloseTo(1 / 3, 1);
      expect(fly({ y: restY, ground: true, stamina: 0 }, {}, seconds(3)).c.stamina).toBeLessThan(T.stamina.restTo);
      expect(fly({ y: restY, ground: true, stamina: 0 }, {}, seconds(60)).c.stamina).toBeCloseTo(T.stamina.restTo, 5);
    });
    it('from empty to the notch in about 21 s (user, 2026-12-25: 10 % faster than the 23 s before)', () => {
      expect(fly({ y: restY, ground: true, stamina: 0 }, {}, seconds(20)).c.stamina).toBeLessThan(T.stamina.restTo);
      expect(fly({ y: restY, ground: true, stamina: 0 }, {}, seconds(21)).c.stamina).toBeCloseTo(T.stamina.restTo, 5);
    });
    it('resting never lowers a bar above restTo', () => expect(fly({ y: restY, ground: true, stamina: 80 }, {}, seconds(5)).c.stamina).toBe(80));
    it('floating refills only up to restTo too', () => expect(fly({ y: 700, stamina: 0 }, {}, seconds(120), testLevel({ water: [{ x: 0, y: 760, w: 2000, h: 140 }] })).c.stamina).toBeCloseTo(T.stamina.restTo, 0));
    // user, 2026-12-24 (variant A): the fruit has to pay for the fetch, so it fills the bar, and resting is slower
    it('a fruit fills the whole bar; resting back to restTo takes over 20 s', () => {
      expect(T.tree.fruitRefill).toBe(T.stamina.max);
      expect(T.stamina.restTo / T.stamina.rest).toBeGreaterThan(20);
    });
    it('a crashed copter comes back with what it had, or restTo if that was less: crashing is no way to a full bar', () => {
      const r = fly({ y: 500, dead: T.dt / 2, stamina: 10 }, {}, 1);
      expect(r.c.stamina).toBe(T.stamina.restTo);
      expect(fly({ y: 500, dead: T.dt / 2, stamina: 70 }, {}, 1).c.stamina).toBe(70);
    });
  });

  // Bug in the mockup: steering while parked leaned the copter past the landing limit, so it bounced
  // on its own skids every tick and lost stamina as if it had landed hard.
  it('bug: steering while parked neither leans nor costs stamina', () => {
    const r = fly({ y: restY, ground: true }, { right: true }, seconds(1));
    expect(r.c.ang).toBe(0);
    expect(r.count('hardLanding')).toBe(0);
    expect(r.c.ground).toBe(true);
    expect(r.c.stamina).toBe(T.stamina.max);
  });

  it('a gentle wall bump bounces off', () => {
    const lv = testLevel({ solids: [...testLevel().solids, { x: 1200, y: 0, w: 40, h: 900 }] });
    const r = fly({ x: 1200 - W / 2 - 5, y: 500, vx: T.wallCrashSpeed / 2 }, {}, 10, lv);
    expect(r.c.crashes).toBe(0);
    expect(r.c.vx).toBeLessThan(0);
  });
  it('a fast wall hit crashes', () => {
    const lv = testLevel({ solids: [...testLevel().solids, { x: 1200, y: 0, w: 40, h: 900 }] });
    expect(fly({ x: 1200 - W / 2 - 5, y: 500, vx: T.wallCrashSpeed * 1.2 }, {}, 10, lv).c.crashes).toBe(1);
  });
  // Decision: collision moves in sub-steps, so even the thinnest rock stops the fastest copter.
  it('the fastest copter cannot pass through the thinnest rock', () => {
    const lv = testLevel({ solids: [...testLevel().solids, { x: 1200, y: 0, w: T.minRock, h: 900 }] });
    const r = fly({ x: 1200 - W / 2 - 1, y: 500, vx: 5000 }, {}, 1, lv);
    expect(r.c.x).toBeLessThan(1200);
  });
  it('the level edges are walls', () => expect(fly({ x: W / 2 + 2, y: 500, vx: -100 }, {}, 10).c.x).toBeGreaterThanOrEqual(W / 2));
});

describe('respawn', () => {
  it('a crashed copter comes back at the start, rested and briefly protected', () => {
    const { c } = fly({ y: 100 }, {}, seconds(8) + seconds(T.respawnTime) + 2, deep);
    expect(c.dead).toBe(0);
    expect(c.stamina).toBeGreaterThan(T.stamina.max - 5);
    expect(c.crashes).toBe(1);
  });
});

describe('water and wind', () => {
  const lagoon = testLevel({ water: [{ x: 0, y: 760, w: 2000, h: 140 }] });
  it('a copter floats on water instead of sinking to the floor', () => {
    const { c } = fly({ y: 700 }, {}, seconds(5), lagoon);
    expect(c.y + H / 2).toBeLessThan(900);
    expect(c.crashes).toBe(0);
  });
  it('floating restores stamina, so water is never a dead end', () => expect(fly({ y: 700, stamina: 0 }, {}, seconds(10), lagoon).c.stamina).toBeGreaterThan(5));
  it('an updraft pushes the copter up', () => {
    const windy = testLevel({ wind: [{ area: { x: 0, y: 0, w: 2000, h: 900 }, ax: 0, ay: -T.gravity * 2 }] });
    expect(fly({ y: 500 }, {}, 30, windy).c.vy).toBeLessThan(0);
  });
  // Wind does not push a copter resting on the ground or a pad, only one in the air.
  const gale = testLevel({ wind: [{ area: { x: 0, y: 0, w: 2000, h: 900 }, ax: 300, ay: 0 }] });
  it('wind does not push a grounded copter', () => {
    const { c } = fly({ y: restY, ground: true }, {}, seconds(2), gale);
    expect(c.vx).toBe(0);
    expect(c.ground).toBe(true);
  });
  it('wind pushes the copter the moment it lifts off', () => expect(fly({ y: restY, ground: true }, { up: true }, 10, gale).c.vx).toBeGreaterThan(0));
});

// user, 2026-12-24: no standing on a skid tip. A copter whose middle is past the edge of the ground it touches slides off.
describe('an edge: the middle must be over the ground', () => {
  // an island 300 wide at y 600 over the floor (y 900)
  const island = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 800, y: 600, w: 300, h: 40 }] }), onTop = 600 - H / 2;
  const drop = (x: number, level = island, n = seconds(1.5)) => fly({ x, y: onTop - 3, vy: 40 }, {}, n, level);
  it('middle over the ground: it lands and rests as before', () => {
    const r = drop(1100 - 2); // just inside the right end
    expect(r.c).toMatchObject({ ground: true, y: onTop });
    expect(r.count('landed')).toBe(1);
  });
  it('middle past the edge: it slides off smoothly, tips toward the gap, never lands, rests or counts a hard landing, then falls clear', () => {
    const c = fly({ x: 1100 + 20, y: onTop - 3, vy: 40, stamina: 10 }, {}, 1, island).c;
    const seen: { ground: boolean; ang: number; vx: number; y: number }[] = [];
    const events: string[] = [];
    let r;
    for (let i = 0; i < seconds(2); i++) { r = fly(c, {}, 1, island); Object.assign(c, r.c); seen.push({ ground: c.ground, ang: c.ang, vx: c.vx, y: c.y }); if (c.y < onTop + 60) events.push(...r.events.map(e => e.type)); } // (the floor below is another landing)
    expect(seen.filter(s => s.y < onTop + 60).every(s => !s.ground)).toBe(true);
    expect(events.filter(e => ['landed', 'hardLanding', 'crash', 'perfectLanding'].includes(e))).toEqual([]);
    expect(Math.max(...seen.slice(0, 20).map(s => s.ang))).toBeGreaterThan(0); // leans toward the gap (right)
    expect(seen.slice(0, 20).every(s => s.vx >= 0)).toBe(true); // no trembling back and forth
    expect(c.y).toBeGreaterThan(onTop + 100); // fell clear of the island
    expect(c.stamina).toBeLessThanOrEqual(10); // no rest on the way
  });
  it('the same past the left edge, toward the left', () => {
    const r = drop(800 - 20, island, seconds(2));
    expect(r.c.y).toBeGreaterThan(onTop + 100);
    expect(r.c.x).toBeLessThan(800);
  });
  it('two adjoining rocks are one ground; a gap narrower than the copter with both skid ends on rock is landable', () => {
    const two = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 800, y: 600, w: 150, h: 40 }, { x: 950, y: 600, w: 150, h: 40 }] });
    expect(drop(950, two).c.ground).toBe(true);
    const gap = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 800, y: 600, w: 150, h: 40 }, { x: 990, y: 600, w: 150, h: 40 }] });
    expect(drop(970, gap).c.ground).toBe(true);
  });
  const onIsland = (r: ReturnType<typeof fly>) => r.events.filter(e => e.type === 'landed').length;
  it('a hard touch on a tip: one hard landing at most, then it slides off; never landed, never rested on the island', () => {
    const r = fly({ x: 1100 + 20, y: onTop - 6, vy: T.softLanding + 100, stamina: 50 }, {}, seconds(1.8), island);
    expect(r.count('hardLanding')).toBeLessThanOrEqual(1);
    expect(r.count('crash')).toBe(0);
    expect(onIsland(r)).toBe(0);
    expect(r.c.stamina).toBeLessThanOrEqual(50);
    expect(r.c.y).toBeGreaterThan(onTop + 50);
  });
  it('steering toward the ledge while tipping does not hold it there: it still slides off', () => {
    const r = fly({ x: 1100 + 20, y: onTop - 3, vy: 40, stamina: 50 }, { left: true }, seconds(1.5), island);
    expect(onIsland(r)).toBe(0);
    expect(r.c.y).toBeGreaterThan(onTop + 50);
  });
  it('pedalling toward the ledge from a tip: flying, so it tires and never rests or lands until its middle is over rock', () => {
    const r = fly({ x: 1100 + 20, y: onTop - 3, vy: 40, stamina: 50 }, { left: true, up: true }, seconds(0.3), island);
    expect(r.c.ground).toBe(false);
    expect(r.c.stamina).toBeLessThan(50);
  });
  it('wedged: a skid tip on a ledge and the other side against a wall stands (it has nowhere to slide)', () => {
    // a ledge end at x 1000 and a wall from x 1060: the 60 px gap between is narrower than the copter
    const notch = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 800, y: 600, w: 200, h: 40 }, { x: 1060, y: 0, w: 200, h: 900 }] });
    const r = drop(1060 - W / 2, notch);
    expect(r.c).toMatchObject({ ground: true, y: onTop, x: 1060 - W / 2 });
  });
  it('an island narrower than the copter holds it when its middle is over it', () => {
    const post = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 980, y: 600, w: 40, h: 40 }] });
    expect(drop(1000, post).c.ground).toBe(true);
    expect(drop(1035, post, seconds(2)).c.y).toBeGreaterThan(onTop + 100);
  });
});
