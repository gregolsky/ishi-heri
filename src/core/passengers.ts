import { isAlive, using, type Copter } from './copter';
import { caveByNumber, type Cave } from './level';
import { offend, payment } from './fare';
import { approach, hash, overlaps } from './geom';
import { hooked } from './hook';
import { bodyOf, breath, copterReach, floatingFor, knock, recover, rescue, rescued, seatFree, swim, toucher, tumble } from './overboard';
import { parkedAt } from './parking';
import { tuningOf } from './upgrades';
import { inWater, waterNow } from './water';
import { copterById, type Passenger, type System, type World } from './world';

/**
 * Co-op flies twice the passengers: the level's fare list runs once per copter. Passengers already out still count when a
 * guest leaves, and once the level is over the total stands still, whoever comes or goes.
 */
export const fareCount = (w: Pick<World, 'level' | 'copters' | 'nextFare' | 'done'>) => w.done ? w.nextFare : Math.max(w.nextFare, w.level.fares.length * Math.max(1, w.copters.length));

/** Delivered passengers on their way into the cave: paid, no longer anyone's fare. */
export const isLeaving = (p: Passenger) => p.state === 'hopOut' || p.state === 'leaving' || p.state === 'thanking' || p.state === 'entering';
/** The middle of a cave's door. */
export const doorX = (c: Cave) => c.x + c.w / 2;
/** A point just inside the doorway: under water, the cave is flooded. */
export const doorAt = (c: Cave) => ({ x: doorX(c), y: c.floor - 1 });
/** Waiting spot: at the right end of the pad, out of a landing copter's way (one that lands off-centre can knock them off). */
export const waitX = (w: World, cave: number) => { const c = caveByNumber(w.level, cave); return c.x + c.w - w.T.walk.edgeGap; };

/**
 * Where someone on foot at their cave heads: their waiting spot, or the nearest place on the pad beside a copter with no seat
 * for them parked over it (or lifting off it), never under it: there its take-off would knock them off, however gently it lifted.
 */
export function standX(w: World, p: { from: number; x: number }) {
  const to = waitX(w, p.from), cave = caveByNumber(w.level, p.from), T = w.T, touch = T.copter.drawn / 2 + T.overboard.body.w / 2, clear = touch + 2;
  const low = (k: Copter) => isAlive(k) && k.y - T.copter.h / 2 < cave.floor && k.y + T.copter.h / 2 > cave.floor - T.overboard.body.h;
  const full = w.copters.filter(k => low(k) && !seatFree(w, k.id)), under = (x: number, d: number) => full.some(k => Math.abs(k.x - x) < d);
  if (!under(to, touch)) return to; // the spot itself is clear: the 2 px margin is only for picking a new place
  const beside = full.flatMap(k => [k.x - clear, k.x + clear]).filter(x => x >= cave.x + T.overboard.body.w / 2 && x <= to && !under(x, clear))
    .sort((a, b) => Math.abs(a - p.x) - Math.abs(b - p.x));
  return beside[0] ?? to; // shortcut: on a pad too short to stand clear of them all they still walk to their spot, under a copter
}

/**
 * When fare `n` of the run (the list once per copter) comes out of its cave, in seconds from the start: its `at` (each
 * copter's copy of the list a few seconds after the last), or scheduled: one per copter at takeoff, then every 8-12 s
 * (seeded by the level name).
 */
export function dueAt(w: Pick<World, 'level' | 'T' | 'copters'>, n: number): number {
  const lv = w.level, S = w.T.fare.schedule, f = lv.fares[n % lv.fares.length]!, first = Math.max(1, w.copters.length);
  if (f.at !== undefined) return f.at + Math.floor(n / lv.fares.length) * S.coopLag;
  const seed = [...lv.name].reduce((a, c) => a + c.charCodeAt(0), 0);
  let t = 0;
  for (let k = first; k <= n; k++) t += S.gap[0] + hash(k, seed) % (S.gap[1] - S.gap[0] + 1);
  return t;
}
/** Waiting for a copter, in any way: they count against the level's maxWaiting. */
const OUT_THERE: readonly Passenger['state'][] = ['emerging', 'waiting', 'boarding', 'hopIn', 'knocked', 'swimming', 'drowning', 'stunned', 'walkingBack', 'walking', 'floating', 'landed'];
/** Most passengers out waiting at once: the level's maxWaiting (default 2), one more per extra copter. */
export const maxWaiting = (w: World) => (w.level.maxWaiting ?? w.T.fare.schedule.maxWaiting) + Math.max(0, w.copters.length - 1);

/** A cave whose doorway is under water (rising water): nobody comes out of it or is taken to it. */
export const flooded = (w: World, n: number) => inWater(doorAt(caveByNumber(w.level, n)), waterNow(w.level, w.t));
/** Instead of a flooded cave: the dry cave nearest to it, other than `not` (default). */
const dryCave = (w: World, near: number, not: number, within = 0) => {
  const x = doorX(caveByNumber(w.level, near));
  return w.level.caves.filter(c => c.n !== not && !floodsWithin(w, c.n, within)).sort((a, b) => Math.abs(doorX(a) - x) - Math.abs(doorX(b) - x))[0]?.n;
};
/** A cave whose doorway is under water now, or will be within `s` seconds (rising water). */
export const floodsWithin = (w: World, n: number, s: number) => inWater(doorAt(caveByNumber(w.level, n)), waterNow(w.level, w.t + s));
/** On foot outside, or sinking under a leaf: water rising over them sweeps them in (default: they swim, with the usual breath). */
const FLOODABLE: readonly Passenger['state'][] = ['emerging', 'waiting', 'boarding', 'stunned', 'walkingBack', 'floating', 'landed'];

/** An empty copter has nobody to fetch: fewer passengers need one than there are copters with nobody aboard or climbing in. */
const copterIdle = (w: World) =>
  w.copters.filter(c => isAlive(c) && !w.passengers.some(p => p.copter === c.id && !isLeaving(p))).length
  > w.passengers.filter(p => p.copter === null && OUT_THERE.includes(p.state)).length;

/**
 * Passengers come out of their caves on their own schedule, or early, so that no pilot waits for the clock; those due at
 * takeoff are already waiting. The others keep their times: whoever came early only leaves more room before the next.
 */
function openFares(w: World) {
  const fares = w.level.fares, takeoff = w.t <= w.T.dt;
  while (w.nextFare < fareCount(w) && (dueAt(w, w.nextFare) <= w.t || copterIdle(w))) {
    const f = fares[w.nextFare % fares.length]!, notice = w.T.fare.floodNotice, initial = takeoff && dueAt(w, w.nextFare) === 0;
    // nobody comes out of a cave flooded or flooding too soon to be fetched, nor is taken to one: they come from, or go to, the
    // nearest cave that stays dry long enough, so the level keeps its fares (skipped only with no such cave left)
    const from = floodsWithin(w, f.from, notice) ? dryCave(w, f.from, f.to, notice) : f.from;
    const to = from === undefined ? undefined : floodsWithin(w, f.to, notice) || f.to === from ? dryCave(w, f.to, from, notice) : f.to;
    if (from === undefined || to === undefined) { w.nextFare++; w.skipped++; continue; }
    const cave = caveByNumber(w.level, from);
    // one at a time: a full level holds the next passenger until a slot frees, a busy pad until its spot clears
    if (w.passengers.filter(p => OUT_THERE.includes(p.state)).length >= maxWaiting(w)) break;
    if (!initial && w.passengers.some(p => p.from === from && ['emerging', 'waiting', 'boarding', 'hopIn'].includes(p.state))) break;
    w.passengers.push({ id: w.nextId++, from, to, weight: f.weight, state: initial ? 'waiting' : 'emerging', copter: null,
      x: initial ? waitX(w, f.from) : doorX(cave), y: cave.floor, vx: 0, vy: 0, air: 0, value: w.T.fare.start, back: 0 });
    w.nextFare++;
  }
}

export const ridersOf = (w: World, copter: number) => w.passengers.filter(p => p.state === 'riding' && p.copter === copter);

/** The hook line pulls a waiting or swimming passenger straight up into a copter hovering over them. */
function reel(w: World, p: Passenger) {
  const c = w.copters.find(k => hooked(w, p, k) && seatFree(w, k.id));
  if (!c) return;
  if (p.state === 'waiting') Object.assign(p, { state: 'hopIn', copter: c.id, back: w.T.walk.hop });
  else rescue(w, p, c);
}

function dock(w: World, copter: number, cave: number) {
  if (w.passengers.some(p => p.copter === copter && p.state !== 'riding')) return; // someone is already walking over, or still getting out
  const mine = ridersOf(w, copter).find(p => p.to === cave);
  if (mine) {
    const pay = payment(mine, tuningOf(w, copter));
    w.score += pay.total; w.delivered++;
    const c = copterById(w, copter)!, door = doorX(caveByNumber(w.level, cave)), T = w.T;
    // they hop out on the door side, at the copter's edge (not from behind its middle); a short walk is skipped
    const edge = c.x + Math.sign(door - c.x) * Math.min(T.walk.reach, Math.abs(door - c.x));
    mine.state = 'hopOut'; mine.back = T.walk.hop; mine.x = Math.abs(door - edge) < T.walk.minWalk ? door : edge; mine.y = caveByNumber(w.level, cave).floor;
    w.events.push({ type: 'delivered', copter, passenger: mine.id, pay });
    return;
  }
  if (!seatFree(w, copter)) return;
  const c = copterById(w, copter)!, ours = (p: Passenger) => p.from === cave && !nearerCopter(w, p, c, cave);
  const next = w.passengers.find(p => p.state === 'waiting' && ours(p)) ?? w.passengers.find(p => ON_THE_WAY.includes(p.state) && ours(p) && mayBoard(w, p, c));
  if (next) { next.state = 'boarding'; next.copter = copter; }
}

/** Still on their way to the waiting spot (out of the door, back from a stumble, home on foot): a copter parked here fetches them there. */
const ON_THE_WAY: readonly Passenger['state'][] = ['emerging', 'walkingBack', 'walking'];
/** Clear of its reach, or already at its edge (they hop in at once): never boarding while it could knock them on lifting off beside them. */
const mayBoard = (w: World, p: Passenger, c: Copter) => Math.abs(p.x - c.x) <= w.T.walk.reach || !overlaps(copterReach(c, w.T), bodyOf(p, w.T));
/**
 * Another copter parked at the cave with a free seat and nobody getting in or out, nearer to them (so nobody walks past one to
 * reach another, whichever docks first). An exact tie (both parked at takeoff) goes by the passenger, so no pilot is always first.
 */
const nearerCopter = (w: World, p: Passenger, c: Copter, cave: number) => w.copters.some(k => {
  const dk = Math.abs(k.x - p.x), dc = Math.abs(c.x - p.x);
  return k !== c && (dk < dc || (dk === dc && (p.id + k.id) % 2 < (p.id + c.id) % 2))
    && parkedAt(k, w.level, w.T)?.n === cave && seatFree(w, k.id) && !w.passengers.some(q => q.copter === k.id && q.state !== 'riding');
});

/** How far left of where they will stand someone lost comes walking home from (never off their pad's left end). */
export const WALK_IN = 160;

function drop(w: World, p: Passenger) {
  const cave = caveByNumber(w.level, p.from), to = standX(w, { from: p.from, x: waitX(w, p.from) });
  Object.assign(p, { state: 'walking', copter: null, back: w.T.fare.respawnDelay, x: Math.max(cave.x + w.T.overboard.body.w / 2, to - WALK_IN), y: cave.floor });
  w.events.push({ type: 'passengerLost', passenger: p.id });
}

/** Steps x toward `to` at walking speed; true once there. */
function walkTo(w: World, p: Passenger, to: number) {
  p.x = approach(p.x, to, w.T.walk.speed * w.T.dt);
  return p.x === to;
}

/** Someone else still getting out of copter `id`, or not yet clear of its edge. */
const inTheWay = (w: World, p: Passenger, id: number, cx: number) => w.passengers.some(q => q !== p &&
  ((q.state === 'hopOut' && q.copter === id) || (q.state === 'leaving' && Math.abs(q.x - cx) <= w.T.walk.reach + w.T.walk.clear)));

/** On foot: boarding walks to the parked copter (left behind if it goes), the delivered walk to the door, thank, and go in. */
function onFoot(w: World, p: Passenger) {
  const T = w.T;
  if (p.state === 'emerging') {
    if (walkTo(w, p, standX(w, p))) p.state = 'waiting';
  } else if (p.state === 'boarding' || p.state === 'hopIn') {
    const c = copterById(w, p.copter!), wet = p.air > 0; // a hop in from the water: the copter must stay afloat there
    if (!c || !(hooked(w, p, c) || (wet ? floatingFor(w, p, c) : parkedAt(c, w.level, T)?.n === p.from))) { p.state = wet ? 'swimming' : 'walkingBack'; p.copter = null; return; } // left behind: back to the waiting spot, out of the next landing's way
    if (p.state === 'hopIn') {
      if ((p.back -= T.dt) <= 0) { if (wet) rescued(w, p, c.id); p.state = 'riding'; p.air = 0; w.events.push({ type: 'boarded', copter: c.id, passenger: p.id }); }
      return;
    }
    if (inTheWay(w, p, c.id, c.x)) return; // the last rider is still getting out
    // they hop in at the copter's near edge, so they never walk in behind its body
    const half = T.walk.reach, reached = Math.abs(p.x - c.x) <= half || walkTo(w, p, c.x + Math.sign(p.x - c.x) * half);
    if (reached) { p.state = 'hopIn'; p.back = T.walk.hop; }
  } else if (p.state === 'hopOut') {
    if ((p.back -= T.dt) <= 0) { p.state = 'leaving'; p.copter = null; }
  } else if (p.state === 'leaving') {
    if (walkTo(w, p, doorX(caveByNumber(w.level, p.to)))) { p.state = 'thanking'; p.back = T.walk.thanks; }
  } else if (p.state === 'thanking') {
    if ((p.back -= T.dt) <= 0) { p.state = 'entering'; p.back = T.walk.enter; }
  } else if (p.state === 'entering') p.back -= T.dt;
}

/**
 * Lost and coming home: they walk in to where they will stand, arriving as the delay runs out; a copter setting down or leaving
 * meanwhile only changes their pace (at most 3x walking speed, arriving a little late if need be), never jumps them.
 */
function walkHome(w: World, p: Passenger) {
  const T = w.T, to = standX(w, p);
  p.back -= T.dt;
  const pace = Math.min(3 * T.walk.speed, p.back > T.dt ? Math.abs(to - p.x) / p.back : Infinity);
  p.x = approach(p.x, to, pace * T.dt);
  if (p.back <= 0 && p.x === to) p.state = 'waiting';
}

/** Passengers wait at caves, walk to a parked copter, ride, pay at their cave and walk in. */
export const passengers: System = w => {
  if (w.done) return; // nobody is delivered behind the results, and a guest joining there must not reopen the level
  const T = w.T;
  openFares(w);
  const calmed = w.copters.some(c => using(c, tuningOf(w, c.id), 'whistle')); // nobody on foot loses patience
  const patient = Math.max(...w.copters.map(c => tuningOf(w, c.id).fare.waitPatience), T.fare.waitPatience); // the most any pilot brings, for everyone
  for (const p of w.passengers) {
    if (p.state === 'walking') { walkHome(w, p); continue; }
    if (!isLeaving(p) && flooded(w, p.to)) p.to = dryCave(w, p.to, p.from) ?? p.to;
    if (FLOODABLE.includes(p.state) && inWater({ x: p.x, y: p.y - 1 }, waterNow(w.level, w.t))) Object.assign(p, { state: 'swimming', copter: null, vx: 0, vy: 0, air: breath(w) });
    if (p.state === 'waiting' || p.state === 'boarding') { const c = toucher(w, p); if (c) knock(w, p, c); }
    if (p.state === 'waiting' || p.state === 'swimming' || p.state === 'drowning') reel(w, p);
    if (p.state === 'knocked' || p.state === 'floating') { if (tumble(w, p, waitX(w, p.from))) p.state = 'entering', p.back = 0; } // gone: the rest is a drawing (app/ghost.ts)
    else if (p.state === 'swimming' || p.state === 'drowning') { if (swim(w, p)) p.state = 'entering', p.back = 0; } // drowned: gone below
    else if (p.state === 'landed') { if ((p.back -= T.dt) <= 0) drop(w, p); }
    else if (p.state === 'stunned' || p.state === 'walkingBack') recover(w, p, standX(w, p));
    else if (p.state === 'waiting') walkTo(w, p, standX(w, p)); // on to their spot once a copter that stood over it is gone
    else onFoot(w, p);
    if (isLeaving(p) || p.state === 'emerging') continue; // patience starts on the pad
    const riding = p.state === 'riding';
    if (riding || !calmed) p.value = Math.max(T.fare.min, p.value - T.fare.decayPerSecond * T.dt / (riding ? tuningOf(w, p.copter!).fare.ridePatience : patient));
    if (!riding) continue;
    const c = copterById(w, p.copter!);
    if (!c || !isAlive(c)) drop(w, p);
  }
  w.passengers = w.passengers.filter(p => !(p.state === 'entering' && p.back <= 0));
  for (const e of w.events) {
    if (e.type === 'hardLanding') for (const r of ridersOf(w, e.copter)) offend(r, T.fare.hardLandingCost, T);
    if (e.type === 'landed' || e.type === 'perfectLanding') for (const r of ridersOf(w, e.copter)) r.soft = e.type === 'perfectLanding'; // a perfect one reports both, in this order
  }
  for (const c of w.copters) {
    const cave = parkedAt(c, w.level, T);
    w.parked[c.id] = cave ? (w.parked[c.id] ?? 0) + T.dt : 0;
    if (cave && w.parked[c.id]! >= T.park.holdTime) { w.parked[c.id] = 0; dock(w, c.id, cave.n); }
  }
};

/** Sets each copter's extra weight from its rider and the stone. */
export const loads: System = w => {
  for (const c of w.copters) {
    c.load = ridersOf(w, c.id).reduce((sum, r) => sum + w.T.weight[r.weight], 0) + (w.stone?.heldBy === c.id ? tuningOf(w, c.id).weight.stone : 0);
  }
};
