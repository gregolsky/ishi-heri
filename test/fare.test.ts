import { describe, expect, it } from 'vitest';
import { offend, payment } from '../src/core/fare';
import { hostSystems } from '../src/core/game';
import { caveByNumber, padCentre, testLevel } from '../src/core/level';
import { newWorld, stepWorld } from '../src/core/world';
import { H, seconds, T } from './helpers';

const F = T.fare, full = F.start / F.nugget;
/** Every pay adds up, whatever happened. */
const pay = (p: Parameters<typeof payment>[0]) => { const r = payment(p, T); expect(r.full - r.slow - r.rough - r.rescue + r.tip).toBe(r.total); return r; };

describe('what a passenger pays, in whole nuggets', () => {
  it('a full fare at once, less the longer they waited, never below the least', () => {
    expect(pay({ value: F.start })).toMatchObject({ full, slow: 0, total: full });
    expect(pay({ value: F.start - 2 * F.nugget })).toMatchObject({ slow: 2, total: full - 2 });
    expect(pay({ value: F.min }).total).toBe(F.min / F.nugget);
  });
  it('rough handling is counted apart from waiting, and stops at the least they pay', () => {
    const p = { value: F.start - F.nugget }; offend(p, F.hardLandingCost, T);
    expect(pay(p)).toMatchObject({ slow: 1, rough: F.hardLandingCost / F.nugget });
    offend(p, 1000, T);
    expect(p.value).toBe(F.min);
    expect(pay(p).slow).toBe(1);
  });
  it('half fare after a rescue, rounded in the pilot\'s favour', () => {
    expect(pay({ value: 5 * F.nugget, rescued: true })).toMatchObject({ rescue: 2, total: 3 });
  });
  it('a tip for a perfect landing, but only after a ride with no mishap', () => {
    expect(pay({ value: F.start, soft: true }).total).toBe(full + F.tip);
    expect(pay({ value: F.start, soft: true, rescued: true }).tip).toBe(0);
    const bumped = { value: F.start, soft: true }; offend(bumped, F.hardLandingCost, T);
    expect(pay(bumped).tip).toBe(0);
    const worn = { value: F.min, soft: true }; offend(worn, F.hardLandingCost, T); // bug: nothing left to take, so it counted as no mishap
    expect(pay(worn).tip).toBe(0);
  });
  it('in the game: the copter\'s last touchdown decides the tip, and the pay reaches the pilot\'s stats', () => {
    const land = (vy: number) => {
      const w = newWorld(testLevel(), ['a'], T), c = w.copters[0]!, sys = hostSystems([0]);
      Object.assign(c, padCentre(caveByNumber(w.level, 1), H), { ground: true });
      for (let i = 0; i < seconds(4) && w.passengers[0]?.state !== 'riding'; i++) stepWorld(w, {}, sys);
      const at = padCentre(caveByNumber(w.level, 2), H);
      Object.assign(c, { x: at.x, y: at.y - 2, vy, ground: false });
      for (let i = 0; i < seconds(1); i++) stepWorld(w, {}, sys);
      return w.stats.pilots[0]!;
    };
    expect(land(T.perfectLanding.speed - 20)).toMatchObject({ delivered: 1, tips: F.tip });
    expect(land(T.perfectLanding.speed + 20)).toMatchObject({ delivered: 1, tips: 0 });
    // a perfect touchdown on the way does not count: the last one was rough
    const w = newWorld(testLevel(), ['a'], T), rider = { state: 'riding' as const, copter: 0 };
    stepWorld(w, {}, hostSystems([])); Object.assign(w.passengers[0]!, rider); w.copters[0]!.y = 300;
    const touch = (...types: ('landed' | 'perfectLanding')[]) => { stepWorld(w, {}, [v => { v.events.push(...types.map(type => ({ type, copter: 0 }))); }, ...hostSystems([])]); return w.passengers[0]!.soft; };
    expect(touch('landed', 'perfectLanding')).toBe(true);
    expect(touch('landed')).toBe(false);
    const s = land(T.perfectLanding.speed + 20);
    expect(s.nuggets).toBe(s.fares - s.slow);
  });
});
