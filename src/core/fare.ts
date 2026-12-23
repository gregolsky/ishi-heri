import type { Tuning } from './tuning';
import type { Passenger } from './world';

/**
 * What a passenger pays, in whole gold nuggets: the one place where quality of service becomes money. Their goodwill
 * (`value`) starts full, drains while they wait and ride, and drops with every hard landing or fall (`offend`).
 */
export interface Pay {
  /** A perfect service's fare, and what was taken off it: a slow pickup or ride, rough handling, a rescue from the water. */
  full: number; slow: number; rough: number; rescue: number;
  /** On top: a perfect landing at the end of a ride with nothing gone wrong. */
  tip: number;
  total: number;
}

type Rider = Pick<Passenger, 'value' | 'rough' | 'rescued' | 'soft'>;

const nuggets = (goodwill: number, T: Tuning) => Math.ceil(goodwill / T.fare.nugget);

/** Takes `cost` off a passenger's goodwill for rough handling, never below the least they pay (`rough` is then set, even to 0: a mishap). */
export function offend(p: Rider, cost: number, T: Tuning) {
  const left = Math.max(T.fare.min, p.value - cost);
  p.rough = (p.rough ?? 0) + p.value - left;
  p.value = left;
}

export function payment(p: Rider, T: Tuning): Pay {
  const full = nuggets(T.fare.start, T), unhurried = nuggets(p.value + (p.rough ?? 0), T), fare = nuggets(p.value, T);
  const rescue = p.rescued ? fare - Math.ceil(fare * T.overboard.rescueShare) : 0;
  const tip = p.soft && p.rough === undefined && !p.rescued ? T.fare.tip : 0;
  return { full, slow: full - unhurried, rough: unhurried - fare, rescue, tip, total: fare - rescue + tip };
}
