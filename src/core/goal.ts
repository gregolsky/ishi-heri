import { fareCount } from './passengers';
import { lost } from './stats';
import type { Tuning } from './tuning';
import { teamTuning } from './upgrades';
import type { System, World } from './world';

/**
 * When a level ends, and how: cleared with at least `clearPercent` of its passengers delivered,
 * or with no more lost than the level itself allows (its `mayLose`), else failed.
 * Only the drowned and the fallen are lost for good; a rider dropped in a crash walks home and waits again.
 */

/** The fewest deliveries that clear a level of `total` passengers. In whole numbers, so rounding cannot bite. */
export const needed = (total: number, T: Tuning) => Math.ceil(total * T.clearPercent / 100);

/** `total` leaves out fares that never came out (a flooded cave), the world's `mayLose` (a pilot left) stays allowed whatever the total; `spare`: how many may still be lost, below 0 once it is too late. */
export function tally(w: Pick<World, 'level' | 'copters' | 'nextFare' | 'done' | 'skipped' | 'mayLose' | 'stats' | 'T' | 'gear'>) {
  // a lucky feather allows one more on top, however many there are (session.ts keeps it out of a leaving pilot's allowance)
  const total = fareCount(w) - w.skipped, need = Math.max(0, Math.min(needed(total, w.T), total - Math.max(w.mayLose, w.level.mayLose ?? 0)) - teamTuning(w).spareLoss);
  return { total, need, spare: total - need - lost(w.stats) };
}

/** Over, and not cleared. */
export const isFailed = (w: Pick<World, 'done' | 'failing'>) => w.done && w.failing > 0;

/** Ends the level; runs after the stats, which count the lost. */
export const goal: System = w => {
  if (w.done) return;
  if (tally(w).spare < 0) {
    if ((w.failing += w.T.dt) < w.T.failShow) return;
    w.nextFare = fareCount(w); // the total stands, those still to come included
    w.done = true;
    w.events.push({ type: 'levelFailed' });
    return;
  }
  w.failing = 0; // a second pilot joining brings more passengers, and may save it
  if (w.t - (w.fellAt ?? -Infinity) < w.T.overboard.ghost) return; // their ghost is still rising
  // cleared once the last passenger has gone into their cave
  if (w.nextFare >= fareCount(w) && w.passengers.length === 0) {
    w.done = true;
    w.events.push({ type: 'levelClear' });
  }
};
