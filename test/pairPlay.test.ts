import { describe, expect, it } from 'vitest';
import { blockers, hitAny } from '../src/core/collide';
import { IDLE, type Copter, type PilotInput } from '../src/core/copter';
import { boxAt } from '../src/core/geom';
import { hostSystems } from '../src/core/game';
import { testLevel, type Level } from '../src/core/level';
import { apart as withStarts, pairHome, pairSystems } from '../src/core/pair';
import { COUNTDOWN, FALL_OUT, gateAt, passes, PER_GATE, raceClock, raceSystems, standings } from '../src/core/race';
import { flyCopters, newWorld, stepWorld, type World } from '../src/core/world';
import { fareCount } from '../src/core/passengers';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { PairSession } from '../src/net/session';
import { flyPair, racer } from './autopilot';
import { course, input, seconds, START_DELAYS, T } from './helpers';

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

describe('two pilots on one computer: the picture never holds a copter back', () => {
  /** Pilot 1 parked on the highest pad; where the picture used to hold pilot 2, 1305 px from them. */
  const TALL = LEVELS.filter(l => Math.max(...l.water.map(r => r.y), ...l.caves.map(c => c.floor)) - Math.min(...l.caves.map(c => c.floor)) > 1305);
  const top = (lv: Level) => [...lv.caves].sort((a, b) => a.floor - b.floor)[0]!;
  it.each(LEVELS.map(l => [l.name, l] as const))('%s: both fly as they would each on their own computer, however far apart', (_, lv) => {
    const run = (sys: ReturnType<typeof hostSystems>) => {
      let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      const w = newWorld(lv, ['a', 'b'], T), out: number[] = []; let keys: Record<number, PilotInput> = {};
      for (let i = 0; i < seconds(60); i++) {
        if (i % 40 === 0) { const k = (up: number) => input({ up: rnd() < up, down: rnd() < 0.2, left: rnd() < 0.4, right: rnd() < 0.4 }); keys = { 0: k(0.95), 1: k(0.3) }; }
        w.copters[0]!.stamina = 100;
        stepWorld(w, keys, sys);
        out.push(...w.copters.flatMap(c => [c.x, c.y, c.vx, c.vy]));
      }
      return out;
    };
    expect(run(pairSystems(lv))).toEqual(run(hostSystems([0, 1])));
  });
  it('there are levels where it matters', () => expect(TALL.map(l => l.name)).toEqual(expect.arrayContaining(['Long Haul', 'The Chimney', 'Meltwater Shaft', 'Flash Flood'])));
  it.each(TALL.map(l => [l.name, l] as const))('bug: %s: with the other one parked on the top pad, a worn-out copter hung in the air and could not sink to the lowest water or pad; one climbs back up too', (_, lv) => {
    const w = newWorld(lv, ['a', 'b'], T), t = top(lv), home = { x: t.x + t.w / 2, y: t.floor - T.copter.h / 2 }, sys = pairSystems(lv);
    const low = Math.max(...lv.water.map(r => r.y), ...lv.caves.map(c => c.floor));
    // open air to fall through below the old limit
    const free = (x: number, y: number) => !hitAny(boxAt({ x, y }, T.copter.w + 20, T.copter.h), blockers(lv));
    let xs: number[] = [], y0 = home.y + 1100;
    while (!xs.length && (y0 += 100) < low - 200) xs = Array.from({ length: Math.floor(lv.width / 20) }, (_, i) => i * 20).filter(x => { for (let y = y0; y < low - 60; y += 10) if (!free(x, y)) return false; return !lv.wind.some(z => x > z.area.x - 60 && x < z.area.x + z.area.w + 60); });
    at(w, 0, { ...home, ground: true }); at(w, 1, { x: xs[Math.floor(xs.length / 2)]!, y: y0, stamina: 0 });
    let deep = 0;
    for (let i = 0; i < seconds(20); i++) { stepWorld(w, { 1: input({ up: i % 3 > 0 }) }, sys); w.copters[1]!.stamina = 0; deep = Math.max(deep, w.copters[1]!.y); if (w.copters[1]!.crashes) break; }
    expect(deep).toBeGreaterThan(low - 110);
    expect(deep - home.y, 'further than the old limit').toBeGreaterThan(1305);
    expect(w.copters[0]).toMatchObject({ x: home.x, crashes: 0 });
    for (let i = 0; i < seconds(9); i++) { w.copters[1]!.stamina = 100; at(w, 1, { x: w.copters[1]!.x, y: w.copters[1]!.y, vy: w.copters[1]!.vy, dead: 0 }); stepWorld(w, { 1: input({ up: true }) }, sys); }
    expect(w.copters[1]!.y).toBeLessThan(deep - 200);
  });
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
  it('each at their own start, however far away the other is', () => {
    for (const l of LEVELS) {
      const lv = withStarts(l, T), w = newWorld(lv, ['a', 'b'], T);
      w.copters[0]!.y = 60;
      expect(pairHome(w, w.copters[1]!), l.name).toEqual({ ...lv.starts![1]!, stamina: T.stamina.restTo });
    }
  });
});

// the outcome may hang on one exact timing (who reaches a fare first), so each level is flown from a few starts: nearly all must clear
describe('two autopilots on one computer clear every level (85 % rule) from nearly every start', () => {
  LEVELS.forEach((lv, i) => it(LEVEL_FILES[i]!.split('/').pop()!, () => {
    const runs = START_DELAYS.map(d => flyPair(lv, T, 900, undefined, d)), cleared = runs.filter(r => r.done && r.crashes === 0);
    expect(cleared.length, JSON.stringify(runs)).toBeGreaterThanOrEqual(START_DELAYS.length - 1);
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
    let carried = 0;
    const ways = {
      'sleeps until the last lap': (w: World, c: Copter) => c.passed < passes(r.race!) - 7 ? IDLE : racer(w, c),
      'waits before the turn': (w: World, c: Copter) => c.passed >= 6 && c.passed < 12 && c.x > 4800 ? IDLE : racer(w, c),
      'rests all the time': (w: World, c: Copter) => c.ground && c.stamina < 100 ? IDLE : racer(w, c),
    };
    for (const [name, way] of Object.entries(ways)) {
      const w = run(r, way), c = w.copters[1]!;
      if (w.late?.[1]) carried++; else continue;
      // against the one who flew: this cautious autopilot's own solo time jumps about with where it rests
      const other = w.copters[0]!.finish;
      expect(other > 0 && (c.finish === 0 || c.finish > other), `${name}: ${c.finish} s with ${JSON.stringify(w.late)}, the other ${other}`).toBe(true);
      expect(w.done).toBe(true);
    }
    expect(carried).toBeGreaterThan(1);
  }, 120000);
});
