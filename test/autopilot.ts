import { blockers, hitAny } from '../src/core/collide';
import { IDLE, submerged, tipping, type Copter, type PilotInput } from '../src/core/copter';
import { boxAt, clamp, contains, type Point, type Rect } from '../src/core/geom';
import { caveByNumber, padCentre, type Cave, type Level, type Weight } from '../src/core/level';
import { isLeaving, waitX } from '../src/core/passengers';
import type { Tuning } from '../src/core/tuning';
import { flightDistances, hangSpot, knockedLanding, rescueSpots, RULES, stoneSides, waterBodyAt } from '../src/level/validate';
import { canopy } from '../src/core/stone';
import { newWorld, stepWorld, type Passenger, type World } from '../src/core/world';
import { hostSystems } from '../src/core/game';
import { apart, pairSystems } from '../src/core/pair';
import { isFailed } from '../src/core/goal';
import { inWater, waterNow } from '../src/core/water';
import { gateAt } from '../src/core/race';
import { spiderAt } from '../src/core/spider';
import { windNow } from '../src/core/weather';

/**
 * A test-only autopilot (not shipped: no attract mode yet). It flies with the same three keys a player has:
 * a grid path around rock, a velocity controller on top (lean angle plus pedal duty),
 * then a slow straight descent onto the pad.
 */

const G = 20;
/** Cells this close to rock cost more, so the path keeps to the middle of passages. */
const COMFORT = 60;
const LOOKAHEAD = 40;
const CRUISE = { x: 220, up: 200, down: 160 };
// hover high enough to pass over a waiting passenger's head (they are knocked off by a touch)
const LAND = { hover: 100, sink: 90, aside: 20 };
/** Rest on whatever is below when stamina drops this low; stay grounded until it is back to restUntil. */
const TIRED = 20, REST_UNTIL = 80;
/** Resting only gets as far as restTo (levels since 2026-12-24); a race's rest fills the bar. */
export const restUntil = (T: Tuning) => Math.min(REST_UNTIL, T.stamina.restTo - 1);
/** With a short rest the pilot flies a rest's worth almost to empty (exhausted, it still sinks gently to land). */
export const tired = (T: Tuning) => T.stamina.restTo < T.stamina.max ? 4 : TIRED;

interface Field { cols: number; rows: number; free: Uint8Array; dist: Float64Array }

function makeField(level: Level, T: Tuning, goal: Point, water: readonly Rect[] = [], shun: readonly Rect[] = []): Field {
  // risen water blocks like rock, a little below its surface so a floating copter's cell stays free
  const sunk = water.map(b => ({ x: b.x, y: b.y + G * 3, w: b.w, h: b.h }));
  const cols = Math.floor(level.width / G) + 1, rows = Math.floor(level.height / G) + 1, rocks = [...blockers(level), ...sunk, ...shun];
  const clear = (i: number, m: number) => !hitAny(boxAt({ x: (i % cols) * G, y: Math.floor(i / cols) * G }, T.copter.w + 2 * m, T.copter.h + 2 * m), rocks);
  const free = new Uint8Array(cols * rows), cost = new Uint8Array(cols * rows);
  for (let i = 0; i < free.length; i++) if (clear(i, RULES.flyMargin)) { free[i] = 1; cost[i] = clear(i, COMFORT) ? 1 : 4; }
  // Dijkstra from the goal with small integer costs: one bucket per distance.
  const dist = new Float64Array(cols * rows).fill(Infinity), buckets: number[][] = [];
  const g = nearestFree({ cols, rows, free, dist }, goal);
  if (g < 0) return { cols, rows, free, dist };
  dist[g] = 0; buckets[0] = [g];
  for (let d = 0; d < buckets.length; d++) for (const i of buckets[d] ?? []) {
    if (dist[i]! < d) continue;
    const c = i % cols;
    for (const j of [c + 1 < cols ? i + 1 : -1, c > 0 ? i - 1 : -1, i + cols, i - cols]) {
      if (j < 0 || j >= free.length || !free[j]) continue;
      const nd = d + cost[j]!;
      if (nd < dist[j]!) { dist[j] = nd; (buckets[nd] ??= []).push(j); }
    }
  }
  return { cols, rows, free, dist };
}

const cellOf = (f: Field, p: Point) => clamp(Math.round(p.y / G), 0, f.rows - 1) * f.cols + clamp(Math.round(p.x / G), 0, f.cols - 1);
const pointOf = (f: Field, i: number): Point => ({ x: (i % f.cols) * G, y: Math.floor(i / f.cols) * G });

/** The free cell nearest p, searching outward ring by ring (a parked copter's own cell is too close to the floor). */
function nearestFree(f: Field, p: Point, needPath = false): number {
  const c0 = Math.round(p.x / G), r0 = Math.round(p.y / G);
  // the nearest ring with a free cell; on a path search the cell in it nearest the goal, so a copter hovering on a cell
  // border does not flip between two start cells whose paths lead opposite ways (it stood still for a minute)
  for (let rad = 0; rad < 15; rad++) {
    let best = -1;
    for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
      if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
      const c = c0 + dc, r = r0 + dr, i = r * f.cols + c;
      if (c >= 0 && r >= 0 && c < f.cols && r < f.rows && f.free[i] && (!needPath || f.dist[i]! < Infinity)) {
        if (!needPath) return i;
        if (best < 0 || f.dist[i]! < f.dist[best]!) best = i;
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** True if a copter (with flying room) can go straight from a to b. */
function lineOfSight(f: Field, a: Point, b: Point): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (G / 2));
  for (let k = 1; k <= n; k++) if (!f.free[cellOf(f, { x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n })]) return false;
  return true;
}

const fields = new WeakMap<Level, Map<string, Field>>();
/** All the air the pterodactyl flies through, a box for each leg of its path. */
const patrol = ({ ptero: p }: Level, { ptero: P }: Tuning): Rect[] => p ? p.points.slice(1).map((b, i) => { const a = p.points[i]!, h = P.h / 2 + P.bobAmp; return { x: Math.min(a.x, b.x) - P.w / 2, y: Math.min(a.y, b.y) - h, w: Math.abs(a.x - b.x) + P.w, h: Math.abs(a.y - b.y) + 2 * h }; }) : [];
function fieldTo(level: Level, T: Tuning, goal: Point, t = 0, shun = false): Field {
  let m = fields.get(level);
  if (!m) fields.set(level, m = new Map());
  // rising water: one field per grid step of the surfaces (still water: one field, water ignored as before)
  const water = level.water.some(b => b.rise) ? waterNow(level, t).map(b => ({ ...b, y: Math.ceil(b.y / G) * G })) : [];
  const key = `${goal.x},${goal.y},${shun},${water.map(b => b.y).join(',')}`;
  let f = m.get(key);
  if (!f) m.set(key, f = makeField(level, T, goal, water, shun ? patrol(level, T) : []));
  return f;
}

/** The furthest point down the path that the copter can fly to in a straight line; undefined if there is no path. */
export function nextWaypoint(level: Level, T: Tuning, from: Point, goal: Point, t = 0, shun = false): { at: Point; final: boolean } | undefined {
  const f = fieldTo(level, T, goal, t, shun);
  let i = nearestFree(f, from, true);
  // no way round the bird from here, or its patrol is right over the pad: straight on, as without `shun`
  const off = (p: Point) => { const n = pointOf(f, nearestFree(f, p)); return Math.max(Math.abs(n.x - p.x), Math.abs(n.y - p.y)); };
  if (shun) {
    if (i < 0 || off(from) > G || off(goal) > 3 * G) return undefined;
    const plain = fieldTo(level, T, goal, t), j = nearestFree(plain, from, true);
    if (j >= 0 && f.dist[i]! > plain.dist[j]! * 1.5 + 10) return undefined; // too long a way round
  }
  if (i < 0) return undefined;
  const chain = [i];
  while (f.dist[i]! > 0 && chain.length < LOOKAHEAD) {
    const c = i % f.cols;
    const next = [c + 1 < f.cols ? i + 1 : -1, c > 0 ? i - 1 : -1, i + f.cols, i - f.cols]
      .filter(j => j >= 0 && j < f.free.length).reduce((a, b) => (f.dist[b]! < f.dist[a]! ? b : a), i);
    if (next === i) break;
    chain.push(i = next);
  }
  // Sight lines start at the copter's free cell: hugging a ceiling or wall, the copter's own spot is not free.
  const start = pointOf(f, chain[0]!);
  for (let k = chain.length - 1; k > 0; k--) {
    const p = pointOf(f, chain[k]!);
    if (lineOfSight(f, start, p)) return { at: p, final: f.dist[chain[k]!] === 0 };
  }
  return { at: pointOf(f, chain[0]!), final: f.dist[chain[0]!] === 0 };
}

/**
 * Up and over whoever waits just right of the copter, as a careful player does: they stand at the right end of their pad, so
 * a touch from the left sends them over the edge. (From the right it only pushes them back onto it.)
 */
function overThem(w: World, c: Copter, vx: number, vy: number): [number, number] {
  const T = w.T, wide = (T.copter.drawn + T.overboard.body.w) / 2, tall = (T.copter.h + T.overboard.body.h) / 2;
  for (const p of w.passengers) {
    // anyone standing on a ledge, also one stunned or walking back after a knock (06b in a pair: a take-off through them)
    if (!['waiting', 'boarding', 'emerging', 'stunned', 'walkingBack'].includes(p.state)) continue;
    // one walking to a copter or back to their spot comes on towards it: keep clear of where they will be
    const lead = p.state === 'boarding' || p.state === 'walkingBack' ? 40 : 0;
    const left = (p.state === 'emerging' ? waitX(w, p.from) : p.x) - lead - c.x, over = p.y - T.overboard.body.h / 2 - c.y; // how far they are to the right, and below
    if (left <= 0 || over < -tall || over > tall + 15 + Math.max(0, c.vy) * 0.3) continue;
    if (left < wide + 8) { vy = Math.min(vy, -60); if (over < tall) vx = Math.min(vx, -40); }
    else if (vx > 0 && left < wide + 14 + Math.max(0, c.vx) * 0.6) return [0, -CRUISE.up];
  }
  return [vx, vy];
}

/**
 * Velocity control through the copter's only two levers. It works out the push it needs (against drag, gravity and wind),
 * then the lean angle and pedal duty that give it. Sideways speed comes first: when the lean is maxed out it pedals
 * harder and climbs (into a ceiling if need be), as a player does against a headwind.
 * The duty is turned into on/off pedalling by a golden-ratio dither on the tick number, so the function stays pure.
 */
function fly(w: World, c: Copter, vxWant: number, vyWant: number, level = false): PilotInput {
  [vxWant, vyWant] = overThem(w, c, vxWant, vyWant);
  const T = w.T, K = 3;
  const lift = T.lift * (c.stamina > 0 ? 1 : T.stamina.exhaustedLift) / (1 + c.load + c.soak);
  let wx = 0, wy = 0;
  for (const wd of windNow(w.level, T, w.t)) if (contains(wd.area, c)) { wx += wd.ax; wy += wd.ay; }
  const fx = K * (vxWant - c.vx) + T.dragX * c.vx - wx;
  const fy = Math.max(0, T.gravity + wy - T.dragY * c.vy - K * (vyWant - c.vy));
  const aim = level ? 0 : clamp(Math.atan2(fx, fy) * 180 / Math.PI, -T.maxTilt, T.maxTilt), rad = aim * Math.PI / 180;
  const sideways = Math.abs(aim) > 1 ? Math.abs(fx) / (lift * Math.abs(Math.sin(rad))) : 0;
  const duty = Math.max(fy / (lift * Math.cos(rad)), c.vy > -CRUISE.up ? sideways : 0);
  const tick = Math.round(w.t / T.dt);
  return {
    ...IDLE, up: (tick * 0.6180339887) % 1 < duty,
    left: aim < -1 && c.ang > aim, right: aim > 1 && c.ang < aim,
    // an updraft stronger than gravity holds it up even unpowered: unwind (Down) to sink through it, as a player does
    down: fy <= 0 && wy < -T.gravity && vyWant > c.vy + 30,
  };
}

/**
 * Stamina worth resting for before the next leg (levels since 2026-12-24 rest slowly): the flight to `cave` at a cautious
 * speed and a high pedal duty, plus the reserve. A race's quick rest fills the bar, as before.
 */
function needed(w: World, c: Copter, cave: Cave): number {
  const T = w.T;
  if (T.stamina.restTo >= T.stamina.max) return Infinity;
  const pad = padCentre(cave, T.copter.h), f = fieldTo(w.level, T, { x: pad.x, y: pad.y - RULES.flyMargin - 1 }, w.t), i = nearestFree(f, c, true);
  const dist = i < 0 ? Infinity : f.dist[i]! * G; // the field counts grid steps
  const ash = w.level.weather?.kind === 'ash' ? T.weather.ashBurn : 0; // pedalling in falling ash burns more
  return tired(T) + 4 + dist / 100 * T.stamina.tire * (1 + c.load + c.soak + ash);
}

/** One tick of input that takes copter `c` to the pad of `cave` and parks it there. */
/**
 * The spiders, as a careful pilot takes them (`to`: where it flies next, `last`: its pad): about to fly under or past one whose body will be at the copter's height while
 * it crosses, it waits outside its reach (0: hold still); caught inside its reach with it coming down onto the copter, it
 * slips out sideways (towards where it is going). Undefined: no spider in the way.
 */
function spiderDodge(w: World, c: Copter, to: Point, last: boolean): number | undefined {
  const T = w.T, half = T.spider.w / 2 + T.copter.w / 2 + 16, pad = T.copter.h / 2 + 24;
  for (const [i, s] of (w.level.spiders ?? []).entries()) {
    const st = w.spiders?.[i] ?? { since: 0, time: 0, from: 0 }, dx = s.x - c.x;
    /** Does its body come into the heights y0..y1 (copter centre) within `span` s? */
    const soon = (span: number, y0: number, y1: number) => [...Array(Math.ceil(span / 0.2) + 1)].some((_, k) => {
      const p = spiderAt(s, st, w.t + k * 0.2, T);
      return !p.up && p.y + T.spider.h > y0 - pad && p.y < y1 + pad;
    });
    if (Math.abs(dx) <= half) {
      if (soon(1.2, c.y, c.y)) return (dx > 0 ? -1 : 1) * CRUISE.x; // out the nearer side
      // right under it as it climbs: hold, do not chase it up (Glow Cave, fast copter: it caught it from below, shoved into rock)
      const p = spiderAt(s, st, w.t, T);
      if (p.y < c.y && p.y + T.spider.h > c.y - T.copter.h / 2 - 60) return 0;
      continue;
    }
    const towards = Math.sign(to.x - c.x) === Math.sign(dx) || (Math.abs(c.vx) > 30 && Math.sign(c.vx) === Math.sign(dx));
    if (Math.abs(dx) > half + 60 + Math.abs(c.vx) || !towards || (last && Math.abs(to.x - c.x) < Math.abs(dx) - half)) continue;
    // the heights it goes through while it crosses: towards its pad's, as far as it climbs or sinks in that time
    const span = (Math.abs(dx) + half) / 150 + 0.4, dy = to.y - c.y, reach = dy < 0 ? Math.max(dy, -CRUISE.up * span) : Math.min(dy, CRUISE.down * span);
    if (!soon(span, Math.min(c.y, c.y + reach), Math.max(c.y, c.y + reach))) continue;
    // not past it on the way down (or up), but clear at this height: under or over it level, then on (it hovered 40 s)
    return soon(span + 1.2, c.y, c.y) ? 0 : Math.sign(dx) * 150;
  }
  return undefined;
}

/** `shun`: keep out of the pterodactyl's way where the level has room for it. */
export function autopilot(w: World, c: Copter, cave: Cave, shun = false): PilotInput {
  // on a pad (a fare's stop) it rests only for what the next leg takes; an emergency rest elsewhere fills up to restTo
  const T = w.T, rescue = cave.n === 0 && w.passengers.some(p => p.state === 'swimming' || p.state === 'drowning');
  // a swimmer cannot wait for a rest: go with what is left
  const until = rescue ? tired(T) + 2 : c.ground && w.level.caves.some(k => onPad(c, k, T)) ? Math.min(restUntil(T), needed(w, c, cave)) : restUntil(T);
  // Floating rests too, bobbing or not, until rested; the slack lets it climb out without stopping on the first pedal.
  // (no rest where it does not refill: afloat in falling ash, the burn outdoes the rest)
  const gaining = c.stamina > (lastStamina.get(c) ?? -1) || c.stamina >= until; lastStamina.set(c, c.stamina);
  const resting = c.ground || (submerged(c, waterNow(w.level, w.t), T) > 0 && gaining && (c.vy >= 0 || c.stamina < until - Math.min(15, until / 3)));
  if ((resting && c.stamina < until) || (c.ground && onPad(c, cave, T))) return IDLE;
  if (c.stamina < tired(T)) {
    // worn out over a ledge's end: drift in while sinking, so it rests on the ledge rather than sliding off its edge
    const rocks = blockers(w.level), x0 = c.x - T.copter.w / 2, x1 = c.x + T.copter.w / 2, bottom = c.y + T.copter.h / 2;
    const top = Math.min(...rocks.filter(r => r.x < x1 && r.x + r.w > x0 && r.y >= bottom - 1).map(r => r.y));
    const tip = Number.isFinite(top) ? tipping({ x: c.x, y: top - T.copter.h / 2 }, rocks, T) : 0;
    if (tip) return fly(w, c, -tip * CRUISE.x / 4, LAND.sink);
    // worn out above someone standing on the ground below: drift off their line while sinking, not straight down onto them
    // (18 in a pair: it ran dry 500 px over a pad and dropped on the one waiting at its end, who fell in and drowned)
    const wide = (T.copter.drawn + T.overboard.body.w) / 2 + 8;
    const under = w.passengers.find(p => ['waiting', 'boarding', 'emerging', 'stunned', 'walkingBack'].includes(p.state) && p.y > c.y && Math.abs(p.x - c.x) < wide);
    if (under) return fly(w, c, (c.x < under.x ? -1 : 1) * CRUISE.x / 2, LAND.sink);
    // worn out in an updraft: it would hold the copter up forever with no ground to rest on, so drift out sideways
    const up = w.level.wind.find(z => z.ay < 0 && contains(z.area, c));
    if (!up) return fly(w, c, 0, LAND.sink, true);
    return fly(w, c, c.x < up.area.x + up.area.w / 2 ? -CRUISE.x / 2 : CRUISE.x / 2, LAND.sink);
  }
  const pad = padCentre(cave, T.copter.h), hover = { x: pad.x, y: pad.y - LAND.hover };
  const goal = { x: pad.x, y: pad.y - RULES.flyMargin - 1 }, wp = (shun ? nextWaypoint(w.level, T, c, goal, w.t, true) : undefined) ?? nextWaypoint(w.level, T, c, goal, w.t);
  if (!wp) return fly(w, c, 0, LAND.sink, true);
  const dodge = spiderDodge(w, c, wp.final ? pad : wp.at, !!wp.final);
  if (dodge !== undefined) return fly(w, c, dodge, 0);
  if (!wp.final) {
    const dx = wp.at.x - c.x, dy = wp.at.y - c.y;
    // pressed against a wall on the way (a stepped ledge's underside): straight up or down to the waypoint's height first;
    // leaning into it, fly() pedals and climbs into the step above and hangs there (17 solo: 15 s, then dry). Not in races,
    // whose racer slides along walls at speed (stopping there lets a resting racer beat it)
    const side = { x: c.x - T.copter.w / 2 + Math.sign(dx) * 4, y: c.y - T.copter.h / 2, w: T.copter.w, h: T.copter.h };
    if (!w.level.race && Math.abs(dy) > 20 && hitAny(side, blockers(w.level))) return fly(w, c, 0, clamp(dy * 2, -CRUISE.up, CRUISE.down));
    return fly(w, c, clamp(dx * 1.5, -CRUISE.x, CRUISE.x), clamp(dy * 2, -CRUISE.up, CRUISE.down));
  }
  // Over the pad: line up, then sink slowly; stop steering for the touchdown so the skids are level.
  // touch down left of the middle: the passenger waits at the pad's right end, and a copter touching them knocks them off
  const dx = pad.x - LAND.aside - c.x, slack = 10;
  const vyWant = Math.abs(dx) > slack ? clamp((hover.y - c.y) * 2, -CRUISE.up, CRUISE.down) : LAND.sink;
  const vxWant = clamp(dx * 1.5, -150, 150);
  return fly(w, c, vxWant, vyWant, pad.y - c.y < 30);
}

const lastStamina = new WeakMap<Copter, number>();
/**
 * The fetch pays: its flight (to the stone, over the tree, down to the fruit, and the extra way on to the next stop) takes
 * less time than resting for what the fruit gives. Waiting passengers lose goodwill either way, so time is the measure.
 */
function worthIt(w: World, c: Copter): boolean {
  const T = w.T, s = w.stone!, tree = w.level.tree!, side = stoneSides({ ...w.level, stone: { x: s.x, y: s.y + T.stone.h / 2 } }, T)[0], leaves = canopy(w.level, T)!;
  if (!side) return false;
  const from = (p: Point) => { const f = fieldTo(w.level, T, p, w.t), i = nearestFree(f, c, true); return i < 0 ? Infinity : f.dist[i]! * G; };
  const over = w.level.treeUnderRock ? hangSpot(w.level, T)! : { x: tree.x, y: leaves.y - 80 }, toStone = from({ x: side.x, y: side.y - RULES.flyMargin }), toTree = flightDistances(w.level, T, { x: side.x, y: side.y - RULES.flyMargin })(over);
  if (toTree < 0 || !Number.isFinite(toStone)) return false;
  const next = fareCave(w, c), pad = next && padCentre(next, T.copter.h), goal = pad && { x: pad.x, y: pad.y - RULES.flyMargin - 1 };
  const detour = goal ? Math.max(0, flightDistances(w.level, T, over)(goal) - from(goal)) : 0;
  const fetch = (toStone + toTree + 400 + detour) / CRUISE_AVG + 4, gain = Math.min(T.tree.fruitRefill, T.stamina.max - c.stamina);
  const enough = c.stamina >= tired(T) + 4 + (toStone + toTree) / 100 * T.stamina.tire; // or it rests halfway through the fetch
  return enough && fetch < gain / T.stamina.rest;
}
/** The autopilot's average speed over a trip, take-off and landing included (px/s). */
const CRUISE_AVG = 120;

/** Below this, with nobody aboard, a pilot who uses the tree goes for a fruit. */
const FETCH_AT = 40;

/** A stand-in pad one copter wide whose touchdown point (the autopilot lands LAND.aside left of a pad's middle) is x. */
const spotAt = (x: number, floor: number, T: Tuning): Cave => ({ n: 0, x: x + LAND.aside - T.copter.w / 2, w: T.copter.w, floor });

/** Human precision over the canopy (coordinator, 2026-12-24: about ±25 px and ±40 px/s): where and how fast it lets go. */
export interface Aim { dx: number; vx: number; vy: number }

/**
 * Fetches a fruit the way a player does: lands beside the stone, picks it up, flies over the canopy, lets go there (off by
 * `aim`), then flies into the fruit at the foot of the tree. One tick of input; IDLE while the stone is away.
 */
export function fruitPilot(w: World, c: Copter, aim: Aim = { dx: 0, vx: 0, vy: 0 }): PilotInput {
  const T = w.T, s = w.stone!, tree = w.level.tree!, leaves = canopy(w.level, T)!;
  if (w.fruit) { // it only has to touch it: fly down onto it, steering into any wind
    const f = w.fruit, goal = { x: f.x, y: tree.y - T.copter.h / 2 - RULES.flyMargin - 1 }, dx = f.x - c.x;
    const wp = Math.abs(dx) < 80 && Math.abs(goal.y - c.y) < 250 ? undefined : nextWaypoint(w.level, T, c, goal, w.t);
    if (wp && !wp.final) return fly(w, c, clamp((wp.at.x - c.x) * 1.5, -CRUISE.x, CRUISE.x), clamp((wp.at.y - c.y) * 2, -CRUISE.up, CRUISE.down));
    return fly(w, c, clamp(dx * 2, -150, 150), Math.abs(dx) < 40 ? LAND.sink : clamp((goal.y - LAND.hover - c.y) * 2, -CRUISE.up, CRUISE.down));
  }
  if (s.heldBy === c.id) {
    if (c.ground && c.stamina < tired(T) + 6) return IDLE; // holding it, worn out: rest first
    // it comes in at the aim's speed from 40 px before the release point, and lets go passing it
    const at = hangSpot(w.level, T) ?? { x: tree.x, y: leaves.y + 10 - T.copter.h / 2 - T.stone.rope - T.stone.h / 2 }; // the stone just inside the leaves' top, lower under rock
    const goal = { x: at.x + aim.dx, y: at.y }, run = Math.sign(aim.vx) * 40;
    const dx = goal.x - c.x, dy = goal.y - c.y, near = Math.abs(dy) < 40 && Math.abs(dx) < 50;
    if (near && Math.abs(dx) < 5) return { ...fly(w, c, aim.vx, aim.vy), left: false, right: false, drop: true }; // a plain drop: no lean, or it is a throw
    if (near && (aim.vx === 0 || Math.sign(dx) === Math.sign(aim.vx))) return fly(w, c, aim.vx || clamp(dx * 1.5, -60, 60), aim.vy + clamp(dy * 2, -40, 40));
    const start = { x: goal.x - run, y: goal.y }, sx = start.x - c.x, sy = start.y - c.y;
    const wp = Math.abs(sx) < 60 && Math.abs(sy) < 60 ? undefined : nextWaypoint(w.level, T, c, start, w.t);
    if (wp && !wp.final) return fly(w, c, clamp((wp.at.x - c.x) * 1.5, -CRUISE.x, CRUISE.x), clamp((wp.at.y - c.y) * 2, -CRUISE.up, CRUISE.down));
    return fly(w, c, clamp(sx * 1.5, -150, 150), clamp(sy * 2, -CRUISE.up, CRUISE.down));
  }
  if (s.heldBy === null && s.resting && s.gone <= 0) {
    // beside where it lies now (a miss may have carried it off its spot)
    const floor = s.y + T.stone.h / 2, here = { ...w.level, stone: { x: s.x, y: floor } };
    const side = stoneSides(here, T).sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x))[0];
    if (!side) return IDLE;
    const spot = spotAt(side.x, floor, T);
    if (c.ground && onPad(c, spot, T)) return { ...IDLE, drop: true };
    return autopilot(w, c, spot);
  }
  return IDLE;
}

const onPad = (c: Copter, cave: Cave, T: Tuning) =>
  Math.abs(c.y + T.copter.h / 2 - cave.floor) < 1 && c.x >= cave.x && c.x <= cave.x + cave.w;

const rescues = new WeakMap<Passenger, Cave | undefined>();
/** Where this copter should go now: its rider's cave, a swimmer's nearest rescue spot, or the cave of a passenger who is waiting. */
/** `taken`: passengers another copter is already flying to. */
/** Seconds ahead the autopilot looks for rising water reaching someone waiting: about two careful crossings. */
const URGENT = 60;
/** Someone out of their cave, not aboard, whom the rising water reaches within URGENT s. */
export const floodsSoon = (w: World, p: Passenger) => inWater({ x: p.x, y: p.y - 1 }, waterNow(w.level, w.t + URGENT));
export function fareCave(w: World, c: Copter, taken?: Set<Passenger>): Cave | undefined {
  const mine = w.passengers.find(p => (p.state === 'riding' || p.state === 'boarding' || p.state === 'hopIn') && p.copter === c.id);
  if (mine) return caveByNumber(w.level, mine.state === 'riding' ? mine.to : mine.from);
  const swimmer = w.passengers.find(p => (p.state === 'swimming' || p.state === 'drowning') && p.copter === null);
  if (swimmer) {
    if (!rescues.has(swimmer)) rescues.set(swimmer, rescueCave(w.level, w.T, caveByNumber(w.level, swimmer.from), swimmer.x, swimmer.y, w.t));
    const spot = rescues.get(swimmer);
    if (spot) return spot;
  }
  // the nearest passenger out waiting (or knocked about) that nobody is picking up; first whoever the rising water reaches soon
  const cave = (p: Passenger) => caveByNumber(w.level, p.from), far = (p: Passenger) => Math.hypot(cave(p).x + cave(p).w / 2 - c.x, cave(p).floor - c.y);
  const soon = (p: Passenger) => floodsSoon(w, p) ? 0 : 1;
  const free = w.passengers.filter(p => p.state !== 'riding' && p.copter === null && !isLeaving(p) && !taken?.has(p)).sort((a, b) => soon(a) - soon(b) || far(a) - far(b));
  if (free[0]) taken?.add(free[0]);
  return free[0] && cave(free[0]);
}

/** Flies a level's whole fare list in single player with the autopilot. Returns what happened, for the failure message. */
/** `t0`: the game clock at takeoff (rising water stands where it would then; fares due by then are out at once). */
/** `fruit`: with nobody aboard and stamina under FETCH_AT, it fetches a fruit with the stone (counted in `fruits`) instead of resting. */
export function flyLevel(level: Level, T: Tuning, limit: number, t0 = 0, fruit = false, watch?: (w: World, fetching: boolean) => void) {
  const w = newWorld(level, ['hero-b'], T), c = w.copters[0]!, systems = hostSystems([0]), crashes: string[] = [];
  let fetching = false, fruits = 0, fetchedAt = 0;
  w.t = t0;
  for (let i = 0; i < Math.round(limit / T.dt) && !w.done; i++) {
    const cave = fareCave(w, c);
    if (fetching && w.t - fetchedAt > 45) fetching = false; // shortcut: a fetch that drags on is given up, as a player would
    if (fruit && level.tree && !fetching && c.stamina < FETCH_AT && w.stone?.resting && !w.passengers.some(p => p.copter === c.id || (p.state === 'waiting' && onPad(c, caveByNumber(w.level, p.from), T))) && worthIt(w, c)) { fetching = true; fetchedAt = w.t; }
    const inp = fetching ? fruitPilot(w, c) : cave ? autopilot(w, c, cave, !!level.ptero) : IDLE;
    const before = { x: Math.round(c.x), y: Math.round(c.y), vx: Math.round(c.vx), vy: Math.round(c.vy) };
    stepWorld(w, { 0: inp }, systems);
    if (w.events.some(e => e.type === 'crash')) crashes.push(`t=${w.t.toFixed(1)} at ${JSON.stringify(before)}${w.events.some(e => e.type === 'pteroHit') ? ' ptero' : ''}`);
    if (w.events.some(e => e.type === 'fruitEaten')) { fetching = false; fruits++; }
    watch?.(w, fetching);
  }
  const target = fareCave(w, c);
  return {
    done: w.done && !isFailed(w), crashes, t: Math.round(w.t), delivered: `${w.delivered}/${level.fares.length}`, fruits, nuggets: w.score,
    end: { x: Math.round(c.x), y: Math.round(c.y), stamina: Math.round(c.stamina), target: target?.n },
  };
}

/**
 * A level flown by two pilots sharing one computer (core/pair.ts), who talk to each other: neither goes for the other's
 * passenger. `crashes` leaves out those within 2 s of a pterodactyl's hit (`birdCrashes`).
 * `watch` sees the world after each tick; both sit still for the first `delay` s.
 */
export function flyPair(level: Level, T: Tuning, limit: number, watch?: (w: World) => void, delay = 0) {
  const w = newWorld(apart(level, T), ['hero-b', 'heroine-c'], T), systems = pairSystems(level);
  let gap = 0, crashes = 0, birdCrashes = 0;
  const hitAt: Record<number, number> = {};
  for (let i = 0; i < Math.round(limit / T.dt) && !w.done; i++) {
    const [a, b] = w.copters as [Copter, Copter], taken = new Set<Passenger>();
    const goals = [a, b].map(c => fareCave(w, c, taken));
    gap = Math.max(gap, Math.abs(a.y - b.y));
    stepWorld(w, Object.fromEntries([a, b].map((c, k) => [c.id, goals[k] && w.t >= delay ? autopilot(w, c, goals[k], !!level.ptero) : IDLE])), systems);
    for (const e of w.events) if (e.type === 'pteroHit') hitAt[e.copter] = w.t;
    for (const e of w.events) if (e.type === 'crash') { if (w.t - (hitAt[e.copter] ?? -9) < 2) birdCrashes++; else crashes++; }
    watch?.(w);
  }
  return { done: w.done && !isFailed(w), crashes, birdCrashes, t: Math.round(w.t), delivered: w.delivered, drowned: w.stats.drowned, skipped: w.skipped, gap: Math.round(gap) };
}
const seconds = (s: number, T: Tuning) => Math.round(s / T.dt);

/** A stand-in cave over the quickest rescue spot on the water at x: the autopilot floats down onto it like onto a pad. */
export function rescueCave(level: Level, T: Tuning, from: Cave, x: number, y: number, t = 0): Cave | undefined {
  // the body as it stands at t (rising water), found by where the swimmer is
  const drawn = level.water.find((b, i) => { const r = waterNow(level, t)[i]!; return x >= r.x && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h; }) ?? waterBodyAt(level, x, y);
  const body = drawn && waterNow(level, t)[level.water.indexOf(drawn)], pad = padCentre(from, T.copter.h);
  if (!body) return undefined;
  const fly = flightDistances(level, T, { x: pad.x, y: pad.y - RULES.flyMargin - 1 });
  const best = rescueSpots(level, T, body).filter(s => fly(s) >= 0)
    .map(s => ({ s, t: fly(s) / RULES.rescueSpeed + Math.max(0, Math.abs(s.x - x) - T.walk.reach) / T.overboard.speed }))
    .sort((a, b) => a.t - b.t)[0]?.s;
  // aim LAND.aside right of the spot, since the autopilot touches down that far left of a pad's middle
  return best && { n: 0, x: best.x + LAND.aside - 180, w: 360, floor: body.y + T.copter.h / 2 };
}

/**
 * Knocks a passenger off `cave` (dir: which way they fly) with the copter parked on its pad, then flies the autopilot to
 * the water to save them. Returns the seconds until they are aboard, or why not.
 */
/** `t0`: the game time it starts at (weather and rising water stand as they would then). */
export function rescueRun(level: Level, T: Tuning, cave: Cave, dir: 1 | -1, limit = 10, t0 = 0) {
  const w = newWorld({ ...level, fares: [{ from: cave.n, to: cave.n === 1 ? 2 : 1, weight: 'normal' }] }, ['hero-b'], T);
  const c = w.copters[0]!, systems = hostSystems([0]), pad = padCentre(cave, T.copter.h);
  Object.assign(c, { x: pad.x - LAND.aside, y: pad.y, ground: true });
  w.nextFare = 1; // the one fare is this passenger: no one else turns up
  w.t = t0;
  const O = T.overboard;
  const p = { id: w.nextId++, from: cave.n, to: cave.n === 1 ? 2 : 1, weight: 'normal' as const, state: 'knocked' as const, copter: null,
    x: cave.x + cave.w - T.walk.edgeGap, y: cave.floor, vx: dir * O.knockVx, vy: -O.knockVy, air: 0, value: T.fare.start, back: 0 };
  w.passengers.push(p);
  let target: Cave | undefined;
  for (let i = 0; i < Math.round(limit / T.dt); i++) {
    if (!target && (p.state as string) === 'swimming') target = rescueCave(level, T, cave, p.x, p.y, w.t);
    stepWorld(w, { 0: target ? autopilot(w, c, target) : IDLE }, systems);
    if (['hopIn', 'riding'].includes(p.state)) return { saved: true, t: +(w.t - t0).toFixed(1), air: +p.air.toFixed(1) };
    if (!w.passengers.includes(p) || w.events.some(e => e.type === 'passengerDrowned')) return { saved: false, why: 'drowned', t: +w.t.toFixed(1), at: Math.round(c.x) };
    if (w.events.some(e => e.type === 'crash')) return { saved: false, why: 'crash', t: +w.t.toFixed(1) };
  }
  return { saved: false, why: `timeout, passenger ${p.state} at ${Math.round(p.x)}, copter at ${Math.round(c.x)},${Math.round(c.y)}` };
}

/** Every (cave, direction) whose knocked-off passenger lands in water. */
export const knockedOffIntoWater = (level: Level, T: Tuning) =>
  level.caves.flatMap(c => ([1, -1] as const).filter(d => knockedLanding(level, T, c, d).water).map(d => [c, d] as const));

/**
 * One fare flown from cave `from` to cave `to`, starting at game time `t0` (rising water stands where it would then),
 * with the copter parked on `from`'s pad and the passenger waiting there. Returns whether it was delivered, the seconds
 * it took and the highest point the copter reached (smallest y), to tell which way it went.
 */
export function tripAt(level: Level, T: Tuning, from: number, to: number, t0: number, limit = 120, weight: Weight = 'normal') {
  const w = newWorld({ ...level, fares: [{ from, to, weight }] }, ['hero-b'], T);
  const c = w.copters[0]!, systems = hostSystems([0]), cave = caveByNumber(level, from), pad = padCentre(cave, T.copter.h);
  w.t = t0;
  Object.assign(c, { x: pad.x - LAND.aside, y: pad.y, ground: true });
  let top = c.y;
  for (let i = 0; i < Math.round(limit / T.dt) && !w.done; i++) {
    const goal = fareCave(w, c);
    stepWorld(w, { 0: goal ? autopilot(w, c, goal) : IDLE }, systems);
    top = Math.min(top, c.y);
  }
  return { delivered: w.delivered, t: +(w.t - t0).toFixed(1), top: Math.round(top) };
}

/**
 * A racer: the same grid path and controller at racing speed, through the next gate (core/race.ts gateAt). Low on
 * stamina it lands on the nearest rest pad and rests there, as a pilot must.
 */
const liftTo = new WeakMap<Copter, number>();
const RACE = { x: 480, up: 400, down: 400 }; // under the wall-crash speed (495)
export function racer(w: World, c: Copter): PilotInput {
  const g = gateAt(w.level.race!, c.passed);
  if (!g) return IDLE;
  // passing a rest pad (the start, mid-course, the turn) below 65 stamina: land and rest to full, as a pilot plans to
  const pad = w.level.caves.find(p => Math.abs(p.x + p.w / 2 - c.x) < 700);
  if (pad && (c.stamina < 65 || (c.ground && c.stamina < 95 && c.x >= pad.x && c.x <= pad.x + pad.w))) return c.ground && c.stamina < 95 ? IDLE : autopilot(w, c, pad);
  // caught out far from a pad: down onto whatever rock is below, rest to 70, then straight up 80 px before racing on
  if (c.ground && c.stamina < 70) { liftTo.set(c, c.y - 80); return IDLE; }
  const lift = liftTo.get(c);
  if (lift !== undefined && c.y > lift && c.stamina > 30) return fly(w, c, 0, -RACE.up / 2);
  liftTo.delete(c);
  if (c.stamina < 12) return fly(w, c, 0, 200, true);
  const goal = { x: g.x + g.w / 2, y: g.y + g.h / 2 };
  const wp = nextWaypoint(w.level, w.T, c, goal, w.t);
  if (!wp) return fly(w, c, 0, LAND.sink, true);
  // at the gate, aim on past it along the leg, so the copter carries its speed through
  const at = wp.final ? { x: goal.x + Math.sign(goal.x - c.x || 1) * 200, y: goal.y } : wp.at;
  return fly(w, c, clamp((at.x - c.x) * 2, -RACE.x, RACE.x), clamp((at.y - c.y) * 2, -RACE.up, RACE.down));
}
