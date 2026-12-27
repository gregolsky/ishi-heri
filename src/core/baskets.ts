import { blockers } from './collide';
import { eat, isAlive, type Copter, type PilotInput } from './copter';
import { dueAt } from './passengers';
import { boxAt, hash, overlaps, type Point } from './geom';
import type { Level } from './level';
import { suppliesFor, withSupplies } from './upgrades';
import { surfaceAt } from './water';
import type { World } from './world';

/**
 * Falling baskets (user, 2026-12-27): a pterodactyl rider crosses the background left to right and drops a basket on a leaf.
 * The first pilot to fly into it gets what is inside: nuggets, a fruit, a one-time item for the rest of the level, or a prank.
 * The host decides everything; the guest draws it from `World.baskets` and flies its own copter under the pranks.
 */

export const PRIZES = ['nuggets', 'fruit', 'cake', 'drum', 'feather', 'bees', 'mushroom'] as const;
export type Prize = (typeof PRIZES)[number];
export const PRANKS: readonly Prize[] = ['bees', 'mushroom'];
export const BASKET_STATES = ['carried', 'falling', 'lying', 'floating'] as const;

/**
 * Where a basket may come to rest: on rock (`water` false) or afloat, reachable by copter, off the pads (level/drops.ts);
 * `from`: the carrier's height for it, the top of the open air over it (or, under a low roof, higher: the basket falls past it).
 */
export interface DropSpot extends Point { water: boolean; from: number }

export interface Basket {
  n: number;
  /** Over where it lands, which is `landY` (a water surface may move: it floats on it). */
  x: number; landY: number; water: boolean;
  /** The carrier's height and the tick it lets go: its flight, the fall and the leaf follow from them. */
  carrierY: number; dropT: number;
  y: number;
  state: (typeof BASKET_STATES)[number];
  /** When it came to rest; 0 before. */
  since: number;
  prize: Prize;
}
export interface Pranks { bees: number; mixed: number }
export interface BasketWorld {
  /** Drops still to come: when the carrier shows, and what it brings. */
  plan: { at: number; prize: Prize }[];
  basket: Basket | null;
  /** Nuggets each pilot found in baskets this level (paid with the level, afterLevel.ts). */
  found: Record<number, number>;
  /** Until when (world time) each copter has bees about it or left and right swapped. */
  pranks: Record<number, Pranks>;
  /** Drops so far, to seed the next. */
  n: number;
}

const seedOf = (level: Level) => [...level.name].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7);
/** Their own random numbers, from the level's name: no other sequence the game relies on changes. */
const roll = (level: Level, k: number) => hash(k, seedOf(level) ^ 0xba5e7) / 2 ** 32;

/** No pranks where they would be unfair: the levels where new players learn to land, and rising water (chimneys, closing caves). */
export const pranksAllowed = (level: Level) => !level.mayLose && !level.water.some(b => b.rise);

function pick(level: Level, k: number, odds: Record<Prize, number>): Prize {
  const fair = pranksAllowed(level) ? odds : { ...odds, nuggets: odds.nuggets + odds.bees + odds.mushroom, bees: 0, mushroom: 0 };
  let r = roll(level, k) * PRIZES.reduce((n, p) => n + fair[p], 0);
  for (const p of PRIZES) { if (r < fair[p]) return p; r -= fair[p]; }
  return 'nuggets';
}

/**
 * The level's drops: the first `first` to `first + spread` s in; a second `gap` to `gap + spread` s after it if the level is
 * long enough (`second` s from the first to about its end: the last fare coming out, or `perFare` s a fare, if later). Never on
 * the last trip (the rule drops them then). None in a race or without spots.
 */
export function planBaskets(w: Pick<World, 'level' | 'T' | 'copters'>, spots: readonly DropSpot[]): BasketWorld | undefined {
  const { level, T } = w, B = T.basket;
  if (level.race || !spots.length || !level.fares.length) return undefined;
  const fares = level.fares.length * Math.max(1, w.copters.length), last = Math.max(dueAt(w, fares - 1), fares * B.perFare) - B.lead;
  // the first soon after the start; a second, a gap later, where the level is long enough for it
  const first = B.first + roll(level, 10) * B.spread, plan: BasketWorld['plan'] = [{ at: first, prize: pick(level, 20, B.odds) }];
  if (last - first >= B.second) plan.push({ at: first + B.gap + roll(level, 11) * Math.min(B.spread, last - first - B.gap), prize: pick(level, 21, B.odds) });
  const bw: BasketWorld = { plan, basket: null, found: {}, pranks: {}, n: 0 };
  SPOTS.set(bw, spots);
  return bw;
}
/** Each level's spots, kept by the host beside its plan: the guest gets the plan and the basket, never the list. */
const SPOTS = new WeakMap<BasketWorld, readonly DropSpot[]>();

/** The box a basket is caught by. */
export const basketBox = (b: Pick<Basket, 'x' | 'y'>, size: number) => boxAt({ x: b.x, y: b.y - size / 2 }, size, size);
/** Inside rock (passing behind or in front of a platform on its way down): it cannot be caught there. */
export const inRock = (level: Level, b: Pick<Basket, 'x' | 'y'>, size: number) => blockers(level).some(r => overlaps(r, basketBox(b, size)));

/** A spot within reach of a pilot, the pilots taken in a seeded turn so no one is always favoured; none if nobody is near one. */
function spotFor(w: World, spots: readonly DropSpot[], n: number): DropSpot | null {
  const B = w.T.basket, pilots = w.copters.filter(isAlive), first = n + Math.floor(roll(w.level, 40 + n) * pilots.length);
  for (let k = 0; k < pilots.length; k++) {
    const c = pilots[(first + k) % pilots.length]!;
    const near = spots.filter(s => Math.abs(s.x - c.x) <= B.reach.x && Math.abs(s.y - c.y) <= B.reach.y);
    if (near.length) return near[Math.floor(roll(w.level, 60 + n) * near.length)]!;
  }
  return null;
}

const active = (p: Pranks | undefined, t: number) => !!p && (p.bees > t || p.mixed > t);

/** What the catch does to copter `c`. An item already working for them, or a prank while another is on, is nuggets instead. */
function open(w: World, bw: BasketWorld, c: Copter, prize: Prize) {
  const B = w.T.basket, t = w.t;
  const instead = (prize === 'cake' || prize === 'drum' || prize === 'feather') && suppliesFor(w, c.id).includes(prize)
    || PRANKS.includes(prize) && Object.values(bw.pranks).some(p => active(p, t));
  const got: Prize = instead ? 'nuggets' : prize;
  if (got === 'nuggets') bw.found[c.id] = (bw.found[c.id] ?? 0) + B.nuggets[0] + Math.floor(roll(w.level, 80 + bw.n) * (B.nuggets[1] - B.nuggets[0] + 1));
  if (got === 'fruit') eat(c, w.T); // the guest eats it too: fruitEaten below
  if (got === 'cake' || got === 'drum' || got === 'feather') w.gear[c.id] = withSupplies(w.gear[c.id] ?? {}, [got]);
  if (got === 'bees') bw.pranks[c.id] = { bees: t + B.bees, mixed: bw.pranks[c.id]?.mixed ?? 0 };
  if (got === 'mushroom') bw.pranks[c.id] = { bees: bw.pranks[c.id]?.bees ?? 0, mixed: t + B.mixed };
  w.events.push({ type: 'basketCaught', copter: c.id, prize: got });
  if (got === 'fruit') w.events.push({ type: 'fruitEaten', copter: c.id });
}

/** The host's rule: carriers come by the plan, baskets fall and rest, the first copter into one opens it. `spots`: level/drops.ts. */
export const baskets = (w: World) => {
  const bw = w.baskets, B = w.T.basket, spots = (bw && SPOTS.get(bw)) ?? [];
  if (!bw) return;
  for (const e of w.events) if (e.type === 'crash' && bw.pranks[e.copter]) bw.pranks[e.copter]!.mixed = 0; // a crash ends the mushroom
  if (w.done) { bw.pranks = {}; return; } // and so does the level's end
  const next = bw.plan[0];
  // never while the level is ending: on the last trip, the rest of the plan is dropped
  if (next && w.delivered + w.skipped + 1 >= w.level.fares.length * w.copters.length) bw.plan = [];
  else if (next && !bw.basket && w.t >= next.at) {
    // nobody near a spot yet: it waits for one (until the last trip, when the plan is dropped)
    const s = spotFor(w, spots, bw.n);
    if (s) bw.plan.shift();
    if (s) {
      const carrierY = s.from;
      bw.basket = { n: bw.n, x: s.x, landY: s.y, water: s.water, carrierY, dropT: w.t + B.lead, y: carrierY, state: 'carried', since: 0, prize: next.prize };
    }
    if (s) bw.n++;
  }
  const b = bw.basket;
  if (!b) return;
  if (b.state === 'carried' && w.t >= b.dropT) b.state = 'falling';
  // afloat, it rides the water's surface (rising water has no spots, so that stays put: this is in case a level moves it)
  const rest = b.water ? Math.min(b.landY, ...w.level.water.filter(o => b.x >= o.x && b.x <= o.x + o.w && o.y >= b.landY - 1).map(o => surfaceAt(o, w.t))) : b.landY;
  if (b.state === 'falling') {
    b.y = Math.min(rest, b.carrierY + B.fallSpeed * (w.t - b.dropT));
    if (b.y >= rest) { b.state = b.water ? 'floating' : 'lying'; b.since = w.t; }
  }
  if (b.state === 'floating') b.y = rest;
  if (b.since && w.t - b.since >= B.lie) { bw.basket = null; return; }
  if (b.state === 'carried' || w.t < b.dropT + B.open || inRock(w.level, b, B.size)) return;
  const box = basketBox(b, B.size), by = w.copters.find(c => isAlive(c) && overlaps(box, boxAt(c, w.T.copter.w, w.T.copter.h)));
  if (!by) return;
  bw.basket = null;
  open(w, bw, by, b.prize);
};

/** What a copter's pilot means this tick, under a prank: a mushroom swaps left and right (keys, pad and touch alike, once). */
export function pranked(w: Pick<World, 'baskets' | 't'>, id: number, inp: PilotInput): PilotInput {
  const p = w.baskets?.pranks[id];
  return p && p.mixed > w.t ? { ...inp, left: inp.right, right: inp.left } : inp;
}
/** Bees about a copter push it this way and that (one turn of the swarm in 0.84 s); they never hurt by themselves. */
export function buzz(w: Pick<World, 'baskets' | 't' | 'T'>, c: Copter) {
  const p = w.baskets?.pranks[c.id], B = w.T.basket;
  if (!p || p.bees <= w.t || !isAlive(c)) return;
  const phase = (w.t - (p.bees - B.bees)) * 2 * Math.PI / 0.84;
  c.vx += Math.sin(phase) * B.beeShove * w.T.dt;
  c.vy += Math.cos(phase * 1.3) * B.beeShove * 0.5 * w.T.dt;
}
/** Seconds of the mushroom left for a copter, 0 for none. */
export const mixedLeft = (w: Pick<World, 'baskets' | 't'>, id: number) => Math.max(0, (w.baskets?.pranks[id]?.mixed ?? 0) - w.t);
export const beesLeft = (w: Pick<World, 'baskets' | 't'>, id: number) => Math.max(0, (w.baskets?.pranks[id]?.bees ?? 0) - w.t);
