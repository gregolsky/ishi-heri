import type { PilotInput } from '../core/copter';
import { ALL_SETS } from './keyboard';
import { CONTROLS, type Key } from './menu';

/** Two pilots on one computer: which key sets fly whom, and what both have to agree on. */

/** The key sets (ALL_SETS) of pilot 1 and pilot 2. */
export type Seats = [number[], number[]];
/** One pad flies pilot 2 and leaves the whole keyboard to pilot 1; two pads fly one each. */
export function seatsFor(pads: readonly number[]): Seats {
  const [a, b] = [...pads].sort();
  return a === undefined ? [[0], [1]] : b === undefined ? [[0, 1], [a]] : [[a], [b]];
}
const isPad = (set: number) => set === 2 || set === 3;
const setOf = (code: string) => code === 'NumpadEnter' ? 1 : code === 'Pad0Menu' ? 2 : code === 'Pad1Menu' ? 3 : ALL_SETS.findIndex(s => Object.values(s).includes(code));

/** Whose key it is: 0, 1, or -1 for nobody's own (Esc, X). */
export const whoPressed = (seats: Seats, code: string) => { const set = setOf(code); return set < 0 ? -1 : seats.findIndex(s => s.includes(set)); };
/** The seats once this key is pressed: a pad without a pilot takes one; else the same object. */
export const takeSeat = (seats: Seats, code: string): Seats => { const set = setOf(code); return isPad(set) && whoPressed(seats, code) < 0 ? seatsFor([...seats.flat().filter(isPad), set]) : seats; };
/** The seats once pads are gone: the keyboard takes over. `here`: is that pad (0 or 1) still in use? */
export const withoutPads = (seats: Seats, here: (pad: number) => boolean): Seats => { const pads = seats.flat().filter(isPad), left = pads.filter(s => here(s - 2)); return left.length === pads.length ? seats : seatsFor(left); };

/** What a pilot's stone key is called. */
export const stoneKey = (sets: readonly number[]) => sets[0] === 0 ? 'Space' : sets[0] === 1 ? 'Enter' : 'Stone';
/** One pilot's keys as caps on the screen: the label, and the codes that light it. */
export function caps(sets: readonly number[]): { label: string; codes: string[] }[] {
  const keys = ['up', 'left', 'right', 'down', 'drop', 'useGear'] as const satisfies readonly (keyof PilotInput)[];
  const own = sets.length === 1 && !isPad(sets[0]!), side = sets[0]! + 1;
  const names = own ? [CONTROLS[0]![side]!, ...CONTROLS[1]![side]!.split(' '), CONTROLS[2]![side]!, CONTROLS[3]![side]!, 'Shift'] : ['Pedal', 'Left', 'Right', 'Unwind', 'Stone', 'Gear'];
  return keys.map((k, i) => ({ label: names[i]!, codes: sets.map(s => ALL_SETS[s]![k]) }));
}

/** The mouse is nobody's: it asks, and either pilot's key agrees. */
export const MOUSE = 2;
/** A choice two pilots share. `by`: who has asked for the item under the cursor, or null. */
export interface Shared { cursor: number; by: number | null }
/** `pick`: the item both want. `alone`: an item one pilot may choose. */
export function stepShared(s: Shared, n: number, a: Key, who: number, alone = -1): Shared & { pick?: number } {
  if (a === 'up' || a === 'down') return { cursor: (s.cursor + (a === 'up' ? n - 1 : 1)) % n, by: null };
  if (a !== 'ok' || who < 0) return s;
  return s.cursor === alone || (s.by !== null && s.by !== who) ? { cursor: s.cursor, by: null, pick: s.cursor } : { cursor: s.cursor, by: who };
}
/** Who still has to agree and with which key. */
export const missing = (by: number, seats: Seats) => by === MOUSE ? `${stoneKey(seats[0])} or ${stoneKey(seats[1])}` : `Pilot ${2 - by}: ${stoneKey(seats[1 - by]!)}`;
/** An item's words, once one of the two has asked for it. */
export const asked = (items: readonly string[], s: Shared, seats: Seats) => items.map((l, i) => i === s.cursor && s.by !== null ? `${l === 'Restart level' ? 'Restart' : l}? ${missing(s.by, seats)}` : l);

/** What the screens after a level or a race need to know of two pilots here. */
export interface Crew { seats: () => Seats; names: readonly [string, string] }
