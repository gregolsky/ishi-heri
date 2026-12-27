import { describe, expect, it } from 'vitest';
import doc from '../docs/LEVELS-v2.md?raw';
import { LEVELS } from '../src/level/levels';
import { hostSystems } from '../src/core/game';
import { overlaps } from '../src/core/geom';
import { testLevel, type Level } from '../src/core/level';
import { boxAt } from '../src/core/geom';
import { waitX } from '../src/core/passengers';
import { riseEnd, rumbling, RISE_WARN, surfaceAt, waterNow, type WaterBody } from '../src/core/water';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { snapshotOf } from '../src/net/protocol';
import { validateLevel } from '../src/level/validate';
import { H, seconds, T, W } from './helpers';

/**
 * A basin between two high shelves (caves 2 and 3 on 400) with a low ledge inside it (cave 1 on 700). Its water starts
 * at 800 and, after 2 s, rises 50 px/s to 500: cave 1 floods 4 s in.
 */
const RISE = { to: 500, speed: 50, delay: 2 };
const basin = (over: Partial<Level> = {}): Level => testLevel({
  width: 2000, height: 1000,
  solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 0, y: 400, w: 600, h: 500 }, { x: 1400, y: 400, w: 600, h: 500 }, { x: 600, y: 700, w: 400, h: 200 }],
  caves: [{ n: 1, x: 620, w: 360, floor: 700 }, { n: 2, x: 100, w: 360, floor: 400 }, { n: 3, x: 1560, w: 360, floor: 400 }],
  water: [{ x: 600, y: 800, w: 800, h: 100, rise: RISE }], start: { x: 1740, y: 349 },
  fares: [{ from: 2, to: 3, weight: 'normal' }], beats: [0.1],
  ...over,
});
/** The basin with a low roof over its right part, its underside at 480: the risen water leaves 20 px under it. */
const roofed = (): Level => { const lv = basin(); lv.solids.push({ x: 1100, y: 440, w: 300, h: 40 }); return lv; };
const world = (lv: Level, t = T) => newWorld(lv, ['hero-b'], t);
/** No notice: passengers come out of, and go to, any cave not yet under water (to watch the flood itself). */
const LATE = { ...T, fare: { ...T.fare, floodNotice: 0 } };
const run = (w: World, ticks: number, each?: () => void) => {
  const seen: string[] = [];
  for (let i = 0; i < ticks; i++) { each?.(); stepWorld(w, {}, hostSystems([0])); seen.push(...w.events.map(e => e.type)); }
  return seen;
};
/** Keeps copter 0 out of the way, hovering high over the right shelf. */
const park = (w: World) => () => Object.assign(w.copters[0]!, { x: 1740, y: 200, vx: 0, vy: 0 });

describe('rising water', () => {
  const body = basin().water[0]!;
  it('rises at riseSpeed after riseDelay and stops at riseTo; water without them stays put', () => {
    expect([0, 2, 3, 5, 100].map(t => surfaceAt(body, t))).toEqual([800, 800, 750, 650, 500]);
    expect(riseEnd(body)).toBe(8);
    const still: WaterBody = { x: 0, y: 800, w: 100, h: 100 };
    expect(surfaceAt(still, 100)).toBe(800);
    expect(waterNow(testLevel({ water: [still] }), 50)[0]).toBe(still);
    expect(waterNow(basin(), 5)[0]).toEqual({ x: 600, y: 650, w: 800, h: 250 }); // same bed, deeper
  });

  it('the world clock drives it, so the guest (who gets the clock in each snapshot) sees the same surface', () => {
    const w = world(basin());
    run(w, seconds(3));
    expect(waterNow(w.level, w.t)[0]!.y).toBeCloseTo(750, 0);
    const s = snapshotOf(w, 0, 0, []);
    expect(waterNow(w.level, s.t)).toEqual(waterNow(w.level, w.t));
  });

  it('rumbles for RISE_WARN s before it rises', () => {
    expect(rumbling(basin(), 2 - RISE_WARN - 0.1)).toHaveLength(0);
    expect(rumbling(basin(), 1)).toHaveLength(1);
    expect(rumbling(basin(), 2.5)).toHaveLength(0);
  });

  it('lifts a copter floating on it, and under a roof only as far as the roof (never into rock, no crash)', () => {
    for (const [lv, x] of [[basin(), 1250], [roofed(), 1250]] as const) {
      const w = world(lv), c = w.copters[0]!;
      Object.assign(c, { x, y: 800 - H / 2 + 20, vx: 0, vy: 0 });
      const seen = run(w, seconds(12));
      expect(seen).not.toContain('crash');
      expect(lv.solids.some(s => overlaps(boxAt(c, W, H), s))).toBe(false);
      if (lv.solids.length === 4) expect(c.y + H / 2).toBeGreaterThan(500); // afloat on the risen surface
      if (lv.solids.length === 4) expect(c.y - H / 2).toBeLessThan(500);
      else expect(c.y - H / 2).toBeGreaterThanOrEqual(480 - 1e-6); // pressed under the roof, not through it
    }
  });

  it('a flooded pad turns its waiting passenger into a swimmer, who can be rescued', () => {
    const w = world(basin({ fares: [{ from: 1, to: 2, weight: 'normal' }] }), LATE);
    run(w, seconds(4.5), park(w));
    const p = w.passengers[0]!;
    expect(p.state).toBe('swimming');
    expect(p.y).toBeCloseTo(surfaceAt(w.level.water[0]!, w.t), 0);
    const c = w.copters[0]!;
    const seen = run(w, seconds(4), () => Object.assign(c, { x: waitX(w, 1) - 150, y: surfaceAt(w.level.water[0]!, w.t) - H / 2 + 20, vx: 0, vy: 0 }));
    expect(seen).toContain('passengerRescued');
  });

  it('a flooded cave sends nobody out and nobody is taken to it: the nearest dry cave stands in, so no fare is lost', () => {
    const fares = [{ from: 2, to: 3, weight: 'normal' as const, at: 0 }, { from: 1, to: 3, weight: 'normal' as const, at: 6 }, { from: 3, to: 1, weight: 'normal' as const, at: 6 }];
    const w = world(basin({ fares, beats: [0.1, 0.1, 0.1], maxWaiting: 3 }), LATE);
    run(w, 1);
    Object.assign(w.passengers[0]!, { state: 'riding', copter: 0 }); // the copter is busy, and cave 2's pad free
    run(w, seconds(6.5), park(w));
    expect(w.nextFare).toBe(3);
    expect(w.skipped).toBe(0);
    expect(w.passengers.some(p => p.from === 1)).toBe(false);
    expect(w.passengers.filter(p => p.from === 3).map(p => p.to)).toEqual([2]); // cave 1 is under water
    expect(w.passengers.filter(p => p.from === 2).map(p => p.to)).toEqual([3, 3]); // out of the nearest dry cave to cave 1, on to cave 3 as booked
  });

  describe('fair warning: rising water reaches a door sooner than fare.floodNotice', () => {
    it('nobody comes out of it: the nearest cave that stays dry sends them instead', () => {
      const w = world(basin({ fares: [{ from: 1, to: 3, weight: 'normal' }] })); // cave 1 floods 4 s in, well within the notice
      run(w, 1);
      expect(w.passengers.map(p => [p.from, p.to])).toEqual([[2, 3]]);
      expect(w.skipped).toBe(0);
    });
    it('nobody is booked to it either', () => {
      const w = world(basin({ fares: [{ from: 3, to: 1, weight: 'normal' }] }));
      run(w, 1);
      expect(w.passengers.map(p => [p.from, p.to])).toEqual([[3, 2]]);
    });
    it('a door the water reaches later than the notice is used as booked', () => {
      const w = world(basin({ fares: [{ from: 1, to: 3, weight: 'normal' }] }), { ...T, fare: { ...T.fare, floodNotice: 3 } });
      run(w, 1);
      expect(w.passengers.map(p => [p.from, p.to])).toEqual([[1, 3]]);
    });
  });

  it('a rider bound for a cave that floods is taken to the nearest dry cave instead', () => {
    const w = world(basin({ fares: [{ from: 3, to: 1, weight: 'normal' }] }));
    run(w, 1);
    Object.assign(w.passengers[0]!, { state: 'riding', copter: 0 });
    run(w, seconds(5), park(w));
    expect(w.passengers[0]!.to).toBe(2);
  });

  it('nobody is taken back to the cave they came from, though it is the nearest dry one', () => {
    const w = world(basin({ fares: [{ from: 2, to: 1, weight: 'normal' }] })); run(w, 1);
    Object.assign(w.passengers[0]!, { state: 'riding', copter: 0 }); run(w, seconds(5), park(w)); expect(w.passengers[0]!.to).toBe(3);
    const late = world(basin({ fares: [{ from: 3, to: 2, weight: 'normal', at: 0 }, { from: 2, to: 1, weight: 'normal', at: 6 }], beats: [0.1, 0.1], maxWaiting: 3 }));
    run(late, seconds(6.5), park(late)); expect(late.passengers.find(p => p.from === 2)!.to).toBe(3);
  });
  it('a swimmer under a closing roof swims out to where a copter can reach them', () => {
    const w = world(roofed());
    run(w, 1);
    w.passengers = [{ id: 50, from: 3, to: 2, weight: 'normal', state: 'swimming', copter: null, x: 1300, y: 800, vx: 0, vy: 0, air: 30, value: 100, back: 0 }];
    run(w, seconds(14), park(w));
    const p = w.passengers.find(q => q.id === 50)!;
    expect(p.x).toBeLessThan(1100);
    expect(p.y).toBe(500);
  });

  describe('validation', () => {
    it('accepts the basin and the roofed basin', () => {
      expect(validateLevel(basin(), T).filter(m => /rise|cut off|riseTo/.test(m))).toEqual([]);
      expect(validateLevel(roofed(), T).filter(m => /rise|cut off|riseTo/.test(m))).toEqual([]);
    });
    it('rejects water rising into a pocket a copter could be caught in (a cavern sealed by the water)', () => {
      // a wider basin with a chamber on its right: a roof with a lip hanging to 600, so its air seals once the water passes ~670
      const cavern = (lip: boolean) => basin({ width: 2400,
        solids: [{ x: 0, y: 900, w: 2400, h: 100 }, { x: 0, y: 400, w: 600, h: 500 }, { x: 1800, y: 400, w: 600, h: 500 }, { x: 600, y: 700, w: 400, h: 200 },
          { x: 1300, y: 440, w: 500, h: 40 }, ...(lip ? [{ x: 1300, y: 440, w: 40, h: 160 }] : [])],
        caves: [{ n: 1, x: 620, w: 360, floor: 700 }, { n: 2, x: 100, w: 360, floor: 400 }, { n: 3, x: 1960, w: 360, floor: 400 }],
        water: [{ x: 600, y: 800, w: 1200, h: 100, rise: RISE }], start: { x: 2140, y: 349 } });
      expect(validateLevel(cavern(true), T).find(m => /cut off/.test(m))).toMatch(/a copter at 1[3-7]\d0,\d+ is cut off/);
      expect(validateLevel(cavern(false), T).filter(m => /cut off/.test(m))).toEqual([]);
    });
    it('bug: a rider could be shut in when every other cave flooded: two caves must stay dry', () => {
      const lv = basin(); lv.caves = lv.caves.filter(c => c.n < 3); // cave 1 floods, only cave 2 is left
      expect(validateLevel(lv, T)).toContain('rising water: 1 caves stay dry, riders need 2');
    });
    it('rejects riseTo without room for a floating copter under the ceiling, or a rise that goes nowhere', () => {
      expect(validateLevel(basin({ water: [{ x: 600, y: 800, w: 800, h: 100, rise: { to: 90, speed: 50, delay: 2 } }] }), T).some(m => /riseTo/.test(m))).toBe(true);
      expect(validateLevel(basin({ water: [{ x: 600, y: 800, w: 800, h: 100, rise: { to: 850, speed: 50, delay: 2 } }] }), T).some(m => /riseTo/.test(m))).toBe(true);
      expect(validateLevel(basin({ water: [{ x: 600, y: 800, w: 800, h: 100, rise: { to: 500, speed: 0, delay: 2 } }] }), T).some(m => /riseSpeed/.test(m))).toBe(true);
    });
  });
});

describe('rising water: the rescue rule on the way up', () => {
  it('a slab half way up with only a narrow gap leaves no open surface while the water is under it', () => {
    const lv = basin();
    lv.solids.push({ x: 600, y: 600, w: 300, h: 40 }, { x: 1100, y: 600, w: 300, h: 40 }); // gap 900..1100: narrower than a floating copter's spot
    expect(validateLevel(lv, T).join('\n')).toMatch(/water at 600,800: at \d+ \(t \d+ s\) it leaves no reachable open surface/);
  });
  it('the plain basin keeps an open surface all the way up', () =>
    expect(validateLevel(basin(), T).filter(m => /on the way|\(t \d+ s\)/.test(m))).toEqual([]));
});

// review, 2026-12-26: a comment mid-chain in make-levels dropped Sealed Grotto's .rise() without any test noticing
describe('every level the design gives rising water really has it (docs/LEVELS-v2.md)', () => {
  const rows = [...doc.matchAll(/^\| \d+ \| ([^|]+?) \|.*\(rises (\d+)->(\d+) @([\d.]+)\/s after (\d+)s\)/gm)];
  it('the design names some', () => expect(rows.length).toBeGreaterThanOrEqual(5));
  it.each(rows.map(r => [r[1]!, +r[2]!, +r[3]!, +r[4]!, +r[5]!] as const))('%s rises %i -> %i', (name, from, to, speed, delay) => {
    const lv = LEVELS.find(l => l.name === name)!;
    expect(lv, name).toBeDefined();
    expect(lv.water.some(w => w.y === from && w.rise?.to === to && w.rise.speed === speed && w.rise.delay === delay)).toBe(true);
  });
});
