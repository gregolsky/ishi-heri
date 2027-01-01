import type { Copter } from '../core/copter';
import type { GameEvent } from '../core/events';
import { BASKET_STATES, PRIZES } from '../core/baskets';
import { PILOT_STAT_KEYS } from '../core/stats';
import { isActive, isGear, isSupply, lasting, spareOf, suppliesOf, withSpare, withSupplies, type Gear } from '../core/upgrades';
import { PASSENGER_STATES, type Fruit, type Passenger, type Ptero, type Stone, type World } from '../core/world';

/**
 * The number of this protocol, in `hello` and `welcome`. Raise it with any change to a message, a shared field, an event or
 * an upgrade: builds with different numbers tell their players so instead of dropping each other's messages in silence.
 * Baskets and the workshop's bonuses kept the 6 on purpose (docs/PROTOCOL.md).
 */
export const PROTOCOL = 7;

/** The world fields the host shares as they are. */
export const SHARED_FIELDS = ['t', 'copters', 'passengers', 'stone', 'fruit', 'ptero', 'score', 'delivered', 'done', 'failing', 'nextFare', 'skipped', 'mayLose', 'stats', 'gear'] as const;
/** What the host shares about the world. The guest copies it, except for its own copter's flight. */
export type Snapshot = Pick<World, (typeof SHARED_FIELDS)[number]> & {
  level: number;
  /** Seconds left of the level's title card: the guest's copter waits on it too. */
  intro: number;
  events: GameEvent[];
  /** The falling baskets, only to a guest that said it knows them (hello `baskets`): an older build would not know their events. */
  baskets?: World['baskets'];
  /** The spiders' knock-outs, only on a level that has spiders: every other level's messages stay as they were. */
  spiders?: World['spiders'];
  /** The torches burning, only on a level that has torches: a guest may come after they were lit. */
  lit?: World['lit'];
  /** Each pilot's one-time items in this level, apart from `gear` (which a build without them would refuse). */
  kit?: Record<number, string[]>;
  /** Each pilot's active items owned but not in use, apart from `gear` for the same reason: they count for the bonuses. */
  spare?: Record<number, string[]>;
};

/**
 * One-time items (`kit`) and active items not in use (`spare`) travel beside the gear, in optional fields, never in it: a build of
 * the same protocol from before them would refuse a whole message with an id or a level it does not know, and it simply ignores a field it does not know.
 */
export interface WireGear { gear: Gear; kit?: string[]; spare?: string[] }
export const wireGear = (gear: Gear): WireGear => {
  const kit = suppliesOf(gear), spare = spareOf(gear);
  return { gear: Object.fromEntries(Object.entries(lasting(gear)).filter(([, n]) => n)), ...(kit.length ? { kit } : {}), ...(spare.length ? { spare } : {}) };
};
export const fromWire = (m: WireGear): Gear => withSupplies(withSpare(m.gear, m.spare), m.kit);

/** The copter fields a guest reports; the host owns the rest (load). */
export const FLIGHT_FIELDS = ['x', 'y', 'vx', 'vy', 'ang', 'stamina', 'ground', 'dead', 'hurt', 'crashes', 'unwind', 'soak', 'plates', 'pouch', 'wait', 'passed', 'finish'] as const;
export type Flight = Pick<Copter, (typeof FLIGHT_FIELDS)[number]>;

/** Events the guest's own flight makes that the host's rules need (a crash drops the rider, a hard landing costs a tip) or counts in the stats, and the press of its gear key. */
export const GUEST_EVENTS = ['crash', 'hardLanding', 'landed', 'perfectLanding', 'gearUsed', 'snack'] as const;
export type GuestEvent = { type: (typeof GUEST_EVENTS)[number]; copter: number };

/** Most events one snapshot carries; a busy moment keeps the newest. */
export const MAX_EVENTS = 64;

// `level` on a guest's message is the level it was sent in, so one still on its way when the next level starts is ignored.
export type Message =
  /** `gear`: the guest's upgrades; `back`: said again after a silence, so it takes the seat only if it is free. */
  | { t: 'hello'; v: number; pilot: string; back?: boolean; baskets?: true } & WireGear
  | { t: 'welcome'; v: number; id: number; level: number }
  /** Never sent: what `decode` makes of a hello or welcome with another number, or none. */
  | { t: 'otherVersion' }
  | { t: 'flight'; level: number; c: Flight; ev?: GuestEvent[] }
  /** The guest pressed the stone key, leaning -1, 0 or 1 (a lean throws). */
  | { t: 'drop'; level: number; dir: -1 | 0 | 1 }
  /** The guest is done in the workshop, and flies on with these upgrades. */
  | { t: 'ready'; level: number } & WireGear
  /** The guest has the level's pictures: the host's title card may run. */
  | { t: 'loaded'; level: number }
  | { t: 'snap'; s: Snapshot };

// Everything from the other browser is untrusted: check its shape before the game sees it.
type Check = (v: unknown) => boolean;
const range = (lo: number, hi: number): Check => v => typeof v === 'number' && v >= lo && v <= hi;
/** Far beyond anything the game makes, but small enough that no loop over it takes long. */
const num = range(-1e6, 1e6);
const whole: Check = v => Number.isInteger(v) && num(v) && (v as number) >= 0;
const speed = range(-5000, 5000), seconds = range(0, 60);
const bool: Check = v => typeof v === 'boolean';
const str = (max: number): Check => v => typeof v === 'string' && v.length <= max;
const nullable = (c: Check): Check => v => v === null || c(v);
const optional = (c: Check): Check => v => v === undefined || c(v);
const arrayOf = (c: Check, max: number): Check => v => Array.isArray(v) && v.length <= max && v.every(c);
/** Known ids of one kind, each once. */
const idList = (ok: (id: string) => boolean): Check => v => arrayOf(id => typeof id === 'string' && ok(id), 8)(v) && new Set(v as string[]).size === (v as string[]).length;
const kitList = idList(isSupply), spareList = idList(isActive);
/** One such list a pilot. */
const byPilot = (c: Check): Check => optional(v => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).length <= 4 && Object.values(v).every(c));
const shape = (fields: Record<string, Check>): Check => v =>
  typeof v === 'object' && v !== null && Object.entries(fields).every(([k, c]) => c((v as Record<string, unknown>)[k]));
const oneOf = (...vals: unknown[]): Check => v => vals.includes(v);

const flightChecks: Record<keyof Flight, Check> = {
  x: num, y: num, vx: speed, vy: speed, ang: range(-360, 360), stamina: range(0, 1000), ground: bool, dead: seconds, hurt: seconds,
  crashes: range(0, 1e6), unwind: range(0, 1), soak: range(0, 10), plates: range(0, 9), pouch: range(0, 9), wait: seconds,
  passed: v => whole(v) && (v as number) <= 1000, finish: range(0, 1e6),
};
const flight = shape(flightChecks);
const copter = shape({ ...flightChecks, id: whole, pilot: str(40), load: range(0, 10) }); // load -1 would be a weight of nothing: an endless lift
const weight = oneOf('light', 'normal', 'heavy');
const passenger = shape({ id: whole, from: whole, to: whole, rough: optional(num), rescued: optional(bool), soft: optional(bool), weight, state: oneOf(...PASSENGER_STATES), copter: nullable(whole), x: num, y: num, vx: num, vy: num, air: num, value: num, back: num });
const point = shape({ x: num, y: num });
const stone = shape({ x: num, y: num, vx: num, vy: num, heldBy: nullable(whole), resting: bool, gone: num, home: point });
const fruit = shape({ x: num, y: num, vy: num, resting: bool });
const ptero = shape({ out: num });
/** At most this many spiders on a level (the validator says so too). */
export const MAX_SPIDERS = 8;
/** At most this many torches on a level. */
export const MAX_TORCHES = 16;
const lit = optional(arrayOf(v => whole(v) && (v as number) < MAX_TORCHES, MAX_TORCHES));
const spider = shape({ since: num, time: seconds, from: num });
// Every event the game makes, with the fields the guest reads from it.
const copterEvent = shape({ copter: num });
const EVENT_CHECKS: Record<GameEvent['type'], Check> = {
  crash: copterEvent, hardLanding: copterEvent, landed: copterEvent, perfectLanding: copterEvent, stoneGrabbed: copterEvent, stoneDropped: copterEvent, fruitEaten: copterEvent, fruitKept: copterEvent, snack: copterEvent, gearUsed: copterEvent, zapped: copterEvent,
  boarded: shape({ copter: num, passenger: num }),
  delivered: shape({ copter: num, passenger: num, pay: shape({ full: num, slow: num, rough: num, rescue: num, tip: num, total: num }) }),
  passengerLost: shape({ passenger: num }),
  passengerKnocked: shape({ copter: num, passenger: num }),
  passengerRescued: shape({ copter: num, passenger: num }),
  passengerDrowned: shape({ passenger: num }),
  passengerFell: shape({ passenger: num, weight, x: num, y: num }),
  pteroHit: shape({ copter: num, dir: oneOf(1, -1) }),
  basketCaught: shape({ copter: num, prize: oneOf(...PRIZES) }),
  pteroKnockedOut: () => true, stoneSunk: () => true, fruitFell: () => true, levelClear: () => true, levelFailed: () => true,
};
const event: Check = v => {
  const type = (v as { type?: unknown } | null)?.type;
  return typeof type === 'string' && Object.hasOwn(EVENT_CHECKS, type) && EVENT_CHECKS[type as GameEvent['type']](v);
};
const pilotStats = shape({ id: num, ...Object.fromEntries(PILOT_STAT_KEYS.map(k => [k, num])) });
const stats = shape({ time: num, impatient: num, waited: num, knocked: num, rescued: num, drowned: num, fell: num, floated: whole, pilots: arrayOf(pilotStats, 4), dropper: nullable(num) });
const guestEvent = shape({ type: oneOf(...GUEST_EVENTS), copter: num });
const prize = oneOf(...PRIZES);
const fewOf = (c: Check): Check => v => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length <= 4 && Object.keys(v).every(k => /^-?\d$/.test(k)) && Object.values(v).every(c);
const baskets = shape({
  plan: arrayOf(shape({ at: num, prize }), 4), n: whole,
  basket: nullable(shape({ n: whole, x: num, landY: num, water: bool, carrierY: num, dropT: num, y: num, state: oneOf(...BASKET_STATES), since: num, prize })),
  found: fewOf(v => whole(v) && (v as number) <= 100), pranks: fewOf(shape({ bees: num, mixed: num })),
});
const snapshot = shape({
  gear: v => typeof v === 'object' && v !== null && Object.values(v).length <= 4 && Object.values(v).every(isGear),
  kit: byPilot(kitList), spare: byPilot(spareList),
  t: num, level: whole, intro: range(0, 5), score: num, delivered: num, done: bool, failing: seconds, nextFare: num, skipped: whole, mayLose: whole, stats,
  copters: arrayOf(copter, 4), passengers: arrayOf(passenger, 32),
  stone: nullable(stone), fruit: nullable(fruit), ptero: nullable(ptero), events: arrayOf(event, MAX_EVENTS), baskets: optional(baskets),
  spiders: optional(arrayOf(spider, MAX_SPIDERS)),
});

const messages: Record<Exclude<Message['t'], 'otherVersion'>, Check> = {
  hello: shape({ pilot: str(40), gear: isGear, kit: optional(kitList), spare: optional(spareList), back: optional(bool), baskets: optional(oneOf(true)) }),
  ready: shape({ level: num, gear: isGear, kit: optional(kitList), spare: optional(spareList) }),
  welcome: shape({ id: oneOf(1), level: whole }),
  flight: shape({ level: num, c: flight, ev: optional(arrayOf(guestEvent, 8)) }),
  loaded: shape({ level: num }),
  drop: shape({ level: num, dir: oneOf(-1, 0, 1) }),
  snap: shape({ s: snapshot }),
};

/** Says a thing once on the console: twenty bad messages a second must not flood it. */
const said = new Set<string>();
const complain = (what: string) => { if (!said.has(what)) { said.add(what); console.warn(what); } };

/** One loose object gone wild must not stop the rest of the world from arriving: it is left out. */
function mend(raw: object) {
  const s = (raw as { s?: Record<string, unknown> | null }).s;
  if (typeof s !== 'object' || s === null) return;
  if (!nullable(stone)(s.stone)) { s.stone = null; complain('co-op: a stone that makes no sense was left out'); }
  if (!nullable(fruit)(s.fruit)) { s.fruit = null; complain('co-op: a fruit that makes no sense was left out'); }
  if (!lit(s.lit)) { delete s.lit; complain('co-op: a list of torches that makes no sense was left out'); }
}

/** The message if it is well formed, otherwise null (and a word on the console). */
export function decode(raw: unknown): Message | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const t = (raw as { t?: unknown }).t;
  if (typeof t !== 'string' || !Object.hasOwn(messages, t)) return null;
  if ((t === 'hello' || t === 'welcome') && (raw as { v?: unknown }).v !== PROTOCOL) return { t: 'otherVersion' };
  if (t === 'snap') mend(raw);
  if (messages[t as keyof typeof messages](raw)) return raw as Message;
  complain(`co-op: refused a malformed "${t}"`);
  return null;
}

export const flightOf = (c: Flight): Flight => Object.fromEntries(FLIGHT_FIELDS.map(f => [f, c[f]])) as Flight;

export const sharedOf = (w: Pick<World, (typeof SHARED_FIELDS)[number]>) =>
  Object.fromEntries(SHARED_FIELDS.map(f => [f, w[f]])) as Pick<World, (typeof SHARED_FIELDS)[number]>;

export const isGuestEvent = (e: GameEvent): e is GuestEvent & GameEvent => (GUEST_EVENTS as readonly string[]).includes(e.type);

export function snapshotOf(w: World, level: number, intro: number, events: GameEvent[]): Snapshot {
  const wires = Object.entries(w.gear).map(([id, g]) => [id, wireGear(g)] as const);
  /** One part of it a pilot; missing where nobody has any. */
  const part = (k: 'kit' | 'spare') => { const has = wires.filter(([, m]) => m[k]); return has.length ? { [k]: Object.fromEntries(has.map(([id, m]) => [id, m[k]])) } : {}; };
  return structuredClone({ ...sharedOf(w), gear: Object.fromEntries(wires.map(([id, m]) => [id, m.gear])), ...part('kit'), ...part('spare'), ...(w.baskets ? { baskets: w.baskets } : {}), ...(w.spiders ? { spiders: w.spiders } : {}), ...(w.lit ? { lit: w.lit } : {}), level, intro, events });
}
/** The snapshot's gear with what travels beside it back in it. */
export const gearOf = (s: Pick<Snapshot, 'gear' | 'kit' | 'spare'>): Record<number, Gear> =>
  Object.fromEntries(Object.entries(s.gear).map(([id, gear]) => [id, fromWire({ gear, kit: s.kit?.[Number(id)], spare: s.spare?.[Number(id)] })]));

export type { Fruit, Passenger, Ptero, Stone };
