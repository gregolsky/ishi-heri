import { describe, expect, it } from 'vitest';
import { followPair, type View } from '../src/app/camera';
import { boxAt, clamp } from '../src/core/geom';
import { testLevel } from '../src/core/level';
import { pairSystems, PICTURE, smallest } from '../src/core/pair';
import { COUNTDOWN, passes } from '../src/core/race';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { NET } from '../src/net/session';
import { flyPair, racer } from './autopilot';
import { seconds, T } from './helpers';

const FIRST: View = { x: 0, y: 0, w: T.screen.w, h: T.screen.h, z: 1 };
const settle = (w: World, v = FIRST, n = 600) => { for (let i = 0; i < n; i++) v = followPair(v, w); return v; };
const big = testLevel({ width: 2100, height: 2100 });
const two = (level: typeof big, a: [number, number], b: [number, number]) => { const w = newWorld(level, ['a', 'b'], T); [a, b].forEach(([x, y], i) => Object.assign(w.copters[i]!, { x, y })); return w; };
const holds = (v: View, c: { x: number; y: number }) => { const b = boxAt(c, T.copter.w, T.copter.h); return b.x >= v.x && b.y >= v.y && b.x + b.w <= v.x + v.w && b.y + b.h <= v.y + v.h; };

describe('one picture for two pilots', () => {
  it('is full size while they are close, and the usual 960 by 540', () =>
    expect(settle(two(big, [1000, 1000], [1150, 1050]))).toMatchObject({ z: 1, w: 960, h: 540 }));
  it('holds both when they are apart, and no smaller than the level needs', () => {
    for (const [a, b] of [[[400, 400], [1300, 700]], [[1000, 300], [1000, 1600]], [[60, 60], [2040, 1390]]] as const) {
      const w = two(big, [...a], [...b]), v = settle(w);
      expect(v.z).toBeGreaterThanOrEqual(smallest(big, T));
      expect(v.w * v.z!).toBeCloseTo(960, 6);
      for (const c of w.copters) expect(holds(v, c), JSON.stringify([v, c.x, c.y])).toBe(true);
    }
  });
  it('sets a level narrower or shorter than the picture in its middle', () => {
    const v = settle(two(testLevel({ width: 960, height: 600 }), [400, 250], [400, 500]));
    expect(v.h).toBeGreaterThan(600);
    expect(v.x + v.w / 2).toBeCloseTo(480, 0);
    expect(v.y + v.h / 2).toBeCloseTo(300, 0);
  });
  it.each(LEVELS.map((lv, i) => [LEVEL_FILES[i]!.split('/').pop()!, lv] as const))('%s: holds both with their flags wherever they fly, roof to floor and wall to wall', (_, level) => {
    const xs = [60, level.width - 60], ys = [50, ...level.caves.map(c => c.floor - 50), ...level.water.map(r => r.y), level.height - 50];
    let least = 1;
    for (const y0 of ys) for (const y1 of ys) {
      const w = two(level, [xs[0]!, y0], [xs[1]!, y1]), v = settle(w, FIRST, 400); least = Math.min(least, v.z!);
      for (const c of w.copters) {
        expect(holds(v, c), JSON.stringify([v, c.x, c.y])).toBe(true);
        expect((c.y - 116 - v.y) * v.z! - 30, `flag ${JSON.stringify([v, c.y])}`).toBeGreaterThanOrEqual(-0.5);
      }
    }
    expect(least).toBeGreaterThanOrEqual(smallest(level, T));
    if (level.height > 1500) expect(least).toBeCloseTo(smallest(level, T), 2); // and no room to spare
    if (level.height <= 1440) expect(smallest(level, T)).toBe(1 / 3);
  });
  it('is no smaller than two copters as far apart as they are need', () => {
    const lv = LEVELS.find(l => l.name === 'The Chimney')!, w = two(lv, [480, 1500], [480, 2500]);
    expect(settle(w).z).toBeGreaterThan(0.39);
    expect(smallest(lv, T)).toBeGreaterThan(0.15);
  });
  it('goes all the way out and back without a jerk', () => {
    const lv = LEVELS.find(l => l.name === 'The Chimney')!, w = two(lv, [400, 1500], [560, 1500]); let v = settle(w), rate = 0, worst = 0, flips = 0;
    // as fast as copters fly: 400 px/s each way, a stop, and back
    for (let i = 0; i < seconds(18); i++) {
      const k = clamp(i / 60 < 9 ? i / 60 * 400 : (15 - i / 60) * 400, 0, 1400), vy = i / 60 < 3.5 ? 400 : i / 60 > 11.5 && i / 60 < 15 ? -400 : 0;
      Object.assign(w.copters[0]!, { y: 1500 - k, vy: -vy }); Object.assign(w.copters[1]!, { y: 1500 + k, vy });
      const n = followPair(v, w), now = Math.log(n.z! / v.z!); v = n;
      for (const c of w.copters) expect(holds(v, c), `${i} ${JSON.stringify([v, c.y])}`).toBe(true);
      worst = Math.max(worst, Math.abs(now - rate)); if (now * rate < 0) flips++; rate = now;
    }
    expect(v.z).toBeGreaterThan(0.9); expect(flips).toBeLessThanOrEqual(1); expect(worst, 'change of speed in one tick').toBeLessThan(0.008);
  });
  it.each(LEVELS.map((lv, i) => [LEVEL_FILES[i]!.split('/').pop()!, lv] as const))('%s: the smallest picture holds its whole width', (_, level) => {
    expect(level.width).toBeLessThanOrEqual(T.screen.w / PICTURE.smallest);
    const y = level.height / 2, w = two(level, [T.copter.w / 2, y], [level.width - T.copter.w / 2, y]), v = settle(w);
    for (const c of w.copters) expect(holds(v, c), JSON.stringify([v, c.x])).toBe(true);
  });
  it('a copter at the very top of a level or race is well clear of the display up there', () => {
    for (const level of [big, RACES[0]!]) {
      const w = two(level, [600, 60], [760, 90]), v = settle(w);
      for (const c of w.copters) expect((c.y - v.y) * v.z!, level.name).toBeGreaterThan(130);
    }
  });
  it('a small move to and fro does not pump the size', () => {
    const w = two(big, [600, 1000], [1400, 1000]);
    let v = settle(w), lo = 9, hi = 0;
    for (let i = 0; i < seconds(12); i++) { w.copters[1]!.x = 1400 + 60 * Math.sin(i / 20); v = followPair(v, w); if (i > seconds(2)) { lo = Math.min(lo, v.z!); hi = Math.max(hi, v.z!); } }
    expect(hi / lo).toBeLessThan(1.02);
  });
  it('looks at where a crashed copter comes back before it does', () => {
    const w = two(big, [300, 300], [300, 1500]);
    Object.assign(w.copters[1]!, { dead: 1 }); w.level = { ...big, start: { x: 500, y: 400 } };
    expect(settle(w).z).toBe(1);
  });
  /** Watches one run: how long a flying copter was out of the picture, and that the picture never jumps. */
  const watcher = (level: typeof big) => {
    let v = settle(newWorld(level, ['a', 'b'], T), FIRST, seconds(NET.titleCard)), out = 0, worst = 0, seen = 0, ticks = 0, turns = 0, dir = 0, last = 1, small = 1;
    const back = new Map<number, number>();
    return {
      see(w: World) {
        const n = followPair(v, w);
        if (Math.abs(Math.log(n.z! / v.z!)) > 0.021 || Math.hypot(n.x + n.w / 2 - v.x - v.w / 2, n.y + n.h / 2 - v.y - v.h / 2) > 45) throw new Error(`the picture jumped: ${JSON.stringify([v, n])}`);
        v = n; small = Math.min(small, v.z!);
        if (Math.abs(Math.log(v.z! / last)) > 0.15) { const d = Math.sign(v.z! - last); if (d !== dir) turns++; dir = d; last = v.z!; } else if (dir && Math.sign(v.z! - last) === dir) last = v.z!;
        const finished = w.level.race && w.copters.some(c => c.finish > 0);
        for (const c of w.copters) {
          if (c.dead > 0) back.set(c.id, w.t);
          if (c.dead > 0 || w.t - (back.get(c.id) ?? -9) < 1 || (finished && c.finish > 0)) continue;
          ticks++;
          if (holds(v, c)) { seen++; out = 0; } else worst = Math.max(worst, ++out);
        }
      },
      sum: () => ({ share: seen / ticks, longest: worst / 60, turns, small }),
    };
  };
  it.each(LEVELS.map((lv, i) => [LEVEL_FILES[i]!.split('/').pop()!, lv] as const))('%s: both stay in the picture all the way', (_, lv) => {
    const k = watcher(lv), r = flyPair(lv, T, 900, k.see), s = k.sum();
    expect(s.share, JSON.stringify(s)).toBeGreaterThan(0.995);
    expect(s.longest).toBeLessThan(0.5);
    expect(s.turns / r.t * 60, 'changes of direction a minute').toBeLessThan(12);
  }, 120000);
  it.each(RACES.map(r => [r.name, r] as const))('%s: the picture keeps the leader and what is ahead', (_, r) => {
    const w = newWorld(r, ['a', 'b'], T), sys = pairSystems(r), k = watcher(r);
    let ahead = Infinity, v = FIRST;
    for (let i = 0; i < seconds(400) && !w.done; i++) {
      stepWorld(w, { 0: racer(w, w.copters[0]!), 1: racer(w, w.copters[1]!) }, sys);
      k.see(w); v = followPair(v, w);
      const lead = [...w.copters].sort((a, b) => b.passed - a.passed)[0]!;
      if (w.t > COUNTDOWN + 2 && lead.passed < passes(r.race!) && !w.copters.some(c => c.finish) && lead.passed > 1 && lead.passed < 7) ahead = Math.min(ahead, v.x + v.w - lead.x);
    }
    const s = k.sum();
    expect(s.share, JSON.stringify(s)).toBeGreaterThan(0.99);
    expect(ahead).toBeGreaterThan(450);
  }, 120000);
});
