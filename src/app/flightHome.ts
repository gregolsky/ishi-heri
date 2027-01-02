import { clamp } from '../core/geom';
import type { Level, Weight } from '../core/level';
import { TUNING as T } from '../core/tuning';
import type { Passenger } from '../core/world';
import type { View } from './camera';

/** The way home after the last level: through every land, back to where the first flight began. Where everything is, by time; endingScene.ts draws it. */

interface Spot { x: number; y: number }
/** `from`, `to`: the first copter's skids, by way of `bend`; `cam`: the view's corner, from and to. */
interface Leg { level: string; time: number; from: Spot; to: Spot; bend?: Spot; cam: readonly [Spot, Spot] }
const at = (x: number, y: number): Spot => ({ x, y });
export const LEGS: readonly Leg[] = [
  { level: 'Mountain Heart', time: 5, from: at(1690, 470), to: at(1150, 530), cam: [at(880, 232), at(560, 232)] },
  { level: 'Caldera', time: 5, from: at(1500, 430), to: at(620, 430), cam: [at(1060, 236), at(60, 236)] },
  { level: 'Frozen Lake', time: 5, from: at(1520, 960), to: at(660, 960), cam: [at(1080, 760), at(110, 760)] },
  { level: 'Dune Sea', time: 5, from: at(1380, 420), to: at(960, 760), bend: at(1130, 560), cam: [at(960, 190), at(560, 560)] },
  { level: 'Canopy', time: 5, from: at(1240, 340), to: at(610, 360), cam: [at(800, 84), at(60, 84)] },
  { level: 'First Flight', time: 13, from: at(1400, 520), to: at(330, 1200), bend: at(330, 520), cam: [at(320, 330), at(0, 740)] },
];
/** A leg on the levels as they are: `map` is the level's place among them. */
export interface Shot extends Leg { map: number; home: boolean }
export const shotsOf = (levels: readonly Level[]): Shot[] =>
  LEGS.flatMap((leg, i) => { const map = levels.findIndex(l => l.name === leg.level); return map < 0 ? [] : [{ ...leg, map, home: i === LEGS.length - 1 }]; });

/** Seconds the last leg flies; then they stand by the cave. When "The end" comes. */
export const LANDS = 8.5, THE_END = 10;
/** Where two land beside each other, and where the second one flies beside the first: a little ahead and higher, and at home later. */
const PAIR_AT = [170, 400] as const, BEHIND = { late: 0.9, x: -230, y: -30 };

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
function along(shot: Shot, i: number, of: number, t: number): Spot & { k: number } {
  const { from, bend } = shot, to = shot.home && of > 1 ? { ...shot.to, x: PAIR_AT[i]! } : shot.to;
  const u = clamp((t - (shot.home ? i * BEHIND.late : 0)) / (shot.home ? LANDS - BEHIND.late : shot.time), 0, 1), k = shot.home ? 1 - (1 - u) ** 1.6 : u;
  const mid = bend ? { x: shot.home ? to.x : bend.x, y: bend.y } : { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const x = mix(mix(from.x, mid.x, k), mix(mid.x, to.x, k), k), y = mix(mix(from.y, mid.y, k), mix(mid.y, to.y, k), k);
  const back = shot.home ? 0 : i, bob = 6 * Math.sin(t * 1.7 + i * 2) * (shot.home ? 1 - k : 1);
  return { x: x + back * BEHIND.x, y: y + back * BEHIND.y + bob, k };
}
/** Copter `i` of `of` after `t` s of a shot: its middle, speed and lean, as the sprites read them. */
export function flownAt(shot: Shot, i: number, of: number, t: number) {
  const d = 0.05, p = along(shot, i, of, t), was = along(shot, i, of, t - d), ground = shot.home && p.k >= 1;
  const vx = ground ? 0 : (p.x - was.x) / d, vy = ground ? 0 : (p.y - was.y) / d;
  return { x: p.x, y: p.y - T.copter.h / 2, vx, vy, ang: clamp(vx / 12, -20, 20), ground };
}
export function viewAt(shot: Shot, t: number): View {
  const u = clamp(t / (shot.home ? LANDS : shot.time), 0, 1), k = shot.home ? u * u * (3 - 2 * u) : u, [a, b] = shot.cam;
  return { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: T.screen.w, h: T.screen.h };
}

/** Where the whole cast waits at home: before the cave, and up the steps as on a stand. */
const HOME_X = [50, 105, 160, 215, 285, 470, 520, 622, 662, 702, 742, 782, 822];
const WEIGHTS: readonly Weight[] = ['light', 'normal', 'heavy'];
/** Everybody who sees them pass: two at each cave, and at home everyone there is room for beside the copters. */
export function folk(shot: Shot, level: Level, copters: number): Passenger[] {
  const landed = Array.from({ length: copters }, (_, i) => along(shot, i, copters, 2 * LANDS).x);
  const ground = (x: number) => Math.min(...level.solids.filter(s => x >= s.x && x < s.x + s.w && s.y > shot.cam[1].y + 60).map(s => s.y));
  const spots = shot.home ? HOME_X.filter(x => landed.every(l => Math.abs(l - x) >= 115)).map(x => at(x, ground(x))) : level.caves.flatMap(c => [at(c.x + 85, c.floor), at(c.x + c.w - 40, c.floor)]);
  return spots.slice(0, 12).map(({ x, y }, i) => {
    const who = (i * 5 + shot.map) % 12; // 5 and 12 share no factor: twelve different people
    return { id: who, weight: WEIGHTS[who % 3]!, from: 1, to: 1, state: 'thanking', copter: null, x, y, vx: 0, vy: 0, air: 0, value: T.fare.start, back: 0 };
  });
}
/** What one of them does at time `t`: bows for a moment, then hops and cheers; at home, once a copter is down, they only cheer. */
export function greeting(who: number, t: number, cheer: boolean): { bow: number | null; up: number } {
  const p = (t + who * 0.53) % 3.2;
  return !cheer && p < 1.5 ? { bow: p, up: 0 } : { bow: null, up: Math.round(9 * Math.abs(Math.sin((t + who * 0.21) * 7))) };
}
