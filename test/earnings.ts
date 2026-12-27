import { IDLE } from '../src/core/copter';
import { offend } from '../src/core/fare';
import { hostSystems } from '../src/core/game';
import { isFailed } from '../src/core/goal';
import { isLeaving } from '../src/core/passengers';
import type { Level } from '../src/core/level';
import { rating, totals } from '../src/core/stats';
import type { Gear } from '../src/core/upgrades';
import { newWorld, stepWorld } from '../src/core/world';
import { planBaskets } from '../src/core/baskets';
import { dropSpots } from '../src/level/drops';
import { autopilot, fareCave, floodsSoon } from './autopilot';
import { T } from './helpers';

/**
 * What a pilot earns on a level (keeping out of the pterodactyl's way, like every autopilot), using the gear key (if `gear` has anything for it) whenever it is ready. Good: the autopilot, which never dawdles and always lands perfectly. Normal: the same
 * pilot, standing 4 s on the pad after every pick-up and delivery (but not after a delivery while the water closes in on someone), bumping every third rider and missing every other tip.
 * Either sits still for the first `delay` s.
 */
export function earn(level: Level, normal: boolean, gear: Gear = {}, baskets = false, delay = 0) {
  const w = newWorld(level, ['a'], T, [gear]), c = w.copters[0]!, systems = hostSystems([0]);
  if (baskets) w.baskets = planBaskets(w, dropSpots(level, T));
  const seen = { dropped: 0, shown: 0, caught: [] as string[] };
  let pause = delay, rides = 0;
  for (let i = 0; i < 400 / T.dt && !w.done; i++) {
    const cave = fareCave(w, c);
    pause -= T.dt;
    const before = w.baskets?.n ?? 0;
    stepWorld(w, { 0: cave && pause <= 0 ? { ...autopilot(w, c, cave, !!level.ptero), useGear: true } : IDLE }, systems);
    const b = w.baskets?.basket;
    if (b && b.n === before && w.baskets!.n > before) { seen.dropped++; if (Math.abs(b.x - c.x) < T.screen.w / 2 && Math.abs(b.landY - c.y) < T.screen.h / 2) seen.shown++; }
    for (const e of w.events) if (e.type === 'basketCaught') seen.caught.push(e.prize);
    if (!normal) continue;
    for (const e of w.events) {
      if (e.type === 'boarded' && ++rides % 3 === 0) offend(w.passengers.find(p => p.id === e.passenger)!, T.fare.hardLandingCost, T);
      if (e.type === 'boarded' || (e.type === 'delivered' && !w.passengers.some(p => p.copter === null && !isLeaving(p) && floodsSoon(w, p)))) pause = 4;
    }
    if (rides % 2) for (const p of w.passengers) p.soft = false;
  }
  const t = totals(w.stats), found = w.baskets?.found[0] ?? 0;
  return { done: w.done && !isFailed(w), time: w.stats.time, stones: rating(w.stats, T), ...t, nuggets: t.nuggets + found, found, baskets: seen };
}
