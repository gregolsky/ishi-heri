import { describe, expect, it } from 'vitest';
import { blockers, hitAny } from '../src/core/collide';
import { IDLE, type Copter, type PilotInput } from '../src/core/copter';
import { boxAt } from '../src/core/geom';
import { hostSystems } from '../src/core/game';
import { testLevel, type Level } from '../src/core/level';
import { apart as withStarts, pairHome, pairSystems, PICTURE, reach, tethered } from '../src/core/pair';
import { COUNTDOWN, FALL_OUT, gateAt, passes, PER_GATE, raceClock, raceSystems, standings } from '../src/core/race';
import { flyCopters, newWorld, stepWorld, type World } from '../src/core/world';
import { fareCount } from '../src/core/passengers';
import { waterNow } from '../src/core/water';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { PairSession } from '../src/net/session';
import { flyPair, racer } from './autopilot';
import { course, input, seconds, T } from './helpers';

const LIMIT = reach(T), apart = (w: World) => Math.abs(w.copters[0]!.y - w.copters[1]!.y);
const tall = (over: Partial<Level> = {}) => testLevel({ height: 4000, solids: [{ x: 0, y: 3900, w: 2000, h: 100 }], caves: [{ n: 1, x: 100, w: 360, floor: 3900 }, { n: 2, x: 1560, w: 360, floor: 3900 }], fares: [], start: { x: 1000, y: 3850 }, ...over });
const at = (w: World, id: number, set: Partial<Copter>) => Object.assign(w.copters[id]!, { ground: false, vx: 0, vy: 0, ang: 0 }, set);

describe('two pilots on one computer: the session', () => {
  const pair = (levels: Level[] = [testLevel(), testLevel({ name: 'next' })]) => { const s = new PairSession(levels, ['hero-b', 'heroine-c'], T, 0, [{ hook: 1 }, { plates: 1 }]); s.skipIntro(); return s; };
  it('flies both copters here, each with its own keys and its own upgrades', () => {
    const s = pair();
    expect([s.solo, s.crew, s.world.copters.map(c => c.pilot), s.world.gear]).toEqual([true, [0, 1], ['hero-b', 'heroine-c'], { 0: { hook: 1 }, 1: { plates: 1 } }]);
    for (let i = 0; i < seconds(1); i++) s.tick(IDLE, input({ up: true }));
    expect(s.world.copters[0]!.ground).toBe(true);
    expect(s.world.copters[1]!.y).toBeLessThan(s.world.copters[0]!.y - 50);
  });
  it('brings twice the passengers, as online', () => expect(fareCount(pair().world)).toBe(2 * testLevel().fares.length));
  it('flies on to the next level with what each bought, and can start a level again', () => {
    const s = pair();
    s.world.done = true;
    s.ready({ hook: 2 }, { plates: 2 });
    expect([s.levelIndex, s.world.gear, s.gear, s.mateGear]).toEqual([1, { 0: { hook: 2 }, 1: { plates: 2 } }, { hook: 2 }, { plates: 2 }]);
    const w = s.world;
    s.restart();
    expect(s.world).not.toBe(w);
    expect(s.world.copters.length).toBe(2);
  });
  it('keeps as a best time only one flown without being brought back', () => {
    const s = pair([course()]), [a, b] = s.world.copters as [Copter, Copter];
    expect(s.ownTime).toBe(0);
    a.finish = 90; b.finish = 80;
    expect(s.ownTime).toBe(80);
    s.world.late = { 1: 6 };
    expect(s.ownTime).toBe(90);
    s.world.late = { 0: 3, 1: 6 };
    expect(s.ownTime).toBe(0);
  });
});

describe('two pilots on one computer: never further apart than the picture', () => {
  it('every level is narrower than the smallest picture, so only heights are limited', () =>
    expect(Math.max(...LEVELS.map(l => l.width)) - T.copter.w + 2 * PICTURE.side).toBeLessThanOrEqual(T.screen.w / PICTURE.smallest));
  const step = (w: World, inp: Record<number, PilotInput>, n: number, each = () => {}) => { const s = [tethered(flyCopters([0, 1]))]; for (let i = 0; i < n; i++) { stepWorld(w, inp, s); each(); } };
  it('stops a climber above a parked copter, which stays where it is', () => {
    const w = newWorld(tall(), ['a', 'b'], T);
    at(w, 0, { ground: true }); at(w, 1, { y: 3850 - LIMIT + 400 });
    step(w, { 1: input({ up: true }) }, seconds(6), () => { w.copters[1]!.stamina = 100; expect(apart(w)).toBeLessThanOrEqual(LIMIT + 0.01); });
    expect(apart(w)).toBeGreaterThan(LIMIT - 60);
    expect(w.copters[0]).toMatchObject({ x: 1000, y: 3850, ground: true, crashes: 0 });
  });
  it('stops a falling copter below one hovering, without a crash, and lets it come back', () => {
    const w = newWorld(tall(), ['a', 'b'], T);
    at(w, 0, { y: 500 }); at(w, 1, { y: 500 + LIMIT - 500 });
    step(w, { 1: input({ down: true }) }, seconds(4), () => { Object.assign(w.copters[0]!, { y: 500, vy: 0 }); expect(apart(w)).toBeLessThanOrEqual(LIMIT + 0.01); });
    step(w, { 1: input({ up: true }) }, seconds(2), () => Object.assign(w.copters[0]!, { y: 500, vy: 0 }));
    expect(apart(w)).toBeLessThan(LIMIT - 50);
    expect(w.copters[1]!.crashes).toBe(0);
  });
  it('changes nothing for two copters closer than that', () => {
    const run = (sys: ReturnType<typeof hostSystems>) => { const w = newWorld(testLevel(), ['a', 'b'], T); for (let i = 0; i < seconds(20); i++) stepWorld(w, { 0: input({ up: i % 3 > 0, right: i % 200 < 100, left: i % 200 >= 100 }), 1: input({ up: i % 5 > 1, left: i % 300 < 100 }) }, sys); return JSON.stringify({ ...w, T: 0 }); };
    expect(run(pairSystems(testLevel()))).toBe(run(hostSystems([0, 1])));
  });
  it('a held copter is never in rock and never gains speed, whatever both do, on every tall level', () => {
    let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (const lv of LEVELS.filter(l => l.height > LIMIT)) {
      const w = newWorld(lv, ['a', 'b'], T), fly = flyCopters([0, 1], pairHome); let keys: Record<number, PilotInput> = {}, free: Copter[] = [];
      const sys = [tethered((x, i) => { fly(x, i); free = x.copters.map(c => ({ ...c })); })];
      for (let i = 0; i < seconds(60); i++) {
        if (i % 40 === 0) { const k = (up: number) => input({ up: rnd() < up, down: rnd() < 0.2, left: rnd() < 0.4, right: rnd() < 0.4 }); keys = { 0: k(0.95), 1: k(0.3) }; }
        w.copters[0]!.stamina = 100;
        stepWorld(w, keys, sys);
        w.copters.forEach((c, j) => {
          const b = free[j]!; // as it was before the picture had its say
          if (hitAny(boxAt(c, T.copter.w - 0.02, T.copter.h - 0.02), blockers(lv))) throw new Error(`${lv.name}: in rock at ${c.x},${c.y}`);
          if (Math.abs(c.vy) > Math.abs(b.vy) + 1e-9 || c.vx !== b.vx || c.x !== b.x || c.crashes !== b.crashes) throw new Error(`${lv.name}: pushed`);
          if (b.ground && c.y !== b.y) throw new Error(`${lv.name}: a parked copter moved`);
        });
      }
    }
  }, 60000);
});

describe('two pilots on one computer: side by side at the start', () => {
  it.each(LEVELS.map(l => [l.name, l] as const))('%s: both on the pad, apart, clear of rock, the waiting passenger and the stone, there again after both crash', (_, lv) => {
    const s = new PairSession([lv], ['hero-b', 'heroine-c'], T); s.skipIntro();
    const w = s.world, [a, b] = w.copters as [Copter, Copter], half = T.copter.skids / 2, foot = lv.start.y + T.copter.h / 2;
    const pad = lv.solids.find(r => lv.start.x >= r.x && lv.start.x <= r.x + r.w && Math.abs(r.y - foot) < 4)!, spots = [a.x, b.x];
    expect(b.x - a.x).toBeGreaterThanOrEqual(T.copter.skids);
    for (let i = 0; i < 10; i++) s.tick(IDLE, IDLE); // a start is a pixel above its pad
    for (const c of [a, b]) {
      expect(c.ground).toBe(true);
      expect(c.x - half).toBeGreaterThanOrEqual(pad.x); expect(c.x + half).toBeLessThanOrEqual(pad.x + pad.w);
      expect(hitAny(boxAt(c, T.copter.w, T.copter.h - 0.1), blockers(lv))).toBeUndefined();
      for (const p of w.passengers) if (p.y === pad.y) expect(Math.abs(p.x - c.x)).toBeGreaterThan(half + 10);
      if (w.stone && Math.abs(w.stone.y - pad.y) < 30) expect(Math.abs(w.stone.x - c.x)).toBeGreaterThan(half + T.stone.w / 2);
    }
    for (const c of [a, b]) Object.assign(c, { x: 500, y: 300, ground: false, dead: 0.05 });
    for (let i = 0; i < 10; i++) s.tick(IDLE, IDLE);
    expect([a.x, b.x]).toEqual(spots);
    s.restart();
    expect(s.world.copters.map(c => c.x)).toEqual(spots);
  });
  it('alone or online every copter still begins on the one start', () => expect(newWorld(LEVELS[0]!, ['a', 'b'], T).copters.map(c => c.x)).toEqual([LEVELS[0]!.start.x, LEVELS[0]!.start.x]));
});

describe('two pilots on one computer: coming back after a crash', () => {
  it('at the start while the other is near, else at a dry pad the picture can hold', () => {
    const lv = withStarts(LEVELS.find(l => l.name === 'The Chimney')!, T), w = newWorld(lv, ['a', 'b'], T), [a, b] = w.copters as [Copter, Copter];
    b.dead = 0.5;
    expect(pairHome(w, b)).toMatchObject(lv.starts![1]!);
    a.y = 200;
    const home = pairHome(w, b);
    expect(lv.caves.map(c => c.floor - T.copter.h / 2)).toContain(home.y);
    expect(Math.abs(home.y - a.y)).toBeLessThan(LIMIT);
    a.dead = 0.5; // both down: both from the start
    expect(pairHome(w, b)).toMatchObject(lv.starts![1]!);
  });
  it('is always in the picture and never in rock, wherever the other one is, at any time', () => {
    for (const lv of LEVELS) for (const t of [0, 60, 200, 900]) {
      const w = newWorld(lv, ['a', 'b'], T); w.t = t;
      const dry = Math.max(...lv.caves.map(c => c.floor).filter(f => !waterNow(lv, t).some(r => f > r.y && f < r.y + r.h)));
      for (let y = 60; y < lv.height - 50; y += 40) {
        w.copters[0]!.y = y;
        const h = pairHome(w, w.copters[1]!);
        expect(hitAny(boxAt(h, T.copter.w, T.copter.h - 0.1), lv.solids), `${lv.name} ${y}`).toBeUndefined();
        if (y - LIMIT < dry) expect(Math.abs(h.y - y), `${lv.name} ${y} at ${t} s`).toBeLessThanOrEqual(LIMIT);
      }
    }
  });
});

describe('two autopilots on one computer clear every level (85 % rule)', () => {
  LEVELS.forEach((lv, i) => it(LEVEL_FILES[i]!.split('/').pop()!, () => {
    const r = flyPair(lv, T, 900);
    expect(r, JSON.stringify(r)).toMatchObject({ done: true, crashes: 0 });
    expect(r.gap).toBeLessThanOrEqual(LIMIT + 0.01);
  }, 120000));
});

describe('two racers on one computer: brought back behind the leader', () => {
  const race = (lv = RACES[0]!) => { const w = newWorld(lv, ['a', 'b'], T); w.t = COUNTDOWN + 20; return w; };
  const put = (w: World, id: number, passed: number, x: number, y = 370) => at(w, id, { x, y, passed });
  const tick = (w: World) => stepWorld(w, {}, pairSystems(w.level));
  it('one still in the picture is left alone', () => {
    const w = race(); put(w, 0, 4, 3800); put(w, 1, 2, 3800 - FALL_OUT + 20);
    tick(w);
    expect([w.copters[1]!.passed, w.late]).toEqual([2, undefined]);
  });
  it('one out of it stands at the last gate the leader passed, the gates between counted at 3 s each', () => {
    const w = race(); put(w, 0, 4, 4200); put(w, 1, 2, 1480);
    tick(w);
    const g = gateAt(w.level.race!, 3)!, c = w.copters[1]!;
    expect(c).toMatchObject({ passed: 4, x: g.x + g.w / 2, y: g.y + g.h / 2, vx: 0, vy: 0 });
    expect(w.late).toEqual({ 1: 2 * PER_GATE });
    expect(standings(w)[0]!.id).toBe(0);
  });
  it('either of the two can be the one, and nobody is while down after a crash', () => {
    const w = race(); put(w, 1, 4, 4200); put(w, 0, 2, 1480); w.copters[0]!.dead = 0.5;
    tick(w);
    expect(w.late).toBeUndefined();
    w.copters[0]!.dead = 0;
    tick(w);
    expect(w.late).toEqual({ 0: 6 });
  });
  it('the seconds are in the finish time, to the tick', () => {
    const w = race(), n = passes(w.level.race!), g = gateAt(w.level.race!, n - 1)!;
    w.late = { 1: 6 };
    put(w, 0, n - 1, g.x + 20); put(w, 1, n - 1, g.x + 20);
    tick(w);
    const [a, b] = w.copters as [Copter, Copter];
    expect(a.finish).toBeCloseTo(raceClock(w), 6);
    expect(b.finish - a.finish).toBeCloseTo(6, 6);
    expect(w.done).toBe(true);
  });
  it('a leader who has finished takes nobody along: the other flies on and has their 30 s', () => {
    const w = race(), n = passes(w.level.race!);
    put(w, 0, n, 400); w.copters[0]!.finish = 20; put(w, 1, n - 5, 4200);
    for (let i = 0; i < seconds(5); i++) tick(w);
    expect([w.copters[1]!.passed, w.late, w.done]).toEqual([n - 5, undefined, false]);
    for (let i = 0; i < seconds(26); i++) tick(w);
    expect(w.done).toBe(true);
  });
  it('the last gate is never given away: the winner of it flew through it', () => {
    const w = race(), n = passes(w.level.race!), g = gateAt(w.level.race!, n - 1)!;
    put(w, 0, n - 1, g.x + 700); put(w, 1, n - 5, g.x + 700 + FALL_OUT + 100);
    tick(w);
    expect(w.copters[1]).toMatchObject({ passed: n - 1, finish: 0 });
  });
  it.each(RACES.map(r => [r.name, r] as const))('%s: every gate is a place to come back to, clear of rock', (_, r) => {
    for (const g of r.race!.gates) expect(hitAny(boxAt({ x: g.x + g.w / 2, y: g.y + g.h / 2 }, T.copter.w, T.copter.h), r.solids)).toBeUndefined();
  });
  /** `lazy`: what the second pilot does instead of racing. */
  const run = (lv: Level, lazy?: (w: World, c: Copter) => PilotInput) => {
    const w = newWorld(lv, ['a', 'b'], T), sys = pairSystems(lv);
    for (let i = 0; i < seconds(400) && !w.done; i++) stepWorld(w, { 0: racer(w, w.copters[0]!), 1: (lazy ?? racer)(w, w.copters[1]!) }, sys);
    return w;
  };
  it.each(RACES.map(r => [r.name, r] as const))('%s: letting yourself be carried never beats flying', (_, r) => {
    const alone = newWorld(r, ['a'], T), me = alone.copters[0]!;
    for (let i = 0; i < seconds(400) && !alone.done; i++) stepWorld(alone, { 0: racer(alone, me) }, raceSystems([0]));
    const honest = me.finish;
    let carried = 0;
    const ways = {
      'sleeps until the last lap': (w: World, c: Copter) => c.passed < passes(r.race!) - 7 ? IDLE : racer(w, c),
      'waits before the turn': (w: World, c: Copter) => c.passed >= 6 && c.passed < 12 && c.x > 4800 ? IDLE : racer(w, c),
      'rests all the time': (w: World, c: Copter) => c.ground && c.stamina < 100 ? IDLE : racer(w, c),
    };
    for (const [name, way] of Object.entries(ways)) {
      const w = run(r, way), c = w.copters[1]!;
      if (w.late?.[1]) carried++; else continue;
      expect(c.finish === 0 || c.finish > honest, `${name}: ${c.finish} s with ${JSON.stringify(w.late)}, honest ${honest}`).toBe(true);
      expect(w.done).toBe(true);
    }
    expect(carried).toBeGreaterThan(1);
  }, 120000);
});
