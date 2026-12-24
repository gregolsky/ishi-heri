import { describe, expect, it } from 'vitest';
import type { PilotInput } from '../src/core/copter';
import { believed, COUNTDOWN, gateAt, LAST, legDir, lapOf, passes, raceClock, placeOf, raceSystems, standings } from '../src/core/race';
import { pteroAt } from '../src/core/ptero';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { course, H, input, seconds, T } from './helpers';
import { restNotch } from '../src/app/debugRender';

const world = (level = course(), n = 1) => newWorld(level, ['a', 'b'].slice(0, n), T);
const run = (w: World, n: number, ...inp: Partial<PilotInput>[]) => { const sys = raceSystems(w.copters.map(c => c.id)); for (let i = 0; i < n; i++) stepWorld(w, Object.fromEntries(w.copters.map((c, k) => [c.id, input(inp[k])])), sys); };
/** A world past "go". */
const flying = (level = course(), n = 1) => { const w = world(level, n); run(w, seconds(COUNTDOWN) + 1); return w; };
/** Hangs copter k at x for a tick. */
const put = (w: World, x: number, k = 0, y = 500) => { Object.assign(w.copters[k]!, { x, y, vx: 0, vy: 0, ground: false, dead: 0 }); run(w, 1); };

describe('the way round', () => {
  const race = course().race!;
  it('out through every gate and back, each turn gate once, for each lap; the first gate is the finish', () => {
    expect(passes(race)).toBe(9);
    expect(Array.from({ length: 9 }, (_, k) => race.gates.indexOf(gateAt(race, k)!))).toEqual([0, 1, 2, 1, 0, 1, 2, 1, 0]);
    expect(gateAt(race, 9)).toBeUndefined();
  });
  it('the leg points right on the way out and left on the way back', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => legDir(race, k))).toEqual([1, 1, 1, -1, -1, 1, 1, -1, -1]);
  });
  it('laps are counted from 1; past the finish it is still the last', () => {
    expect([0, 1, 4, 5, 8, 9].map(k => lapOf(race, k))).toEqual([1, 1, 1, 2, 2, 2]);
  });
});

describe('the start', () => {
  it('until "go" both stand on their own starts, whatever they press', () => {
    const w = world(course(), 2);
    run(w, seconds(COUNTDOWN) - 1, { up: true, right: true }, { up: true, left: true });
    expect(w.copters.map(c => [c.x, c.y, c.ground, c.stamina])).toEqual([[200, 850, true, 100], [200, 650, true, 100]]);
    expect(raceClock(w)).toBeLessThan(0);
    run(w, 60, { up: true, right: true });
    expect(w.copters[0]!.x).toBeGreaterThan(250);
  });
  it('workshop upgrades stay at home', () => {
    const w = newWorld(course(), ['a'], T, [{ plates: 1, seat: 1 }]); run(w, 1);
    expect(w.gear).toEqual({}); expect(w.copters[0]!.plates).toBe(0);
  });
});

describe('gates', () => {
  it('count in order only: a missed one must be flown back to', () => {
    const w = flying(); put(w, 1800); expect(w.copters[0]!.passed).toBe(0);
    put(w, 600); expect(w.copters[0]!.passed).toBe(1);
    put(w, 3000); expect(w.copters[0]!.passed).toBe(1);
    put(w, 1800); put(w, 3000); expect(w.copters[0]!.passed).toBe(3);
  });
  it('flat out, no gate is flown through unseen, but one flown over does not count', () => {
    const w = flying(); Object.assign(w.copters[0]!, { x: 400, y: 500, vx: 745, ground: false }); run(w, 40, { up: true, right: true });
    expect(w.copters[0]!.passed).toBe(1);
    put(w, 1800, 0, 300 - H); expect(w.copters[0]!.passed).toBe(1);
  });
  it('a wreck passes nothing', () => {
    const w = flying(); Object.assign(w.copters[0]!, { x: 600, y: 500, dead: 0.5 }); run(w, 1);
    expect(w.copters[0]!.passed).toBe(0);
  });
});

describe('a crash', () => {
  const crash = (stamina: number, passed: number) => { const w = flying(); Object.assign(w.copters[0]!, { x: 2400, y: 500, dead: T.respawnTime, stamina, passed, vx: 0 }); run(w, seconds(T.respawnTime) + 1); return w.copters[0]!; };
  it('brings the copter back at its last gate, protected, with the stamina it had but at least 30', () => {
    const c = crash(70, 2);
    expect(Math.abs(c.x - 1820)).toBeLessThan(2); expect(Math.abs(c.y - 600)).toBeLessThan(5);
    expect(c.hurt).toBeGreaterThan(0.9); expect(c.stamina).toBeCloseTo(70, 0);
    expect(crash(4, 2).stamina).toBeCloseTo(30, 0);
  });
  it('before the first gate, back to its own start', () => { const c = crash(70, 0); expect(c.x).toBe(200); expect(Math.abs(c.y - 850)).toBeLessThan(5); });
});

describe('the finish', () => {
  const lap = (w: World, k = 0) => { while (w.copters[k]!.passed < passes(w.level.race!)) put(w, gateAt(w.level.race!, w.copters[k]!.passed)!.x, k); };
  it('alone, the race is over at the last gate, with the time since "go"', () => {
    const w = flying(); lap(w);
    expect(w.copters[0]!.finish).toBeCloseTo(raceClock(w), 6);
    expect(w.done).toBe(true);
  });
  it('with two, it waits for the second, but not for ever', () => {
    const w = flying(course(), 2); lap(w);
    expect(w.done).toBe(false);
    lap(w, 1); expect(w.done).toBe(true);
    const slow = flying(course(), 2); lap(slow); run(slow, seconds(LAST) - 2); expect(slow.done).toBe(false);
    run(slow, 4); expect(slow.done).toBe(true); expect(slow.copters[1]!.finish).toBe(0);
  });
  it('once it is over no gate and no finish counts', () => {
    const w = flying(course(), 2); lap(w); run(w, seconds(LAST) + 2); expect(w.done).toBe(true);
    for (let k = 0; k < 9; k++) put(w, gateAt(w.level.race!, k)!.x, 1);
    expect(w.copters[1]).toMatchObject({ passed: 0, finish: 0 });
    expect(believed(w, w.copters[1]!, { passed: 9, finish: 40, crashes: 1 })).toEqual({ passed: 0, finish: 0, crashes: 0 });
  });
  it('it does not wait for a pilot who has left', () => {
    const w = flying(course(), 2); lap(w); w.copters.pop(); run(w, 1); expect(w.done).toBe(true);
  });
  it('times are whole ticks, so clocks that add up a hair apart give the same time', () => {
    const [a, b] = [0, 1e-7].map(off => { const w = flying(); w.t += off; lap(w); return w.copters[0]!.finish; }); expect(a).toBeGreaterThan(0); expect(b).toBe(a);
  });
  it('a finished pilot keeps the time and the count, however long they fly on', () => {
    const w = flying(course(), 2); lap(w); const t = w.copters[0]!.finish; put(w, 600); put(w, 1800);
    expect(w.copters[0]).toMatchObject({ finish: t, passed: 9 });
  });
});

describe('a guest\'s time', () => {
  it('may be 10 s off the host\'s clock either way, and is never under half of it', () => {
    const at = (clock: number, finish: number) => believed({ level: course(), t: clock + COUNTDOWN, done: false }, { passed: 8, finish: 0, crashes: 0 }, { passed: 9, finish, crashes: 0 }).finish;
    expect([49, 50, 70, 71].map(f => at(60, f))).toEqual([50, 50, 70, 70]);
    expect([3, 8, 19, 30].map(f => at(10, f))).toEqual([5, 8, 19, 20]);
  });
});

describe('the pterodactyl', () => {
  it('shoves a racer too', () => {
    const w = flying(course({ ptero: { points: [{ x: 900, y: 500 }, { x: 1400, y: 500 }], speed: 50 } })), at = pteroAt(w.level.ptero!, w.t + T.dt, T);
    put(w, at.x, 0, at.y);
    expect(w.events.some(e => e.type === 'pteroHit')).toBe(true); expect(w.copters[0]!.stamina).toBeLessThan(T.stamina.max);
  });
});

describe('standings', () => {
  it('more gates come before a shorter way to the next one', () => {
    const w = world(course(), 2), [a, b] = w.copters;
    Object.assign(a!, { passed: 1, x: 1700, y: 600 }); Object.assign(b!, { passed: 2, x: 1900, y: 600 });
    expect(standings(w).map(c => c.id)).toEqual([1, 0]); expect([a!, b!].map(c => placeOf(w, c))).toEqual([2, 1]);
  });
  it('equal times share first place; equal gates do not', () => {
    const w = world(course(), 2), [a, b] = w.copters;
    Object.assign(a!, { passed: 9, finish: 50 }); Object.assign(b!, { passed: 9, finish: 50 });
    expect([a!, b!].map(c => placeOf(w, c))).toEqual([1, 1]);
    Object.assign(a!, { passed: 3, finish: 0 }); Object.assign(b!, { passed: 3, finish: 0 });
    expect([a!, b!].map(c => placeOf(w, c)).sort()).toEqual([1, 2]);
  });
  it('finishers by time, then by gates, then by the way left to the next gate', () => {
    const w = world(course(), 2), [a, b] = w.copters, order = () => standings(w).map(c => c.id);
    Object.assign(a!, { passed: 3, x: 2700 }); Object.assign(b!, { passed: 3, x: 2000 }); expect(order()).toEqual([1, 0]); // both on the way back to the middle gate
    b!.passed = 2; expect(order()).toEqual([0, 1]);
    Object.assign(b!, { passed: 9, finish: 50 }); expect(order()).toEqual([1, 0]);
    Object.assign(a!, { passed: 9, finish: 49.9 }); expect(order()).toEqual([0, 1]);
  });
});

describe('stamina in a race', () => {
  // 2026-12-24: tire 8 -> 4, a bar is 25 s flat out, so a good line stops about once a lap (docs/RACE.md)
  it('keeps the bar that a rest fills in full (the level rework of 2026-12-24 is not for courses)', () => {
    const w = newWorld(course(), ['a'], T);
    expect(w.T.stamina).toEqual({ max: 100, tire: 4, rest: 25, restTo: 100, exhaustedLift: 0.4, floatRest: 0.2 });
    expect(newWorld(course(), ['a'], T).T).toBe(w.T);
    expect(w.T.weather.ashBurn * w.T.stamina.tire).toBe(3);
  });
  it('so its stamina bar has no rest notch; a level\'s bar marks where resting stops', () => {
    expect(restNotch(newWorld(course(), ['a'], T).T)).toBeNull();
    expect(restNotch(T)).toBe(2 * T.stamina.restTo);
  });
});
