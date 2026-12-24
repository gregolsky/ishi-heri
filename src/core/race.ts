import { isAlive, type Copter, type Home } from './copter';
import { boxAt, clamp, overlaps, type Rect } from './geom';
import type { Course } from './level';
import { ptero } from './ptero';
import { flyCopters, startOf, type System, type World } from './world';

/**
 * The race (docs/RACE.md): two laps out and back through numbered gates, pure flying, no fares and no upgrades. Each
 * pilot's own machine counts its gates and its time, so the delay of the line costs neither side anything.
 */

/** Seconds on the start before "go". */
export const COUNTDOWN = 3;
/** Seconds the others get to finish once the first has. */
export const LAST = 30;
/** A crashed copter keeps its stamina, but never comes back with less than this. */
const CRASH_STAMINA = 30;

/** How many gates must be passed in all: the start, then out and back for each lap. */
export const passes = (race: Course) => 1 + race.laps * 2 * (race.gates.length - 1);
/** The k-th gate to pass (from 0), or nothing past the finish. */
export function gateAt(race: Course, k: number): Rect | undefined {
  const n = race.gates.length, lap = 2 * (n - 1), i = k % lap;
  return k < passes(race) ? race.gates[i < n ? i : lap - i] : undefined;
}
/** Which way the course runs towards the k-th gate: 1 out, -1 back. */
export const legDir = (race: Course, k: number): 1 | -1 => k === 0 || (k - 1) % (2 * (race.gates.length - 1)) < race.gates.length - 1 ? 1 : -1;
/** The lap, from 1, of a pilot who has passed k gates. */
export const lapOf = (race: Course, k: number) => clamp(Math.ceil(k / (2 * (race.gates.length - 1))), 1, race.laps);
/** The gate of this lap a pilot who has passed k gates is flying to, from 1, of so many; null before the start gate, which opens the first lap. */
export function lapGate(race: Course, k: number): { n: number; of: number } | null {
  const of = 2 * (race.gates.length - 1);
  return k > 0 ? { n: Math.min(k - (lapOf(race, k) - 1) * of, of), of } : null;
}

/** Seconds since "go"; below 0 while counting down. */
export const raceClock = (w: Pick<World, 't'>) => w.t - COUNTDOWN;

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Where a crashed racer comes back: the last gate passed, or the start. */
export const raceHome = (w: World, c: Copter): Home => {
  const last = c.passed > 0 && gateAt(w.level.race!, c.passed - 1);
  return { ...(last ? centre(last) : startOf(w.level, c.id)), stamina: Math.max(CRASH_STAMINA, c.stamina) };
};

/** Parked on their starts until "go", then flying. */
const fly = (ids: readonly number[]): System => {
  const flying = flyCopters(ids, raceHome);
  return (w, inputs) => {
    if (raceClock(w) >= 0) return flying(w, inputs);
    for (const c of w.copters) if (ids.includes(c.id)) Object.assign(c, startOf(w.level, c.id), { vx: 0, vy: 0, ang: 0, ground: true });
  };
};

const gates = (ids: readonly number[]): System => w => {
  if (w.done) return;
  const race = w.level.race!;
  for (const c of w.copters) if (ids.includes(c.id) && isAlive(c)) {
    const g = gateAt(race, c.passed);
    if (!g || !overlaps(g, boxAt(c, w.T.copter.w, w.T.copter.h))) continue;
    if (++c.passed === passes(race)) c.finish = Math.round((raceClock(w) + (w.late?.[c.id] ?? 0)) / w.T.dt) * w.T.dt; // whole ticks, so equal times are exactly equal
  }
};

/** Over once everyone still here has finished, or has had LAST seconds since the first did. */
const finish: System = w => {
  const times = w.copters.map(c => c.finish).filter(t => t > 0);
  if (times.length && (times.length === w.copters.length || raceClock(w) >= Math.min(...times) + LAST)) w.done = true;
};

export const raceSystems = (ids: readonly number[]): System[] => [fly(ids), ptero, gates(ids), finish];
export const guestRaceSystems = (id: number): System[] => [fly([id]), gates([id])];

type Result = Pick<Copter, 'passed' | 'finish' | 'crashes'>;
/** Seconds a guest's clock may run behind the host's. */
const LAG = 10;
/**
 * What the host believes of a guest's report. Never fewer gates than before nor crashes (a page that starts anew says 0), nothing before "go" (that is left over from
 * the race before), and nothing once the race is over. The time is the guest's own, as long as the line can explain the difference to the host's clock.
 */
export function believed(w: Pick<World, 't' | 'level' | 'done'>, had: Result, says: Result): Result {
  const { race } = w.level, clock = raceClock(w);
  const crashes = !race ? says.crashes : w.done || clock <= 0 ? had.crashes : Math.max(had.crashes, says.crashes);
  if (!race || w.done || clock <= 0 || had.finish > 0 || says.passed < had.passed) return { passed: had.passed, finish: had.finish, crashes };
  const passed = Math.min(says.passed, passes(race));
  return { passed, crashes, finish: passed === passes(race) ? clamp(says.finish, Math.max(clock / 2, clock - LAG), clock + LAG) : 0 };
}

/** How far behind the leader a racer may fall and still be in the picture two pilots share. */
export const FALL_OUT = 2000;
/** Seconds added for each gate missed: flying from one to the next takes 2.2 s at racing pace, 2.9 with the rest it costs. */
export const PER_GATE = 3;
/**
 * Two racers on one computer: the picture follows the leader, and one who falls out of it is brought to the last gate the
 * leader passed. The gates between count as passed, each for PER_GATE seconds on the finish time.
 */
export const bringBack: System = w => {
  const [lead, last] = standings(w);
  if (w.done || !lead || !last || lead.finish > 0 || !isAlive(last) || Math.abs(lead.x - last.x) <= FALL_OUT) return;
  const missed = lead.passed - last.passed;
  if (missed <= 0) return;
  w.late = { ...w.late, [last.id]: (w.late?.[last.id] ?? 0) + missed * PER_GATE };
  last.passed = lead.passed;
  Object.assign(last, raceHome(w, last), { vx: 0, vy: 0, ang: 0, ground: false, hurt: w.T.invulnerableTime });
};

/** The copters in race order: finishers by their time, then by gates passed, then by the way left to the next gate. */
export function standings(w: Pick<World, 'copters' | 'level'>): Copter[] {
  const race = w.level.race!;
  const left = (c: Copter) => { const g = gateAt(race, c.passed); return g ? Math.hypot(centre(g).x - c.x, centre(g).y - c.y) : 0; };
  return [...w.copters].sort((a, b) => (a.finish || Infinity) - (b.finish || Infinity) || b.passed - a.passed || left(a) - left(b));
}

/** A copter's place, from 1; equal finish times share it. */
export function placeOf(w: Pick<World, 'copters' | 'level'>, c: Copter): number {
  return 1 + standings(w).findIndex(o => o === c || (c.finish > 0 && o.finish === c.finish));
}
