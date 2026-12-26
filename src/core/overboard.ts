import { isAlive, type Copter } from './copter';
import { approach, clamp, overlaps, type Rect } from './geom';
import { caveByNumber } from './level';
import { offend } from './fare';
import { tuningOf } from './upgrades';
import { waterNow } from './water';
import type { Passenger, World } from './world';

/**
 * Knocked off a pad: a copter touching a waiting or boarding passenger
 * knocks them off in a short arc. Into water they swim, and drown unless a copter floats on that water for them to
 * swim to. Back on their own ledge they are stunned, then walk back to their spot; on any other ground the fall is fatal,
 * unless a leaf parachute is left: it opens as they start to come down, and once on the ground they go home the way riders
 * dropped in a crash do.
 */

/** A passenger's body, feet at (x, y). */
export const bodyOf = (p: Pick<Passenger, 'x' | 'y'>, T: World['T']): Rect =>
  ({ x: p.x - T.overboard.body.w / 2, y: p.y - T.overboard.body.h, w: T.overboard.body.w, h: T.overboard.body.h });
/** What of a copter knocks people over: the drawn copter, nose to tail, from its rotor hub to its skids. */
// shortcut: centred on the mast, though the art reaches 10 px further on the tail side; use the facing if anyone notices.
export const copterReach = (c: Copter, T: World['T']): Rect =>
  ({ x: c.x - T.copter.drawn / 2, y: c.y - T.copter.h / 2, w: T.copter.drawn, h: T.copter.h });

/**
 * The copter touching this passenger, if any: flying, landing or sliding into them. One already standing still on the
 * ground does not (default), so someone who walks back under a parked copter just boards it. Nor does one put down
 * there: a start is a pixel above its pad, and one that flew in would have touched them higher up.
 */
export const toucher = (w: World, p: Passenger) => w.copters.find(c => isAlive(c)
  && !((c.ground || Math.abs(c.y + w.T.copter.h / 2 - p.y) <= 1) && Math.abs(c.vx) <= w.T.park.maxSpeed)
  && overlaps(copterReach(c, w.T), bodyOf(p, w.T)));

export function knock(w: World, p: Passenger, c: Copter) {
  const O = w.T.overboard;
  Object.assign(p, { state: 'knocked', copter: null, vx: (Math.sign(p.x - c.x) || 1) * O.knockVx, vy: -O.knockVy });
  w.events.push({ type: 'passengerKnocked', copter: c.id, passenger: p.id });
}

/** The pool whose surface someone at x crosses going from y0 down to y1 (pools may be stacked over the same x). */
const poolCrossed = (w: World, x: number, y0: number, y1: number) => waterNow(w.level, w.t).find(r => x >= r.x && x <= r.x + r.w && y0 <= r.y && y1 >= r.y);
/** The pool a swimmer treads water in: over their x, from its surface (where they float) to its bed, so rising water carries them. */
export const poolOf = (w: World, p: Pick<Passenger, 'x' | 'y'>) => waterNow(w.level, w.t).find(r => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y - 1 && p.y <= r.y + r.h);
/** Air for a floating copter over the surface at x: no rock within a copter's height above it. */
// shortcut: checks the column at x only, not the copter's width; validateLevel keeps rising water from sealing pockets.
const openAt = (w: World, x: number, surface: number) => !w.level.solids.some(s => x >= s.x && x <= s.x + s.w && s.y < surface && s.y + s.h > surface - w.T.copter.h);
/** The nearest x in the pool with air above it for a copter, if any. */
function nearestOpen(w: World, pool: { x: number; y: number; w: number }, x: number): number | undefined {
  for (let d = 0; d <= pool.w; d += 10) for (const nx of [x - d, x + d]) if (nx >= pool.x && nx <= pool.x + pool.w && openAt(w, nx, pool.y)) return nx;
  return undefined;
}

/** One tick of a passenger's fall, free or under a leaf: they splash into water or land on rock. */
export function fall(w: World, p: Passenger) {
  const T = w.T, O = T.overboard, dt = T.dt, lv = w.level;
  if (p.state === 'floating') { p.back = Math.max(0, p.back - dt); p.vy += (O.leaf.speed - p.vy) * 8 * dt; p.vx -= p.vx * 2 * dt; } // braked, and drifting on a little, clear of the ledge
  else p.vy += O.gravity * dt;
  let nx = clamp(p.x + p.vx * dt, 0, lv.width); // the level's edge holds them: they land on what is there
  const ny = p.y + p.vy * dt;
  if (lv.solids.some(s => nx > s.x && nx < s.x + s.w && ny - 1 > s.y && p.y - 1 > s.y && ny - 1 < s.y + s.h)) { nx = p.x; p.vx = 0; } // a wall stops them
  // or water that rose past them between two ticks (they were just above its surface, now under it)
  const pool = poolCrossed(w, nx, p.y, ny) ?? poolOf(w, { x: nx, y: ny });
  if (pool) {
    Object.assign(p, { state: 'swimming', x: nx, y: pool.y, vx: 0, vy: 0, air: breath(w) });
    return;
  }
  const floor = lv.solids.find(s => nx >= s.x && nx <= s.x + s.w && p.y <= s.y && ny >= s.y);
  if (floor || ny >= lv.height) {
    Object.assign(p, { state: 'stunned', x: nx, y: floor ? floor.y : lv.height, vx: 0, vy: 0, back: O.stun });
    offend(p, O.knockCost, T);
    return;
  }
  p.x = nx; p.y = ny;
}

/** Can they walk to `home` from where they landed: rock underfoot at their own pad's height all the way, and none in the way? */
function canWalkBack(w: World, p: Passenger, home: number): boolean {
  const floor = caveByNumber(w.level, p.from).floor, lo = Math.min(p.x, home), hi = Math.max(p.x, home), rocks = w.level.solids;
  if (p.y !== floor || rocks.some(s => s.x < hi && s.x + s.w > lo && s.y < floor && s.y + s.h > floor - w.T.overboard.body.h)) return false;
  let x = lo;
  while (x < hi) {
    const under = rocks.find(s => s.y === floor && s.x <= x && s.x + s.w > x);
    if (!under) return false;
    x = under.x + under.w;
  }
  return true;
}

/** Leaf parachutes not used yet on this level: all the pilots' together. */
export const leavesLeft = (w: World) => Math.max(0, w.copters.reduce((n, c) => n + tuningOf(w, c.id).chutes, 0) - w.stats.floated);

/** Where this fall ends as things stand, going on from here at `vx`; 'home': on the ledge they can walk back on. */
function fallsTo(w: World, p: Passenger, home: number, vx: number): 'home' | 'water' | 'ground' {
  const q = { ...p, vx };
  while (q.state === 'knocked') fall(w, q);
  return q.state === 'swimming' ? 'water' : canWalkBack(w, q, home) ? 'home' : 'ground';
}
/** Past the top of the arc, falling to their death, and no longer over their own ledge, where the leaf would only set them down again? */
const needsLeaf = (w: World, p: Passenger, home: number) =>
  p.state === 'knocked' && p.vy >= 0 && leavesLeft(w) > 0 && fallsTo(w, p, home, p.vx) === 'ground' && fallsTo(w, p, home, 0) !== 'home';

/** One tick of a fall, with a leaf parachute if it takes one; true if it was fatal. A leaf that opened is used up, wherever they come down. */
export function tumble(w: World, p: Passenger, home: number): boolean {
  if (needsLeaf(w, p, home)) { p.state = 'floating'; p.back = w.T.overboard.leaf.open; w.stats.floated++; }
  const leaf = p.state === 'floating';
  fall(w, p);
  if (leaf && p.state === 'stunned' && !canWalkBack(w, p, home)) p.state = 'landed';
  return perished(w, p, home);
}

/** Someone just landed: true if the fall was fatal, for want of a way back to their spot at `home`. */
function perished(w: World, p: Passenger, home: number): boolean {
  if (p.state !== 'stunned' || canWalkBack(w, p, home)) return false;
  w.fellAt = w.t;
  w.events.push({ type: 'passengerFell', passenger: p.id, weight: p.weight, x: p.x, y: p.y });
  return true;
}

/** Seconds a passenger can tread water: the best snorkels any pilot brought. */
export const breath = (w: World) => Math.max(w.T.overboard.drown, ...w.copters.map(c => tuningOf(w, c.id).overboard.drown));

/** A seat no passenger has or is climbing into. */
export const seatFree = (w: World, copter: number) => w.passengers.filter(p => p.copter === copter).length < tuningOf(w, copter).seats;

/** A swimmer starts to climb (or be pulled) into copter `c`; once in, they are rescued (`rescued`). */
export function rescue(w: World, p: Passenger, c: Copter) {
  Object.assign(p, { state: 'hopIn', copter: c.id, back: w.T.walk.hop });
}

/** They made it in out of the water: from now on they pay `rescueShare` of their fare. */
export function rescued(w: World, p: Passenger, copter: number) {
  p.rescued = true;
  w.events.push({ type: 'passengerRescued', copter, passenger: p.id });
}

/** A copter floating on the water the swimmer is in. */
export const floatingFor = (w: World, p: Passenger, c: Copter) => {
  const pool = poolOf(w, p), h = w.T.copter.h;
  return !!pool && isAlive(c) && c.x >= pool.x && c.x <= pool.x + pool.w && c.y + h / 2 > pool.y && c.y - h / 2 < pool.y + pool.h;
};

/**
 * One tick in the water: breath runs out (drowning for the last `warn` s, then gone); they swim to the nearest copter
 * with a free seat floating on this water and hop in. True if they drowned this tick.
 */
export function swim(w: World, p: Passenger): boolean {
  const T = w.T, O = T.overboard;
  p.air -= T.dt;
  if (p.air <= 0) { w.events.push({ type: 'passengerDrowned', passenger: p.id }); return true; }
  p.state = p.air <= O.warn ? 'drowning' : 'swimming';
  const pool = poolOf(w, p), step = O.speed * T.dt;
  if (pool) p.y = pool.y; // the surface may be rising
  // under a roof the water is closing on, they swim out to where a copter can reach them
  const out = pool && !openAt(w, p.x, pool.y) ? nearestOpen(w, pool, p.x) : undefined;
  if (out !== undefined) { p.vx = Math.sign(out - p.x) * O.speed; p.x = approach(p.x, out, step); return false; }
  const c = w.copters.filter(k => floatingFor(w, p, k) && seatFree(w, k.id)).sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
  p.vx = 0; // treading water; vx is the swim stroke's speed while they swim over (the looks pick the anim from it)
  if (!c) return false;
  const to = c.x + Math.sign(p.x - c.x) * T.walk.reach;
  if (Math.abs(p.x - c.x) > T.walk.reach) { p.vx = Math.sign(to - p.x) * O.speed; p.x = approach(p.x, to, step); }
  if (Math.abs(p.x - c.x) <= T.walk.reach) {
    rescue(w, p, c);
  }
  return false;
}

/** Stunned on their own ledge, then walking back to their waiting spot, where they wait again. */
export function recover(w: World, p: Passenger, home: number) {
  const T = w.T;
  if (p.state === 'stunned') { if ((p.back -= T.dt) <= 0) p.state = 'walkingBack'; return; }
  p.x = approach(p.x, home, T.walk.speed * T.dt);
  if (p.x === home) p.state = 'waiting';
}
