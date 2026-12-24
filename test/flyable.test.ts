import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { caveByNumber, testLevel, type Level } from '../src/core/level';
import type { Passenger } from '../src/core/world';
import { IDLE } from '../src/core/copter';
import { newWorld, stepWorld } from '../src/core/world';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { spellStart } from '../src/core/weather';
import { autopilot, fareCave, flyLevel as fly, knockedOffIntoWater, rescueRun, tired, tripAt } from './autopilot';
import { seconds, T } from './helpers';
import { riseEnd } from '../src/core/water';

const LIMIT = 300;

/**
 * Levels the autopilot cannot clear, and why. Each is a level problem still to be decided;
 * `it.fails` keeps `npm run check` green and turns red once the level is fixed, so the entry gets removed.
 */
const KNOWN_BROKEN: Record<string, string> = {};

const flyLevel = (level: Level, limit = LIMIT) => fly(level, T, limit);

describe('the autopilot', () => {
  it('flies a fare across the test level and clears it without a crash', () => {
    expect(flyLevel(testLevel(), 60)).toMatchObject({ done: true, crashes: [] });
  });
  it('flies over a wall between the caves', () => {
    const solids = [...testLevel().solids, { x: 1300, y: 500, w: 60, h: 400 }];
    expect(flyLevel(testLevel({ solids }), 60)).toMatchObject({ done: true, crashes: [] });
  });
  it('crosses a headwind it cannot beat in level flight, by pedalling hard along the ceiling', () => {
    const wind = [{ area: { x: 500, y: 0, w: 1000, h: 900 }, ax: -350, ay: 0 }];
    expect(flyLevel(testLevel({ wind, start: { x: 200, y: 849 } }), 120)).toMatchObject({ done: true, crashes: [] });
  });
  it('lands level to rest when tired in a wind, instead of leaning against it and never touching down', () => {
    const wind = [{ area: { x: 0, y: 0, w: 2000, h: 1000 }, ax: -300, ay: 0 }];
    const w = newWorld(testLevel({ wind }), ['hero-b'], T), c = w.copters[0]!;
    Object.assign(c, { y: 500, stamina: tired(T) - 1 });
    for (let i = 0; i < seconds(10) && !c.ground; i++) stepWorld(w, { 0: autopilot(w, c, caveByNumber(w.level, 2)) }, hostSystems([0]));
    expect(c.ground).toBe(true);
  });
  it('rests on the ground when tired and still finishes', () => {
    const level = testLevel({ width: 5000, caves: [{ n: 1, x: 100, w: 360, floor: 900 }, { n: 2, x: 4440, w: 360, floor: 900 }], solids: [{ x: 0, y: 900, w: 5000, h: 100 }] });
    expect(flyLevel(level, 120)).toMatchObject({ done: true, crashes: [] });
  });
});

describe('every level can be flown with the real physics', () => {
  for (const [i, lv] of LEVELS.entries()) {
    const file = LEVEL_FILES[i]!.split('/').pop()!, why = KNOWN_BROKEN[file];
    (why ? it.fails : it)(why ? `${file} (known broken: ${why})` : file, () => {
      const r = flyLevel(lv);
      expect(r, JSON.stringify(r)).toMatchObject({ done: true, crashes: [] });
    });
  }
});

describe('rising water levels stay winnable however late the pilot is (flooded caves skipped or replaced)', () => {
  for (const [i, lv] of LEVELS.entries()) {
    if (!lv.water.some(b => b.rise)) continue;
    const file = LEVEL_FILES[i]!.split('/').pop()!, end = Math.max(...lv.water.map(riseEnd));
    it(`${file}: taking off once the water has risen (${Math.round(end)} s)`, () => {
      const r = fly(lv, T, LIMIT, end);
      expect(r, JSON.stringify(r)).toMatchObject({ done: true, crashes: [] });
    });
  }
});

describe('every passenger knocked into water can be saved (no water is a death trap)', () => {
  for (const [i, lv] of LEVELS.entries()) {
    const file = LEVEL_FILES[i]!.split('/').pop()!, wet = knockedOffIntoWater(lv, T);
    if (!wet.length) continue;
    it(`${file}: ${wet.map(([c, d]) => `cave ${c.n} ${d > 0 ? 'right' : 'left'}`).join(', ')}`, () => {
      for (const [cave, dir] of wet) {
        const r = { cave: cave.n, dir, ...rescueRun(lv, T, cave, dir) };
        expect(r).toMatchObject({ saved: true });
        expect(r.air, `${JSON.stringify(r)}: at least 4 s of air left`).toBeGreaterThanOrEqual(4);
      }
    });
  }
});

describe('Sealed Grotto: rising water closes the mouth, the roof chimney stays open', () => {
  const lv = LEVELS.find(l => l.name === 'Sealed Grotto')!, lake = lv.water.find(b => b.rise)!;
  const curtain = lv.solids.find(r => r.x === 900 && r.y === 360)!, roof = curtain.y; // the curtain hangs from the roof's underside
  // a floating copter rides under the curtain until the gap is less than the part of it above the water (about 45 px)
  const shut = lake.rise!.delay + (lake.y - (curtain.y + curtain.h + 30)) / lake.rise!.speed;
  it('before it closes, a fare from the grotto leaves by the mouth, under the curtain', () => {
    const r = tripAt(lv, T, 3, 1, 0);
    expect(r.delivered, JSON.stringify(r)).toBe(1);
    expect(r.top).toBeGreaterThan(roof);
  });
  it('after it closes, the same fare leaves by the roof chimney, and takes longer', () => {
    const before = tripAt(lv, T, 3, 1, 0), after = tripAt(lv, T, 3, 1, shut + 5);
    expect(after.delivered, JSON.stringify(after)).toBe(1);
    expect(after.top).toBeLessThan(roof);
    expect(after.t).toBeGreaterThan(before.t);
  });
  it('a careful pilot makes the first trip in and out by the mouth with time to spare', () => {
    const inThere = tripAt(lv, T, 1, 3, 0), back = tripAt(lv, T, 3, 1, inThere.t);
    // twice the autopilot's time, for a careful human, still inside the time the mouth stays open
    expect(2 * (inThere.t + back.t), `${inThere.t} + ${back.t} s, shut at ${shut.toFixed(0)} s`).toBeLessThan(shut);
  });
});

describe('weather: every fare and every water rescue stays possible at the height of a spell, without upgrades', () => {
  const wet = LEVELS.filter(l => l.weather);
  it('there are weather levels', () => expect(wet.length).toBeGreaterThanOrEqual(5));
  it.each(wet.map(l => [l.name, l] as const))('%s: each fare flown from the moment a spell breaks', (_, lv) => {
    const s = spellStart(lv, T, 1);
    for (const f of lv.fares) {
      const r = tripAt(lv, T, f.from, f.to, s, 120, f.weight);
      expect(r.delivered, `${f.from}-${f.to} ${JSON.stringify(r)}`).toBe(1);
    }
  }, 120000);
  it.each(wet.map(l => [l.name, l] as const))('%s: each passenger knocked into water is saved in the spell', (_, lv) => {
    for (const [cave, dir] of knockedOffIntoWater(lv, T)) {
      const r = rescueRun(lv, T, cave, dir, 10, spellStart(lv, T, 1));
      expect(r.saved, `cave ${cave.n}: ${JSON.stringify(r)}`).toBe(true);
    }
  }, 60000);
});


describe('Flash Flood: the flood sweeps nobody off a pad of a pilot who keeps flying', () => {
  const lv = LEVELS.find(l => l.name === 'Flash Flood')!;
  // playing it well, as the level says: an empty copter fetches the passenger on the lowest pad first, the next to flood,
  // and two pilots never go for the same passenger
  type W = ReturnType<typeof newWorld>;
  const pick = (w: W, c: W['copters'][number], taken: Set<Passenger>) => {
    if (w.passengers.some(p => p.copter === c.id || ((p.state === 'swimming' || p.state === 'drowning') && p.copter === null))) return fareCave(w, c);
    const cave = (p: Passenger) => caveByNumber(w.level, p.from);
    const next = w.passengers.filter(p => p.state === 'waiting' && p.copter === null && !taken.has(p)).sort((a, b) =>
      Number(cave(b).floor >= 1500) - Number(cave(a).floor >= 1500) || cave(b).floor - cave(a).floor
      || Math.abs(cave(a).x - c.x) + Math.abs(cave(a).floor - c.y) - Math.abs(cave(b).x - c.x) - Math.abs(cave(b).floor - c.y))[0];
    if (next) taken.add(next);
    return next && cave(next);
  };
  it.each([1, 2])('%i pilot(s): every passenger delivered, none drowned', pilots => {
    const ids = Array.from({ length: pilots }, (_, i) => i), w = newWorld(lv, ids.map(i => `p${i}`), T), systems = hostSystems(ids);
    for (let i = 0; i < seconds(400) && !w.done; i++)
      { const taken = new Set<Passenger>(); stepWorld(w, Object.fromEntries(ids.map(id => { const c = w.copters[id]!, cave = pick(w, c, taken); return [id, cave ? autopilot(w, c, cave) : IDLE]; })), systems); }
    expect({ done: w.done, drowned: w.stats.drowned, delivered: w.delivered }).toEqual({ done: true, drowned: 0, delivered: lv.fares.length * pilots - w.skipped });
  }, 60000);
});
