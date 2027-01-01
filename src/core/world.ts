import { buzz, pranked, type BasketWorld } from './baskets';
import { IDLE, isAlive, newCopter, stepCopter, type Copter, type Home, type PilotInput } from './copter';
import type { Events } from './events';
import type { Point } from './geom';
import type { SpiderState } from './spider';
import type { Level, Weight } from './level';
import { pressGear } from './gearKey';
import { newStats, type Stats } from './stats';
import type { Tuning } from './tuning';
import { tuningOf, type Gear } from './upgrades';
import { waterNow } from './water';
import { stepWeather, windNow } from './weather';

/**
 * waiting at their cave → boarding (walking to the parked copter) → hopIn (over the tub rim) → riding → hopOut →
 * leaving (walking from the copter to the cave door) → thanking → entering (fading into the door) → gone.
 * walking: dropped in a crash, on their way back.
 * Touched by a copter while waiting or boarding: knocked (a fall arc) → in water: swimming → drowning (the last
 * seconds) → gone, unless they reach a floating copter (hopIn); on their own ledge: stunned → walkingBack → waiting; on other ground: gone,
 * unless a leaf parachute opens on the way: floating → landed → walking.
 */
export type PassengerState = 'emerging' | 'waiting' | 'boarding' | 'hopIn' | 'riding' | 'hopOut' | 'leaving' | 'thanking' | 'entering' | 'walking'
  | 'knocked' | 'swimming' | 'drowning' | 'stunned' | 'walkingBack' | 'floating' | 'landed';
export const PASSENGER_STATES: readonly PassengerState[] = ['emerging', 'waiting', 'boarding', 'hopIn', 'riding', 'hopOut', 'leaving', 'thanking', 'entering', 'walking',
  'knocked', 'swimming', 'drowning', 'stunned', 'walkingBack', 'floating', 'landed'];

export interface Passenger {
  id: number;
  from: number;
  to: number;
  weight: Weight;
  state: PassengerState;
  /** Their copter, from boarding until they are out of it. */
  copter: number | null;
  /** Where they stand (feet) when on foot; during a hop, the ground end of it; in water, on its surface. */
  x: number;
  y: number;
  /** Speed while knocked off (px/s). */
  vx: number;
  vy: number;
  /** Seconds of breath left in the water; above 0 also marks a hop in as a rescue from the water. */
  air: number;
  /** Their goodwill, which sets what they pay (fare.ts); drops while they wait and ride. */
  value: number;
  /** Goodwill lost to rough handling. */
  rough?: number;
  /** Pulled out of the water: they pay half. */
  rescued?: boolean;
  /** Their copter's last touchdown was a perfect landing. */
  soft?: boolean;
  /** Seconds left: until a walking (dropped) passenger is back at their cave, of a hop, of thanks, of fading into the door, of a leaf parachute unfolding, of standing where it set them down. */
  back: number;
}

export interface Stone { x: number; y: number; vx: number; vy: number; heldBy: number | null; resting: boolean; gone: number; home: Point }
export interface Fruit { x: number; y: number; vy: number; resting: boolean }
export interface Ptero { out: number }

export interface World {
  level: Level;
  T: Tuning;
  /** Each copter's upgrades, by copter id. */
  gear: Record<number, Gear>;
  t: number;
  copters: Copter[];
  passengers: Passenger[];
  /** Index of the next fare in the level's list to open. */
  nextFare: number;
  /** Fares that never came out: their cave was under water. */
  skipped: number;
  /** Losses allowed when a guest left: they stay allowed, though fewer passengers are to come. */
  mayLose: number;
  nextId: number;
  delivered: number;
  score: number;
  /** Seconds each copter has been parked at its current cave. */
  parked: Record<number, number>;
  stone: Stone | null;
  fruit: Fruit | null;
  ptero: Ptero | null;
  /** The level is over: cleared, or failed (goal.ts isFailed). */
  done: boolean;
  /** Seconds since too many passengers were lost to clear the level; 0 while it can still be cleared. */
  failing: number;
  /** The level's run so far, for the stats screen. */
  stats: Stats;
  events: Events;
  /** When someone last fell to their death; the host's only, so a level is not cleared before their ghost is gone. */
  fellAt?: number;
  /** Two racers on one computer: seconds added to a copter's time for being brought back behind the leader (race.ts bringBack). */
  late?: Record<number, number>;
  /** Each spider's knock-out (spider.ts), in the level's order: missing where the level has none. */
  spiders?: SpiderState[];
  /** The torches burning (their places in the level's list), as this computer's picture has them (caveLight.ts): no rule reads it. Missing where the level has none. */
  lit?: number[];
  /** Falling baskets (baskets.ts): missing where there are none (races, tests, an older guest online). */
  baskets?: BasketWorld;
}

export type Inputs = Record<number, PilotInput>;

/** One rule of the game, run once per tick on the shared world. */
export type System = (w: World, inputs: Inputs) => void;

export const inputOf = (inputs: Inputs, id: number): PilotInput => inputs[id] ?? IDLE;

/** Where a copter begins. */
export const startOf = (level: Level, id: number): Point => (level.race?.starts ?? level.starts)?.[id] ?? level.start;

const raced = new WeakMap<Tuning, Tuning>();
/** A race's tuning: the short stamina bar that resting fills (one object per table, so tuningOf's cache holds). */
export const forRace = (T: Tuning): Tuning => { let r = raced.get(T); if (!r) raced.set(T, r = { ...T, stamina: T.raceStamina }); return r; };

/** `gears`: each pilot's upgrades, in the pilots' order; a race is flown without. */
export function newWorld(level: Level, pilots: string[], T: Tuning, gears: readonly Gear[] = []): World {
  const gear = level.race ? {} : { ...gears };
  if (level.race) T = forRace(T);
  return {
    level, T, gear, t: 0,
    copters: pilots.map((p, i) => newCopter(i, p, startOf(level, i), tuningOf({ T, gear }, i))),
    passengers: [], nextFare: 0, skipped: 0, mayLose: 0, nextId: 0, delivered: 0, score: 0, parked: {},
    stone: level.stone && { x: level.stone.x, y: level.stone.y - T.stone.h / 2, vx: 0, vy: 0, heldBy: null, resting: true, gone: 0, home: level.stone },
    fruit: null,
    ptero: level.ptero && { out: 0 },
    ...(level.spiders?.length ? { spiders: level.spiders.map(() => ({ since: 0, time: 0, from: 0 })) } : {}),
    done: false, failing: 0, stats: newStats(), events: [],
  };
}

export const copterById = (w: World, id: number): Copter | undefined => w.copters.find(c => c.id === id);

/** Flies the copters this machine simulates; the others arrive over the network. `home`: where a crashed one comes back, if not at the start. */
export const flyCopters = (ids: readonly number[], home?: (w: World, c: Copter) => Home): System => (w, inputs) => {
  for (const c of w.copters) if (ids.includes(c.id)) {
    const inp = pranked(w, c.id, inputOf(inputs, c.id));
    if (isAlive(c)) stepWeather(c, w.level, w.T, w.t, w.events, inp.up);
    if (inp.useGear) pressGear(w, c);
    buzz(w, c);
    stepCopter(c, inp, w.level, tuningOf(w, c.id), w.events, waterNow(w.level, w.t), windNow(w.level, w.T, w.t), home?.(w, c));
  }
};

/** Runs one tick: clears last tick's events, then every system in order. */
export function stepWorld(w: World, inputs: Inputs, systems: readonly System[]): void {
  w.events = [];
  w.t += w.T.dt;
  for (const s of systems) s(w, inputs);
}
