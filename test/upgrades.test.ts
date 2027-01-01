import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { caveByNumber, padCentre, testLevel, type Level } from '../src/core/level';
import { hooked } from '../src/core/hook';
import { breath } from '../src/core/overboard';
import { waitX } from '../src/core/passengers';
import { buy, EMPTY_PURSE, isGear, sell, SUPPLIES, tune, tuningOf, UPGRADES, type Gear } from '../src/core/upgrades';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { ICONS } from '../src/app/gearArt';
import { fly, H, input, restY, seconds, T } from './helpers';

const upgrade = (id: string) => UPGRADES.find(u => u.id === id)!;
const world = (gear: Gear = {}, level: Level = testLevel()) => { const w = newWorld(level, ['a'], T, [gear]); stepWorld(w, {}, hostSystems([])); return w; };
const run = (w: World, s: number) => { for (let i = 0; i < seconds(s); i++) stepWorld(w, {}, hostSystems([])); };
const park = (w: World, cave: number) => Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, cave), H), { ground: true, vx: 0, vy: 0 });

describe('the upgrade table', () => {
  // user, 2026-12-27: "we need to lower the prices in workshop by another 20%"; 2026-12-31: all 16 % up again (the caves
  // made 42 levels and a normal pilot could buy the whole workshop), upgrades to the nearest 4 nuggets, supplies to the nugget
  it('every price is 16 % above the table of 2026-12-27, everything together 1368', () => {
    const before: Record<string, number[]> = { pillows: [72], plates: [44, 84], frame: [20, 44, 76], rudder: [24, 56], pontoons: [32], seat: [140], cushions: [32, 64],
      pouch: [52], hook: [108], snorkel: [12, 32], sling: [24], chute: [40, 76], turbo: [64], whistle: [52], horn: [32] };
    expect(Object.fromEntries(UPGRADES.map(u => [u.id, u.prices]))).toEqual(Object.fromEntries(Object.entries(before).map(([id, ps]) => [id, ps.map(p => Math.round(p * 1.16 / 4) * 4)])));
    expect(Object.fromEntries(SUPPLIES.map(u => [u.id, u.prices]))).toEqual({ cake: [5], drum: [6], feather: [6] }); // 4, 5, 5 × 1.16
    expect(UPGRADES.flatMap(u => u.prices).reduce((a, b) => a + b, 0)).toBe(1368);
  });
  it('every step of every upgrade changes the tuning, is dearer than the last, and has an icon', () => {
    for (const u of UPGRADES) {
      u.prices.forEach((price, i) => {
        const alone = (n: number) => { const t = structuredClone(T); if (n) u.apply(t, n); return t; };
        expect(alone(i + 1), `${u.id} ${i + 1}`).not.toEqual(alone(i));
        expect(price).toBeGreaterThan(u.prices[i - 1] ?? 0);
      });
      expect(ICONS[u.id], u.id).toBeDefined();
    }
  });
  it('tuning a pilot\'s copy leaves the game\'s own table alone', () => {
    const before = JSON.stringify(T);
    tune(T, Object.fromEntries(UPGRADES.map(u => [u.id, u.prices.length])));
    expect(JSON.stringify(T)).toBe(before);
  });
  it('each pilot flies with their own', () => {
    const w = newWorld(testLevel(), ['a', 'b'], T, [{}, { seat: 1 }]);
    expect([tuningOf(w, 0).seats, tuningOf(w, 1).seats]).toEqual([1, 2]);
  });
  it('gear from outside: known ids and levels that exist only', () => {
    expect(isGear({})).toBe(true);
    expect(isGear({ hook: 1, frame: 3 })).toBe(true);
    for (const bad of [null, [], 'hook', { hook: 2 }, { hook: 0 }, { hook: 1.5 }, { hook: '1' }, { jetpack: 1 }, { toString: 1 }, JSON.parse('{"__proto__": 1}')]) expect(isGear(bad), JSON.stringify(bad)).toBe(false);
  });
});

describe('the counter', () => {
  const u = upgrade('frame');
  it('buys the next level for its price, not without the nuggets nor past the last', () => {
    expect(buy({ nuggets: u.prices[0]! - 1, gear: {} }, u)).toBeNull();
    expect(buy({ nuggets: u.prices[0]!, gear: {} }, u)).toEqual({ nuggets: 0, gear: { frame: 1 } });
    expect(buy({ nuggets: u.prices[0]! + 5, gear: {} }, u)).toEqual({ nuggets: 5, gear: { frame: 1 } });
    expect(buy({ nuggets: 9999, gear: { frame: u.prices.length } }, u)).toBeNull();
  });
  it('sells the top level back for what it cost', () => {
    expect(sell(EMPTY_PURSE, u)).toBeNull();
    expect(sell({ nuggets: 1, gear: { frame: 2, hook: 1 } }, u)).toEqual({ nuggets: 1 + u.prices[1]!, gear: { frame: 1, hook: 1 } });
    expect(sell({ nuggets: 0, gear: { frame: 1 } }, u)).toEqual({ nuggets: u.prices[0], gear: {} });
  });
});

describe('what the upgrades do', () => {
  const drop = (gear: Gear, vy: number) => fly({ y: restY - 2, vy, ground: false, plates: tune(T, gear).plates }, {}, 2, testLevel(), tune(T, gear));
  it('pillow skids: a hard landing is a landing, a crash is still a crash', () => {
    const hard = (T.softLanding + T.crashSpeed) / 2;
    expect(drop({}, hard).count('hardLanding')).toBe(1);
    expect(drop({ pillows: 1 }, hard)).toMatchObject({ c: { ground: true } });
    expect(drop({ pillows: 1 }, T.crashSpeed + 50).count('crash')).toBe(1);
  });
  it('bone bumpers: each takes one crash on the ground or a wall, then they are gone', () => {
    const r = drop({ plates: 1 }, T.crashSpeed + 50);
    expect(r.count('crash')).toBe(0);
    expect(r.c.plates).toBe(0);
    expect(drop({ plates: 1, pillows: 1 }, T.crashSpeed + 50).count('hardLanding')).toBe(1);
    const lv = testLevel({ solids: [...testLevel().solids, { x: 1200, y: 0, w: 60, h: 900 }] });
    const wall = (plates: number) => fly({ x: 1140, y: 400, vx: T.wallCrashSpeed + 80, plates }, {}, 2, lv);
    expect(wall(0).count('crash')).toBe(1);
    expect(wall(1)).toMatchObject({ c: { plates: 0, dead: 0 } });
    expect(wall(1).count('hardLanding')).toBe(1);
  });
  it('light frame: a second of pedalling takes less stamina', () => {
    const left = (gear: Gear) => fly({ y: 500 }, { up: true }, 60, testLevel(), tune(T, gear)).c.stamina;
    expect(left({ frame: 1 })).toBeGreaterThan(left({}));
  });
  it('wind rudder: a side wind pushes less, an updraft lifts as before (levels need it)', () => {
    const lv = testLevel({ wind: [{ area: { x: 0, y: 0, w: 2000, h: 900 }, ax: 300, ay: -300 }] });
    const plain = fly({ y: 500 }, {}, 30, lv).c, fitted = fly({ y: 500 }, {}, 30, lv, tune(T, { rudder: 2 })).c;
    expect(fitted.vx).toBeLessThan(plain.vx * 0.6);
    expect(fitted.vy).toBe(plain.vy);
  });
  it('fur cushions: riders lose goodwill slower, waiting passengers as fast as ever', () => {
    const lost = (gear: Gear) => {
      const w = world(gear), p = w.passengers[0]!, v0 = p.value;
      run(w, 1); const waiting = v0 - p.value;
      Object.assign(p, { state: 'riding', copter: 0 }); w.copters[0]!.y = 300; const v1 = p.value;
      run(w, 0.5);
      return [waiting, v1 - p.value] as const;
    };
    const [w0, r0] = lost({}), [w1, r1] = lost({ cushions: 1 });
    expect(w1).toBeCloseTo(w0);
    expect(r1).toBeCloseTo(r0 / 2);
  });
  it('reed snorkels: the best pair any pilot brought is what a swimmer breathes through', () => {
    expect(breath(newWorld(testLevel(), ['a', 'b'], T))).toBe(T.overboard.drown);
    expect(breath(newWorld(testLevel(), ['a', 'b'], T, [{}, { snorkel: 1 }]))).toBeGreaterThan(T.overboard.drown);
  });
});

describe('in the game', () => {
  it('each copter flies with its own pilot\'s upgrades', () => {
    const w = newWorld(testLevel(), ['a', 'b'], T, [{}, { pillows: 1, frame: 3 }]), hard = (T.softLanding + T.crashSpeed) / 2;
    const step = () => stepWorld(w, { 0: input({ up: true }), 1: input({ up: true }) }, hostSystems([0, 1]));
    w.copters.forEach((c, i) => Object.assign(c, { x: 600 + 400 * i, y: 400 }));
    for (let i = 0; i < 30; i++) step();
    expect(w.copters[1]!.stamina).toBeGreaterThan(w.copters[0]!.stamina);
    for (const c of w.copters) Object.assign(c, { y: restY - 2, vy: hard, ang: 0 });
    step();
    expect(w.events.filter(e => e.type === 'hardLanding')).toEqual([{ type: 'hardLanding', copter: 0 }]);
  });
});

describe('second seat', () => {
  const lv = testLevel({ caves: [{ n: 1, x: 100, w: 360, floor: 900 }, { n: 2, x: 800, w: 360, floor: 900 }, { n: 3, x: 1560, w: 360, floor: 900 }],
    fares: [{ from: 1, to: 3, weight: 'normal', at: 0 }, { from: 2, to: 3, weight: 'light', at: 0 }], beats: [0.1, 0.2] });
  const collect = (gear: Gear) => { const w = world(gear, lv); park(w, 1); run(w, 4); park(w, 2); run(w, 4); return w; };
  it('without it the second passenger stays on the pad', () => {
    expect(collect({}).passengers.map(p => p.state)).toEqual(['riding', 'waiting']);
  });
  it('with it both ride, both weigh, and both get out and pay at their cave', () => {
    const w = collect({ seat: 1 });
    expect(w.passengers.map(p => p.state)).toEqual(['riding', 'riding']);
    expect(w.copters[0]!.load).toBeCloseTo(T.weight.normal + T.weight.light);
    park(w, 3); run(w, 3);
    expect(w.delivered).toBe(2);
  });
  it('a second passenger comes only once the last one is off the copter', () => {
    const w = world({ seat: 1 }, lv), p = w.passengers[0]!;
    Object.assign(p, { state: 'hopOut', copter: 0, back: 99 }); park(w, 2); run(w, 2);
    expect(w.passengers[1]!.state).toBe('waiting');
  });
  it('a hard landing upsets both', () => {
    const w = collect({ seat: 1 });
    w.copters[0]!.y = 500;
    stepWorld(w, {}, [v => { v.events.push({ type: 'hardLanding', copter: 0 }); }, ...hostSystems([])]);
    expect(w.passengers.every(p => (p.rough ?? 0) > 0)).toBe(true);
  });
});

describe('hook line', () => {
  /** Hovering with the skids `gap` px over the waiting passenger's head. */
  const hover = (gear: Gear, gap: number, over: object = {}) => {
    const w = world(gear), p = w.passengers[0]!;
    Object.assign(w.copters[0]!, { x: waitX(w, 1), y: p.y - T.overboard.body.h - gap - H / 2, vx: 0, vy: 0, ground: false }, over);
    run(w, 0.5);
    return w;
  };
  it('pulls a waiting passenger up without landing', () => {
    expect(hover({ hook: 1 }, 50).passengers[0]).toMatchObject({ state: 'riding', copter: 0 });
  });
  it('not without the hook, out of reach, or rushing past', () => {
    expect(hover({}, 50).passengers[0]!.state).toBe('waiting');
    expect(hover({ hook: 1 }, 200).passengers[0]!.state).toBe('waiting');
    expect(hover({ hook: 1 }, 50, { vx: 300 }).passengers[0]!.state).toBe('waiting');
  });
  it('not from a parked copter or a wreck', () => {
    // on a ledge at the right height, beside the passenger
    for (const over of [{ ground: true }, { dead: 5 }]) {
      const w = world({ hook: 1 }), p = w.passengers[0]!, c = Object.assign(w.copters[0]!, { x: p.x, y: p.y - T.overboard.body.h - 50 - H / 2, vx: 0, vy: 0, ground: false });
      expect(hooked(w, p, c)).toBe(true);
      expect(hooked(w, p, Object.assign(c, over)), JSON.stringify(over)).toBe(false);
    }
  });
  it('bug: not through rock', () => {
    const w = world({ hook: 1 }), p = w.passengers[0]!, c = Object.assign(w.copters[0]!, { x: p.x - 20, y: p.y - T.overboard.body.h - 60 - H / 2, vx: 0, vy: 0, ground: false });
    const roof = (x: number) => { w.level.solids.push({ x, y: p.y - T.overboard.body.h - 40, w: 100, h: 20 }); const r = hooked(w, p, c); w.level.solids.pop(); return r; };
    expect(roof(p.x - 50)).toBe(false);
    expect(roof(p.x - 5)).toBe(false); // only over the passenger
    expect(roof(p.x + 5)).toBe(true); // clear of the line
  });
  it('a full copter leaves them there', () => {
    const w = world({ hook: 1 }), p = w.passengers[0]!;
    w.passengers.push({ ...p, id: 99, state: 'riding', copter: 0 });
    Object.assign(w.copters[0]!, { x: p.x, y: p.y - T.overboard.body.h - 50 - H / 2, ground: false });
    run(w, 0.5);
    expect(p.state).toBe('waiting');
  });
  it('pulls a swimmer out of the water, for half the fare', () => {
    const w = world({ hook: 1 }, testLevel({ water: [{ x: 600, y: 800, w: 800, h: 100 }] })), p = w.passengers[0]!;
    Object.assign(p, { state: 'swimming', x: 1000, y: 800, air: 8 });
    Object.assign(w.copters[0]!, { x: 1000, y: 800 - T.overboard.body.h - 50 - H / 2, ground: false });
    run(w, 0.5);
    expect(p).toMatchObject({ state: 'riding', rescued: true });
    expect(w.stats.rescued).toBe(1);
  });
});
