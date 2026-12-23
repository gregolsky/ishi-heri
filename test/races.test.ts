import { describe, expect, it } from 'vitest';
import { IDLE } from '../src/core/copter';
import { COUNTDOWN, gateAt, passes, raceSystems } from '../src/core/race';
import { boxAt } from '../src/core/geom';
import { hitAny } from '../src/core/collide';
import { newWorld, stepWorld } from '../src/core/world';
import { RACE_FILES, RACES } from '../src/level/races';
import { courseProblems, flightDistances, leaks } from '../src/level/validate';
import { racer } from './autopilot';
import { T } from './helpers';

/** The autopilot racer alone on a course: its finish time (s after "go"), gates passed and crashes. */
function race(course: (typeof RACES)[number], from?: { x: number; y: number; passed: number; gates: number }) {
  const w = newWorld(course, ['a'], T), c = w.copters[0]!, systems = raceSystems([0]);
  // dropped mid-race at an awkward spot, after "go", to fly on through `gates` more gates
  if (from) { w.t = COUNTDOWN; Object.assign(c, { x: from.x, y: from.y, passed: from.passed, ground: false }); }
  const until = from ? Math.min(passes(course.race!), from.passed + from.gates) : passes(course.race!);
  let crashes = 0;
  for (let i = 0; i < (from ? 90 : 400) / T.dt && c.passed < until; i++) {
    stepWorld(w, { 0: racer(w, c) }, systems);
    crashes += w.events.filter(e => e.type === 'crash').length;
  }
  return { time: Math.round(c.finish), passed: c.passed, crashes, at: [Math.round(c.x), Math.round(c.y)] };
}
/**
 * A good pilot's time: the race line (grid path through every gate in order) at 500 px/s, between level cruise (397) and
 * flat out (745), plus 4 s on a pad for every 16 s of flying (one stamina bar at racing pace, docs/RACE.md).
 */
function estimate(course: (typeof RACES)[number]) {
  const race = course.race!;
  let length = 0, p = { x: race.starts[0]!.x, y: race.starts[0]!.y - 20 };
  for (let k = 0; k < passes(race); k++) {
    const g = gateAt(race, k)!, c = { x: g.x + g.w / 2, y: g.y + g.h / 2 };
    length += flightDistances(course, T, p)(c);
    p = c;
  }
  const flying = length / 500;
  return Math.round(flying + 4 * Math.floor(flying / 16));
}
/**
 * Awkward spots to drop the racer: just above every floating island and beside the tip of every
 * rock hung from the top, wherever the copter fits; each heads on through the next three gates out.
 */
function awkward(course: (typeof RACES)[number]) {
  const gates = course.race!.gates, spots: { x: number; y: number; passed: number; gates: number }[] = [];
  const fits = (x: number, y: number) => y > T.copter.h / 2 && !hitAny(boxAt({ x, y }, T.copter.w, T.copter.h), course.solids);
  for (const r of course.solids) {
    const at = r.y === 0 ? [{ x: r.x - 70, y: r.h - 20 }, { x: r.x + r.w + 70, y: r.h - 20 }] : r.y + r.h < 740 ? [{ x: r.x + r.w / 2, y: r.y - 52 }] : [];
    for (const p of at) if (fits(p.x, p.y) && !spots.some(s => Math.hypot(s.x - p.x, s.y - p.y) < 150))
      spots.push({ ...p, passed: Math.max(1, gates.filter(g => g.x + g.w < p.x).length), gates: 3 });
  }
  return spots;
}
const named = RACES.map((r, i) => [RACE_FILES[i]!.split('/').pop()!, r] as const);

describe('race courses (docs/RACE.md)', () => {
  it('one course per biome, in the order of the biomes', () => expect(RACES.map(r => r.biome)).toEqual(['plains', 'jungle', 'desert', 'winter', 'volcano'].slice(0, RACES.length)));
  it.each(named)('%s follows the course rules', (_, r) => {
    expect(courseProblems(r, T)).toEqual([]);
    expect(r.solids.filter(s => Math.min(s.w, s.h) < T.minRock)).toEqual([]);
    expect(r.water.flatMap(b => leaks(r, b))).toEqual([]);
  });
  it.each(named)('%s: every decor spot stands on a rock top (edge spots at its end), clear of the gates', (_, r) => {
    for (const sc of r.scenes ?? []) {
      const tops = r.solids.filter(o => Math.abs(o.y - sc.y) < 1 && (sc.kind === 'edgeL' ? Math.abs(o.x - sc.x) < 1 : sc.kind === 'edgeR' ? Math.abs(o.x + o.w - sc.x) < 1 : o.x <= sc.x && o.x + o.w >= sc.x));
      expect(tops.length, JSON.stringify(sc)).toBeGreaterThan(0);
      expect(r.race!.gates.filter(g => sc.x > g.x - 30 && sc.x < g.x + g.w + 30), JSON.stringify(sc)).toEqual([]);
    }
  });
  it.each(named)('%s: the racer flies on from every awkward spot (above islands, beside hanging rocks) without a crash', (_, r) => {
    for (const spot of awkward(r)) {
      const res = race(r, spot);
      expect(res, JSON.stringify(spot)).toMatchObject({ crashes: 0, passed: Math.min(passes(r.race!), spot.passed + spot.gates) });
    }
  }, 120000);
  it('Tallgrass Run: the racer gets out of where one was stuck at gate 8 (x 6831, y 330, 8 gates passed)', () =>
    expect(race(RACES[0]!, { x: 6831, y: 330, passed: 8, gates: 3 })).toMatchObject({ crashes: 0, passed: 11 }));
  it.each(named)('%s: a good pilot needs 60-90 s; the cautious autopilot racer (under crash speed) finishes without a crash', (_, r) => {
    const t = estimate(r);
    expect(t).toBeGreaterThanOrEqual(60);
    expect(t).toBeLessThanOrEqual(90);
    const res = race(r);
    expect(res.crashes, JSON.stringify(res)).toBe(0);
    expect(res.passed, JSON.stringify(res)).toBe(passes(r.race!));
    // a safety proof, not a lap time: it flies under 480 px/s, brakes at every waypoint and rests often (190-300 s)
  }, 60000);
});
