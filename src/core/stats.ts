import type { Tuning } from './tuning';
import type { System, World } from './world';

/** One pilot's run through a level. */
export interface PilotStats {
  id: number;
  delivered: number;
  /** Nuggets earned: `fares` (what perfect service would pay) less what was lost, plus tips (fare.ts Pay). */
  nuggets: number; fares: number; slow: number; rough: number; rescue: number; tips: number;
  hardLandings: number; perfectLandings: number; crashes: number;
  stoneDrops: number;
  /** A dropped stone that knocked out the pterodactyl or shook a fruit loose. */
  stoneHits: number;
  fruit: number; pteroHits: number;
}
export interface Stats {
  /** Seconds of play until the level was cleared. */
  time: number;
  /** Passenger-seconds spent waiting impatiently (see TUNING.impatientAfter). */
  impatient: number;
  /** Passenger-seconds spent waiting at all. */
  waited: number;
  /** Passengers knocked off a pad by a copter, fished out of the water, and drowned or fallen onto lower ground (failed fares). */
  knocked: number;
  rescued: number;
  drowned: number;
  fell: number;
  /** Those a leaf parachute opened for; also how many the pilots have used up (overboard.ts leavesLeft). */
  floated: number;
  pilots: PilotStats[];
  /** Who dropped the stone last, so its hit is theirs. */
  dropper: number | null;
}

export const newStats = (): Stats => ({ time: 0, impatient: 0, waited: 0, knocked: 0, rescued: 0, drowned: 0, fell: 0, floated: 0, pilots: [], dropper: null });

export const PILOT_STAT_KEYS = ['delivered', 'nuggets', 'fares', 'slow', 'rough', 'rescue', 'tips', 'hardLandings', 'perfectLandings', 'crashes', 'stoneDrops', 'stoneHits', 'fruit', 'pteroHits'] as const;

export function pilotStats(s: Stats, id: number): PilotStats {
  let p = s.pilots.find(q => q.id === id);
  if (!p) { p = { id, ...Object.fromEntries(PILOT_STAT_KEYS.map(k => [k, 0])) } as PilotStats; s.pilots.push(p); }
  return p;
}

/** The id that keeps the numbers of a guest who left and came back: they count for the level, but are nobody's pay. */
export const GONE = -1;
/** Moves pilot `id`'s numbers to GONE, so they start afresh. */
export function setAside(s: Stats, id: number) {
  const was = s.pilots.find(p => p.id === id);
  if (!was) return;
  s.pilots = s.pilots.filter(p => p !== was);
  const gone = pilotStats(s, GONE);
  for (const k of PILOT_STAT_KEYS) gone[k] += was[k];
}

/** Every pilot's numbers added up. */
export const totals = (s: Stats): Omit<PilotStats, 'id'> =>
  Object.fromEntries(PILOT_STAT_KEYS.map(k => [k, s.pilots.reduce((n, p) => n + p[k], 0)])) as Omit<PilotStats, 'id'>;

/** One rule: no crashes and a perfect landing for every fare delivered. */
export function rank(s: Stats): string | null {
  const t = totals(s);
  return t.crashes === 0 && t.delivered > 0 && t.perfectLandings >= t.delivered ? 'Stone-cold pro!' : null;
}

/** Passengers lost for good. */
export const lost = (s: Pick<Stats, 'drowned' | 'fell'>) => s.drowned + s.fell;

/** Seconds a passenger stood waiting, on average, over everyone who came out. */
export const averageWait = (s: Stats) => s.waited / Math.max(1, totals(s).delivered + lost(s));

/** One to three stones: the share of full fares the service earned, counting the lost as unpaid. */
export function rating(s: Stats, T: Tuning): 1 | 2 | 3 {
  const t = totals(s), full = (t.delivered + lost(s)) * (T.fare.start / T.fare.nugget), share = full ? t.nuggets / full : 0;
  return share >= T.rating[1] ? 3 : share >= T.rating[0] ? 2 : 1;
}

/** Counts the level's run from this tick's events; runs after the rules, on the host only (the guest gets it in the snapshot). */
export const stats: System = (w: World) => {
  const s = w.stats, T = w.T;
  for (const c of w.copters) pilotStats(s, c.id);
  if (w.done) return; // the run is over: what happens behind the results does not count
  s.time += T.dt;
  s.waited += T.dt * w.passengers.filter(p => p.state === 'waiting' || p.state === 'boarding').length;
  const impatientBelow = T.fare.start - T.fare.decayPerSecond * T.impatientAfter;
  s.impatient += T.dt * w.passengers.filter(p => p.state === 'waiting' && p.value <= impatientBelow).length;
  for (const e of w.events) {
    const p = 'copter' in e ? pilotStats(s, e.copter) : null;
    switch (e.type) {
      case 'delivered': {
        const { pay } = e;
        p!.delivered++; p!.nuggets += pay.total; p!.fares += pay.full; p!.slow += pay.slow; p!.rough += pay.rough; p!.rescue += pay.rescue; p!.tips += pay.tip;
        break;
      }
      case 'hardLanding': p!.hardLandings++; break;
      case 'perfectLanding': p!.perfectLandings++; break;
      case 'crash': p!.crashes++; break;
      case 'stoneDropped': p!.stoneDrops++; s.dropper = e.copter; break;
      case 'fruitEaten': case 'snack': p!.fruit++; break;
      case 'pteroHit': p!.pteroHits++; break;
      case 'passengerKnocked': s.knocked++; break;
      case 'passengerRescued': s.rescued++; break;
      case 'passengerDrowned': s.drowned++; break;
      case 'passengerFell': s.fell++; break;
      case 'pteroKnockedOut': case 'fruitFell': if (s.dropper !== null) pilotStats(s, s.dropper).stoneHits++; break;
    }
  }
};
