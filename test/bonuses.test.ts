import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { testLevel, type Level } from '../src/core/level';
import { payment } from '../src/core/fare';
import { allSteps, buy, fitted, isGear, levelOf, sell, SHELVES, stepsOf, tune, tuningOf, UPGRADES, type Gear, type Purse } from '../src/core/upgrades';
import { newWorld, stepWorld } from '../src/core/world';
import { LEVELS } from '../src/level/levels';
import { validateLevel } from '../src/level/validate';
import { decode, fromWire, gearOf, PROTOCOL, snapshotOf, wireGear } from '../src/net/protocol';
import { GuestSession, HostSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { flyLevel } from './autopilot';
import { course, fly, H, input, restY, seconds, T } from './helpers';

// user, 2026-12-27: nothing is ever locked; a small bonus for keeping to one way to fly
const [host, nut, legs] = SHELVES as [typeof SHELVES[0], typeof SHELVES[0], typeof SHELVES[0]];
const all = (s: typeof host): Gear => Object.fromEntries(s.items.map(id => [id, UPGRADES.find(u => u.id === id)!.prices.length]));
const EVERYTHING: Gear = Object.assign({}, ...SHELVES.map(all));

describe('steps and bonuses', () => {
  it('9, 6 and 7 steps; a bonus at 3 and at the last', () => {
    expect(SHELVES.map(s => [s.name, allSteps(s), s.bonuses.map(b => b.at)])).toEqual([['Good host', 9, [3, 9]], ['Tough nut', 6, [3, 6]], ['Strong legs', 7, [3, 7]]]);
  });
  it('each changes its one number at its mark and not a step sooner; other shelves\' steps do not count', () => {
    const t = (g: Gear) => tune(T, g), near = (g: Gear, id: string): Gear => { const { [id]: n, ...rest } = g; return n! > 1 ? { ...rest, [id]: n! - 1 } : rest; };
    expect([t({ cushions: 1, snorkel: 1, chute: 1 }).fare.tip, t({ cushions: 2 }).fare.tip, t({ cushions: 2, frame: 3 }).fare.tip]).toEqual([T.fare.tip + 1, T.fare.tip, T.fare.tip]);
    expect([t(all(host)).fare.waitPatience, t(near(all(host), 'chute')).fare.waitPatience]).toEqual([1.2, 1]);
    expect([t({ plates: 2, sling: 1 }).respawnTime, t({ plates: 2 }).respawnTime]).toEqual([0.5, T.respawnTime]);
    expect([t(all(nut)).plates, t(near(all(nut), 'horn')).plates]).toEqual([3, 2]);
    expect(t({ frame: 3 }).stamina.rest).toBeCloseTo(T.stamina.rest * 1.2); expect(t({ frame: 2 }).stamina.rest).toBe(T.stamina.rest);
    expect(t(all(legs)).dragX).toBeCloseTo(T.dragX * 0.92); expect(t(near(all(legs), 'turbo')).dragX).toBe(T.dragX);
  });
  it('selling below the mark ends it; gear bought before there were bonuses counts at once', () => {
    const u = UPGRADES.find(u => u.id === 'frame')!, p: Purse = { nuggets: 76, gear: { frame: 2 } }, three = buy(p, u)!;
    expect(tune(T, fitted(three)).stamina.rest).toBeGreaterThan(T.stamina.rest);
    expect(tune(T, fitted(sell(three, u)!)).stamina.rest).toBe(T.stamina.rest);
  });
  it('an active item owned but not in use still counts, and still does nothing', () => {
    const g = fitted({ nuggets: 0, gear: EVERYTHING, active: 'horn' });
    expect([g.horn, g.whistle, g.turbo]).toEqual([1, 0, 0]);
    expect(SHELVES.map(s => stepsOf(g, s) === allSteps(s))).toEqual([true, true, true]);
    expect(tune(T, g).active!.id).toBe('horn');
  });
  it('in a race no gear counts, so no bonus does', () => expect(tuningOf(newWorld(course(), ['hero-b'], T, [EVERYTHING]), 0).dragX).toBe(T.dragX));
});

describe('what the bonuses do', () => {
  it('perfect rides: one nugget more, only on top of a tip', () => {
    const T3 = tune(T, { cushions: 2, snorkel: 1 }), at = (o: object, t: typeof T) => payment({ value: 80, ...o }, t).total;
    expect(at({ soft: true }, T3) - at({ soft: true }, T)).toBe(1);
    expect(at({}, T3)).toBe(at({}, T));
  });
  it('the copter\'s own pilot is paid it, not the other one', () => {
    const paid = (id: number) => {
      const w = newWorld(testLevel(), ['a', 'b'], T, [{ cushions: 2, snorkel: 1 }, {}]), cave = w.level.caves[1]!;
      stepWorld(w, {}, hostSystems([])); Object.assign(w.passengers[0]!, { state: 'riding', copter: id, soft: true, to: cave.n });
      w.copters.forEach(c => Object.assign(c, c.id === id ? { x: cave.x + cave.w / 3, y: cave.floor - H / 2, ground: true } : { x: 900, y: 300 }));
      for (let i = 0; i < seconds(2) && !w.delivered; i++) stepWorld(w, {}, hostSystems([]));
      return w.stats.pilots.find(p => p.id === id)!.tips;
    };
    expect([paid(0), paid(1)]).toEqual([T.fare.tip + 1, T.fare.tip]);
  });
  it('everyone waits longer whoever of the two brought it, and a drum adds to it', () => {
    const lost = (gears: Gear[]) => { const w = newWorld(testLevel(), ['a', 'b'], T, gears); for (let i = 0; i < seconds(6); i++) stepWorld(w, {}, hostSystems([])); return T.fare.start - w.passengers[0]!.value; };
    const plain = lost([{}, {}]);
    expect(plain).toBeGreaterThan(5);
    expect(lost([all(host), {}])).toBeCloseTo(plain / 1.2); expect(lost([{}, all(host)])).toBeCloseTo(plain / 1.2); expect(lost([all(host), all(host)])).toBeCloseTo(plain / 1.2);
    expect(lost([all(host), { drum: 1 }])).toBeCloseTo(plain / 1.8);
  });
  it('back in the air in half the time after a crash, and at the last step the third crash still does not count', () => {
    const drop = (t: typeof T, plates: number, ticks: number) => fly({ y: restY - 2, vy: T.crashSpeed + 50, ground: false, plates }, {}, ticks, testLevel(), t);
    expect(drop(tune(T, { plates: 2, sling: 1 }), 0, seconds(0.6)).c.dead).toBe(0); expect(drop(T, 0, seconds(0.6)).c.dead).toBeGreaterThan(0);
    const c = newWorld(testLevel(), ['a'], T, [all(nut)]).copters[0]!; expect(c.plates).toBe(3);
    expect(drop(tune(T, all(nut)), 1, 2)).toMatchObject({ c: { plates: 0, crashes: 0 } });
  });
  it('flies up to 9 % faster sideways; up, down and landing are as before', () => {
    const fast = { ...T, dragX: tune(T, all(legs)).dragX }, wide = testLevel({ width: 5760, solids: [{ x: 0, y: 900, w: 5760, h: 40 }] });
    const top = (t: typeof T) => fly({ x: 200, y: 300, stamina: 100 }, { up: true, right: true }, seconds(4), { ...wide, height: 900 } as Level, t).c.vx;
    expect(top(fast) / top(T)).toBeGreaterThan(1.05); expect(top(fast) / top(T)).toBeLessThan(1.09);
    const fall = (t: typeof T) => fly({ y: 100 }, {}, 60, testLevel(), t).c.vy;
    expect(fall(fast)).toBe(fall(T)); expect([fast.softLanding, fast.crashSpeed, fast.dragY]).toEqual([T.softLanding, T.crashSpeed, T.dragY]);
  });
});

describe('levels with every bonus', () => {
  it('the rules for pads, passages, rescue and weather hold for a copter with everything', () => {
    const TT = tune(T, EVERYTHING);
    for (const l of LEVELS) expect(validateLevel(l, TT), l.name).toEqual([]);
  }, 60_000);
  it('the faster copter clears every level without a crash', () => {
    const fast = { ...T, dragX: tune(T, all(legs)).dragX };
    for (const l of LEVELS) { const r = flyLevel(l, fast, 300); expect([r.done, r.crashes], l.name).toEqual([true, []]); }
  }, 120_000);
});

describe('online', () => {
  const lv = testLevel(), gear = fitted({ nuggets: 0, gear: EVERYTHING, active: 'horn' });
  it('host and guest work out the same tuning for both copters', () => {
    const [a, b] = memoryPair(), h = new HostSession([lv, lv], 'hero-b', T, a, 0, { frame: 3, cake: 1 }), g = new GuestSession([lv, lv], 'heroine-c', T, b, gear);
    h.skipIntro(); a.connect(); a.flush(); b.flush(); a.flush();
    for (let i = 0; i < 6; i++) { h.tick(input()); g.tick(input()); a.flush(); b.flush(); }
    for (const id of [0, 1]) expect(tuningOf(g.world, id)).toEqual(tuningOf(h.world, id));
    expect(tuningOf(h.world, 1)).toMatchObject({ plates: 3, fare: { tip: T.fare.tip + 1, waitPatience: 1.2 } });
    expect(SHELVES.every(s => stepsOf(h.world.gear[1]!, s) === allSteps(s))).toBe(true); // both see all three badges
  });
  it('active items at home go beside the gear, where an older build ignores them', () => {
    const wire = wireGear(gear);
    expect(isGear(wire.gear)).toBe(true); expect(Object.keys(wire.gear)).not.toContain('turbo');
    expect(wire.spare!.sort()).toEqual(['turbo', 'whistle']); expect(fromWire(wire)).toEqual(gear);
    expect(PROTOCOL).toBe(6);
    const w = newWorld(lv, ['a', 'b'], T, [{ frame: 1 }, gear]), s = snapshotOf(w, 0, 0, []);
    expect(decode({ t: 'snap', s })).not.toBeNull(); expect(gearOf(s)).toEqual(w.gear);
  });
  it('what a peer sends is checked: active items only, each once; one in use cannot be sent home', () => {
    const hello = (spare: unknown) => decode({ t: 'hello', v: PROTOCOL, pilot: 'hero-b', gear: { horn: 1 }, spare });
    expect(hello(['turbo', 'whistle'])).not.toBeNull();
    for (const bad of [['hook'], ['turbo', 'turbo'], ['jet'], 'turbo', [1]]) expect(hello(bad), JSON.stringify(bad)).toBeNull();
    expect(levelOf(fromWire({ gear: { horn: 1 }, spare: ['horn'] }), 'horn')).toBe(1);
  });
});
