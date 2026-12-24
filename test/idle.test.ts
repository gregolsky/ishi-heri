import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { caveByNumber, padCentre } from '../src/core/level';
import { fareCount, isLeaving, waitX } from '../src/core/passengers';
import { newWorld, stepWorld } from '../src/core/world';
import { LEVELS } from '../src/level/levels';
import { H, seconds, T } from './helpers';

describe('no level leaves an empty copter with nobody to fetch, however quick its pilot', () => {
  it.each(LEVELS.map(l => [l.name, l] as const))('%s', (_, lv) => {
    const w = newWorld(lv, ['a'], T), c = w.copters[0]!;
    let idle = 0;
    for (let i = 0; i < seconds(200) && !w.done; i++) {
      // quicker than any player: on the right pad at once
      const p = w.passengers.find(q => q.copter === 0 && !isLeaving(q)) ?? w.passengers.find(q => q.state === 'waiting');
      if (p) {
        const cave = p.state === 'riding' ? p.to : p.from;
        Object.assign(c, padCentre(caveByNumber(lv, cave), H), { x: Math.max(caveByNumber(lv, cave).x + 5, waitX(w, cave) - T.copter.drawn / 2 - T.overboard.body.w / 2 - 3), ground: true, vx: 0, vy: 0 });
      }
      stepWorld(w, {}, hostSystems([0]));
      if (w.nextFare < fareCount(w) && !w.passengers.some(q => !isLeaving(q))) idle++;
    }
    expect({ done: w.done, delivered: w.delivered }).toEqual({ done: true, delivered: lv.fares.length });
    expect(idle).toBeLessThanOrEqual(lv.fares.length); // the tick of each delivery, no more
  });
});
