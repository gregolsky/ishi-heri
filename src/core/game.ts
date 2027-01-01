import { baskets } from './baskets';
import { fruit } from './fruit';
import { goal } from './goal';
import { loads, passengers } from './passengers';
import { ptero } from './ptero';
import { spiders } from './spider';
import { guestRaceSystems, raceSystems } from './race';
import { stats } from './stats';
import { stone } from './stone';
import type { Level } from './level';
import { flyCopters, type System } from './world';

/**
 * The whole game, as run by the host (or a solo player): weigh the copters, fly the local ones,
 * then the world's rules. Order matters: passengers read this tick's crash and landing events, stats read everything, and the goal ends the level by them.
 */
export const hostSystems = (localCopters: readonly number[], fly = flyCopters(localCopters)): System[] =>
  [loads, fly, ptero, spiders, stone, fruit, baskets, passengers, stats, goal];

/** A guest only flies its own copter; the rest of the world comes from the host. */
export const guestSystems = (ownCopter: number): System[] => [flyCopters([ownCopter])];

/** A way to play: the rules each side runs, and which map in the list follows map `i` once it is over. */
export interface Rules { host(localCopters: readonly number[]): System[]; guest(ownCopter: number): System[]; next(i: number): number }
const FARES: Rules = { host: hostSystems, guest: guestSystems, next: i => i + 1 };
/** After a race comes the rematch. */
const RACE: Rules = { host: raceSystems, guest: guestRaceSystems, next: i => i };
export const rulesOf = (level: Level): Rules => level.race ? RACE : FARES;
