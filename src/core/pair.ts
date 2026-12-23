import { blockers, hitAny, sweep } from './collide';
import { isAlive, type Copter, type Home } from './copter';
import { hostSystems } from './game';
import { boxAt, type Point } from './geom';
import { padCentre, type Level } from './level';
import { flooded } from './passengers';
import { bringBack, raceHome, raceSystems } from './race';
import { flyCopters, startOf, type System, type World } from './world';

/**
 * Two pilots on one computer share one picture (never a split screen), so they may not get further
 * apart than it can hold at its smallest size. Levels are all narrower than that picture: only heights matter.
 */
const IDS = [0, 1];
/** The picture's smallest size; world px kept clear round a copter: beside it, above it (its flag) and below it. */
export const PICTURE = { smallest: 1 / 3, side: 152, top: 210, bottom: 105 };
/** The furthest apart two copters' heights may get; over the last `BRAKE` px the way apart gets ever slower. */
export const reach = (T: World['T']) => T.screen.h / PICTURE.smallest - PICTURE.top - PICTURE.bottom;
const BRAKE = 150, SLOWS = 4;

const other = (w: World, c: Copter) => w.copters.find(o => o !== c);

/**
 * Holds a flying copter back at the limit by taking away only its speed away from the other one. It never adds speed and
 * never moves a copter that stands, so it cannot push anyone into rock or make a landing harder.
 */
export const tethered = (fly: System): System => (w, inputs) => {
  const was = new Map(w.copters.filter(isAlive).map(c => [c, c.y]));
  fly(w, inputs);
  for (const c of w.copters) {
    const o = other(w, c), y0 = was.get(c), T = w.T;
    if (!o || y0 === undefined || !isAlive(c) || !isAlive(o) || c.ground) continue;
    const away = Math.sign(c.y - o.y), most = Math.max(0, reach(T) - Math.abs(c.y - o.y)) * SLOWS;
    if (c.vy * away > most) c.vy = most * away;
    const over = (c.y - y0) * away - most * T.dt;
    if (over <= 0) continue;
    const box = boxAt(c, T.copter.w, T.copter.h);
    sweep(box, 'y', -over * away, blockers(w.level), T.maxSubstep);
    c.y = box.y + T.copter.h / 2;
  }
};

/** Two spots side by side on the ground a copter parked at `at` stands on: skids on it, clear of rock, of the stone and of whoever waits there. As far apart as a copter is long if there is room, and nearest to `at`. */
export function sideBySide(level: Level, T: World['T'], at: Point): [Point, Point] {
  const half = T.copter.skids / 2, foot = at.y + T.copter.h / 2, rocks = blockers(level);
  const pad = level.solids.find(r => at.x >= r.x && at.x <= r.x + r.w && Math.abs(r.y - foot) < 4);
  if (!pad) return [at, at];
  const taken = [...level.caves.filter(c => c.floor === pad.y).map(c => ({ x: c.x + c.w - T.walk.edgeGap, w: 14 })), ...(level.stone && level.stone.y === pad.y ? [{ x: level.stone.x, w: T.stone.w / 2 }] : [])];
  const free = (x: number) => x - half >= pad.x && x + half <= pad.x + pad.w && taken.every(t => Math.abs(t.x - x) >= half + t.w) && !hitAny(boxAt({ x, y: at.y }, T.copter.w, T.copter.h), rocks);
  for (let gap = T.copter.drawn; gap >= T.copter.skids; gap -= 4) for (let off = 0; off < pad.w; off += 4) for (const mid of [at.x - off, at.x + off])
    if (free(mid - gap / 2) && free(mid + gap / 2)) return [{ x: mid - gap / 2, y: at.y }, { x: mid + gap / 2, y: at.y }];
  return [at, at];
}
/** The level with a start of their own for each of two pilots here; a race has them already. */
export const apart = (level: Level, T: World['T']): Level => level.race ? level : { ...level, starts: sideBySide(level, T, level.start) };

/** Where a crashed copter comes back: the start if the picture can hold it and the other one, else the dry pad nearest the start that it can. */
export function pairHome(w: World, c: Copter): Home {
  const start = startOf(w.level, c.id), o = other(w, c), T = w.T, most = reach(T) - BRAKE, stamina = T.stamina.max;
  const far = (p: { y: number }) => o && isAlive(o) ? Math.abs(p.y - o.y) : 0;
  if (far(start) <= most) return { ...start, stamina };
  const pads = w.level.caves.filter(k => !flooded(w, k.n)).map(k => sideBySide(w.level, T, padCentre(k, T.copter.h))[c.id] ?? padCentre(k, T.copter.h));
  const off = (p: { x: number; y: number }) => Math.hypot(p.x - start.x, p.y - start.y);
  const home = pads.filter(p => far(p) <= most).sort((a, b) => off(a) - off(b))[0] ?? pads.sort((a, b) => far(a) - far(b))[0] ?? start;
  return { ...home, stamina };
}

/** Where a copter is, or will be back in a moment if it has crashed. */
export const placeIn = (w: World, c: Copter): Point => isAlive(c) ? c : w.level.race ? raceHome(w, c) : pairHome(w, c);

/** The game's own rules with both copters flown here, and the shared picture's on top. */
export const pairSystems = (level: Level): System[] =>
  level.race ? [...raceSystems(IDS), bringBack] : hostSystems(IDS, tethered(flyCopters(IDS, pairHome)));
