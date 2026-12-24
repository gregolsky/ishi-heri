import { blockers, hitAny } from './collide';
import { isAlive, type Copter, type Home } from './copter';
import { hostSystems } from './game';
import { boxAt, type Point } from './geom';
import type { Level } from './level';
import { bringBack, raceHome, raceSystems } from './race';
import { flyCopters, startOf, type System, type World } from './world';

const IDS = [0, 1];
/**
 * Two pilots on one computer share one picture (never a split screen). It never holds a copter back: it can get small enough
 * for any two places in a level. `smallest`: in a race, and in every level that fits; world px kept clear round a copter: beside
 * it, above it and below it; `flag`: from its middle up to its flag's foot, and the flag's own height, which is in screen px.
 */
export const PICTURE = { smallest: 1 / 3, side: 152, top: 210, bottom: 105, flag: { up: 116, h: 30 } };
/** The smallest size this level's picture may need: one copter against its roof, flag and all, the other on its floor. */
export const smallest = (level: Level, T: World['T']): number =>
  level.race ? PICTURE.smallest : Math.min(PICTURE.smallest, (T.screen.h - PICTURE.flag.h) / (level.height - T.copter.h / 2 + PICTURE.flag.up));

/** Two spots side by side on the ground a copter parked at `at` stands on: skids on it, clear of rock, of the stone and of whoever waits there. As far apart as a copter is long if there is room, and nearest to `at`. */
export function sideBySide(level: Level, T: World['T'], at: Point): [Point, Point] {
  const half = T.copter.skids / 2, foot = at.y + T.copter.h / 2, rocks = blockers(level);
  const pad = level.solids.find(r => at.x >= r.x && at.x <= r.x + r.w && Math.abs(r.y - foot) < 4);
  if (!pad) return [at, at];
  const taken = [...level.caves.filter(c => c.floor === pad.y).map(c => ({ x: c.x + c.w - T.walk.edgeGap, w: (T.copter.drawn + T.overboard.body.w) / 2 - half + 4 })), ...(level.stone && level.stone.y === pad.y ? [{ x: level.stone.x, w: T.stone.w / 2 }] : [])];
  const free = (x: number) => x - half >= pad.x && x + half <= pad.x + pad.w && taken.every(t => Math.abs(t.x - x) >= half + t.w) && !hitAny(boxAt({ x, y: at.y }, T.copter.w, T.copter.h), rocks);
  for (let gap = T.copter.drawn; gap >= T.copter.skids; gap -= 4) for (let off = 0; off < pad.w; off += 4) for (const mid of [at.x - off, at.x + off])
    if (free(mid - gap / 2) && free(mid + gap / 2)) return [{ x: mid - gap / 2, y: at.y }, { x: mid + gap / 2, y: at.y }];
  return [at, at];
}
/** The level with a start of their own for each of two pilots here; a race has them already. */
export const apart = (level: Level, T: World['T']): Level => level.race ? level : { ...level, starts: sideBySide(level, T, level.start) };

/** Where a crashed copter comes back: its own start. */
export const pairHome = (w: World, c: Copter): Home => ({ ...startOf(w.level, c.id), stamina: w.T.stamina.restTo });

/** Where a copter is, or will be back in a moment if it has crashed. */
export const placeIn = (w: World, c: Copter): Point => isAlive(c) ? c : w.level.race ? raceHome(w, c) : pairHome(w, c);

/** The game's own rules with both copters flown here, and in a race the shared picture's on top. */
export const pairSystems = (level: Level): System[] =>
  level.race ? [...raceSystems(IDS), bringBack] : hostSystems(IDS, flyCopters(IDS, pairHome));
