import type { Tuning } from './tuning';
import type { World } from './world';

/**
 * The workshop's upgrades. One is one entry in UPGRADES: its price per level, and one effect on the pilot's own copy of
 * the tuning table. The rules read that copy (tuningOf), so nothing else knows which upgrade is behind a number.
 */
export interface Upgrade {
  id: string;
  name: string;
  shelf: Shelf;
  /** What the upgrade does, in one line. */
  line: string;
  /** Price of each level; as many levels as prices. */
  prices: readonly number[];
  /** Changes the tuning for `level` (1 is the first). */
  apply(T: Tuning, level: number): void;
  /** The number its bar shows, and the bar's end. */
  bar: { label: string; of(T: Tuning): number; max: number };
  /** It helps every pilot in the level, not just the one who brought it; two of them count as one. */
  shared?: boolean;
}

/** On the Gear shelf: worked with the gear key, one per level. On For the next level: used up by the next cleared level. The rest always work. */
export const SHELVES = ['Copter', 'Cabin', 'Rescue', 'Gear', 'For the next level'] as const;
export type Shelf = (typeof SHELVES)[number];

/** What an active item does to the tuning, and its bar. */
const active = (id: NonNullable<Tuning['active']>['id'], wait: number, time: number): Pick<Upgrade, 'id' | 'shelf' | 'apply' | 'bar'> =>
  ({ id, shelf: 'Gear', apply: T => { T.active = { id, wait, time }; }, bar: { label: 'Uses a minute', of: T => (T.active ? 60 / T.active.wait : 0), max: 6 } });

/** Prices against earnings: docs/DESIGN.md, checked by test/economy.test.ts. */
export const UPGRADES: readonly Upgrade[] = [
  { id: 'pillows', name: 'Pillow skids', shelf: 'Copter', line: 'No more hard landings, short of a crash.', prices: [72],
    apply: T => { T.softLanding = T.crashSpeed; }, bar: { label: 'Safe landing speed', of: T => T.softLanding, max: 585 } },
  { id: 'plates', name: 'Bone bumpers', shelf: 'Copter', line: 'Each bumper takes one crash per level for you.', prices: [44, 84],
    apply: (T, n) => { T.plates = n; }, bar: { label: 'Crashes taken', of: T => T.plates, max: 2 } },
  { id: 'frame', name: 'Light frame', shelf: 'Copter', line: 'Pedalling tires you slower.', prices: [20, 44, 76],
    apply: (T, n) => { T.stamina.tire *= 1 - 0.15 * n; }, bar: { label: 'Seconds of pedalling', of: T => T.stamina.max / T.stamina.tire, max: 80 } },
  { id: 'rudder', name: 'Wind rudder', shelf: 'Copter', line: 'Side winds push you less.', prices: [24, 56],
    apply: (T, n) => { T.windPush = 1 - 0.3 * n; }, bar: { label: 'Side wind held off', of: T => 1 - T.windPush, max: 1 } },
  { id: 'pontoons', name: 'Log pontoons', shelf: 'Copter', line: 'Float higher and leave the water sooner.', prices: [32],
    apply: T => { T.water.buoyancy = 2.8; T.water.drag = 1.5; }, bar: { label: 'Buoyancy', of: T => T.water.buoyancy, max: 3 } },
  { id: 'seat', name: 'Second seat', shelf: 'Cabin', line: 'Carry two passengers at once.', prices: [140],
    apply: T => { T.seats = 2; }, bar: { label: 'Passenger seats', of: T => T.seats, max: 2 } },
  { id: 'cushions', name: 'Fur cushions', shelf: 'Cabin', line: 'Riders stay patient longer, so they pay more.', prices: [32, 64],
    apply: (T, n) => { T.fare.ridePatience = 1 + n; }, bar: { label: 'Patience on board', of: T => T.fare.ridePatience, max: 3 } },
  { id: 'pouch', name: 'Fruit pouch', shelf: 'Cabin', line: 'Packed with a fruit, eaten when you run out of breath.', prices: [52],
    apply: T => { T.pouch = 1; }, bar: { label: 'Fruit carried', of: T => T.pouch, max: 1 } },
  { id: 'hook', name: 'Hook line', shelf: 'Rescue', line: 'Hover over a passenger to pull them up.', prices: [108],
    apply: T => { T.hook.length = 110; }, bar: { label: 'Line length', of: T => T.hook.length, max: 110 } },
  { id: 'snorkel', name: 'Reed snorkels', shelf: 'Rescue', line: 'Passengers in the water drown slower.', prices: [12, 32],
    apply: (T, n) => { T.overboard.drown += 6 * n; }, bar: { label: 'Seconds of breath', of: T => T.overboard.drown, max: 24 } },
  { id: 'sling', name: 'Better sling', shelf: 'Rescue', line: 'Scoop stones up in flight, carry light, throw far.', prices: [24],
    apply: T => { T.stone.scoop = 60; T.stone.throw *= 1.5; T.weight.stone /= 2; }, bar: { label: 'Throwing speed', of: T => T.stone.throw, max: 300 } },
  { id: 'chute', name: 'Leaf parachutes', shelf: 'Rescue', line: 'Those who fall off a cliff float down unhurt.', prices: [40, 76],
    apply: (T, n) => { T.chutes = n; }, bar: { label: 'Passengers saved per level', of: T => T.chutes, max: 2 } },
  { ...active('turbo', 12, 1.5), name: 'Turbo pedals', line: 'A short burst of lift, even when worn out.', prices: [64] },
  { ...active('whistle', 30, 8), name: 'Timer whistle', line: 'Those waiting stay patient for 8 seconds.', prices: [52] },
  { ...active('horn', 40, 8), name: 'Bone horn', line: 'Scares a pterodactyl away for 8 seconds.', prices: [32] },
];

/**
 * One-time items, for the next cleared level only (user, 2026-12-27): cheap, noticeable, never needed. A failed level keeps
 * them for the retry; a race neither uses nor spends them. One of each at most (one price), returned for the full price.
 */
export const SUPPLIES: readonly Upgrade[] = [
  { id: 'cake', name: 'Honey cake', shelf: 'For the next level', line: 'Stamina comes back faster.', prices: [4],
    apply: T => { T.stamina.rest *= 1.5; }, bar: { label: 'Stamina back a second', of: T => T.stamina.rest, max: 3 } },
  { id: 'drum', name: 'Drum song', shelf: 'For the next level', line: 'Those waiting stay patient longer.', prices: [5], shared: true,
    apply: T => { T.fare.waitPatience = 1.5; }, bar: { label: 'Patience while waiting', of: T => T.fare.waitPatience, max: 2 } },
  { id: 'feather', name: 'Lucky feather', shelf: 'For the next level', line: 'One more passenger may be lost.', prices: [5], shared: true,
    apply: T => { T.spareLoss = 1; }, bar: { label: 'More you may lose', of: T => T.spareLoss, max: 1 } },
];
/** Everything the workshop sells. */
export const ITEMS: readonly Upgrade[] = [...UPGRADES, ...SUPPLIES];

/** What a pilot has installed: upgrade id to level. */
export type Gear = Readonly<Record<string, number>>;

const byId = new Map(ITEMS.map(u => [u.id, u]));
export const levelOf = (gear: Gear, id: string) => gear[id] ?? 0;
export const isActive = (id: string) => byId.get(id)?.shelf === 'Gear';
export const isSupply = (id: string) => byId.get(id)?.shelf === 'For the next level';
/** Gear without its one-time items, and the items alone. */
export const lasting = (gear: Gear): Gear => Object.fromEntries(Object.entries(gear).filter(([id]) => !isSupply(id)));
export const suppliesOf = (gear: Gear): string[] => Object.keys(gear).filter(isSupply);
/** Gear with these one-time items added (unknown ids and repeats count once). */
export const withSupplies = (gear: Gear, ids: readonly string[] = []): Gear => ids.some(id => isSupply(id) && !gear[id]) ? { ...gear, ...Object.fromEntries(ids.filter(isSupply).map(id => [id, 1])) } : gear;

/** Is this well-formed gear: known ids only, each at a level that exists, and one active item at most? What a peer flies with is untrusted. */
export const isGear = (v: unknown): v is Gear => typeof v === 'object' && v !== null && !Array.isArray(v)
  && Object.entries(v).every(([id, n]) => Number.isInteger(n) && n >= 1 && n <= (byId.get(id)?.prices.length ?? 0)) && Object.keys(v).filter(isActive).length <= 1;

/** What of saved gear still exists: an upgrade that is gone is dropped, a level that is gone becomes the highest there is. */
export const knownGear = (v: unknown): Gear => Object.fromEntries(Object.entries(v ?? {}).flatMap(([id, n]) => {
  const u = byId.get(id);
  return u && Number.isInteger(n) && n >= 1 ? [[id, Math.min(n, u.prices.length)]] : [];
}));

/** The tuning table with every installed upgrade applied. */
export function tune(T: Tuning, gear: Gear): Tuning {
  const out = structuredClone(T);
  for (const u of ITEMS) if (levelOf(gear, u.id)) u.apply(out, levelOf(gear, u.id));
  return out;
}

/** The shared one-time items in the level: those of every pilot flying it (one who left takes theirs along). */
const sharedIn = (w: Pick<World, 'gear'> & { copters?: readonly { id: number }[] }) =>
  [...new Set((w.copters ? w.copters.map(c => w.gear[c.id]) : Object.values(w.gear)).flatMap(g => suppliesOf(g ?? {}).filter(id => byId.get(id)!.shared)))].sort();
/** One object per gear and shared items, so the tuning cache below keeps working. */
/** The one-time items at work for pilot `id`: their own, and anyone's shared ones. */
export const suppliesFor = (w: Pick<World, 'gear'> & { copters?: readonly { id: number }[] }, id: number): string[] => [...new Set([...suppliesOf(w.gear[id] ?? {}), ...sharedIn(w)])];
const combos = new WeakMap<Gear, Map<string, Gear>>();
const combo = (gear: Gear, shared: string[]): Gear => {
  if (!shared.length) return gear;
  let by = combos.get(gear);
  if (!by) combos.set(gear, by = new Map());
  const key = shared.join();
  if (!by.has(key)) by.set(key, withSupplies(gear, shared));
  return by.get(key)!;
};

const tuned = new WeakMap<Gear, { from: Tuning; T: Tuning }>();
const NONE: Gear = {};
/** What everyone in the level shares, whoever flies: those waiting and the level's allowance read it. */
export const teamTuning = (w: Pick<World, 'T' | 'gear'> & { copters?: readonly { id: number }[] }): Tuning => tuningFor(w.T, combo(NONE, sharedIn(w)));
/** The tuning copter `id` flies with: the game's, plus that pilot's upgrades and anyone's shared one-time items. */
export function tuningOf(w: Pick<World, 'T' | 'gear'> & { copters?: readonly { id: number }[] }, id: number): Tuning {
  return tuningFor(w.T, combo(w.gear[id] ?? NONE, sharedIn(w)));
}
function tuningFor(T: Tuning, gear: Gear): Tuning {
  if (!Object.keys(gear).length) return T;
  let hit = tuned.get(gear);
  if (!hit || hit.from !== T) tuned.set(gear, hit = { from: T, T: tune(T, gear) });
  return hit.T;
}

// ---------- the counter ----------

/** A pilot's own: nuggets to spend, what is owned, and the active item chosen for the gear key (activeOf checks it). */
export interface Purse { nuggets: number; gear: Gear; active?: string }
export const EMPTY_PURSE: Purse = { nuggets: 0, gear: {} };

/** The next level's price, or null once fully upgraded. */
export const priceOf = (gear: Gear, u: Upgrade): number | null => u.prices[levelOf(gear, u.id)] ?? null;

/** The purse after buying the next level, or null if it cannot be bought. */
export function buy(p: Purse, u: Upgrade): Purse | null {
  const price = priceOf(p.gear, u);
  return price === null || price > p.nuggets ? null : { ...p, ...(isActive(u.id) ? { active: u.id } : {}), nuggets: p.nuggets - price, gear: { ...p.gear, [u.id]: levelOf(p.gear, u.id) + 1 } };
}

/** The purse after selling the top level back at today's price (default: trying things out is free, unless the price changed since), or null if there is none. */
export function sell(p: Purse, u: Upgrade): Purse | null {
  const n = levelOf(p.gear, u.id);
  if (!n) return null;
  const { [u.id]: _, ...rest } = p.gear;
  return { ...p, nuggets: p.nuggets + u.prices[n - 1]!, gear: n > 1 ? { ...rest, [u.id]: n - 1 } : rest };
}

/** The purse after a cleared level: the one-time items it was flown with are used up (`flown`: the gear the level had for this pilot). */
export function usedUp(p: Purse, flown: Gear | undefined): Purse {
  const gone = suppliesOf(flown ?? {}).filter(id => p.gear[id]);
  return gone.length ? { ...p, gear: Object.fromEntries(Object.entries(p.gear).filter(([id]) => !gone.includes(id))) } : p;
}

/** The active item in use: the one chosen, else any other that is owned. */
export function activeOf(p: Purse): string | undefined {
  const owned = Object.keys(p.gear).filter(isActive);
  return owned.find(id => id === p.active) ?? owned[0];
}

/** The purse with an owned active item put in use instead of the current one, or null if there is nothing to change. */
export const equip = (p: Purse, u: Upgrade): Purse | null =>
  isActive(u.id) && levelOf(p.gear, u.id) && activeOf(p) !== u.id ? { ...p, active: u.id } : null;

/** What the copter flies with: everything owned, but only the active item in use. */
export const fitted = (p: Purse): Gear => Object.fromEntries(Object.entries(p.gear).filter(([id]) => !isActive(id) || id === activeOf(p)));
